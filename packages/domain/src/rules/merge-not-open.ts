import { OPEN_SWEEP_MS } from './open-sweep.js';

/** A merge refusal `pr-not-open`, held for one PR. */
export interface NotOpenHold {
  /** The head commit the merge was pinned to. */
  readonly head: string;
  /** The row's `updatedAt` at the refusal, ISO-8601; empty where the row carried none. */
  readonly at: string;
  /** When the refusal was recorded, epoch milliseconds. */
  readonly since: number;
}

/**
 * Whether a held `pr-not-open` refusal still covers a PR index row.
 *
 * The hold covers the row where all three hold: it names the row's head
 * commit, fewer than {@link OPEN_SWEEP_MS} have passed since `since`, and the
 * row's `updatedAt` is not later than the hold's `at`. A new push, a reopened
 * PR's newer `updatedAt`, or the time bound releases it. An unparseable or
 * missing `updatedAt` on either side keeps the hold until the time bound,
 * unlike `personCommentHolds`, where such a time covers nothing: a merge of a
 * PR that is not open cannot succeed, and the bound ends the hold where the
 * host's `pr-not-open` answer was a failed read rather than a closed PR. A
 * `since` that is not a finite number covers nothing.
 *
 * @param hold - the held refusal, or undefined where none is held.
 * @param row - the row's head commit and last-update time.
 * @param now - epoch milliseconds.
 * @returns true where the hold still covers the row.
 */
export const notOpenHolds = (
  hold: NotOpenHold | undefined,
  row: { readonly headSha?: string | undefined; readonly updatedAt?: string | undefined },
  now: number,
): boolean => {
  if (hold === undefined || row.headSha === undefined || hold.head !== row.headSha) return false;
  if (!Number.isFinite(hold.since) || now - hold.since >= OPEN_SWEEP_MS) return false;
  const held = Date.parse(hold.at);
  const updated = row.updatedAt === undefined ? Number.NaN : Date.parse(row.updatedAt);
  if (Number.isNaN(held) || Number.isNaN(updated)) return true;
  return updated <= held;
};
