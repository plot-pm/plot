/** A merge refusal `pr-not-open`, held for one PR: the head the merge was pinned to and the row's `updatedAt` at that refusal. */
export interface NotOpenHold {
  /** The head commit the merge was pinned to. */
  readonly head: string;
  /** The row's `updatedAt` at the refusal, ISO-8601; empty where the row carried none. */
  readonly at: string;
}

/**
 * Whether a held `pr-not-open` refusal still covers a PR index row.
 *
 * The hold covers the row where it names the row's head commit and the row's
 * `updatedAt` is not later than the hold's `at`. A reopened PR gets a newer
 * `updatedAt` and a new push gets a new head, and either one releases the
 * hold. An unparseable or missing time on either side keeps the hold, because
 * a merge of a PR that is not open cannot succeed and a retry only spends host
 * calls.
 *
 * @param hold - the held refusal, or undefined where none is held.
 * @param row - the row's head commit and last-update time.
 * @returns true where the hold still covers the row; false where no hold is
 *   given or the heads differ.
 */
export const notOpenHolds = (
  hold: NotOpenHold | undefined,
  row: { readonly headSha?: string | undefined; readonly updatedAt?: string | undefined },
): boolean => {
  if (hold === undefined || row.headSha === undefined || hold.head !== row.headSha) return false;
  const held = Date.parse(hold.at);
  const updated = row.updatedAt === undefined ? Number.NaN : Date.parse(row.updatedAt);
  if (Number.isNaN(held) || Number.isNaN(updated)) return true;
  return updated <= held;
};
