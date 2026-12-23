import type { ShapeRoundRecord } from '../entities/shape-round-record.ts';
import type { JurorReading } from './shape-reading.ts';

/** How long a start record with no pid reads as a run in flight: 10 minutes. */
export const TICKET_PLAN_START_GRACE_MS = 10 * 60 * 1000;

/** What the process table says about a start record's pid. */
export type TicketPlanLiveness = 'alive' | 'dead' | 'unknown';

/** What the process table says about a shape-round record's pid. */
export type ShapeRoundLiveness = TicketPlanLiveness;

/** Why the shape-round pass does nothing for a plan this pass. */
export type ShapeRoundSkip =
  /** The record does not read, could not be read, or its `at` does not parse. */
  | 'held'
  /** A round is running: its process lives or cannot be read, or its record has no pid yet and is younger than the start grace. */
  | 'in-flight'
  /** The record for this head already carries `ended` or `start`. */
  | 'settled'
  /** The head's newest shape round holds one juror file. */
  | 'juror-letter'
  /** The head's newest shape round holds two or more juror files. */
  | 'juror-ambiguous'
  /** The head's juror file commits to no letter. */
  | 'juror-unreadable';

/** What the shape-round pass does for one plan head. */
export type ShapeRoundNext =
  | { readonly next: 'start' }
  /** Write a record for this head carrying `start: 'no-command'`, and start nothing. */
  | { readonly next: 'no-command' }
  /** Add these fields to the existing record for this head. */
  | { readonly next: 'settle'; readonly fields: Pick<ShapeRoundRecord, 'ended'> | Pick<ShapeRoundRecord, 'start'> }
  | { readonly next: 'skip'; readonly why: ShapeRoundSkip };

/** Whether a record carries an outcome. */
const settled = (record: ShapeRoundRecord): boolean => record.ended !== undefined || record.start !== undefined;

/**
 * Where an unsettled record stands: its process ended, it never got a pid
 * within the start grace, it is still running, or its time does not parse.
 */
const progressOf = (record: ShapeRoundRecord, live: ShapeRoundLiveness, now: number): 'ended' | 'lost' | 'in-flight' | 'held' => {
  if (record.pid !== undefined) return live === 'dead' ? 'ended' : 'in-flight';
  const at = Date.parse(record.at);
  if (Number.isNaN(at)) return 'held';
  return now - at < TICKET_PLAN_START_GRACE_MS ? 'in-flight' : 'lost';
};

/**
 * Decides what fleetd's shape-round pass does for one fleetd-written Draft
 * plan at its plan PR's head.
 *
 * A record for the same head settles or skips and never starts a second
 * round: a pid that no longer lives settles `ended` with the time, and a
 * record with no pid at least {@link TICKET_PLAN_START_GRACE_MS} old settles
 * `start: 'lost'`. A record for another head that is still running holds the
 * plan, so two rounds never run on one plan. Otherwise the head starts a
 * round only where its newest shape round holds no juror file (`absent`); a
 * missing command answers `no-command` in place of `start`.
 *
 * @param input.record - the plan's record; `'unread'` where the read failed.
 * @param input.head - the plan PR's current head.
 * @param input.juror - the head's juror reading from `shapeReadingAt`.
 * @param input.command - whether a usable `Interrogate command` is configured.
 * @param input.live - the process table's answer for the record's pid and
 *   start time; ignored where the record has no pid or is settled.
 * @param input.now - epoch milliseconds.
 * @returns the action; see {@link ShapeRoundNext}. Never throws.
 */
export const shapeRoundNext = (input: {
  readonly record: ShapeRoundRecord | 'none' | 'unreadable' | 'unread';
  readonly head: string;
  readonly juror: JurorReading['juror'];
  readonly command: boolean;
  readonly live: ShapeRoundLiveness;
  readonly now: number;
}): ShapeRoundNext => {
  const { record, head, juror, command, live, now } = input;
  if (record === 'unreadable' || record === 'unread') return { next: 'skip', why: 'held' };
  if (record !== 'none' && record.head === head) {
    if (settled(record)) return { next: 'skip', why: 'settled' };
    const progress = progressOf(record, live, now);
    if (progress === 'ended') return { next: 'settle', fields: { ended: new Date(now).toISOString() } };
    if (progress === 'lost') return { next: 'settle', fields: { start: 'lost' } };
    return { next: 'skip', why: progress };
  }
  if (record !== 'none' && !settled(record)) {
    const progress = progressOf(record, live, now);
    if (progress === 'in-flight' || progress === 'held') return { next: 'skip', why: progress };
  }
  if (juror !== 'absent') return { next: 'skip', why: `juror-${juror}` };
  return command ? { next: 'start' } : { next: 'no-command' };
};
