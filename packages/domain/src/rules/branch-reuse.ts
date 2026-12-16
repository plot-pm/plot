import type { PlanNamingReading } from './plan-names-branch.ts';

/** The hold reason of a slice whose branch name another plan's slice also names. */
export const BRANCH_NAME_REUSED = 'branch-name-reused';

/** The plan phases whose own slice holds where its branch name is reused. */
const HOLDING_PHASES: ReadonlySet<string> = new Set(['draft', 'design', 'approved']);

/** The plan phases whose slices never ran, so they name no branch for another plan. */
const UNRUN_PHASES: ReadonlySet<string> = new Set(['superseded', 'rejected']);

/** A parsed plan, reduced to what {@link reusedSliceBranches} reads. */
export interface ReusePlanReading extends PlanNamingReading {
  /** The plan file, which tells one plan from another and carries its date. */
  readonly file: string;
}

/** One slice branch whose name a slice of an earlier plan also names. */
export interface ReusedSlice {
  /** The plan file of the Draft, Design or Approved plan whose slice holds. */
  readonly plan: string;
  /** The branch name the plans share. */
  readonly branch: string;
  /**
   * The other plan files that name the branch in a slice, oldest date first,
   * then in the order given. The first one is earlier than `plan` or carries
   * no date.
   */
  readonly others: readonly string[];
}

/**
 * The `YYYY-MM-DD` date at the start of a plan file's name.
 *
 * @param file - the plan file path.
 * @returns the date, or null where the file name starts with none.
 */
export const planDateOf = (file: string): string | null =>
  /^(\d{4}-\d{2}-\d{2})-/.exec(file.slice(file.lastIndexOf('/') + 1))?.[1] ?? null;

/**
 * Whether a plan dated `other` can hold the name before a plan dated `own`.
 *
 * @param own - the date of the plan that may hold, or null.
 * @param other - the date of the other plan, or null.
 * @returns `true` where `other` is earlier, and where either date is missing
 *   or both are equal, because then the order cannot be told.
 */
const namedBefore = (own: string | null, other: string | null): boolean =>
  own === null || other === null || other <= own;

/**
 * Every slice branch of a Draft, Design or Approved plan whose name a slice of
 * an earlier plan also names.
 *
 * Reads plan files only and asks no host. A slice line counts deferred or not.
 * The other plan may be in any phase but Superseded or Rejected: a plan that
 * never ran names no branch here. The other plan must be earlier, by the
 * `YYYY-MM-DD` date its file name starts with, so the earliest plan keeps the
 * name and its own merged PR. Where a date is missing, or two plans carry the
 * same date, the order cannot be told and both plans count as earlier.
 *
 * The answer is a candidate and not yet a hold: a caller holds the slice as
 * `branch-name-reused` only where a terminal `MERGED` answer exists for the
 * name, from an index row or the host. A plan that is Delivered, Released,
 * Superseded or Rejected does not hold its own slice, so a finished plan's
 * delivery is never blocked by the name it already used.
 *
 * @param plans - every plan the caller reads, finished ones included.
 * @returns one entry per held plan and branch, in plan order and then slice
 *   order; empty where no plan names a branch an earlier plan names.
 */
export const reusedSliceBranches = (plans: readonly ReusePlanReading[]): readonly ReusedSlice[] => {
  const namers = new Map<string, string[]>();
  for (const plan of plans) {
    if (UNRUN_PHASES.has(plan.phase.toLowerCase())) continue;
    for (const slice of plan.slices) {
      for (const line of slice.branches) {
        if (line.branch === '') continue;
        const held = namers.get(line.branch) ?? [];
        if (!held.includes(plan.file)) held.push(plan.file);
        namers.set(line.branch, held);
      }
    }
  }
  const reused: ReusedSlice[] = [];
  const seen = new Set<string>();
  for (const plan of plans) {
    if (!HOLDING_PHASES.has(plan.phase.toLowerCase())) continue;
    const own = planDateOf(plan.file);
    for (const slice of plan.slices) {
      for (const line of slice.branches) {
        const key = `${plan.file}\t${line.branch}`;
        if (seen.has(key)) continue;
        const others = (namers.get(line.branch) ?? []).filter((file) => file !== plan.file);
        if (!others.some((file) => namedBefore(own, planDateOf(file)))) continue;
        seen.add(key);
        const dated = (file: string): string => planDateOf(file) ?? '';
        reused.push({ plan: plan.file, branch: line.branch, others: [...others].sort((a, b) => dated(a).localeCompare(dated(b))) });
      }
    }
  }
  return reused;
};

/**
 * The branch names {@link reusedSliceBranches} answers, for a reader that asks
 * by name alone.
 *
 * @param plans - every plan the caller reads, finished ones included.
 * @returns each branch some Draft, Design or Approved plan's slice holds as
 *   reused.
 */
export const reusedBranchNames = (plans: readonly ReusePlanReading[]): ReadonlySet<string> =>
  new Set(reusedSliceBranches(plans).map((slice) => slice.branch));

