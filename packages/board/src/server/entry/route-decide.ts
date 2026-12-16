import path from 'node:path';

import { reviewVerdictFilesAt } from '@plot-pm/domain/adapters';
import { fixerAttemptsFile } from '@plot-pm/domain/adapters/fixer-attempts/fixer-attempts-file';
import { ticketRecordFile } from '@plot-pm/domain/adapters/ticket-record/ticket-record-file';
import type { Caller } from '@plot-pm/domain/workflows/decision';
import type { RouteDecidePorts } from '@plot-pm/domain/workflows/route-decide';
import { commonGitDir } from '@plot-pm/fleet/shared/agent-log';
import type { BuildBoardOptions } from '../board.ts';
import { realEstate } from '../estate.ts';
import { routeDecisionIn, stateHomeFor } from '../state-home.ts';

export { routeDecide, type RouteDecideResult } from '@plot-pm/domain/workflows/route-decide';

/**
 * The ports `routeDecide` takes, over the real estate.
 *
 * The review verdicts are read under `<common git dir>/plot/state/reviews/`,
 * the fixer attempts and ticket records under the repository's `.plot/state/`,
 * and the decision files under the shared state home.
 *
 * @param opts - the board options the entry resolved.
 * @param caller - who is asking.
 * @param who - the person's name the record carries.
 * @returns the ports.
 */
export const routeDecidePortsFor = (opts: BuildBoardOptions, caller: Caller, who: string): RouteDecidePorts => {
  const estate = realEstate(opts);
  const common = commonGitDir(opts.repoRoot) ?? path.join(opts.repoRoot, '.git');
  return {
    caller,
    who,
    store: routeDecisionIn(stateHomeFor(opts)),
    host: estate.host,
    prIndex: estate.prIndex,
    verdicts: reviewVerdictFilesAt(path.join(common, 'plot', 'state', 'reviews')),
    attempts: fixerAttemptsFile(opts.repoRoot),
    tickets: ticketRecordFile(opts.repoRoot),
    now: Date.now,
  };
};
