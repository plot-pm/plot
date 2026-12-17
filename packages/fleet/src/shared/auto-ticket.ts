import path from 'node:path';
import fs from 'node:fs';

import { slicePrNext, type SlicePrNextReadings, type SlicePrStep } from '@plot-pm/domain';
import { fixerReadingOf, fixerReroutedOn } from '@plot-pm/domain/rules/fixer-attempts';
import { reviewVerdict, type ReviewCounts } from '@plot-pm/domain/rules/review-verdict';
import { REVIEW_ISSUE_LABEL, reviewIssueTitle } from '@plot-pm/domain/rules/review-issue';
import {
  REVIEW_STATUS_CONTEXT,
  acceptedReading,
  reviewStatus,
  ticketFindingsBody,
  ticketReading,
  type TicketHeadRoute,
} from '@plot-pm/domain/rules/ticket';
import { TICKET_RECORD_VERSION, type TicketRecord } from '@plot-pm/domain/entities/ticket-record';
import type { FixerAttemptsRecord, FixerReroute } from '@plot-pm/domain/entities/fixer-attempts';
import type { RouteDecisionFileReading } from '@plot-pm/domain/entities/route-decision';
import type { RouteDecisionStore } from '@plot-pm/domain/ports/route-decision';
import { routeDecisionReading } from '@plot-pm/domain/rules/route-decision';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { FixerAttemptsStore } from '@plot-pm/domain/ports/fixer-attempts';
import type { TicketRecordStore } from '@plot-pm/domain/ports/ticket-record';
import type { Host } from '@plot-pm/domain/ports/host';
import type { Tracker } from '@plot-pm/domain/ports/tracker';
import { hostShell, routeDecisionFile, scriptsShell, trackerForIssues } from '@plot-pm/domain/adapters';
import { fixerAttemptsFile } from '@plot-pm/domain/adapters/fixer-attempts/fixer-attempts-file';
import { ticketRecordFile } from '@plot-pm/domain/adapters/ticket-record/ticket-record-file';
import { sprintScopeRef } from '@plot-pm/domain/adapters/sprint-scope-ref';
import { readHeadRoute, readRouteDecision, reviewVerdictPath, readFixerPass, type HeadRouteReading } from './auto-fixer.ts';
import { planNameOf, refsOf, runLogOf, scriptsOf, stateHomeOfOpts, type ActOptions } from './action-log.ts';
import { editHoldReader, type EditHoldReader } from './edit-hold-read.ts';

/** The readings one tick hands {@link ticketTick} besides the PR's own. */
export type TicketTickReadings = Omit<SlicePrNextReadings, 'row' | 'desk' | 'fixer' | 'ticket' | 'editHold'>;

/** What one ticket pass acts on. */
export interface TicketPassReading {
  readonly rows: readonly PrIndexRow[];
  readonly readings: TicketTickReadings;
}

/**
 * Reads what one ticket pass acts on: {@link readFixerPass}'s reading plus the
 * active sprint's scope at `origin/<default>`, where the default branch reading
 * names no branch, `origin/main`.
 *
 * @param opts - where the fleet acts.
 * @param now - epoch milliseconds.
 * @returns the reading, or `null` where {@link readFixerPass} gives nothing to act on.
 */
export const readTicketPass = async (opts: ActOptions, now: number): Promise<TicketPassReading | null> => {
  const pass = await readFixerPass(opts, now);
  if (pass === null) return null;
  const branch = pass.readings.defaultBranch?.branch ?? 'main';
  const scope = await sprintScopeRef(refsOf(opts), scriptsOf(opts), `origin/${branch}`);
  return { rows: pass.rows, readings: { ...pass.readings, scope } };
};

/** What the ticket tick reads and acts through; a test replaces each. */
export interface TicketTickWorld {
  readonly attempts: (opts: ActOptions) => Pick<FixerAttemptsStore, 'read'>;
  readonly tickets: (opts: ActOptions) => TicketRecordStore;
  readonly tracker: (opts: ActOptions) => Promise<Pick<Tracker, 'issueOpen' | 'issueComment' | 'lastRefusal'>>;
  readonly host: (opts: ActOptions) => Pick<Host, 'commitStatus'>;
  /** Reads a review verdict file; `null` for a file that cannot be read. */
  readonly readVerdictFile: (file: string) => string | null;
  /** Tells a person what the tick could not do; `console.error` by default. */
  readonly notify: (message: string) => void;
  /** Reads a head branch's edit hold; the state home's files by default, no reading where absent. */
  readonly editHolds?: (opts: ActOptions) => EditHoldReader;
  /**
   * The route decision files; the state home's files by default, `null` where
   * the state home does not resolve. Where absent, no decision is read.
   */
  readonly routeDecisions?: (opts: ActOptions) => Pick<RouteDecisionStore, 'read'> | null;
}

