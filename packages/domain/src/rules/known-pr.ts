import type { Pr } from '../entities/pr.ts';
import type { PrIndex, PrIndexRow } from '../entities/pr-index.ts';
import { sliceVerdicts } from './eligible.ts';
import type { LandedAnswer } from './landed.ts';
import { sliceReadingsOf } from './slice-readings.ts';
import type { PlanRecord } from '../ports/plan-store.ts';
import type { PlanNamingReading } from './plan-names-branch.ts';

/**
 * How many single-PR lookups by number one pass may make.
 *
 * One lookup costs about 10 s on the slowest connector measured, so five keep
 * a pass inside the supervisor's 60 s interval. The cap applies only while
 * the merged listing has failed.
 */
export const VIEWS_PER_PASS = 5;

/**
 * Which reading answers *did this branch land*.
 *
 * - `index` — the PR index holds a merged row for the branch. A merged PR
 *   cannot revert, so the row is an answer whatever the listing says.
 * - `listing` — the merged listing answered whole, and its rows decide.
 * - `number` — the listing failed, and a PR number is known for the branch.
 *   One lookup by that number answers.
 * - `none` — the listing failed, and nothing names a PR for the branch.
 */
export type LandedSource = 'listing' | 'index' | 'number' | 'none';

/** What the PR index knows about one branch. */
export interface KnownPr {
  /** Whether the index holds a merged, non-draft row for the branch. */
  indexMerged: boolean;
  /** The newest PR number the index holds for the branch, or null. */
  number: number | null;
}

/** A PR lookup by number: the PR, `null` where the host holds none, or no answer. */
export type ViewReading = Pick<Pr, 'state' | 'mergedAt'> | null | 'unanswered';

/**
 * Whether an index row records a merged, non-draft PR.
 *
 * @param row - one row of the PR index.
 * @returns true where the row's state is `MERGED`, in either case, and the PR
 *   is not a draft.
 */
const isMergedRow = (row: PrIndexRow): boolean => row.state.toUpperCase() === 'MERGED' && !row.draft;

/**
 * Every head the PR index holds a merged, non-draft row for.
 *
 * The merged listing answers one page of the host's newest merged PRs, so a
 * branch merged further back is missing from a listing that answered whole.
 * A merged row is a terminal answer and settles the branch. A branch name is
 * settled by its merged PR because a slice claim refuses a name that already
 * has a merged PR (`branch-merged-before`), so a merged name is never claimed
 * again. A name two plans' slices already share holds instead of settling
 * (`branch-name-reused`, {@link reusedSliceBranches}); the reader applies that
 * hold. Any other row, and a missing row, settles nothing.
 *
 * @param rows - the index's rows; empty where there is no index.
 * @returns the heads with a merged row.
 */
export const indexMergedHeads = (rows: readonly PrIndexRow[]): ReadonlySet<string> =>
  new Set(rows.filter(isMergedRow).map((row) => row.head));

/**
 * Every head the PR index holds an `OPEN` row for.
 *
 * Read beside {@link indexMergedHeads}: a head with both a merged row and an
 * open row has a second PR open on the same name, so its merged row does not
 * settle the branch.
 *
 * @param rows - the index's rows; empty where there is no index.
 * @returns the heads with an `OPEN` row.
 */
export const indexOpenHeads = (rows: readonly PrIndexRow[]): ReadonlySet<string> =>
  new Set(rows.filter((row) => row.state.toUpperCase() === 'OPEN').map((row) => row.head));

/**
 * Every head the PR index settles as merged: a merged, non-draft row and no
 * `OPEN` row on the same name.
 *
 * @param rows - the index's rows; empty where there is no index.
 * @returns the heads {@link indexMergedHeads} names, less those
 *   {@link indexOpenHeads} names.
 */
export const indexSettledMergedHeads = (rows: readonly PrIndexRow[]): ReadonlySet<string> => {
  const open = indexOpenHeads(rows);
  return new Set([...indexMergedHeads(rows)].filter((head) => !open.has(head)));
};

