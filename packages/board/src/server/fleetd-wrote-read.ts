import { ticketPlanRecordFile } from '@plot-pm/domain/adapters';
import type { StateHomeAnswer } from '@plot-pm/domain';
import type { TicketPlanRecordStore } from '@plot-pm/domain/ports/ticket-plan-record';
import { fleetdWroteKeys, fleetdWroteOf, fleetdWroteOver, type FleetdWroteAnswer } from '@plot-pm/domain/rules/fleetd-wrote';

/**
 * The ticket-plan start record store under a state home.
 *
 * @param answer - the resolved state home.
 * @returns the file store, or null where the home is unread.
 */
export const ticketPlanRecordsIn = (answer: StateHomeAnswer): TicketPlanRecordStore | null =>
  'home' in answer ? ticketPlanRecordFile(answer.home) : null;

/**
 * Whether fleetd wrote a plan, read from the start record of each ticket its
 * `Issue:` names.
 *
 * @param store - the start record store; null where the state home is unread.
 * @param issues - the plan's `Issue:` values.
 * @returns `no` where no value names a key; `unread` where keys exist and the
 *   store is null; otherwise the answer over every key's record.
 */
export const fleetdWroteFor = async (
  store: TicketPlanRecordStore | null,
  issues: readonly (string | number)[],
): Promise<FleetdWroteAnswer> => {
  const keys = fleetdWroteKeys(issues);
  if (keys.length === 0) return { fleetdWrote: 'no' };
  if (store === null) return { fleetdWrote: 'unread' };
  const answers = [];
  for (const key of keys) answers.push({ key, wrote: fleetdWroteOf(await store.read(key)) });
  return fleetdWroteOver(answers);
};
