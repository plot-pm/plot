import { IN_PROCESS_BACKENDS } from '@plot-pm/domain/adapters';
import type { FleetReading } from '@plot-pm/domain';
import { editHoldOnBranch, type EditHold } from '@plot-pm/domain/rules/edit-hold';
import { editHoldReader, type EditHoldReader } from '@plot-pm/fleet/shared/edit-hold-read';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import { realEstate, type EstateOptions } from './estate.ts';
import { stateHomeFor } from './state-home.ts';

/** A hold the board payload carries: a person's hold, an amendment record, or a hold file that does not read. */
export type EditHoldHeld = Extract<EditHold, { holds: true }>;

/** The readings {@link editHoldsOf} takes; a test replaces each. */
export interface EditHoldViewReadings {
  /** The fleet reading whose desks are read; `null` where there is none. */
  readonly pulse: FleetReading | null;
  /** The OPEN-row source for the amendment record's head check; empty where no index exists. */
  readonly rows: readonly Pick<PrIndexRow, 'number' | 'head' | 'state' | 'headSha'>[];
  /** The edit-hold reader; `null` where the state home is unread. */
  readonly read: EditHoldReader | null;
}

/** The branches the pulse holds a desk for on this machine, once each, in name order. */
const deskBranches = (pulse: FleetReading): string[] => {
  const names = new Set<string>();
  for (const plan of pulse.plans) for (const slice of plan.slices) for (const b of slice.branches) if (b.local_worktree !== '') names.add(b.branch);
  return [...names].sort();
};

/**
 * The edit holds of the branches the pulse holds a desk for, as the board payload carries them.
 *
 * @param readings - the pulse, the PR index rows and the reader.
 * @returns the holds that hold, by branch name; `undefined` where the state
 *   home or the pulse is unread, so an absent field never reads as "no holds".
 */
export const editHoldsOf = async (readings: EditHoldViewReadings): Promise<EditHoldHeld[] | undefined> => {
  if (readings.read === null || readings.pulse === null) return undefined;
  const holds: EditHoldHeld[] = [];
  for (const branch of deskBranches(readings.pulse)) {
    const hold = editHoldOnBranch(await readings.read(branch), branch, readings.rows);
    if (hold.holds) holds.push(hold);
  }
  return holds;
};

/**
 * The edit holds of this machine's desks, read on every call: the board keeps
 * no copy and writes nothing. It asks no host; the amendment record's head is
 * checked against the PR index's OPEN row.
 *
 * @param opts - the board's estate options.
 * @param pulse - the cached fleet reading.
 * @returns as {@link editHoldsOf}.
 */
export const editHoldsViewFor = async (opts: EstateOptions, pulse: FleetReading | null): Promise<EditHoldHeld[] | undefined> => {
  const answer = stateHomeFor(opts);
  const estate = realEstate(opts);
  const rows: Pick<PrIndexRow, 'number' | 'head' | 'state' | 'headSha'>[] = [];
  for (const connector of IN_PROCESS_BACKENDS) {
    const read = await estate.prIndex.read(connector);
    if (read.ok && read.value !== null) rows.push(...read.value.rows);
  }
  return editHoldsOf({ pulse, rows, read: 'home' in answer ? editHoldReader(answer.home) : null });
};