/**
 * The head commits of every merged row the PR index settles, by head branch.
 *
 * A head {@link indexSettledMergedHeads} names maps to the `headSha` of each of
 * its merged, non-draft rows; a row with no `headSha` adds no commit, so a
 * settled head whose rows carry none maps to an empty list. A head the index
 * does not settle is absent.
 *
 * @param rows - the index's rows; empty where there is no index.
 * @returns each settled head to its merged rows' head commits.
 */
export const indexSettledMergedTips = (rows: readonly PrIndexRow[]): ReadonlyMap<string, readonly string[]> => {
  const settled = indexSettledMergedHeads(rows);
  const tips = new Map<string, string[]>();
  for (const row of rows) {
    if (!settled.has(row.head) || !isMergedRow(row)) continue;
    const held = tips.get(row.head) ?? [];
    if (row.headSha !== undefined && row.headSha !== '') held.push(row.headSha);
    tips.set(row.head, held);
  }
  return tips;
};

/**
 * The pull request the PR index settles one branch as merged by.
 *
 * Reads only a terminal answer: the branch must be a head
 * {@link indexSettledMergedHeads} names, so a draft row, an `OPEN` row beside
 * a merged one and a missing row each answer null. Null means *the index does
 * not say*, never *not merged*.
 *
 * @param rows - the index's rows; empty where there is no index.
 * @param branch - the head branch to look up.
 * @returns the highest number among the branch's merged, non-draft rows, or
 *   null where the index does not settle the branch.
 */
export const indexMergedPr = (rows: readonly PrIndexRow[], branch: string): number | null => {
  if (branch === '' || !indexSettledMergedHeads(rows).has(branch)) return null;
  return Math.max(...rows.filter((row) => row.head === branch && isMergedRow(row)).map((row) => row.number));
};

/** The PR numbers the PR index records for one branch, by state. */
export interface IndexedPrNumbers {
  /** The highest number among the branch's `OPEN` rows, draft or not, or null. */
  open: number | null;
  /** The highest number among the branch's merged, non-draft rows, or null. */
  merged: number | null;
}

/**
 * The PR numbers the PR index records for one branch, read unsettled.
 *
 * A merged row counts beside an `OPEN` row on the same head, and a `CLOSED`
 * row counts as neither. Null means *the index does not say*, never *no PR*.
 *
 * @param rows - the index's rows; empty where there is no index.
 * @param branch - the head branch to look up.
 * @returns the highest `OPEN` number and the highest merged, non-draft number
 *   whose `head` is the branch; each null where no such row exists.
 */
export const indexPrNumbers = (rows: readonly PrIndexRow[], branch: string): IndexedPrNumbers => {
  const highest = (held: readonly PrIndexRow[]): number | null =>
    held.length === 0 ? null : Math.max(...held.map((row) => row.number));
  const own = branch === '' ? [] : rows.filter((row) => row.head === branch);
  return {
    open: highest(own.filter((row) => row.state.toUpperCase() === 'OPEN')),
    merged: highest(own.filter(isMergedRow)),
  };
};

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

/**
 * The status word of a slice the PR index settles as merged.
 *
 * @param pr - the number {@link indexMergedPr} answers.
 * @returns `merged (PR #N)`.
 */
export const mergedSliceWord = (pr: number): string => `merged (PR #${pr})`;

/** Whether two commit names agree, one a prefix of the other: Bitbucket answers a 12-character hash. */
const sameCommit = (a: string, b: string): boolean => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return /^[0-9a-f]{7,}$/.test(x) && /^[0-9a-f]{7,}$/.test(y) && (x.startsWith(y) || y.startsWith(x));
};

/**
 * Whether the PR index settles one branch as merged.
 *
 * A branch with no remote ref is settled by any settled merged row. A branch
 * whose remote ref exists is settled only where a merged row's `headSha` names
 * the ref's tip, so a recreated branch name inherits no earlier merge; a row
 * with no `headSha` settles no branch that has a ref. A slice claim refuses a
 * name that already has a merged PR (`branch-merged-before`), so a merged name
 * is never claimed again. A name two plans' slices already share holds as
 * `branch-name-reused` ({@link reusedSliceBranches}), and the plan walk reads
 * it `unknown` whatever this answers. A head the index does not settle answers false,
 * which means *ask the host* and never *not merged*.
 *
 * @param tips - the branch's entry from {@link indexSettledMergedTips}, or undefined.
 * @param refTip - the branch's remote ref tip, or null where it has no ref.
 * @returns true where the index answers `MERGED` for the branch.
 */
