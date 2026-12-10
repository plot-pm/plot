/** How long a branch's `not-merged` or unanswered merge reading is reused before the host is asked again: 10 minutes. */
export const MERGE_REASK_MS = 10 * 60 * 1000;

/** One merge reading held for a branch, and when it was read, in epoch milliseconds. */
export interface MergeHeld {
  readonly reading: 'merged' | 'not-merged' | 'unanswerable';
  readonly at: number;
}

/**
 * Whether a branch's earlier merge reading is reused instead of asking the host.
 *
 * A `merged` reading is terminal and is reused at any age. A `not-merged` or
 * `unanswerable` reading is reused while it is younger than `reaskMs`, and
 * not where its time lies ahead of `now`.
 *
 * @param held - the reading held for the branch, or `undefined` where none is held.
 * @param now - the wall clock, epoch milliseconds.
 * @param reaskMs - the re-ask bound; defaults to {@link MERGE_REASK_MS}.
 * @returns true where `held` is reused; false where nothing is held, where a
 *   non-merged reading's `at` lies ahead of `now`, and where a non-merged
 *   reading reached the bound.
 */
export const mergeReadingReusable = (held: MergeHeld | undefined, now: number, reaskMs = MERGE_REASK_MS): boolean => {
  if (held === undefined) return false;
  if (held.reading === 'merged') return true;
  return held.at <= now && now - held.at < reaskMs;
};