/** What a ticket or status write came to. */
export type TicketActOutcome = { done: true } | { done: false; why: string };

/** What one tick did for one PR. */
export interface TicketTickResult {
  readonly pr: number;
  readonly step: SlicePrStep;
  /** Set where the step was `ticket`, `write-status` with `ticket-accepted`, or a `route-next-sprint` hold the tick opened a ticket for. */
  readonly acted?: TicketActOutcome;
}

const refused = (why: string): TicketActOutcome => ({ done: false, why });

/** The route a ticket records for a head that reaches it after a spent fixer budget. */
const BUDGET_SPENT_ROUTE: TicketHeadRoute = { route: 'same-sprint', reason: 'the fixer budget is spent' };

/**
 * The route a ticket records for a head. A fixer's reroute on the head comes
 * first: `ticket` records `same-sprint` and `next-sprint` records
 * `next-sprint`, each with the reroute's reason. Otherwise `next-sprint` with
 * the reason of the first HIGH the reviewer routed `next-sprint`, where the
 * head's route is `next-sprint`; the spent-budget route otherwise.
 *
 * @param routed - the head's route reading.
 * @param reroute - the newest fixer reroute on the head; absent where none.
 * @returns the route and its reason.
 */
const ticketRouteOf = (routed: HeadRouteReading, reroute?: FixerReroute): TicketHeadRoute => {
  if (reroute !== undefined) return { route: reroute.route === 'ticket' ? 'same-sprint' : 'next-sprint', reason: reroute.reason };
  if (routed.route !== 'next-sprint') return BUDGET_SPENT_ROUTE;
  const finding = routed.routes?.read === 'routed'
    ? routed.routes.findings.find((f) => f.severity === 'HIGH' && f.route === 'next-sprint')
    : undefined;
  const reason = finding?.reason ?? '';
  return { route: 'next-sprint', reason: reason === '' ? 'the reviewer routed a HIGH next-sprint' : reason };
};

/** Counts from the head's verdict file, or the reason none could be read. */
const countsFor = (
  world: TicketTickWorld,
  opts: ActOptions,
  pr: number,
  head: string,
): { counts: ReviewCounts; text: string } | { why: string } => {
  const text = world.readVerdictFile(reviewVerdictPath(opts.repoRoot, pr, head));
  if (text === null) return { why: 'findings-unread' };
  const verdict = reviewVerdict(text);
  return verdict.read === 'counted' ? { counts: verdict.counts, text } : { why: 'findings-refused' };
};

/**
 * Puts a head's HIGH findings on the PR's one ticket.
 *
 * With no record, writes `pending`, asks the tracker to open the issue, and
 * overwrites `pending` with the id. With an opened record, adds the head's
 * findings as a comment. A `pending` record is never retried: the open call
 * may have landed, so the file is named for a person to check.
 *
 * @param world - the tick's world.
 * @param opts - the repository and scripts directory.
 * @param row - the PR's row.
 * @param head - the head the findings belong to.
 * @param now - epoch milliseconds.
 * @param route - the head's route and reason, written into the body and into the record's `routes`.
 * @returns whether the findings reached a ticket and are recorded.
 */
const putOnTicket = async (
  world: TicketTickWorld,
  opts: ActOptions,
  row: PrIndexRow,
  head: string,
  now: number,
  route: TicketHeadRoute,
): Promise<TicketActOutcome> => {
  const found = countsFor(world, opts, row.number, head);
  if ('why' in found) return refused(found.why);
  const body = ticketFindingsBody(head, row.url, found.counts, found.text, route);
  const store = world.tickets(opts);
  const read = await store.read(row.number);
  if (!read.ok || read.value === 'unreadable') return refused('record-unread');
  const record = read.value;
  if (record !== 'none' && record.ticket === 'pending') return refused('ticket-pending');
  const tracker = await world.tracker(opts);

  if (record === 'none') {
    const marked = await store.write(row.number, {
      v: TICKET_RECORD_VERSION,
      pr: row.number,
      ticket: 'pending',
      at: new Date(now).toISOString(),
    });
    if (!marked.ok) return refused('record-failed');
    const opened = await tracker.issueOpen({
      title: reviewIssueTitle(row.number),
      body,
      labels: [REVIEW_ISSUE_LABEL],
    });
    if (!opened.ok) {
      const reason = tracker.lastRefusal() ?? '';
      // ONLY A REFUSAL THAT PROVES NO ISSUE EXISTS CLEARS THE MARK: `unaskable`
      // sent nothing, and `failed` without the prefix was refused or never sent.
      if (opened.why === 'unaskable' || !reason.startsWith('the issue may exist: ')) {
        await store.clear(row.number);
        return refused(opened.why === 'unaskable' ? 'tracker-unaskable' : 'open-failed');
      }
      world.notify(
        `plot-fleetd: PR #${row.number}: the ticket may exist; check ${path.join('.plot', 'state', 'tickets', `${row.number}.json`)}`,
      );
      return refused('ticket-pending');
    }
    const confirmed = await store.write(row.number, {
      v: TICKET_RECORD_VERSION,
      pr: row.number,
      ticket: 'opened',
      id: opened.value.id,
      heads: [head],
      routes: { [head]: route.route },
    });
    if (!confirmed.ok) {
      world.notify(
        `plot-fleetd: PR #${row.number}: ticket ${opened.value.id} opened but its record is still pending; check ${path.join('.plot', 'state', 'tickets', `${row.number}.json`)}`,
      );
      return refused('record-failed');
    }
    return { done: true };
  }

  if (record.heads.includes(head)) return { done: true };
  const commented = await tracker.issueComment(record.id, body);
  if (!commented.ok) return refused(commented.why === 'unaskable' ? 'tracker-unaskable' : 'comment-failed');
  const next: TicketRecord = {
    ...record,
    heads: [...record.heads, head],
    routes: { ...record.routes, [head]: route.route },
  };
  const kept = await store.write(row.number, next);
  return kept.ok ? { done: true } : refused('record-failed');
};

