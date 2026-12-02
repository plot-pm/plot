import type { PrIndexRow } from '../entities/pr-index.js';

/** One slice branch of a plan, and the PR numbers the plan records for it. */
export interface SliceRecordReading {
  /** The slice's branch name. */
  branch: string;
  /** The PR numbers the plan's line for the branch names (`→ #N`); `[]` where it names none. */
  recorded: readonly number[];
}

/** What `unrecordedSlicePrs` reads of one PR index row. */
export type SliceHeadRow = Pick<PrIndexRow, 'number' | 'head' | 'state' | 'draft' | 'url'>;

/** The pull request a slice branch carries, as `unrecordedSlicePrs` answers it. */
export interface UnrecordedSlicePr {
  /** The slice's branch name. */
  branch: string;
  /** The PR's number. */
  number: number;
  /** The PR's web page; `''` where no row names the PR. */
  url: string;
  /** `true` where the plan records the PR, `false` for an open PR the plan does not name. */
  recorded: boolean;
}

/**
 * The pull request each slice branch carries, joined by head branch.
 *
 * A slice whose line records PRs answers each recorded PR with
 * `recorded: true`, and nothing else: a second open PR on the same head is not
 * shown beside it. A slice that records none answers the OPEN row whose `head`
 * equals its branch with `recorded: false`, a draft included; where several
 * OPEN rows share the head, the highest number. A MERGED, CLOSED or missing
 * row answers nothing, so the rule never says that a slice has no PR.
 *
 * @param slices - the plan's slice branches with their recorded PR numbers.
 * @param rows - the PR index's rows, in any state.
 * @returns one entry per recorded PR and per slice with an unrecorded open PR,
 *   in slice order. A slice with an empty branch name answers nothing.
 */
export const unrecordedSlicePrs = (
  slices: readonly SliceRecordReading[],
  rows: readonly SliceHeadRow[],
): UnrecordedSlicePr[] => {
  const urlOf = (number: number): string => rows.find((r) => r.number === number)?.url ?? '';
  return slices.flatMap((slice): UnrecordedSlicePr[] => {
    if (slice.branch === '') return [];
    if (slice.recorded.length > 0) {
      return slice.recorded.map((number) => ({ branch: slice.branch, number, url: urlOf(number), recorded: true }));
    }
    const open = rows
      .filter((r) => r.state === 'OPEN' && r.head === slice.branch)
      .reduce<SliceHeadRow | null>((best, r) => (best === null || r.number > best.number ? r : best), null);
    return open === null ? [] : [{ branch: slice.branch, number: open.number, url: open.url, recorded: false }];
  });
};
