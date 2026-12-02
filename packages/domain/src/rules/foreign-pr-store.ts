import type { ForeignPrIndex, ForeignPrIndexRow } from '../entities/foreign-pr-index.js';
import { FOREIGN_PR_INDEX_VERSION } from '../entities/foreign-pr-index.js';
import type { PlanRecord } from '../ports/plan-store.js';
import type { CrossRepoReference } from './cross-repo-reference.js';
import { planIsFinished } from './plan-names-branch.js';
import { sliceForeignReference } from './slice-foreign-repo.js';

/**
 * The key one foreign PR is held under, by the walk's memo and by the store:
 * `owner/repo#N` with the repository in lower case.
 *
 * @param reference - the PR's repository and number.
 * @returns the key.
 */
export const foreignPrKey = (reference: CrossRepoReference): string =>
  `${reference.repo.toLowerCase()}#${reference.number}`;

/**
 * The foreign PRs the store holds as merged for one backend.
 *
 * A missing store, and a store whose rows name only other backends, answer the
 * empty set. A key absent from the set means *ask the host*, never *not merged*.
 *
 * @param index - the store, or null where none could be read.
 * @param backend - this repository's host backend word.
 * @returns the keys, as {@link foreignPrKey} spells them.
 */
export const foreignStoreMerged = (index: ForeignPrIndex | null, backend: string): ReadonlySet<string> =>
  new Set(
    (index?.rows ?? [])
      .filter((row) => backend !== '' && row.backend === backend)
      .map((row) => foreignPrKey(row)),
  );

/**
 * Every foreign PR a live plan names: the arrow `→ owner/repo#N` of each branch
 * line in a plan that is not finished, and of each branch line, in any plan,
 * that a live plan's `waits:` names.
 *
 * @param plans - the parsed plans.
 * @param thisRepo - this repository as `owner/repo`, or null where unread.
 * @param homeRepo - the planning repository the plans were read from, where
 *   that is not this repository; a short `#N` names a PR there.
 * @returns the references, one per key.
 */
export const namedForeignReferences = (
  plans: readonly Pick<PlanRecord, 'phase' | 'slices'>[],
  thisRepo: string | null,
  homeRepo?: string,
): readonly CrossRepoReference[] => {
  const live = plans.filter((plan) => !planIsFinished(plan.phase));
  const awaited = new Set(live.flatMap((plan) => plan.slices.flatMap((s) => s.branches.flatMap((b) => b.waitsOn))));
  const found = new Map<string, CrossRepoReference>();
  for (const plan of plans) {
    const isLive = !planIsFinished(plan.phase);
    for (const slice of plan.slices) {
      for (const branch of slice.branches) {
        if (branch.line === undefined || (!isLive && !awaited.has(branch.branch))) continue;
        const reference = sliceForeignReference(branch.line, thisRepo, homeRepo);
        if (reference !== null) found.set(foreignPrKey(reference), { repo: reference.repo.toLowerCase(), number: reference.number });
      }
    }
  }
  return [...found.values()];
};

/**
 * The branches whose slice line places them in another repository and whose
 * arrow `→ owner/repo#N` names a PR held merged in `merged`.
 *
 * The walk's own test (`foreignStored` in `plan-walk-branches.ts`): the same
 * line, {@link sliceForeignReference} and {@link foreignPrKey}. A branch named
 * here reads `merged` on the walk, so the queue counts it settled for its wave.
 *
 * @param plans - the parsed plans.
 * @param thisRepo - this repository as `owner/repo`, or null where unread.
 * @param merged - the keys the foreign PR store holds as merged ({@link foreignStoreMerged}).
 * @param homeRepo - the repository the plans live in, where that is not this one.
 * @returns the branch names.
 */
export const foreignMergedBranches = (
  plans: readonly Pick<PlanRecord, 'slices'>[],
  thisRepo: string | null,
  merged: ReadonlySet<string>,
  homeRepo?: string,
): ReadonlySet<string> => {
  const found = new Set<string>();
  if (merged.size === 0) return found;
  for (const plan of plans) {
    for (const slice of plan.slices) {
      for (const branch of slice.branches) {
        if (branch.line === undefined) continue;
        const reference = sliceForeignReference(branch.line, thisRepo, homeRepo);
        if (reference !== null && merged.has(foreignPrKey(reference))) found.add(branch.branch);
      }
    }
  }
  return found;
};

/** What one write of the foreign store folds. */
export interface ForeignPrFold {
  /** This repository's host backend word. */
  backend: string;
  /** The foreign PRs a live plan names. */
  named: readonly CrossRepoReference[];
  /** The named PRs whose host answered `MERGED` in this pass. */
  merged: readonly CrossRepoReference[];
  /** The pass's time, ISO-8601. */
  at: string;
}

/**
 * The next foreign PR store.
 *
 * Keeps a held row of this backend while a live plan names it, with its first
 * read time; drops a held row of this backend that no live plan names; adds a
 * row for each named PR this pass read `MERGED`. Rows of another backend are
 * kept as held.
 *
 * @param held - the store as read, or null where there is none.
 * @param fold - this pass's backend, named PRs, merged answers and time.
 * @returns the store to write.
 */
export const foldForeignPrs = (held: ForeignPrIndex | null, fold: ForeignPrFold): ForeignPrIndex => {
  const named = new Set(fold.named.map(foreignPrKey));
  const rows = new Map<string, ForeignPrIndexRow>();
  const others: ForeignPrIndexRow[] = [];
  for (const row of held?.rows ?? []) {
    if (row.backend !== fold.backend) others.push(row);
    else if (named.has(foreignPrKey(row))) rows.set(foreignPrKey(row), row);
  }
  for (const reference of fold.merged) {
    const key = foreignPrKey(reference);
    if (!named.has(key) || rows.has(key)) continue;
    rows.set(key, { backend: fold.backend, repo: reference.repo.toLowerCase(), number: reference.number, at: fold.at });
  }
  const sorted = [...rows.values()].sort((a, b) => foreignPrKey(a).localeCompare(foreignPrKey(b)));
  return { v: FOREIGN_PR_INDEX_VERSION, at: fold.at, rows: [...others, ...sorted] };
};
