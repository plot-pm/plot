import {
  hostShell,
  planStoreShell,
  refsGit,
} from '@plot-pm/domain/adapters';
import type { Host, PlanStore, Refs, StateHomeAnswer } from '@plot-pm/domain';

import type { EstateSource, FleetStateQuery } from './controllers/board-state.ts';
import { realEstateSource } from './controllers/board-state.ts';
import type { BuildBoardOptions } from './board.ts';

/**
 * The driven side, as one process holds it.
 *
 * The two ports this slice owns. The other five are constructed where their
 * callers are migrated; a composition root naming ports nothing yet asks would
 * be a promise rather than a wiring.
 */
export interface Estate {
  planStore: PlanStore;
  refs: Refs;
  /**
   * The git host, for the questions only it can answer.
   *
   * Added when `deliverabilityOf` was migrated: that controller asks whether a
   * branch merged, and a controller may not spawn to find out. It is on the
   * estate rather than constructed at the call site so the mock board gets a
   * FIXTURE — `hostShell` runs `plot-host.sh`, and a mock that spawned would
   * not be one.
   */
  host: Host;
  /**
   * The same estate in the shape the synchronous board still reads it.
   *
   * It travels WITH the ports rather than beside them because it answers about
   * the same world: a process holding fixture ports and a real estate source
   * would serve two different estates through one board, which is the exact
   * confusion `mockFleet` refuses when it replaces the payload rather than
   * merging into it.
   */
  source: EstateSource;
}

/** Where the shell adapters find the repository and the helper scripts. */
export interface EstateOptions {
  repoRoot: string;
  scriptsDir: string;
  /** The state home resolved at start. Absent means resolved from `repoRoot`. */
  stateHome?: StateHomeAnswer;
}

/**
 * The estate as it really is: plans through `plot-plan-meta.sh`, refs through
 * git and the fleet scan.
 *
 * @param opts - where the repository and the scripts are.
 * @returns adapters backed by this machine.
 */
export const realEstate = (opts: EstateOptions): Estate => {
  const context = { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir };
  return {
    planStore: planStoreShell(context),
    refs: refsGit(context),
    host: hostShell(context),
    source: realEstateSource,
  };
};

/**
 * The environment variable that turns the mock on. An env var rather than a
 * flag because this server parses no arguments at all — `PLOT_BOARD_ORIGINS`
 * is how it is already configured, and adding the first flag for a development
 * aid would be the wrong place to start.
 */
export const MOCK_ENV = 'PLOT_BOARD_MOCK';

/** On only for an exact `1`. A truthy guess must not reach a real estate. */
export const mockRequested = (env: NodeJS.ProcessEnv = process.env): boolean => env[MOCK_ENV] === '1';

let makeMockEstate: (() => Estate) | null = null;

/**
 * Records how this process builds the mock estate. `mock-fleet.ts` holds the
 * mock's data, and the module that registers the Delivery readings registers it.
 *
 * @param make - builds the mock estate, or null to remove it.
 */
export const registerMockEstate = (make: (() => Estate) | null): void => {
  makeMockEstate = make;
};

/**
 * Chooses the estate this process serves, reading `PLOT_BOARD_MOCK` ONCE.
 *
 * **This is the only place the variable decides anything.** Everything above
 * the ports takes the estate it was given and cannot tell which it holds —
 * which is what lets a mock board serve a real controller with no controller
 * code mentioning a mock.
 *
 * The variable stays one global per process, and that is a known limit: two
 * *servers* still cannot differ. What this buys is an escape from it — a
 * caller that constructs the mock estate or {@link realEstate} directly
 * holds exactly the estate it built, whatever the variable says.
 *
 * @param opts - where the repository and the scripts are.
 * @param env - the environment to read; defaults to this process's.
 * @returns the mock estate when explicitly asked for, the real one otherwise.
 * @throws where the mock is asked for and no module registered it.
 */
export const estateFromEnv = (
  opts: EstateOptions,
  env: NodeJS.ProcessEnv = process.env,
): Estate => {
  if (!mockRequested(env)) return realEstate(opts);
  if (makeMockEstate === null) throw new Error(`${MOCK_ENV}=1 asks for the mock estate, and this process registered none`);
  return makeMockEstate();
};

/**
 * The board question for an estate: the options and the estate's source.
 *
 * `GET /api/board` and `plot-ask.mjs board` both ask through this, so the board
 * reads the estate the process chose.
 *
 * @param opts - where the repository and the scripts are.
 * @param estate - the estate this process serves.
 * @returns the query `boardState` takes.
 */
export const boardQueryFor = (
  opts: BuildBoardOptions,
  estate: Pick<Estate, 'source'>,
): FleetStateQuery => ({ opts, estate: estate.source });