/**
 * Writes the accepted `success` status on a HIGH whose ticket is recorded.
 *
 * No run, no agent: a bare commit status on the head, as the approval status
 * is. A host that cannot write one holds the PR and the tick says so.
 *
 * @param world - the tick's world.
 * @param opts - the repository and scripts directory.
 * @param row - the PR's row.
 * @param head - the head to write against.
 * @param attempts - the PR's fixer attempts record.
 * @param decision - the PR's route decision file, or `unaskable` where it could not be read.
 * @param ticket - the record read for this head.
 * @returns whether the status was written.
 */
const writeAccepted = async (
  world: TicketTickWorld,
  opts: ActOptions,
  row: PrIndexRow,
  head: string,
  attempts: FixerAttemptsRecord | 'none' | 'unreadable',
  decision: RouteDecisionFileReading | 'unaskable',
  ticket: ReturnType<typeof ticketReading>,
): Promise<TicketActOutcome> => {
  const found = countsFor(world, opts, row.number, head);
  if ('why' in found) return refused(found.why);
  const earned = reviewStatus(found.counts, ticket, acceptedReading(attempts, head, decision));
  if (earned.state !== 'success') return refused('status-not-earned');
  const written = await world.host(opts).commitStatus({
    sha: head,
    state: 'success',
    context: REVIEW_STATUS_CONTEXT,
    description: earned.description,
    targetUrl: row.url,
  });
  if (written.ok) return { done: true };
  if (written.why === 'unaskable') {
    world.notify(`plot-fleetd: PR #${row.number}: the host cannot write a commit status; the HIGH stays held`);
    return refused('host-unaskable');
  }
  return refused('status-failed');
};

const readAttempts = async (
  world: TicketTickWorld,
  opts: ActOptions,
  pr: number,
): Promise<FixerAttemptsRecord | 'none' | 'unreadable'> => {
  const asked = await world.attempts(opts).read(pr);
  return asked.ok ? asked.value : 'unreadable';
};

/**
 * Whether a `route-next-sprint` hold puts its head on a ticket: where no record
 * exists, or an opened ticket does not cover the head. A `pending` record
 * opens nothing, as a `ticket` step does not.
 *
 * @param ticket - the ticket reading for the head.
 * @returns whether to open or append.
 */
const opensForHold = (ticket: ReturnType<typeof ticketReading>): boolean =>
  ticket.read === 'record' && (ticket.ticket === 'none' || (ticket.ticket === 'opened' && !ticket.coversHead));

/**
 * One tick of the ticket arm over the open rows.
 *
 * For each row, reads the attempts and ticket records, the route decision and
 * the current head's route, asks {@link slicePrNext}, and acts on the steps it
 * owns: `ticket` puts the head's findings on the PR's ticket, a
 * `route-next-sprint` hold whose head no ticket covers does the same, and
 * `write-status` with `ticket-accepted` writes the accepted `success`. A head
 * a fixer rerouted goes on the ticket with the reroute's route, `ticket`
 * written `same-sprint`, and its reason. Otherwise a head whose route is
 * `next-sprint` goes on the ticket with the route `next-sprint` and the
 * reviewer's reason, and any other with `same-sprint`. Every other step is
 * returned and not acted on. A ticket write or a refusal is logged once per
 * PR, head and outcome.
 *
 * @param rows - the open rows.
 * @param readings - the readings that do not depend on the row.
 * @param opts - the repository, scripts directory and run log.
 * @param world - the ports the tick acts through; the real adapters where absent.
 * @param logged - the refusals already logged; the caller keeps it across ticks.
 * @returns one result per row.
 */
