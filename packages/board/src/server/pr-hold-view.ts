import { IN_PROCESS_BACKENDS } from '@plot-pm/domain/adapters';
import { prPersonHold, type PrPersonHold } from '@plot-pm/domain/rules/pr-hold-person';
import { realEstate, type EstateOptions } from './estate.ts';
import { prHoldPersonIn, stateHomeFor } from './state-home.ts';

/** A hold the board payload carries: a person's hold, or a hold file that does not read. */
export type PrHoldHeld = Extract<PrPersonHold, { holds: true }>;

/**
 * The person holds of the open PRs, as the board payload carries them.
 *
 * Reads the OPEN rows of each backend's PR index in `IN_PROCESS_BACKENDS`, then
 * `.plot/state/pr-hold/<pr>.json` for each, on every call: the board keeps no
 * copy. It asks no host. A PR whose file is missing, whose record is a lift, or
 * whose read failed sends nothing, so an absent entry means no hold was read and
 * never that the PR is not held.
 *
 * @param opts - the board's estate options.
 * @returns the holds that hold, by ascending PR number; `[]` where no index exists or a read failed.
 */
export const prHoldsViewFor = async (opts: EstateOptions): Promise<PrHoldHeld[]> => {
  const estate = realEstate(opts);
  const open = new Set<number>();
  for (const connector of IN_PROCESS_BACKENDS) {
    const read = await estate.prIndex.read(connector);
    if (!read.ok || read.value === null) continue;
    for (const row of read.value.rows) if (row.state === 'OPEN') open.add(row.number);
  }
  const store = prHoldPersonIn(stateHomeFor(opts));
  const holds: PrHoldHeld[] = [];
  for (const pr of [...open].sort((a, b) => a - b)) {
    const reading = await store.read(pr);
    if (!reading.ok) continue;
    const hold = prPersonHold(pr, reading.value);
    if (hold.holds) holds.push(hold);
  }
  return holds;
};
