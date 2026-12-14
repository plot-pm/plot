/** What a restart pass reads about one entry of the stopped-branches record. */
export interface StoppedEntryReadings {
  /** The desk path the record holds for the branch; `undefined` where it holds none. */
  worktree: string | undefined;
  /** Whether that path exists; `'unread'` where the existence could not be read. */
  deskExists: boolean | 'unread';
  /** The PR the index settles the branch as merged by; `null` where the index does not say. */
  mergedPr: number | null;
}

/** Why a restart pass skips a recorded entry. */
export type StoppedEntrySkip = 'worktree-gone' | 'worktree-gone-merged';

/** What a restart pass does with one recorded entry. */
export type StoppedEntryDecision = { kind: 'restart' } | { kind: 'skip'; reason: StoppedEntrySkip };

/**
 * Decides whether a restart pass restarts a recorded branch or skips it.
 *
 * @param readings - the recorded desk path, whether it exists, and the index's merged reading.
 * @returns `skip` where the record holds a desk path that does not exist, with
 *   `worktree-gone-merged` where the index names a merged PR and `worktree-gone`
 *   otherwise; `restart` where the record holds no path, the path exists, or its
 *   existence is `'unread'`, so the restart controller decides.
 */
export const stoppedEntryDecision = (readings: StoppedEntryReadings): StoppedEntryDecision => {
  if (!readings.worktree || readings.deskExists !== false) return { kind: 'restart' };
  return { kind: 'skip', reason: readings.mergedPr === null ? 'worktree-gone' : 'worktree-gone-merged' };
};
