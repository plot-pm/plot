import { ROUTE_DECISION_VERSION, type RouteDecisionRecord, type RouteDecisionWord } from '../entities/route-decision.js';
import type { Host } from '../ports/host.js';
import type { FixerAttemptsStore } from '../ports/fixer-attempts.js';
import type { PrIndexStore } from '../ports/pr-index.js';
import type { ReviewVerdictFiles, RouteDecisionStore } from '../ports/route-decision.js';
import type { TicketRecordStore } from '../ports/ticket-record.js';
import { fixerAttemptsExhausted } from '../rules/fixer-attempts.js';
import { headRoute } from '../rules/head-route.js';
import { reviewRoutes } from '../rules/review-verdict.js';
import { highAttemptsOnHead, routeDecisionReading } from '../rules/route-decision.js';
import { holdsNextSprint } from '../rules/slice-pr-next.js';
import { ticketReading } from '../rules/ticket.js';
import type { Caller } from './decision.js';

/** Why a route decision refused. Each is the end of the action: nothing is written. */
export type RouteDecideRefusal =
  | 'unattended'
  | 'unaskable'
  | 'pr-not-open'
  | 'head-moved'
  | 'not-held'
  | 'already-decided'
  | 'budget-spent'
  | 'ticket-not-covering';

/** What a route decision answers, as one JSON line. */
export type RouteDecideResult =
  | {
      readonly ok: true;
      readonly pr: number;
      readonly head: string;
      readonly decision: RouteDecisionWord;
      readonly at: string;
      readonly by: string;
    }
  | { readonly ok: false; readonly reason: RouteDecideRefusal; readonly detail: string };

/** The ports a route decision needs. */
export interface RouteDecidePorts {
  /** Who asks; an unattended caller is refused before any read. */
  readonly caller: Caller;
  /** The person's name the record carries as `by`. */
  readonly who: string;
  /** The route decision files. */
  readonly store: RouteDecisionStore;
  /** The git host: the PR's state and head, and the backend the PR index is keyed by. */
  readonly host: Pick<Host, 'prState' | 'backend'>;
  /** The PR index; the PR's OPEN row carries the trusted `plot/review`. */
  readonly prIndex: Pick<PrIndexStore, 'read'>;
  /** The review verdict files; the head's verdict carries its routes. */
  readonly verdicts: ReviewVerdictFiles;
  /** The fixer attempts records. */
  readonly attempts: Pick<FixerAttemptsStore, 'read'>;
  /** The ticket records. */
  readonly tickets: Pick<TicketRecordStore, 'read'>;
  /** The clock, as epoch milliseconds. */
  readonly now: () => number;
}

const no = (reason: RouteDecideRefusal, detail: string): RouteDecideResult => ({ ok: false, reason, detail });

const UNATTENDED = 'an unattended caller does not decide a route. The decision is a person\'s act, and this caller is no person.';

/**
 * Records a person's decision on a PR head that holds as `route-next-sprint`, or refuses.
 *
 * Refuses, in order: `unattended` before any read; `pr-not-open` where the host
 * reports the PR merged, closed or absent; `head-moved` where the host's head
 * is not `sha`; `not-held` where the PR index's OPEN row and the head's verdict
 * do not hold the head as `route-next-sprint` (see `holdsNextSprint`);
 * `already-decided` where an open decision names the head; `budget-spent` for
 * a `fixer` decision where the HIGH fixer budget is spent; `ticket-not-covering`
 * for an `accept` decision where no opened ticket covers the head. Refuses
 * `unaskable` where a read fails, the host names no head, or the write fails.
 * An unreadable decision file is replaced by the decision.
 *
 * On a pass it writes `{ pr, head, decision, at, by, attempts }` as one whole
 * file, where `attempts` is the count of started HIGH fixer attempts on the head.
 *
 * @param ports - the decision's ports.
 * @param pr - the PR's number.
 * @param sha - the head SHA the person decides on.
 * @param decision - `accept` or `fixer`.
 * @returns the decision, or the refusal naming its reason.
 */
