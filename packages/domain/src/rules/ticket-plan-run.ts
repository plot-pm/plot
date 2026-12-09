import type { TicketPlanRecord } from '../entities/ticket-plan-record.js';

/** How long a start record with no pid reads as a run in flight: 10 minutes. */
export const TICKET_PLAN_START_GRACE_MS = 10 * 60 * 1000;

/** What the process table says about a start record's pid. */
export type TicketPlanLiveness = 'alive' | 'dead' | 'unknown';

/**
 * What one ticket's start record means for the plan pass.
 *
 * - `held` — the record does not read, or its `at` does not parse: the
 *   ticket starts nothing and settles nothing.
 * - `ended` — `settled` names the outcome already recorded; `null` means the
 *   run's process has ended and the pass settles it from the plan search.
 * - `retry-allowed` — a settled record that carries a person's retry mark.
 * - `in-flight` — the run's process lives, cannot be read, or the record has
 *   no pid and is younger than {@link TICKET_PLAN_START_GRACE_MS}.
 * - `lost` — the record has no pid and is at least that old, and is not settled.
 */
export type TicketPlanRunReading =
  | { readonly run: 'held' }
  | { readonly run: 'ended'; readonly settled: 'plan-written' | 'no-plan' | 'failed' | 'lost' | null }
  | { readonly run: 'retry-allowed' }
  | { readonly run: 'in-flight' }
  | { readonly run: 'lost' };

/** The outcome a record already carries, or `null` where it carries none. */
const settledOf = (record: TicketPlanRecord): 'plan-written' | 'no-plan' | 'failed' | 'lost' | null =>
  record.ended ?? record.start ?? null;

/**
 * Reads one ticket's start record.
 *
 * @param input.record - the decoded record, or `'unreadable'`.
 * @param input.now - epoch milliseconds.
 * @param input.live - the process table's answer for the record's pid and
 *   start time; ignored where the record has no pid or is settled.
 * @returns the reading; see {@link TicketPlanRunReading}.
 */
export const ticketPlanRun = (input: {
  readonly record: TicketPlanRecord | 'unreadable';
  readonly now: number;
  readonly live: TicketPlanLiveness;
}): TicketPlanRunReading => {
  const { record, now, live } = input;
  if (record === 'unreadable') return { run: 'held' };
  const settled = settledOf(record);
  if (settled !== null) return record.retry === undefined ? { run: 'ended', settled } : { run: 'retry-allowed' };
  if (record.pid !== undefined) return live === 'dead' ? { run: 'ended', settled: null } : { run: 'in-flight' };
  const at = Date.parse(record.at);
  if (Number.isNaN(at)) return { run: 'held' };
  return now - at < TICKET_PLAN_START_GRACE_MS ? { run: 'in-flight' } : { run: 'lost' };
};
