import type { Caller } from '@plot-pm/domain/workflows/decision';
import type { EditHoldPorts } from '@plot-pm/domain/workflows/edit-hold';
import type { BuildBoardOptions } from '../board.ts';
import { editHoldIn, stateHomeFor } from '../state-home.ts';

export { editHoldAt, editHoldLiftAt, type EditHoldResult } from '@plot-pm/domain/workflows/edit-hold';

/**
 * The ports `editHoldAt` and `editHoldLiftAt` take, over the state home the
 * options resolve.
 *
 * @param opts - the board options the entry resolved.
 * @param caller - who is asking.
 * @param who - the person's name the record carries.
 * @returns the ports.
 */
export const editHoldPortsFor = (opts: BuildBoardOptions, caller: Caller, who: string): EditHoldPorts => ({
  caller,
  who,
  store: editHoldIn(stateHomeFor(opts)),
  now: Date.now,
});