export const indexSettlesBranch = (tips: readonly string[] | undefined, refTip: string | null): boolean => {
  if (tips === undefined) return false;
  if (refTip === null) return true;
  return tips.some((sha) => sameCommit(sha, refTip));
};

/**
 * How much overlap a merged-set delta asks for, beyond the stored watermark.
 *
 * `updated:>` is exclusive on both hosts, so a PR updated in the same second
 * as the watermark would otherwise be missed until the next full read. One
 * {@link MERGED_DELTA_OVERLAP_MS} covers that same-second case plus one
 * refresh interval of host-side ordering skew, at the cost of re-reading at
 * most a minute's worth of merges — comfortably under a 500-row page.
 */
export const MERGED_DELTA_OVERLAP_MS = 60_000;

/**
 * A watermark minus {@link MERGED_DELTA_OVERLAP_MS}, in the host's own stamp
 * format.
 *
 * Shared by every delta read that narrows against a watermark, so the
 * subtraction and the format-back-to-ISO-with-`Z` shape exist in one place.
 *
 * @param watermark - the watermark to narrow from, ISO-8601.
 * @returns the `since` stamp to send the host, or null where the watermark is
 *   missing, empty, or fails to parse.
 */
export const sinceWatermark = (watermark: string | null): string | null => {
  if (watermark === null || watermark === '') return null;
  const watermarkMs = Date.parse(watermark);
  if (Number.isNaN(watermarkMs)) return null;
  return new Date(watermarkMs - MERGED_DELTA_OVERLAP_MS).toISOString().replace(/\.\d{3}Z$/, 'Z');
};

/** How long a merged set may go without a whole plain listing: one hour. */
export const MERGED_SET_WHOLE_MAX_MS = 3_600_000;

/**
 * What a merged-set read may ask the host for.
 *
 * `full` with `aged: true` is a plain listing asked because the last whole
 * plain listing is at least {@link MERGED_SET_WHOLE_MAX_MS} old, or because
 * none is recorded. `full` without the flag is a plain listing asked because
 * the store cannot be narrowed against. `delta` is one host call since the
 * stamp. `store` asks the host nothing: the store's MERGED rows answer.
 */
export type MergedSetWindow =
  | { kind: 'delta'; since: string }
  | { kind: 'full'; aged?: true }
  | { kind: 'store' };

/**
 * Decides whether a merged-set read may answer from the PR index alone, narrow
 * against it, or must ask the host for everything.
 *
 * A sibling of {@link import('./pr-index.ts').prWindowFor}, not a call to it.
 * Both refuse on a missing store, a missing or empty watermark, and
 * `complete: false`. A store with `complete: false` and `truncated: true` is
 * accepted where it holds at least `minMerged` MERGED rows. This rule then asks two age questions, in this order. A
 * store that can be narrowed against still answers `full` once the caller's
 * last whole plain listing is {@link MERGED_SET_WHOLE_MAX_MS} old or older, or
 * where the caller has none recorded; this check comes first, so a fresh store
 * never skips the hourly listing. Then a store whose `at` lies less than
 * `storeMaxAgeMs` before `now` answers `store`. The rule reads no clock of its
 * own and reads no backend word: the caller passes every time and the bound.
 *
 * @param held - the store as it was read, or null where there was none.
 * @param lastWholeAt - epoch milliseconds of the caller's last whole plain
 *   listing or last aged attempt, whichever is later; null where there is none.
 * @param now - the caller's current time, epoch milliseconds.
 * @param storeMaxAgeMs - how old the store's `at` may be and still answer
 *   `store`, in milliseconds, exclusive. 0, the default, never answers `store`.
 * @param minMerged - how many MERGED rows a store with `truncated: true` must
 *   hold to be narrowed against: the row count of the plain listing the read
 *   replaces. The default accepts no truncated store.
 * @returns `full` where the store cannot be narrowed against; `full` with
 *   `aged: true` where the store can be narrowed against and `lastWholeAt` is
 *   null or at least {@link MERGED_SET_WHOLE_MAX_MS} before `now`; `store`
 *   where the store's `at` parses and lies at most `now` and less than
 *   `storeMaxAgeMs` before it; otherwise `delta` with the store's watermark
 *   minus {@link MERGED_DELTA_OVERLAP_MS}, rendered in the host's stamp format.
 *   An unparseable `at` or one later than `now` never answers `store`.
 */
