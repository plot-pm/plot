import { ticketPlanRecordFile } from '@plot-pm/domain/adapters';
import { ticketRecordFile } from '@plot-pm/domain/adapters/ticket-record/ticket-record-file';
import type { TicketPlanRecord } from '@plot-pm/domain/entities/ticket-plan-record';
import type { TicketPlanRecordStore } from '@plot-pm/domain/ports/ticket-plan-record';
import type { TicketRecordStore } from '@plot-pm/domain/ports/ticket-record';
import { ticketPlanRetryAnswerWord, ticketPlanRetryKey } from '@plot-pm/domain/rules/ticket-plan-retry-action';
import type { TicketPlanLiveness } from '@plot-pm/domain/rules/ticket-plan-run';
import { ticketPlanLiveness, ticketPlanSearch } from '@plot-pm/fleet/shared/auto-ticket-plan';
import type { BuildBoardOptions } from './board.ts';
import type { AgentRow } from '../contract/schema.ts';

/** The readers {@link withTicketPlanRetry} asks. */
export interface TicketPlanRetryReaders {
  readonly tickets: Pick<TicketRecordStore, 'read'>;
  readonly records: Pick<TicketPlanRecordStore, 'read'>;
  readonly liveness: (record: TicketPlanRecord) => TicketPlanLiveness;
  /** The plan search's answer for a key; `null` where the search is unread. Asked at most once per call. */
  readonly planned: () => Promise<((key: string) => boolean) | null>;
  readonly now: () => number;
}

/** How long one plan search answers the board's rows, in milliseconds. */
export const TICKET_PLAN_SEARCH_REUSE_MS = 60_000;

const searches = new Map<string, { at: number; planned: ((key: string) => boolean) | null }>();

/** The plan search of a repository, reused for {@link TICKET_PLAN_SEARCH_REUSE_MS}; an unread search is not reused. */
const plannedFor = (opts: BuildBoardOptions) => async (): Promise<((key: string) => boolean) | null> => {
  const held = searches.get(opts.repoRoot);
  if (held !== undefined && held.planned !== null && Date.now() - held.at < TICKET_PLAN_SEARCH_REUSE_MS) return held.planned;
  const planned = await ticketPlanSearch(opts);
  searches.set(opts.repoRoot, { at: Date.now(), planned });
  return planned;
};

/** The readers over the repository's `.plot/state/` files, the process table and fleetd's plan search. */
export const ticketPlanRetryReadersFor = (opts: BuildBoardOptions): TicketPlanRetryReaders => ({
  tickets: ticketRecordFile(opts.repoRoot),
  records: ticketPlanRecordFile(opts.repoRoot),
  liveness: ticketPlanLiveness,
  planned: plannedFor(opts),
  now: Date.now,
});

/**
 * Marks each row held as `ticket-plan-missing` with the facts its Retry control reads.
 *
 * For a row whose `nobody.cause` is `ticket-plan-missing` and which has a PR, reads the PR's ticket record for the
 * key, then the key's start record, the process table and the plan search, and sets `ticketPlanRetry` to the key and
 * the answer `ticketPlanRetryAnswerWord` gives. The plan search runs once per call, and only where such a row exists.
 * A key that does not read leaves both facts absent. Every other row is returned unchanged.
 *
 * @param rows - the rows, after `withNobody`.
 * @param readers - the readers.
 * @returns the rows, with `ticketPlanRetry` set on each held row.
 */
export const withTicketPlanRetry = async (rows: readonly AgentRow[], readers: TicketPlanRetryReaders): Promise<AgentRow[]> => {
  if (!rows.some((row) => row.nobody?.cause === 'ticket-plan-missing' && row.pr !== null)) return [...rows];
  let search: Promise<((key: string) => boolean) | null> | null = null;
  const planned = (): Promise<((key: string) => boolean) | null> => (search ??= readers.planned());
  return Promise.all(
    rows.map(async (row) => {
      if (row.nobody?.cause !== 'ticket-plan-missing' || row.pr === null) return row;
      const ticket = await readers.tickets.read(row.pr.number);
      const key = ticketPlanRetryKey(ticket.ok ? ticket.value : null);
      if (key === null) return { ...row, ticketPlanRetry: {} };
      const read = await readers.records.read(key);
      const record = read.ok ? read.value : null;
      const decoded = record !== null && record !== 'none' && record !== 'unreadable' ? record : null;
      const found = decoded === null ? null : await planned();
      const answer = ticketPlanRetryAnswerWord({
        key,
        who: '',
        record,
        live: decoded === null ? 'unknown' : readers.liveness(decoded),
        now: readers.now(),
        planExists: found === null ? null : found(key),
      });
      return { ...row, ticketPlanRetry: { key, answer } };
    }),
  );
};
