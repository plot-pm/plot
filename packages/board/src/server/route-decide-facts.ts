import { fixerAttemptsFile } from '@plot-pm/domain/adapters/fixer-attempts/fixer-attempts-file';
import { ticketRecordFile } from '@plot-pm/domain/adapters/ticket-record/ticket-record-file';
import type { FixerAttemptsStore } from '@plot-pm/domain/ports/fixer-attempts';
import type { TicketRecordStore } from '@plot-pm/domain/ports/ticket-record';
import { routeDecideRowFacts } from '@plot-pm/domain/rules/route-decide-action';
import type { AgentRow } from '../contract/schema.ts';

/** The two record stores {@link withRouteDecide} reads. */
export interface RouteDecideStores {
  readonly tickets: Pick<TicketRecordStore, 'read'>;
  readonly attempts: Pick<FixerAttemptsStore, 'read'>;
}

/**
 * Marks each row held as `route-next-sprint` with the ticket and budget facts its route decision controls read.
 *
 * Reads the PR's ticket record and fixer attempts only for a row whose `nobody.cause` is `route-next-sprint`
 * and whose PR names a head, and sets `routeDecide` from `routeDecideRowFacts`. Every other row is returned
 * unchanged. A failed read leaves its fact absent.
 *
 * @param rows - the rows, after `withNobody`.
 * @param repoRoot - the repository the records live under.
 * @param stores - the record stores; the repository's `.plot/state/` files when omitted.
 * @returns the rows, with `routeDecide` set on each held row.
 */
export const withRouteDecide = async (
  rows: readonly AgentRow[],
  repoRoot: string,
  stores: RouteDecideStores = { tickets: ticketRecordFile(repoRoot), attempts: fixerAttemptsFile(repoRoot) },
): Promise<AgentRow[]> =>
  Promise.all(
    rows.map(async (row) => {
      const head = row.pr?.headSha ?? '';
      if (row.nobody?.cause !== 'route-next-sprint' || row.pr === null || head === '') return row;
      const [ticket, attempts] = await Promise.all([stores.tickets.read(row.pr.number), stores.attempts.read(row.pr.number)]);
      const facts = routeDecideRowFacts(ticket.ok ? ticket.value : null, attempts.ok ? attempts.value : null, head);
      return { ...row, routeDecide: facts };
    }),
  );
