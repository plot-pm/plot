import type { Caller } from '@plot-pm/domain/workflows/decision';
import type { PrHoldPorts } from '@plot-pm/domain/workflows/pr-hold';
import type { BuildBoardOptions } from '../board.ts';
import { realEstate } from '../estate.ts';
import { prHoldPersonIn, stateHomeFor } from '../state-home.ts';

export { prHoldAt, prHoldLiftAt, type PrHoldResult } from '@plot-pm/domain/workflows/pr-hold';

/**
 * The ports `prHoldAt` and `prHoldLiftAt` take, over the real estate.
 *
 * @param opts - the board options the entry resolved.
 * @param caller - who is asking.
 * @param who - the person's name the record carries.
 * @returns the ports.
 */
export const prHoldPortsFor = (opts: BuildBoardOptions, caller: Caller, who: string): PrHoldPorts => ({
  caller,
  who,
  store: prHoldPersonIn(stateHomeFor(opts)),
  host: realEstate(opts).host,
  now: Date.now,
});
