/**
 * Whether a desk whose loop ended still owes a person anything.
 *
 * A desk whose free wait ran out, whose slice merged, whose tree is clean, whose
 * commits are all pushed and which holds no `PLOT-BLOCKED` question owes
 * nothing: its row leaves *Waiting on you*.
 *
 * @concept desk-lifecycle
 */

import type { EndingReading } from '../entities/ending.js';

/**
 * What was measured of one ended desk.
 *
 * Every field except `ending` and `exit` is `null` where nobody asked. A `null`
 * never counts as the clean answer.
 */
export interface EndedDeskReadings {
  /** The desk's `.plot-worker.ending.json`, read; `absent` where the file is not there. */
  readonly ending: EndingReading;
  /** The desk's `.plot-worker.exit` text, verbatim; `null` where the file is absent. */
  readonly exit: string | null;
  /** Whether the host merged a PR for the desk's slice (`mergedAt`, never ancestry). */
  readonly merged: boolean | null;
  /** Whether the tree holds uncommitted work. */
  readonly dirty: boolean | null;
  /** Whether the desk holds commits no remote has. */
  readonly unlanded: boolean | null;
  /** Whether the desk carries a `PLOT-BLOCKED` question. */
  readonly blockedQuestion: boolean | null;
  /** The `Worker bound` in seconds, or `null` where it is not known. */
  readonly boundSeconds: number | null;
}

/** Where an ended desk belongs, and the words its row prints. */
export interface EndedDeskPlacement {
  /** The board section the desk's row belongs in. */
  readonly section: 'waiting-on-you' | 'quiet';
  /** True when a person must look at the desk; false when it only waits to be reaped. Derived from `section`. */
  readonly owesPerson: boolean;
  /** The row text; `''` when the desk owes a person and has no ending to word. */
  readonly note: string;
}

/** The exit code `agentLoop` ROW 2 names when the free wait reaches `Worker bound`. */
const FREE_WAIT_EXIT = '124';

const hours = (seconds: number): string => `${Math.round((seconds / 3600) * 10) / 10}`;

/**
 * Whether a desk's records show that its free wait ran out.
 *
 * Two records name the free-wait end. `agentLoop` ROW 2 writes
 * `reason: free-wait-expired, actor: agent` and exits 124. An ending written
 * before that reason existed reads `reason: unreadable, actor: supervisor`
 * beside an exit of 124: the loop wrote none, and the supervisor's
 * `killedWorkerEnding` composed it. Every other 124 exit of the loop writes
 * its own ending, so that pair also names the free-wait end.
 *
 * An absent ending answers false: nothing has recorded the end yet.
 *
 * @param ending - the desk's `.plot-worker.ending.json`, read.
 * @param exit - the desk's `.plot-worker.exit` text, verbatim; `null` where absent.
 * @returns true for the loop's `free-wait-expired` ending, and for the
 *   supervisor's `unreadable` record beside an exit of 124.
 */
export const freeWaitEnded = (ending: EndingReading, exit: string | null): boolean => {
  if (ending.read !== 'ended') return false;
  if (ending.ending.reason === 'free-wait-expired') return ending.ending.actor === 'agent';
  return ending.ending.reason === 'unreadable' && ending.ending.actor === 'supervisor' && exit?.trim() === FREE_WAIT_EXIT;
};

/** The row text for a desk whose agent the harness refused tool calls. */
const PERMISSION_DENIED_NOTE = 'agent was refused tool calls it tried — check the worker command\'s permissions';

/**
 * Where an ended desk belongs.
 *
 * The desk owes nothing only when {@link freeWaitEnded} holds and every other
 * reading is a definite clean answer. A missing or unreadable record, any
 * other ending, a merge nobody asked about, and any unlanded work, dirty tree
 * or `PLOT-BLOCKED` question each leave the desk with a person — but a
 * {@link freeWaitEnded} desk among those still NAMES itself (#1917): the work
 * `endingAction` now reads `leave` for belongs to the slice this desk held
 * BEFORE the free wait began, not to this ending, so the row says that rather
 * than printing no note at all. A `permission-denied` ending names itself the
 * same way, so the row never falls back to the board's generic *worker
 * finished* wording.
 *
 * @param readings - what was measured of the desk.
 * @returns whether a person is owed, and the row text.
 */
export const endedDeskPlacement = (readings: EndedDeskReadings): EndedDeskPlacement => {
  const owed: EndedDeskPlacement = { section: 'waiting-on-you', owesPerson: true, note: '' };
  if (readings.ending.read === 'ended' && readings.ending.ending.reason === 'permission-denied') {
    return { ...owed, note: PERMISSION_DENIED_NOTE };
  }
  if (!freeWaitEnded(readings.ending, readings.exit)) return owed;
  if (
    readings.merged !== true ||
    readings.dirty !== false ||
    readings.unlanded !== false ||
    readings.blockedQuestion !== false
  ) {
    return {
      section: 'waiting-on-you',
      owesPerson: true,
      note: "ended a free wait with its last slice still checked out — the work left behind is the prior slice's, not this wait's",
    };
  }
  const after = readings.boundSeconds === null ? 'at the wait bound' : `after ${hours(readings.boundSeconds)} h`;
  return {
    section: 'quiet',
    owesPerson: false,
    note: `ended ${after} with no slice offered — reaped on the next pass`,
  };
};

/**
 * The row text for a desk whose ending record names a stop.
 *
 * A `stopped` ending words as `stopped by <actor>`. The record's `detail` and
 * the worker's exit code are not part of the text. An absent or unreadable
 * record, and an ending with any other reason, answer `null`: they name no
 * stop, and the caller keeps its own note.
 *
 * @param ending - the desk's `.plot-worker.ending.json`, read.
 * @returns the stop wording, or `null` where the record names no stop.
 */
export const endingStopNote = (ending: EndingReading): string | null =>
  ending.read === 'ended' && ending.ending.reason === 'stopped' ? `stopped by ${ending.ending.actor}` : null;
