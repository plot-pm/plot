import type { PrIndexRow } from '../entities/pr-index.js';

/** How many PR passes re-ask the mergeability of an open row after a merge into its base. */
export const MERGEABILITY_REASK_PASSES = 3;

/** One owed row's answer from a pass's open-PR listing. */
export interface MergeabilityAnswer {
  /** The row's state as the listing answered it. */
  state: string;
  /** The listing's `mergeable` word: `mergeable`, `conflicting` or `unknown`. */
  mergeable: string;
}

/**
 * The numbers a pass re-asks for mergeability, with the count each holds before the ask.
 *
 * Every open, non-draft row into a moved base holds `MERGEABILITY_REASK_PASSES`,
 * which resets a count a row already held. Every other owed number keeps its count.
 *
 * @param owed - the counts the PR pass holds in memory, by PR number.
 * @param moved - the bases this pass read a merge into.
 * @param rows - the rows as this pass knows them: the store with this pass's answer over it.
 * @returns the counts by number for this pass's ask. It does not fail.
 */
export const mergeabilityAskNumbers = (
  owed: ReadonlyMap<number, number>,
  moved: ReadonlySet<string>,
  rows: readonly PrIndexRow[],
): Map<number, number> => {
  const due = new Map(owed);
  for (const row of rows) {
    if (row.state !== 'OPEN' || row.draft || row.base === undefined) continue;
    if (moved.has(row.base)) due.set(row.number, MERGEABILITY_REASK_PASSES);
  }
  return due;
};

/**
 * The owed counts after one PR pass.
 *
 * The step takes the counts of {@link mergeabilityAskNumbers} and drops each by
 * one. A number leaves the map at 0, where the listing answered it
 * `conflicting`, where the listing answered and did not list it as `OPEN`, or
 * where `rows` holds it as other than `OPEN`. A failed listing still drops
 * every count by one, so the bound is the pass count and not the answer count.
 *
 * @param owed - the counts the PR pass holds in memory, by PR number.
 * @param moved - the bases this pass read a merge into.
 * @param rows - the rows as this pass knows them: the store with this pass's answer over it.
 * @param answers - the listing's answer by number, or null where no listing answered.
 * @returns the counts to hold for the next pass. It does not fail.
 */
export const nextMergeabilityOwed = (
  owed: ReadonlyMap<number, number>,
  moved: ReadonlySet<string>,
  rows: readonly PrIndexRow[],
  answers: ReadonlyMap<number, MergeabilityAnswer> | null,
): Map<number, number> => {
  const states = new Map(rows.map((row) => [row.number, row.state] as const));
  const next = new Map<number, number>();
  for (const [number, count] of mergeabilityAskNumbers(owed, moved, rows)) {
    const state = states.get(number);
    if (state !== undefined && state !== 'OPEN') continue;
    if (answers !== null) {
      const answer = answers.get(number);
      if (answer === undefined || answer.state !== 'OPEN') continue;
      if (answer.mergeable === 'conflicting') continue;
    }
    if (count - 1 > 0) next.set(number, count - 1);
  }
  return next;
};

/**
 * The `mergeable` word to store for an owed row.
 *
 * Only a host answer of `mergeable` or `conflicting` replaces the stored word.
 * An `unknown` answer, or any other word, keeps a stored `mergeable` or
 * `conflicting`, because the host answers `unknown` while it computes
 * mergeability after a base move.
 *
 * @param stored - the word the row holds, or undefined where it holds none.
 * @param answered - the word the listing answered.
 * @returns the word to store. It does not fail.
 */
export const keptMergeable = (stored: string | undefined, answered: string): string => {
  if (answered === 'mergeable' || answered === 'conflicting') return answered;
  if (stored === 'mergeable' || stored === 'conflicting') return stored;
  return answered;
};

/**
 * An owed row with only its `mergeable` word taken from the listing.
 *
 * @param row - the row as this pass knows it.
 * @param answered - the word the listing answered.
 * @returns a copy of `row` whose `mergeable` is {@link keptMergeable}'s word. It does not fail.
 */
export const withOwedMergeable = (row: PrIndexRow, answered: string): PrIndexRow => ({
  ...row,
  mergeable: keptMergeable(row.mergeable, answered),
});
