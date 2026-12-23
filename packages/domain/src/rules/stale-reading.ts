import type { HostReach } from './branch-state.ts';
import { foreignPrKey } from './cross-repo-reference.ts';

/**
 * When each store last read the answers it holds, ISO-8601, this machine's
 * clock.
 */
export interface StoreReadTimes {
  /**
   * When the PR index last folded a host answer: the index's `at`, which only
   * a pass the host answered writes. Absent where no index was read.
   */
  index?: string;
  /** Each foreign PR the foreign store holds, keyed as `foreignPrKey` spells it, to its row's `at`. */
  foreign?: ReadonlyMap<string, string>;
}

/** The rows of a foreign PR store that {@link foreignStoreReadTimes} reads. */
export interface ForeignStoreRows {
  /** Each merged foreign PR: the host's backend word, the repository, the number, and when it was read. */
  readonly rows: readonly { readonly backend: string; readonly repo: string; readonly number: number; readonly at: string }[];
}

/**
 * The read time of each foreign PR the foreign PR store holds for one backend.
 *
 * @param index - the store, or null where none could be read.
 * @param backend - this repository's host backend word.
 * @returns each key, as {@link foreignPrKey} spells it, to its row's `at`;
 *   empty for a missing store or an empty backend word.
 */
export const foreignStoreReadTimes = (index: ForeignStoreRows | null, backend: string): ReadonlyMap<string, string> =>
  new Map(
    (index?.rows ?? [])
      .filter((row) => backend !== '' && row.backend === backend)
      .map((row) => [foreignPrKey(row), row.at] as const),
  );

/** The host reaches under which the host was asked and could not answer. */
const REFUSED: ReadonlySet<HostReach> = new Set(['throttled', 'secondary', 'failed']);

/**
 * The read time a branch row carries as its `readingAge`: the time a stored
 * answer was read, where that answer stands in for a refresh the host refused.
 *
 * @param hostReach - how far the walk's host read reached.
 * @param readAt - the stored answer's read time, ISO-8601, or undefined where
 *   the answer did not come from a store.
 * @returns the read time as ISO-8601 in UTC, or undefined where the host
 *   answered, was not asked, or the read time is missing or does not parse.
 */
export const staleReadingAt = (hostReach: HostReach, readAt: string | undefined): string | undefined => {
  if (!REFUSED.has(hostReach) || readAt === undefined) return undefined;
  const ms = Date.parse(readAt);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
};

/**
 * The words a branch row shows for its `readingAge`.
 *
 * @param readingAge - the read time, ISO-8601.
 * @returns `as of YYYY-MM-DD HH:MM UTC`, or `''` where the time does not parse.
 */
export const readingAgeLabel = (readingAge: string): string => {
  const ms = Date.parse(readingAge);
  if (!Number.isFinite(ms)) return '';
  const iso = new Date(ms).toISOString();
  return `as of ${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
};
