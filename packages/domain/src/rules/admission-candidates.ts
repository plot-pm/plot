import type { TicketRecord } from '../entities/ticket-record.js';
import { planPhaseOf } from './phase-gate.js';
import { planIndexOf, planOfIssue } from './plan-reference.js';
import { issuesOf, slugOf } from './state-transition.js';
import { activeSprintMembers, planNamingBranch, ticketSliceOf, type AdmitItem } from './admit-by-cycle.js';
import { activeSprintOf } from './sprint-ticket-record.js';
import type { SprintFile } from './sprint-membership.js';
import { findMemberLine } from '../transitions/sprint-member.js';

/** One plan file on `origin/<default>`. */
export interface AdmissionPlan {
  /** The file's path, `<plan dir>/<name>.md`. */
  readonly file: string;
  /** The file's text. */
  readonly text: string;
}

/** One ticket record this machine holds; a missing record is not listed. */
export interface AdmissionTicket {
  /** The PR the record belongs to. */
  readonly pr: number;
  /** The decoded record, or `unreadable` for a file that does not read. */
  readonly record: TicketRecord | 'unreadable';
}

/** Every reading {@link admissionCandidates} decides from. */
export interface AdmissionReadings {
  /** The plan files on `origin/<default>`. */
  readonly plans: readonly AdmissionPlan[];
  /** This machine's ticket records. */
  readonly tickets: readonly AdmissionTicket[];
  /** Every dated sprint file on `origin/<default>`. */
  readonly sprints: readonly SprintFile[];
  /** The `Branch prefixes` entries without the trailing slash; the default list where absent or empty. */
  readonly prefixes?: readonly string[];
}

/** A plan `admit` is asked about. */
export interface AdmissionCandidate {
  /** The plan's slug, its file name without the date prefix and `.md`. */
  readonly slug: string;
  /** The plan's file name without `.md`, as a run-log line names a plan. */
  readonly plan: string;
  /** The PR whose ticket record names the plan's ticket. */
  readonly pr: number;
  /** The newest head the ticket covers. */
  readonly head: string;
  /** The Active sprint's slug, as its file name names it. */
  readonly sprint: string;
}

/** Why a matched plan or a ticket record gets no `admit` call this pass. */
export type AdmissionHoldReason = 'record-unreadable' | 'no-sprint' | 'sprint-ambiguous';

/** A plan or a record held, with the text the caller logs once. */
export interface AdmissionHold {
  /** The reason. */
  readonly reason: AdmissionHoldReason;
  /** The PR whose record the hold names. */
  readonly pr: number;
  /** The plan's slug; `''` for an unreadable record, which names no plan. */
  readonly slug: string;
  /** One line for a person. */
  readonly detail: string;
}

/** What {@link admissionCandidates} answered. */
export interface AdmissionAnswer {
  /** The plans to ask `admit` about, in ascending PR order, then slug order. */
  readonly candidates: readonly AdmissionCandidate[];
  /** The plans and records that get no call, in the same order. */
  readonly holds: readonly AdmissionHold[];
}

const DATE_PREFIX = /^\d{4}-\d{2}-\d{2}-/;

const nameOf = (file: string): string => file.slice(file.lastIndexOf('/') + 1).replace(/\.md$/, '');

const planSlugOf = (file: string): string => nameOf(file).replace(DATE_PREFIX, '');

const allSameSprint = (record: Extract<TicketRecord, { ticket: 'opened' }>): boolean => {
  const routes = record.routes ?? {};
  return record.heads.length > 0 && record.heads.every((head) => routes[head] === 'same-sprint');
};

/**
 * The plans fleetd's admission pass asks `admit` about.
 *
 * A plan is a candidate where it is Approved, its `Issue:` names the ticket
 * of an `opened` record this machine holds (matched through `planOfIssue`, so
 * `#12`, `12` and `PROJ-123` match as the ticket-plan pass matches them), the
 * record routes every covered head `same-sprint`, and the Active sprint holds
 * no line for the plan, live, struck or deferred. The Active sprint is the one
 * `activeSprintOf` finds for the plan behind the record's PR, which the
 * sprint's `### Opened tickets` line names through its slice branch, as
 * `admit` reads it. Each plan is a candidate once, for the record with the
 * lowest PR.
 *
 * A record that does not read holds as `record-unreadable` and is never read
 * as no ticket. A matched plan for which no Active sprint holds the plan
 * behind the PR holds as `no-sprint`, and one that two Active sprints hold as
 * `sprint-ambiguous`. A `pending` record, a record with a head that is not
 * routed `same-sprint`, a plan that is not Approved and a plan on any line of
 * the sprint give neither a candidate nor a hold.
 *
 * @param r - the readings.
 * @returns the candidates and the holds.
 */
export const admissionCandidates = (r: AdmissionReadings): AdmissionAnswer => {
  const candidates: AdmissionCandidate[] = [];
  const holds: AdmissionHold[] = [];
  const approved = r.plans
    .filter((p) => planPhaseOf(p.text) === 'approved')
    .map((p) => ({ ...p, slug: planSlugOf(p.file), plan: nameOf(p.file) }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
  const items: AdmitItem[] = activeSprintMembers(r.sprints).flatMap((slug) => {
    const found = r.plans.find((p) => planSlugOf(p.file) === slug);
    return found === undefined ? [] : [{ slug, planText: found.text }];
  });
  const prefixes = r.prefixes !== undefined && r.prefixes.length > 0 ? r.prefixes : undefined;
  const seen = new Set<string>();

  for (const { pr, record } of [...r.tickets].sort((a, b) => a.pr - b.pr)) {
    if (record === 'unreadable') {
      holds.push({ reason: 'record-unreadable', pr, slug: '', detail: `the ticket record of PR #${pr} does not read` });
      continue;
    }
    if (record.ticket !== 'opened' || !allSameSprint(record)) continue;
    const matched = approved.filter(
      (p) => !seen.has(p.slug) && planOfIssue(record.id, planIndexOf({ fleetPlans: { [p.slug]: { file: p.file, issues: issuesOf(p.text) } } })) !== null,
    );
    if (matched.length === 0) continue;
    const branch = ticketSliceOf(record.id, r.sprints);
    const item = branch === null ? null : planNamingBranch(branch, items, prefixes);
    const found = item === null ? ({ outcome: 'none' } as const) : activeSprintOf(item.slug, r.sprints);
    for (const p of matched) {
      seen.add(p.slug);
      if (found.outcome === 'none') {
        holds.push({ reason: 'no-sprint', pr, slug: p.slug, detail: `no Active sprint holds the plan behind PR #${pr} on a live line, so plan '${p.slug}' has no sprint to join` });
        continue;
      }
      if (found.outcome === 'ambiguous') {
        holds.push({ reason: 'sprint-ambiguous', pr, slug: p.slug, detail: `the plan behind PR #${pr} is on a live line of ${found.files.length} Active sprints: ${found.files.join(', ')}` });
        continue;
      }
      const sprintText = r.sprints.find((s) => s.file === found.file)?.content ?? '';
      if (findMemberLine(sprintText, p.slug) !== null) continue;
      candidates.push({ slug: p.slug, plan: p.plan, pr, head: record.heads[record.heads.length - 1] ?? '', sprint: slugOf('sprint', found.file) });
    }
  }
  return { candidates, holds };
};
