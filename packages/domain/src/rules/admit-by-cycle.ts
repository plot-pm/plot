import type { TicketRecord } from '../entities/ticket-record.ts';
import { knownPhaseOf, planPhaseOf } from './phase-gate.ts';
import { ADMITTED_BY_CYCLE, issuesOf } from './state-transition.ts';
import { activeSprintOf, ticketRecordOf } from './sprint-ticket-record.ts';
import { unstruckSprintMembers, type SprintFile } from './sprint-membership.ts';
import { branchClaims } from './cross-repo-reference.ts';
import { findMemberLine } from '../transitions/sprint-member.ts';

/** Why {@link admitByCycle} refused, named for a caller to branch on. */
export type AdmitRefusalReason =
  | 'plan-not-approved'
  | 'not-a-finding-ticket'
  | 'unaskable'
  | 'not-same-sprint'
  | 'item-not-in-sprint'
  | 'sprint-ambiguous'
  | 'already-member'
  | 'removed-by-person'
  | 'done-when-missing';

/** The plan behind the finding's PR, as the caller resolved it. */
export interface AdmitItem {
  /** The item plan's slug. */
  readonly slug: string;
  /** The item plan's text. */
  readonly planText: string;
}

/** Every reading {@link admitByCycle} decides from. */
export interface AdmitReadings {
  /** The admitted plan's slug. */
  readonly slug: string;
  /** The admitted plan's text. */
  readonly planText: string;
  /** The PR whose finding the ticket carries. */
  readonly pr: number;
  /** The PR's ticket record: `none` for a missing file, `unreadable` for a file that does not read. */
  readonly ticketRecord: TicketRecord | 'none' | 'unreadable';
  /** The plan behind PR `pr`, or `null` where no reading names one. */
  readonly item: AdmitItem | null;
  /** Every dated sprint file. */
  readonly sprints: readonly SprintFile[];
}

/** What {@link admitByCycle} answered. */
export type AdmitVerdict =
  | { readonly outcome: 'admit'; readonly sprintFile: string; readonly item: string; readonly ticket: string; readonly reason: string }
  | { readonly outcome: 'refused'; readonly reason: AdmitRefusalReason; readonly detail: string };

