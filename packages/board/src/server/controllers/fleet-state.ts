import { buildFleet } from '../fleet.ts';
import type { Fleet } from '../../contract/schema.ts';
import { realEstateSource, type EstateSource, type FleetStateQuery } from './board-state.ts';

export {
  boardState,
  realEstateSource,
  type EstateSource,
  type FleetStateAnswer,
  type FleetStateQuery,
} from './board-state.ts';

/**
 * An estate source that also answers the fleet's row-shaped view.
 *
 * The mock estate supplies one. A source without `fleet` reads the rows from the scan cache.
 */
export interface FleetEstateSource extends EstateSource {
  /**
   * The estate's row-shaped view, one row per branch.
   *
   * Awaited, because the real source reads plan statuses through the `Refs`
   * port. A fixture source returns a value and satisfies this by being awaited
   * on a resolved promise — the substitution is unaffected.
   */
  fleet(opts: FleetStateQuery['opts']): Promise<Fleet>;
}

/** Whether `source` answers the fleet's rows itself. */
const answersFleet = (source: EstateSource): source is FleetEstateSource =>
  typeof (source as Partial<FleetEstateSource>).fleet === 'function';

/**
 * The same estate, in the fleet's row-shaped view: one row per branch, read
 * from the cache the server refreshes on its own timer.
 *
 * Never runs the scan inline — see `buildFleet`. A synchronous scan on a poll
 * would block the single-threaded server for a large fraction of every cycle.
 *
 * @param query where to read the estate from
 * @returns the fleet rows
 */
export const fleetState = ({ opts, estate = realEstateSource }: FleetStateQuery): Promise<Fleet> =>
  answersFleet(estate) ? estate.fleet(opts) : buildFleet(opts);
