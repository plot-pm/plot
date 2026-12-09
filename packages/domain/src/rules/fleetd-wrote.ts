import { ticketPlanRecordStem } from '../adapters/ticket-plan-record/ticket-plan-record-file.js';
import type { TicketPlanRecord } from '../entities/ticket-plan-record.js';
import type { PortResult } from '../port-result.js';

/**
 * Whether fleetd wrote a plan, read from its ticket's start record: `yes` for
 * a record, `no` for no record, `unread` for a record that does not decode or
 * a read that failed.
 */
export type FleetdWrote = 'yes' | 'no' | 'unread';

/** What `TicketPlanRecordStore.read` answers for one ticket. */
export type TicketPlanRecordRead = PortResult<TicketPlanRecord | 'none' | 'unreadable'>;

/**
 * Whether one ticket's start record says fleetd wrote the plan.
 *
 * @param record - the store's answer for the ticket the plan's `Issue:` names.
 * @returns `yes` for a decoded record; `no` for `none`; `unread` for
 *   `unreadable` and for a read that failed or could not be asked.
 */
export const fleetdWroteOf = (record: TicketPlanRecordRead): FleetdWrote => {
  if (!record.ok) return 'unread';
  if (record.value === 'none') return 'no';
  return record.value === 'unreadable' ? 'unread' : 'yes';
};

/**
 * The start record keys a plan's `Issue:` values name, matched by file stem:
 * `#12` and `12` name one key.
 *
 * @param issues - the plan's `Issue:` values.
 * @returns the distinct keys, in order; an empty value and a value that is
 *   not safe as a file name name no key.
 */
export const fleetdWroteKeys = (issues: readonly (string | number)[]): string[] => {
  const keys: string[] = [];
  for (const issue of issues) {
    const stem = ticketPlanRecordStem(String(issue));
    if (stem !== null && !keys.includes(stem)) keys.push(stem);
  }
  return keys;
};

/** The answer over all of a plan's tickets, and the ticket a `yes` was read for. */
export interface FleetdWroteAnswer {
  readonly fleetdWrote: FleetdWrote;
  /** The key whose record answered `yes`; absent for `no` and `unread`. */
  readonly ticket?: string;
}

/**
 * Whether fleetd wrote a plan that names several tickets.
 *
 * @param answers - one answer per key from {@link fleetdWroteKeys}, in order.
 * @returns `yes` with the first key that answered `yes`; else `unread` where
 *   any key answered `unread`; else `no`, including for no keys.
 */
export const fleetdWroteOver = (answers: readonly { readonly key: string; readonly wrote: FleetdWrote }[]): FleetdWroteAnswer => {
  const yes = answers.find((answer) => answer.wrote === 'yes');
  if (yes !== undefined) return { fleetdWrote: 'yes', ticket: yes.key };
  return { fleetdWrote: answers.some((answer) => answer.wrote === 'unread') ? 'unread' : 'no' };
};
