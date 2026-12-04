import type { PlanRecord } from '../ports/plan-store.js';
import { REFERENCE } from './cross-repo-reference.js';
import { planIsFinished } from './plan-names-branch.js';

const same = (a: string, b: string | null): boolean => b !== null && a.toLowerCase() === b.toLowerCase();

/**
 * The PR numbers of this repository that the slice lines of live plans record.
 *
 * Reads every `→ #N`, `→ owner/repo#N`, `PR: #N` and `PR: owner/repo#N` on each
 * branch line of a plan that is not finished (Draft, Design, Approved,
 * Delivered). A reference counts where it names this repository: a short `#N`
 * in a plan read from this repository, or `owner/repo#N` where `owner/repo` is
 * `thisRepo` without case. A short `#N` in a plan read from `homeRepo` counts
 * only where `homeRepo` is `thisRepo`. A reference to any other repository
 * belongs to the foreign PR store and is not answered here.
 *
 * @param plans - the parsed plans.
 * @param thisRepo - this repository as `owner/repo`, or null where unread; a
 *   null repository counts short `#N` references only.
 * @param homeRepo - the planning repository the plans were read from, where
 *   that is not this repository.
 * @returns the numbers, each once, highest first.
 */
export const recordedPrNumbers = (
  plans: readonly Pick<PlanRecord, 'phase' | 'slices'>[],
  thisRepo: string | null,
  homeRepo?: string,
): readonly number[] => {
  const found = new Set<number>();
  const shortIsOwn = homeRepo === undefined || same(homeRepo, thisRepo);
  for (const plan of plans) {
    if (planIsFinished(plan.phase)) continue;
    for (const slice of plan.slices) {
      for (const branch of slice.branches) {
        if (branch.line === undefined) continue;
        for (const match of branch.line.matchAll(REFERENCE)) {
          const repo = match[1];
          const own = repo === undefined ? shortIsOwn : same(repo, thisRepo);
          if (own) found.add(Number(match[2]));
        }
      }
    }
  }
  return [...found].sort((a, b) => b - a);
};
