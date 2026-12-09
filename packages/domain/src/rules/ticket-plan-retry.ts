import type { TicketPlanRecord } from '../entities/ticket-plan-record.js';
import type { Caller } from '../workflows/decision.js';
import { ticketPlanRun, type TicketPlanLiveness } from './ticket-plan-run.js';

/** Why a ticket-plan retry refused. Each refusal writes nothing. */
export type TicketPlanRetryRefusal = 'unattended' | 'unaskable' | 'no-record' | 'run-in-flight' | 'plan-exists';

/** The readings a person's retry is decided over. */
export interface TicketPlanRetryReadings {
  /** The ticket's tracker key. */
  readonly key: string;
  /** The person's name the mark carries as `by`. */
  readonly who: string;
  /** The start record; `'none'` where no file exists, `null` where the read failed. */
  readonly record: TicketPlanRecord | 'none' | 'unreadable' | null;
  /** The process table's answer for the record's pid and start time. */
  readonly live: TicketPlanLiveness;
  /** Epoch milliseconds. */
  readonly now: number;
  /** Whether a plan names the ticket; `null` where the plan search could not read a ref, a listing, a blob or the PR index. */
  readonly planExists: boolean | null;
}

/** The input of {@link ticketPlanRetry}: an unattended caller carries no readings, so none is made for it. */
export type TicketPlanRetryInput =
  | { readonly caller: Exclude<Caller, 'person'> }
  | ({ readonly caller: 'person' } & TicketPlanRetryReadings);

/** What a retry answers: the record to write, or the refusal naming its reason. */
export type TicketPlanRetryAnswer =
  | { readonly ok: true; readonly key: string; readonly by: string; readonly at: string; readonly record: TicketPlanRecord }
  | { readonly ok: false; readonly reason: TicketPlanRetryRefusal; readonly detail: string };

const no = (reason: TicketPlanRetryRefusal, detail: string): TicketPlanRetryAnswer => ({ ok: false, reason, detail });

/**
 * Decides a person's request to start one ticket's plan run again.
 *
 * Refuses, in this order: `unattended` for any caller other than a person;
 * `unaskable` where the record read failed or the record does not read;
 * `no-record` where no record exists; `unaskable` where `ticketPlanRun` holds
 * the record; `run-in-flight` where `ticketPlanRun` reads the run in flight;
 * `unaskable` where the plan search is unread; `plan-exists` where a plan names
 * the ticket. Otherwise it answers the record with `retry: {by, at}` added and
 * every other field kept, so a settled record stays settled and
 * `ticketPlanRun` reads it `retry-allowed`.
 *
 * @param input - the caller, and for a person the readings.
 * @returns the record to write, or the refusal.
 */
export const ticketPlanRetry = (input: TicketPlanRetryInput): TicketPlanRetryAnswer => {
  if (input.caller !== 'person') {
    return no('unattended', 'an unattended caller does not retry a ticket plan. A retry is a person\'s act, and this caller is no person.');
  }
  const { key, who, record, live, now, planExists } = input;
  if (record === null) return no('unaskable', `the start record of ticket ${key} could not be read. Nothing was written.`);
  if (record === 'unreadable') {
    return no('unaskable', `the start record of ticket ${key} does not read; a second run could write a second plan. Nothing was written.`);
  }
  if (record === 'none') return no('no-record', `ticket ${key} has no start record: no plan run was started for it. Nothing was written.`);
  const run = ticketPlanRun({ record, now, live });
  if (run.run === 'held') return no('unaskable', `the start record of ticket ${key} carries a time that does not parse. Nothing was written.`);
  if (run.run === 'in-flight') return no('run-in-flight', `the plan run of ticket ${key} is still in flight. Nothing was written.`);
  if (planExists === null) return no('unaskable', `the plan search could not read every ref; ticket ${key} may have a plan. Nothing was written.`);
  if (planExists) return no('plan-exists', `a plan already names ticket ${key}. Nothing was written.`);
  const at = new Date(now).toISOString();
  return { ok: true, key, by: who, at, record: { ...record, retry: { by: who, at } } };
};
