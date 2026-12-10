import { z } from 'zod';

/**
 * The version word a ticket-plan start record carries.
 *
 * A literal, so a future format's file fails the parse and reads as
 * UNREADABLE, never as no record: reading an unknown record as absent starts
 * a second plan for the same ticket.
 */
export const TICKET_PLAN_RECORD_VERSION = 1;

/**
 * One ticket's plan run, keyed by the ticket's tracker key.
 *
 * fleetd writes `{v, ticket, pr, head, at}` BEFORE it starts the `Idea
 * command`, then adds `pid` and `pidStartedAt` once the run has a process. A
 * settled run carries `ended` (the run ended) or `start` (the run never
 * started, or its record never got a pid). `retry` is a person's request to
 * start the ticket's plan run again. `interrogatedAt`, `interrogatePid` and
 * `interrogatePidStartedAt` record fleetd's decision panel on the written plan.
 */
export const TicketPlanRecordSchema = z
  .object({
    v: z.literal(TICKET_PLAN_RECORD_VERSION),
    /** The tracker's key in its own spelling: `12` on the git host, `PROJ-123` on Jira. */
    ticket: z.string().min(1),
    /** The PR whose finding the ticket carries. */
    pr: z.number().int().positive(),
    /** The covered head whose finding the run was given. */
    head: z.string().min(1),
    /** ISO-8601, this machine's clock, written before the start. */
    at: z.string().min(1),
    pid: z.number().int().positive().optional(),
    /** Epoch milliseconds the process started, as the process table reports it. */
    pidStartedAt: z.number().optional(),
    // plot-state: reading — the start that did not happen or never got a pid,
    // recorded once by fleetd's ticket-plan pass; ticketPlanRun re-reads it.
    start: z.enum(['failed', 'lost']).optional(),
    // plot-state: reading — what the plan search found when the run ended,
    // recorded once by fleetd's ticket-plan pass; ticketPlanRun re-reads it.
    ended: z.enum(['plan-written', 'no-plan']).optional(),
    retry: z.object({ by: z.string().min(1), at: z.string().min(1) }).strict().optional(),
    /** ISO-8601, written before fleetd starts the plan's decision panel; while set, no second panel starts. */
    interrogatedAt: z.string().min(1).optional(),
    /** The decision panel's process, added once the panel run has one. */
    interrogatePid: z.number().int().positive().optional(),
    /** Epoch milliseconds the decision panel's process started, as the process table reports it. */
    interrogatePidStartedAt: z.number().optional(),
  })
  .strict();
export type TicketPlanRecord = z.infer<typeof TicketPlanRecordSchema>;

/**
 * Parses a start record file's text.
 *
 * @param text - the file's contents; `''` for a file that does not exist.
 * @returns `'none'` for empty text, `'unreadable'` for text that is not a
 *   record this version recognises, or the decoded record.
 */
export const decodeTicketPlanRecord = (text: string): TicketPlanRecord | 'none' | 'unreadable' => {
  if (text.trim() === '') return 'none';
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return 'unreadable';
  }
  const result = TicketPlanRecordSchema.safeParse(parsed);
  return result.success ? result.data : 'unreadable';
};

/**
 * Renders a start record as the text written to disk.
 *
 * @param record - the record to render.
 * @returns the file's contents, newline-terminated.
 */
export const encodeTicketPlanRecord = (record: TicketPlanRecord): string => `${JSON.stringify(record, null, 2)}\n`;