export const routeDecide = async (
  ports: RouteDecidePorts,
  pr: number,
  sha: string,
  decision: RouteDecisionWord,
): Promise<RouteDecideResult> => {
  if (ports.caller === 'unattended') return no('unattended', UNATTENDED);
  const lookup = await ports.host.prState(pr);
  if (!lookup.ok) return no('unaskable', `the host could not say whether PR #${pr} is open. Nothing was written.`);
  if (lookup.value === null) return no('pr-not-open', `the host knows no PR #${pr}. Nothing was written.`);
  if (lookup.value.state !== 'OPEN') {
    return no('pr-not-open', `the host reports PR #${pr} as ${lookup.value.state}; only an open PR is decided. Nothing was written.`);
  }
  const head = lookup.value.headSha;
  if (head === undefined || head === '') return no('unaskable', `the host named no head for PR #${pr}. Nothing was written.`);
  if (head !== sha) return no('head-moved', `PR #${pr} is at ${head}, not ${sha}. Nothing was written.`);

  const backend = await ports.host.backend();
  if (!backend.ok) return no('unaskable', 'the host backend could not be read. Nothing was written.');
  const index = await ports.prIndex.read(backend.value);
  if (!index.ok) return no('unaskable', 'the PR index could not be read. Nothing was written.');
  const row = index.value?.rows.find((r) => r.number === pr && r.state === 'OPEN') ?? null;
  const verdict = await ports.verdicts.read(pr, head);
  if (!verdict.ok) return no('unaskable', `the review verdict of PR #${pr} at ${head} could not be read. Nothing was written.`);
  const route = headRoute(verdict.value === null ? null : reviewRoutes(verdict.value));
  if (!holdsNextSprint(row, route)) {
    return no('not-held', `PR #${pr} at ${head} does not hold as route-next-sprint. Nothing was written.`);
  }

  const file = await ports.store.read(pr);
  if (!file.ok) return no('unaskable', `the route decision file of PR #${pr} could not be read. Nothing was written.`);
  const attemptsRead = await ports.attempts.read(pr);
  if (!attemptsRead.ok || attemptsRead.value === 'unreadable') {
    return no('unaskable', `the fixer attempts of PR #${pr} could not be read. Nothing was written.`);
  }
  const attempts = attemptsRead.value;
  const open = routeDecisionReading(file.value, head, attempts);
  if (open.read === 'open') {
    const by = file.value.kind === 'record' ? file.value.record.by : 'a person';
    return no('already-decided', `${by} already decided ${open.decision} for PR #${pr} at ${head}. Nothing was written.`);
  }

  if (decision === 'fixer' && fixerAttemptsExhausted(attempts, 'high')) {
    return no('budget-spent', `PR #${pr} has spent its HIGH fixer attempts; accept the findings instead. Nothing was written.`);
  }
  if (decision === 'accept') {
    const ticketRead = await ports.tickets.read(pr);
    if (!ticketRead.ok) return no('unaskable', `the ticket record of PR #${pr} could not be read. Nothing was written.`);
    const ticket = ticketReading(ticketRead.value, head);
    if (ticket.read === 'unread') return no('unaskable', `the ticket record of PR #${pr} does not read. Nothing was written.`);
    if (ticket.read !== 'record' || ticket.ticket !== 'opened' || !ticket.coversHead) {
      return no('ticket-not-covering', `no ticket carries the findings of PR #${pr} at ${head}. Nothing was written.`);
    }
  }

  const at = new Date(ports.now()).toISOString();
  const record: RouteDecisionRecord = {
    v: ROUTE_DECISION_VERSION,
    pr,
    head,
    decision,
    at,
    by: ports.who,
    attempts: highAttemptsOnHead(attempts, head),
  };
  const wrote = await ports.store.write(record);
  if (!wrote.ok) return no('unaskable', `the route decision file of PR #${pr} could not be written. Nothing was decided.`);
  return { ok: true, pr, head, decision, at, by: ports.who };
};
