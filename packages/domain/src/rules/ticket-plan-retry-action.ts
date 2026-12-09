import type { TicketRecord } from '../entities/ticket-record.js';
import { ticketPlanRetry, type TicketPlanRetryReadings, type TicketPlanRetryRefusal } from './ticket-plan-retry.js';

/** What {@link ticketPlanRetry} answers a person over the board's readings: `retry`, or the refusal it would name. */
export type TicketPlanRetryAnswerWord = 'retry' | Exclude<TicketPlanRetryRefusal, 'unattended'>;

/** What the board knows of one `ticket-plan-missing` Delivery row when it draws Retry. */
export interface TicketPlanRetryFacts {
  /** Whether the board runs under `PLOT_UNATTENDED=1`. */
  readonly unattended: boolean;
  /** Whether a retry request of this ticket is in flight. */
  readonly busy: boolean;
  /** The ticket's tracker key; absent where the board read no ticket key for the row's PR. */
  readonly key?: string;
  /** What the controller would answer over the board's readings; absent where the board read none. */
  readonly answer?: TicketPlanRetryAnswerWord;
}

/** Whether the Retry control acts, and why not. */
export interface TicketPlanRetryControl {
  readonly enabled: boolean;
  /** `null` where the control acts; otherwise the refusal it names. */
  readonly reason: string | null;
}

const off = (reason: string): TicketPlanRetryControl => ({ enabled: false, reason });

/**
 * Whether the Retry control of one `ticket-plan-missing` Delivery row acts. It never hides.
 *
 * Follows `ticketPlanRetry`'s refusals: `unattended`, then `sending` while a
 * request is in flight, then `unread` where the board read no ticket key or no
 * answer, then the answer's refusal (`unaskable`, `no-record`,
 * `run-in-flight`, `plan-exists`).
 *
 * @param facts - the board's facts of the row.
 * @returns the control, enabled with `reason: null` or disabled with the first reason that holds.
 */
export const ticketPlanRetryAction = (facts: TicketPlanRetryFacts): TicketPlanRetryControl => {
  if (facts.unattended) return off('unattended');
  if (facts.busy) return off('sending');
  if (facts.key === undefined || facts.answer === undefined) return off('unread');
  return facts.answer === 'retry' ? { enabled: true, reason: null } : off(facts.answer);
};

/**
 * The ticket key of a `ticket-plan-missing` row, from the PR's ticket record.
 *
 * @param ticket - the decoded ticket record, `'none'`, `'unreadable'`, or `null` where the read failed.
 * @returns the key of an `opened` record, or `null` where no key reads.
 */
export const ticketPlanRetryKey = (ticket: TicketRecord | 'none' | 'unreadable' | null): string | null =>
  ticket !== null && ticket !== 'none' && ticket !== 'unreadable' && ticket.ticket === 'opened' ? ticket.id : null;

/**
 * The answer word the controller would give a person over the board's readings.
 *
 * @param readings - the same readings the controller reads; `who` is not read.
 * @returns `retry`, or the refusal's reason.
 */
export const ticketPlanRetryAnswerWord = (readings: TicketPlanRetryReadings): TicketPlanRetryAnswerWord => {
  const answer = ticketPlanRetry({ caller: 'person', ...readings });
  if (answer.ok) return 'retry';
  return answer.reason === 'unattended' ? 'unaskable' : answer.reason;
};
