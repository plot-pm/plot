/** `EventSource.CLOSED`: the browser does not reconnect a source in this state. */
export const EVENT_SOURCE_CLOSED = 2;

/** The delay before the first reopen of a closed stream, in ms. */
export const STREAM_REOPEN_FIRST_MS = 2_000;

/** The longest delay between two reopens of a closed stream, in ms. */
export const STREAM_REOPEN_CAP_MS = 30_000;

/**
 * The delay before a closed event stream reopens.
 *
 * Answers null for every `readyState` but `CLOSED` (2): a source at
 * `CONNECTING` (0) or `OPEN` (1) reconnects by itself, and a second source
 * would race it. For `CLOSED` it answers {@link STREAM_REOPEN_FIRST_MS},
 * doubled for each earlier attempt and capped at {@link STREAM_REOPEN_CAP_MS}.
 * The caller counts attempts since the last message, so a message restarts
 * the sequence. There is no attempt limit.
 *
 * @param readyState - the source's `readyState` when it reported the error.
 * @param attempts - the reopens since the last message, 0 for the first.
 * @returns the delay in ms, or null where the source must be left alone.
 */
export const streamReopenDelay = (readyState: number, attempts: number): number | null => {
  if (readyState !== EVENT_SOURCE_CLOSED) return null;
  const doublings = Math.min(Math.max(0, Math.floor(attempts)), 5);
  return Math.min(STREAM_REOPEN_CAP_MS, STREAM_REOPEN_FIRST_MS * 2 ** doublings);
};
