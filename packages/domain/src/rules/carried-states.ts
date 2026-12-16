/**
 * Encodes a branch name the way `plot-fleet-scan.sh`'s `cache_key` does:
 * `_` to `__`, then `/` to `_`.
 *
 * @param branch - the branch name.
 * @returns the encoded key, or null where the name is not a non-empty string.
 */
export const encodeListingKey = (branch: unknown): string | null =>
  typeof branch === 'string' && branch !== ''
    ? branch.replace(/_/g, '__').replace(/\//g, '_')
    : null;

/** A rendered listing read back: each branch key's PR state, and whether the listing is whole. */
export interface CarriedPrStates {
  /** The PR state word per branch, keyed by {@link encodeListingKey}. */
  states: ReadonlyMap<string, string>;
  /** Whether the listing carried `.list-complete`. */
  complete: boolean;
  /** Every branch line the listing carried, with its checks and draft words as written. */
  rows: readonly ReportedListingRow[];
}

/** One branch line of a listing the scan reports on stderr. */
export interface ReportedListingRow {
  /** The branch, encoded by {@link encodeListingKey}. */
  key: string;
  /** The PR state word. */
  state: string;
  /** The checks word, or `-` where the row carried none. */
  checks: string;
  /** The draft word, or `-` where the row carried none. */
  draft: string;
}

