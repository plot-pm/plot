/**
 * The outcome of the board's read of the PR index store: `read` where the
 * store answered rows, `missing` where it answered nothing to read (a missing,
 * empty, unparseable or other-version file), and `unreadable` where the read
 * failed.
 */
export type PrIndexReadOutcome = 'read' | 'missing' | 'unreadable';

/** The note for a failed read on a board that has served no read yet. */
export const PR_INDEX_COLD_FAILURE = 'the fleet has left no PR index to read';

/** The note for a failed read on a board that serves the maps of an earlier read. */
export const PR_INDEX_WARM_FAILURE = 'the PR index is missing or unreadable; showing the last read';

/**
 * The `prError` text for one read of the PR index store.
 *
 * A published `prError` wins over the generic text, cold or warm, because it
 * names the specific cause. A `read` outcome answers the published error and
 * nothing else. A `missing` or `unreadable` outcome with no published error
 * answers {@link PR_INDEX_COLD_FAILURE} where the board has served no read and
 * {@link PR_INDEX_WARM_FAILURE} where it has.
 *
 * @param outcome - the outcome of this read.
 * @param servedBefore - whether the board served a read before (its `prAt` is not null).
 * @param publishedError - the `prError` the PR reader published, or null where it published none or it could not be read.
 * @returns the text for `prError`, or null.
 */
export const prIndexFailure = (
  outcome: PrIndexReadOutcome,
  servedBefore: boolean,
  publishedError: string | null,
): string | null => {
  if (outcome === 'read' || publishedError !== null) return publishedError;
  return servedBefore ? PR_INDEX_WARM_FAILURE : PR_INDEX_COLD_FAILURE;
};