const DONE_WHEN = /^(#{2,3}[ \t]+Done when\b|\*\*Done when:?\*\*)/m;
const ACTIVE_STATE = /^- \*\*State:\*\* Active\s*$/m;

const bareKey = (key: string): string => key.trim().replace(/^#/, '');

/**
 * The scope-change reason an admission writes.
 *
 * @param pr - the PR whose finding the ticket carries.
 * @param item - the slug of the plan behind that PR.
 * @returns `admitted by the cycle: finding on #<pr> of [<item>]`.
 */
export const admissionReason = (pr: number, item: string): string => `${ADMITTED_BY_CYCLE}: finding on #${pr} of [${item}]`;

/**
 * Whether the fleet may add a plan to the running sprint with no person.
 *
 * Admits where the plan is Approved, its `Issue:` names the ticket that the
 * record of PR `pr` holds, the record routes every covered head
 * `same-sprint`, the plan behind PR `pr` is on a live Must, Should or Could
 * line of exactly one Active sprint and is neither Delivered nor Released,
 * that sprint holds no line for the admitted plan (live, struck or deferred),
 * and the admitted plan carries a `Done when`. The checks run in that order
 * and the first that fails names the refusal.
 *
 * A missing record, a `pending` record and a missing item refuse
 * `not-a-finding-ticket`; an unreadable record refuses `unaskable` and is
 * never read as absent.
 *
 * @param r - the readings.
 * @returns `admit` with the sprint file, the item, the ticket and the
 *   scope-change reason, or `refused` with its reason and detail.
 */
export const admitByCycle = (r: AdmitReadings): AdmitVerdict => {
  const refuse = (reason: AdmitRefusalReason, detail: string): AdmitVerdict => ({ outcome: 'refused', reason, detail });

  const phase = knownPhaseOf(planPhaseOf(r.planText));
  if (phase !== 'approved') {
    return refuse('plan-not-approved', `plan '${r.slug}' is ${phase ?? 'in no phase'}; only an Approved plan joins a running sprint.`);
  }

  if (r.ticketRecord === 'unreadable') {
    return refuse('unaskable', `the ticket record of PR #${r.pr} does not read; an unreadable record is not an absent one.`);
  }
  if (r.ticketRecord === 'none' || r.ticketRecord.ticket !== 'opened') {
    return refuse('not-a-finding-ticket', `PR #${r.pr} has no opened ticket record on this machine.`);
  }
  const record = r.ticketRecord;
  const ticket = bareKey(record.id);
  if (!issuesOf(r.planText).some((issue) => bareKey(issue) === ticket)) {
    return refuse('not-a-finding-ticket', `plan '${r.slug}' names no Issue ${record.id}, the ticket PR #${r.pr} opened.`);
  }
  if (r.item === null) {
    return refuse('not-a-finding-ticket', `no active sprint records ticket ${record.id} as opened from a slice, so no plan is known behind PR #${r.pr}.`);
  }

  const routes = record.routes ?? {};
  if (record.heads.length === 0 || !record.heads.every((head) => routes[head] === 'same-sprint')) {
    return refuse('not-same-sprint', `ticket ${record.id} does not route every covered head of PR #${r.pr} same-sprint.`);
  }

  const found = activeSprintOf(r.item.slug, r.sprints);
  if (found.outcome === 'ambiguous') {
    return refuse('sprint-ambiguous', `plan '${r.item.slug}' is on a live line of ${found.files.length} active sprints: ${found.files.join(', ')}.`);
  }
  if (found.outcome === 'none') {
    return refuse('item-not-in-sprint', `plan '${r.item.slug}' is on no live Must, Should or Could line of an active sprint.`);
  }
  const itemPhase = planPhaseOf(r.item.planText);
  if (itemPhase === 'delivered' || itemPhase === 'released') {
    return refuse('item-not-in-sprint', `plan '${r.item.slug}' is ${itemPhase}; a finished item admits nothing.`);
  }

  const sprintText = r.sprints.find((s) => s.file === found.file)!.content;
  const line = findMemberLine(sprintText, r.slug);
  if (line !== null && !line.struck && line.tier !== 'deferred') {
    return refuse('already-member', `plan '${r.slug}' is already on the ${line.tier} line of ${found.file}.`);
  }
  if (line !== null) {
    return refuse('removed-by-person', `plan '${r.slug}' is on a ${line.struck ? 'struck' : 'deferred'} line of ${found.file}; a person removed it, and only a person adds it back.`);
  }

  if (!DONE_WHEN.test(r.planText)) {
    return refuse('done-when-missing', `plan '${r.slug}' carries no 'Done when'.`);
  }

  return { outcome: 'admit', sprintFile: found.file, item: r.item.slug, ticket: record.id, reason: admissionReason(r.pr, r.item.slug) };
};

/**
 * The slice branch an Active sprint records as having opened a ticket.
 *
 * Reads the `### Opened tickets` lines (`ticketRecordOf`) of every sprint
 * whose `State:` is `Active`, in the order `sprints` names them.
 *
 * @param ticket - the ticket's tracker identifier.
 * @param sprints - every dated sprint file.
 * @returns the branch of the first record, or `null` where no Active sprint records the ticket.
 */
export const ticketSliceOf = (ticket: string, sprints: readonly SprintFile[]): string | null => {
  for (const sprint of sprints) {
    if (sprint.content.match(ACTIVE_STATE) === null) continue;
    const record = ticketRecordOf(sprint.content, ticket);
    if (record.kind === 'opened-by-sprint') return record.slice;
  }
  return null;
};

/**
 * The live members of the Active sprints, the plans a ticket's slice can belong to.
 *
 * @param sprints - every dated sprint file.
 * @returns each unstruck Must, Should or Could slug of an Active sprint, deduplicated.
 */
export const activeSprintMembers = (sprints: readonly SprintFile[]): readonly string[] => [
  ...new Set(sprints.filter((s) => s.content.match(ACTIVE_STATE) !== null).flatMap((s) => unstruckSprintMembers(s.content))),
];

/**
 * The plan whose slices name a branch.
 *
 * @param branch - the slice branch.
 * @param plans - the candidate plans, slug and text.
 * @param prefixes - the `Branch prefixes` entries without the trailing slash; the default list where absent.
 * @returns the first plan naming the branch, or `null`.
 */
export const planNamingBranch = (
  branch: string,
  plans: readonly AdmitItem[],
  prefixes?: readonly string[],
): AdmitItem | null =>
  plans.find((p) => branchClaims(p.planText, ...(prefixes !== undefined && prefixes.length > 0 ? [prefixes] : [])).some((c) => c.branch === branch)) ?? null;
