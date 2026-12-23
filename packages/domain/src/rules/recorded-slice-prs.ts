import type { PlanRecord } from '../ports/plan-store.ts';
import { REFERENCE, unquoted } from './cross-repo-reference.ts';
import { planIsFinished } from './plan-names-branch.ts';
import type { SliceRecordReading } from './unrecorded-slice-prs.ts';

const same = (a: string, b: string | null): boolean => b !== null && a.toLowerCase() === b.toLowerCase();

/** The PR numbers of this repository that one slice line records, in line order. */
const ownLineNumbers = (line: string, thisRepo: string | null, shortIsOwn: boolean): number[] =>
  [...unquoted(line).matchAll(REFERENCE)]
    .filter((match) => (match[1] === undefined ? shortIsOwn : same(match[1], thisRepo)))
    .map((match) => Number(match[2]));

/**
 * The PR numbers of this repository that the slice lines of live plans record.
 *
 * Reads every `→ #N`, `→ owner/repo#N`, `PR: #N` and `PR: owner/repo#N` on each
 * branch line of a plan that is not finished (Draft, Design, Approved,
 * Delivered), outside the line's HTML comments and code spans. A reference counts where it names this repository: a short `#N`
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
        for (const number of ownLineNumbers(branch.line, thisRepo, shortIsOwn)) found.add(number);
      }
    }
  }
  return [...found].sort((a, b) => b - a);
};

/** What `sliceRecordedPrs` reads of a plan: its slices' branches and each branch's claim line. */
export interface SliceLinesPlan {
  readonly slices: readonly { readonly branches: readonly { readonly branch: string; readonly line?: string }[] }[];
}

/**
 * The PR numbers of this repository that each slice branch's own line records.
 *
 * Reads the references on each branch's claim line by the same rule as
 * {@link recordedPrNumbers}: a short `#N` counts where the plan was read from
 * this repository (or `homeRepo` is `thisRepo`), and `owner/repo#N` counts
 * where `owner/repo` is `thisRepo` without case. A reference to any other
 * repository is not answered. The plan's phase is not read.
 *
 * @param plan - the plan's slices, with `line` set where the plan text was read.
 * @param thisRepo - this repository as `owner/repo`, or null where unread; a
 *   null repository counts short `#N` references only.
 * @param homeRepo - the planning repository the plan was read from, where that
 *   is not this repository.
 * @returns one entry per branch in document order, with its numbers in line
 *   order, each once; `recorded` is `[]` for a branch with no line or no own
 *   reference.
 */
export const sliceRecordedPrs = (
  plan: SliceLinesPlan,
  thisRepo: string | null,
  homeRepo?: string,
): SliceRecordReading[] => {
  const shortIsOwn = homeRepo === undefined || same(homeRepo, thisRepo);
  return plan.slices.flatMap((slice) => slice.branches.map(({ branch, line }) => ({
    branch,
    recorded: line === undefined ? [] : [...new Set(ownLineNumbers(line, thisRepo, shortIsOwn))],
  })));
};
