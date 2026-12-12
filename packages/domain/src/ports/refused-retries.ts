import type { PortResult } from '../port-result.ts';

/**
 * Reads and writes `.plot/state/refused-retries.tsv` — one line per branch
 * whose refused-slice hold fleetd released once: the branch, then the ISO
 * time of the release, tab-separated.
 *
 * Lives under the common git dir beside `refused-slices.tsv`, for the reason
 * {@link RefusedSliceRecord} gives. A person's dispatch clears the branch's
 * line with its hold. A missing line means no retry happened.
 */
export interface RefusedRetryMarks {
  /**
   * How many retries the record holds for the branch: 0 or 1.
   *
   * @param branch - the branch to ask about.
   * @returns the count; 0 for a missing file. `failed` on any other read error.
   */
  retries(branch: string): Promise<PortResult<number>>;

  /**
   * Records one retry for the branch, unless the record already holds it.
   *
   * @param branch - the branch whose hold fleetd released.
   * @returns nothing; `failed` where the path could not be resolved or the
   *   write could not land. Never throws.
   */
  mark(branch: string): Promise<PortResult<void>>;

  /**
   * Removes the branch's line and keeps every other line byte for byte.
   *
   * @param branch - the branch whose mark ends.
   * @returns nothing, also where no line or no file exists; `failed` where the
   *   path could not be resolved, or the read or the write failed. Never throws.
   */
  clear(branch: string): Promise<PortResult<void>>;
}
