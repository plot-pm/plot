import type { TicketPlanRecord } from '../entities/ticket-plan-record.ts';
import type { TicketPlanRecordStore } from '../ports/ticket-plan-record.ts';
import type { TicketPlanLiveness } from '../rules/ticket-plan-run.ts';
import {
  TICKET_PLAN_RETRY_UNATTENDED,
  ticketPlanRetryFor,
  type TicketPlanRetryPersonAnswer,
  type TicketPlanRetryRefusal,
} from '../rules/ticket-plan-retry.ts';
import type { Caller } from './decision.ts';

/** What a ticket-plan retry answers, as one JSON line. */
export type TicketPlanRetryResult =
  | { readonly ok: true; readonly key: string; readonly by: string; readonly at: string }
  | { readonly ok: false; readonly reason: TicketPlanRetryRefusal; readonly detail: string };

/** The ports a ticket-plan retry needs. */
export interface TicketPlanRetryPorts {
  /** Who asks; an unattended caller is refused before any read. */
  readonly caller: Caller;
  /** The person's name the mark carries as `by`. */
  readonly who: string;
  /** The ticket-plan start records. */
  readonly records: TicketPlanRecordStore;
  /** The process table's answer for a record's pid and start time. */
  readonly liveness: (record: TicketPlanRecord) => TicketPlanLiveness;
  /** Whether a plan names the ticket; `null` where the plan search is unread. */
  readonly planExists: (key: string) => Promise<boolean | null>;
  /** The clock, as epoch milliseconds. */
  readonly now: () => number;
}

const markAt = async (
  ports: TicketPlanRetryPorts,
  answer: Extract<TicketPlanRetryPersonAnswer, { ok: true }>,
): Promise<TicketPlanRetryResult> => {
  const wrote = await ports.records.write(answer.record);
  return wrote.ok
    ? { ok: true, key: answer.key, by: answer.by, at: answer.at }
    : { ok: false, reason: 'unaskable', detail: `the start record of ticket ${answer.key} could not be written. No retry is marked.` };
};

/**
 * Marks one ticket's start record so fleetd's next ticket-plan pass starts its
 * plan run once more, or refuses.
 *
 * An unattended caller refuses before any read. Otherwise it reads the start
 * record, the process table and the plan search, and asks
 * {@link ticketPlanRetryFor}. On a pass it writes the record with `retry: {by, at}`
 * through the record store; a failed write refuses `unaskable`. A refusal
 * writes nothing.
 *
 * @param ports - the retry's ports.
 * @param key - the ticket's tracker key.
 * @returns the mark, or the refusal naming its reason.
 */
export const ticketPlanRetryAt = async (ports: TicketPlanRetryPorts, key: string): Promise<TicketPlanRetryResult> => {
  if (ports.caller !== 'person') return TICKET_PLAN_RETRY_UNATTENDED;
  const read = await ports.records.read(key);
  const record = read.ok ? read.value : null;
  const decoded = record !== null && record !== 'none' && record !== 'unreadable' ? record : null;
  const answer = ticketPlanRetryFor({
    key,
    who: ports.who,
    record,
    live: decoded === null ? 'unknown' : ports.liveness(decoded),
    now: ports.now(),
    planExists: decoded === null ? null : await ports.planExists(key),
  });
  return answer.ok ? markAt(ports, answer) : answer;
};
