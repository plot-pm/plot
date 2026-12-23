/** Why the page asks for the board: its own timer, or anything else. */
export type LoadCause = 'poll' | 'demand';

/** Whether a board request is outstanding, and whether a demand waits for it to end. */
export interface BoardLoadGate {
  inFlight: boolean;
  again: boolean;
}

/** The gate with no request outstanding and nothing waiting. */
export const IDLE_LOAD_GATE: BoardLoadGate = { inFlight: false, again: false };

/** The answer to one request for the board, and the gate to carry forward. */
export interface LoadRequestRuling {
  answer: 'start' | 'queued' | 'dropped';
  gate: BoardLoadGate;
}

/** Whether a follow-up request runs, and the gate to carry forward. */
export interface LoadFinishRuling {
  runAgain: boolean;
  gate: BoardLoadGate;
}

/**
 * Rules on one request for the board.
 *
 * An idle gate answers `start` for either cause and marks a request in flight.
 * During a request, a demand answers `queued` and sets `again`, so any number of
 * demands make one follow-up; a poll answers `dropped` and leaves the gate
 * unchanged, because the request in flight reads the same scope.
 *
 * @param gate the gate as of the last ruling
 * @param cause `poll` for the page's timer, `demand` for every other caller
 */
export const requestLoad = (gate: BoardLoadGate, cause: LoadCause): LoadRequestRuling => {
  if (!gate.inFlight) return { answer: 'start', gate: { inFlight: true, again: false } };
  if (cause === 'poll') return { answer: 'dropped', gate };
  return { answer: 'queued', gate: { inFlight: true, again: true } };
};

/**
 * Rules on the end of one board request, whether it succeeded or failed.
 *
 * With `again` set, it answers `runAgain: true` and a gate whose follow-up holds
 * the slot (`inFlight: true, again: false`). Otherwise it answers
 * `runAgain: false` and `IDLE_LOAD_GATE`.
 *
 * @param gate the gate as of the last ruling
 */
export const finishLoad = (gate: BoardLoadGate): LoadFinishRuling =>
  gate.again ? { runAgain: true, gate: { inFlight: true, again: false } } : { runAgain: false, gate: IDLE_LOAD_GATE };