export const ticketTick = async (
  rows: readonly PrIndexRow[],
  readings: TicketTickReadings,
  opts: ActOptions,
  world: TicketTickWorld = defaultTicketTickWorld,
  logged: Set<string> = new Set(),
): Promise<TicketTickResult[]> => {
  const results: TicketTickResult[] = [];
  const editHolds = world.editHolds?.(opts);
  const decisions = world.routeDecisions?.(opts);
  for (const row of rows) {
    const attempts = await readAttempts(world, opts, row.number);
    const recorded = await world.tickets(opts).read(row.number);
    const record = recorded.ok ? recorded.value : 'unreadable';
    const head = row.headSha ?? '';
    const ticket = ticketReading(record, head);
    const decision = await readRouteDecision(decisions, row.number);
    const routed = readHeadRoute(world.readVerdictFile, opts.repoRoot, row);
    const reroute = fixerReroutedOn(attempts, head);
    const step = slicePrNext({
      ...readings,
      row,
      desk: { dead: false, why: 'elsewhere' },
      fixer: fixerReadingOf(attempts, head),
      ticket,
      ...(editHolds === undefined ? {} : { editHold: await editHolds(row.head) }),
      headRoute: routed.route,
      ...(decision === undefined ? {} : { routeDecision: routeDecisionReading(decision, head, attempts) }),
    });
    let acted: TicketActOutcome | undefined;
    if (step.step === 'ticket') {
      acted = await putOnTicket(world, opts, row, step.head, readings.now, ticketRouteOf(routed, reroute));
    } else if (step.step === 'hold' && step.reason === 'route-next-sprint' && opensForHold(ticket)) {
      acted = await putOnTicket(world, opts, row, head, readings.now, ticketRouteOf(routed, reroute));
    } else if (step.step === 'write-status' && step.why === 'ticket-accepted') {
      acted = await writeAccepted(world, opts, row, step.head, attempts, decision ?? { kind: 'absent' }, ticket);
    }
    if (acted === undefined) {
      results.push({ pr: row.number, step });
      continue;
    }
    const key = `${row.number}:${head}:${acted.done ? 'done' : acted.why}`;
    if (!logged.has(key)) {
      logged.add(key);
      await runLogOf(opts).append({
        plan: await planNameOf(opts, row.head),
        branch: row.head,
        pr: String(row.number),
        head,
        step: step.step === 'write-status' ? 'ticket-status' : 'ticket-open',
        outcome: acted.done ? 'moved' : `failed: ${acted.why}`,
        at: new Date(readings.now).toISOString(),
      });
    }
    results.push({ pr: row.number, step, acted });
  }
  return results;
};

/**
 * Runs the ticket tick on the daemon's loop.
 *
 * @param opts - where the fleet acts.
 * @param logged - the refusals already logged, kept by the caller for the daemon's life.
 * @param now - epoch milliseconds.
 * @param world - the ports the tick acts through.
 * @param read - reads the rows and readings; {@link readTicketPass} by default.
 * @returns the tick's results, or `null` where nothing was read to act on.
 */
export const runAutoTicketPass = async (
  opts: ActOptions,
  logged: Set<string>,
  now: number = Date.now(),
  world: TicketTickWorld = defaultTicketTickWorld,
  read: (opts: ActOptions, now: number) => Promise<TicketPassReading | null> = readTicketPass,
): Promise<TicketTickResult[] | null> => {
  const reading = await read(opts, now);
  if (reading === null) return null;
  return ticketTick(reading.rows, reading.readings, opts, world, logged);
};

const readOrNull = (file: string): string | null => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};

/** The ports built from the real adapters. */
const defaultTicketTickWorld: TicketTickWorld = {
  editHolds: (opts) => editHoldReader(stateHomeOfOpts(opts)),
  routeDecisions: (opts) => {
    const home = stateHomeOfOpts(opts);
    return home === null ? null : routeDecisionFile(home);
  },
  attempts: (opts) => fixerAttemptsFile(opts.repoRoot),
  tickets: (opts) => ticketRecordFile(opts.repoRoot),
  tracker: async (opts) => {
    const context = { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir };
    const [declared, backend] = await Promise.all([
      scriptsShell(context).config('Tracker', ''),
      hostShell(context).backend(),
    ]);
    return trackerForIssues(declared.ok ? declared.value.trim() : '', backend.ok ? backend.value : '', context);
  },
  host: (opts) => hostShell({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
  readVerdictFile: readOrNull,
  notify: (message) => console.error(message),
};
