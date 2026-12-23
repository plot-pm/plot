import { readdirSync } from 'node:fs';
import { prHoldPersonDir } from '@plot-pm/domain/adapters/pr-hold-person/pr-hold-person-file';
import { prPersonHold, type PrPersonHold } from '@plot-pm/domain/rules/pr-hold-person';
import type { EstateOptions } from './estate.ts';
import { prHoldPersonIn, stateHomeFor } from './state-home.ts';

/** A hold the board payload carries: a person's hold, or a hold file that does not read. */
export type PrHoldHeld = Extract<PrPersonHold, { holds: true }>;

/**
 * The person holds of PRs, as the board payload carries them.
 *
 * Lists `.plot/state/pr-hold/` and reads each `<pr>.json` in it, on every
 * call: the board keeps no copy. It asks no host. A PR whose record is a lift,
 * or whose read failed, sends nothing, so an absent entry means no hold was
 * read and never that the PR is not held.
 *
 * @param opts - the board's estate options.
 * @returns the holds that hold, by ascending PR number; `[]` where the directory does not read.
 */
export const prHoldsViewFor = async (opts: EstateOptions): Promise<PrHoldHeld[]> => {
  const home = stateHomeFor(opts);
  let numbers: number[] = [];
  if ('home' in home) {
    try {
      numbers = readdirSync(prHoldPersonDir(home.home))
        .map((name) => /^(\d+)\.json$/.exec(name)?.[1])
        .filter((n): n is string => n !== undefined)
        .map(Number);
    } catch {
      numbers = [];
    }
  }
  const store = prHoldPersonIn(home);
  const holds: PrHoldHeld[] = [];
  for (const pr of numbers.sort((a, b) => a - b)) {
    const reading = await store.read(pr);
    if (!reading.ok) continue;
    const hold = prPersonHold(pr, reading.value);
    if (hold.holds) holds.push(hold);
  }
  return holds;
};
