/** The live review run on a PR, from `review-in-flight.json` through `reviewRunLive`. */
export interface ReviewRunReading {
  readonly head: string;
  readonly pid: number;
  readonly startedAt: number;
  readonly live: boolean;
}

/** `.plot/state/review-starts.json`: how many starts one head has had, kept across a fleetd restart. */
export interface ReviewStart {
  readonly pr: number;
  readonly head: string;
  /** Starts so far on this head. */
  readonly count: number;
  /** Epoch milliseconds of the newest start. */
  readonly lastAt: number;
}

/** The wait after start `n` before start `n + 1`: 15 min after the first, 60 min after the second. */
export const REVIEW_BACKOFF_MS: readonly number[] = [15 * 60_000, 60 * 60_000];

/**
 * What the start record allows for one head.
 *
 * A record that names another head, or no record, allows a start. Past
 * `budget` starts the head gets no more; before that, the next start waits
 * the {@link REVIEW_BACKOFF_MS} entry for the count so far.
 *
 * @param record - the head's start record, or `null` where there is none.
 * @param head - the head the start is for.
 * @param budget - the most starts one head gets.
 * @param now - epoch milliseconds.
 * @returns `ok`, or the reason the start waits or stops.
 */
export const reviewStartAllowed = (
  record: Pick<ReviewStart, 'head' | 'count' | 'lastAt'> | null,
  head: string,
  budget: number,
  now: number,
): 'ok' | 'budget-spent' | 'backoff' => {
  if (record === null || record.head !== head || record.count <= 0) return 'ok';
  if (record.count >= budget) return 'budget-spent';
  const wait = REVIEW_BACKOFF_MS[Math.min(record.count, REVIEW_BACKOFF_MS.length) - 1]!;
  return now - record.lastAt < wait ? 'backoff' : 'ok';
};