export const mergedSetWindowFor = (
  held: PrIndex | null,
  lastWholeAt: number | null,
  now: number,
  storeMaxAgeMs = 0,
  minMerged = Number.POSITIVE_INFINITY,
): MergedSetWindow => {
  const full: MergedSetWindow = { kind: 'full' };
  if (held === null) return full;
  if (!held.complete && !(held.truncated === true && held.rows.filter(isMergedRow).length >= minMerged)) return full;
  const since = sinceWatermark(held.watermark);
  if (since === null) return full;
  if (lastWholeAt === null || now - lastWholeAt >= MERGED_SET_WHOLE_MAX_MS) return { kind: 'full', aged: true };
  const age = now - Date.parse(held.at);
  if (age >= 0 && age < storeMaxAgeMs) return { kind: 'store' };
  return { kind: 'delta', since };
};

/**
 * What the PR index knows about a branch.
 *
 * @param rows - the index's rows; empty where there is no index.
 * @param branch - the branch to look up by head.
 * @returns whether a merged row exists, and the newest number for the head.
 */
export const knownPrFor = (rows: readonly PrIndexRow[], branch: string): KnownPr => {
  const own = rows.filter((row) => row.head === branch);
  const indexMerged = own.some(isMergedRow);
  const number = own.reduce<number | null>(
    (newest, row) => (newest === null || row.number > newest ? row.number : newest),
    null,
  );
  return { indexMerged, number };
};

/**
 * Chooses the reading that answers *did this branch land*.
 *
 * @param listAnswered - whether the merged listing answered whole.
 * @param known - what the PR index knows about the branch.
 * @returns the source to read.
 */
export const landedSource = (listAnswered: boolean, known: KnownPr): LandedSource => {
  if (known.indexMerged) return 'index';
  if (listAnswered) return 'listing';
  return known.number === null ? 'none' : 'number';
};

/**
 * Reads a lookup by number as a landing answer.
 *
 * @param view - what the lookup returned.
 * @returns `landed` where the host reports the PR merged, by its state or its
 *   merge time; `not-landed` where it answered otherwise or holds no such PR;
 *   `unknown` where it did not answer.
 */
export const viewLanded = (view: ViewReading): LandedAnswer => {
  if (view === 'unanswered') return 'unknown';
  if (view === null) return 'not-landed';
  return view.state === 'MERGED' || view.mergedAt !== null ? 'landed' : 'not-landed';
};

/**
 * The branches whose landing decides whether a plan's queue moves.
 *
 * These are the unsettled branches of the plan's first slice that is not
 * complete, and only where that slice is `eligible`. A later slice waits on
 * this one, and an unapproved or empty slice moves on no landing.
 *
 * @param plan - the plan, as the plan store parsed it.
 * @param settled - whether a branch is already claimed or known merged.
 * @returns the branches to ask about, in plan order; empty where none decide.
 */
export const blockingBranches = (
  plan: PlanRecord,
  settled: (branch: string) => boolean,
): readonly string[] => {
  const open = plan.slices.map((slice) =>
    slice.branches.filter((line) => !line.deferred && !settled(line.branch)).map((line) => line.branch),
  );
  const verdicts = sliceVerdicts(sliceReadingsOf(plan, open.map((branches) => branches.length)));
  const first = verdicts.findIndex((verdict) => verdict !== 'complete');
  return first !== -1 && verdicts[first] === 'eligible' ? open[first] : [];
};
