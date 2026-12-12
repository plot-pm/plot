import { ticketPlanRecordFile } from '@plot-pm/domain/adapters';
import type { Caller } from '@plot-pm/domain/workflows/decision';
import type { TicketPlanRetryPorts } from '@plot-pm/domain/workflows/ticket-plan-retry';
import { ticketPlanLiveness, ticketPlanSearch } from '@plot-pm/fleet/shared/auto-ticket-plan';
import type { BuildBoardOptions } from '../board.ts';

export { ticketPlanRetryAt, type TicketPlanRetryResult } from '@plot-pm/domain/workflows/ticket-plan-retry';

/**
 * The ports `ticketPlanRetryAt` takes, over the real estate.
 *
 * The start records are read and written under the repository's
 * `.plot/state/ticket-plans/`, the pid through the process table, and the plan
 * search is fleetd's own over `origin/<default>`, each `origin/idea/*` ref and
 * the heads of open PRs.
 *
 * @param opts - the board options the entry resolved.
 * @param caller - who is asking.
 * @param who - the person's name the mark carries.
 * @returns the ports.
 */
export const ticketPlanRetryPortsFor = (opts: BuildBoardOptions, caller: Caller, who: string): TicketPlanRetryPorts => ({
  caller,
  who,
  records: ticketPlanRecordFile(opts.repoRoot),
  liveness: ticketPlanLiveness,
  planExists: async (key) => {
    const planned = await ticketPlanSearch(opts);
    return planned === null ? null : planned(key);
  },
  now: Date.now,
});
