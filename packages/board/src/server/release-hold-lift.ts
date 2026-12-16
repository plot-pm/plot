import type { ReleaseHoldPorts } from '@plot-pm/domain/workflows/release-hold';
import { holdWho, releaseHoldLiftAt, releaseHoldPortsFor } from './entry/release-hold.ts';
import { registerReleaseApproveLift, type ReleaseApproveLift } from './passkey.ts';

/**
 * The lift `POST /api/release-approve` runs on a refusal: `releaseHoldLiftAt`
 * on the refused head. A hold on another head stays.
 *
 * Importing this module registers the lift with the passkey route. The board
 * server bundle imports it through `fleet-routes.ts`.
 *
 * @param ports - the person hold's ports; the real ones over the route's `repoRoot` where absent.
 * @returns the lift.
 */
export const releaseHoldLiftFor = (ports?: ReleaseHoldPorts): ReleaseApproveLift => async (opts, sha, caller) => {
  const held = ports === undefined ? await releaseHoldPortsFor(opts, caller, holdWho(undefined)) : { ...ports, caller };
  await releaseHoldLiftAt(held, sha);
};

registerReleaseApproveLift(releaseHoldLiftFor());
