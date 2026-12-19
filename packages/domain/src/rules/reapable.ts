import { type MergeReading } from './gates.ts';

/**
 * What was measured of ONE worktree that holds a branch.
 *
 * Every field is a reading rather than a judgement. A caller with no checkout
 * to measure passes `workerPid: null`, `dirtyPath: ''` and
 * `blockedMarker: false`.
 */
export interface TreeReadings {
  /** The branch checked out, or `''` when the head is detached. */
  branch: string;
  /** The repository's default branch, as the host or the fallback named it. */
  defaultBranch: string;
  /** Whether this tree is the main checkout. */
  isMain: boolean;
  /** The live worker's pid, or `null` when no process is running in the tree. */
  workerPid: string | null;
  /** The first uncommitted path, or `''` when the tree is clean. */
  dirtyPath: string;
  /** Whether the tree carries a `PLOT-BLOCKED*` marker. */
  blockedMarker: boolean;
  /** What the host said about any PR for this branch. */
  merge: MergeReading;
}

/** Why a branch's remote ref may not be deleted. */
export type RefRefusal =
  | 'given-up'
  | 'merge-unaskable'
  | 'no-merged-pr'
  | 'open-unaskable'
  | 'open-pr'
  | 'checked-out'
  | 'on-default-branch'
  | 'live-worker'
  | 'uncommitted-changes'
  | 'blocked-marker';

/** What was measured of ONE branch before deleting its remote ref. */
export interface RefReadings extends TreeReadings {
  /** Whether the plan recorded the branch as `deferred:` or `moved:`. */
  givenUp: boolean;
  /**
   * Whether the host reports an OPEN PR on the branch, whatever else merged.
   * A branch can carry both an open PR and an older merged one.
   */
  openPr: boolean;
  /** Whether the host could not be asked for an open PR on the branch. */
  openPrUnaskable?: boolean;
  /** Whether any worktree on this machine has the branch checked out. */
  checkedOut: boolean;
}

/** One refusal to delete a ref, and the reading it was taken from. */
export interface RefProblem {
  /** Which measurement refused. */
  refusal: RefRefusal;
  /** The pid, the dirty path, the default branch, or `''` where the refusal names no value. */
  detail: string;
}

/**
 * Every reason this branch's remote ref may not be deleted, most urgent first.
 *
 * A host that could not be asked refuses as `merge-unaskable` or
 * `open-unaskable`, never as `no-merged-pr` or as no open PR. The rule reads
 * no plan and enumerates no branch: the caller keeps its own scope.
 *
 * @param readings What was measured of the branch and of any tree holding it.
 * @returns The refusals that apply; empty means the ref may be deleted.
 */
export const refDeletionProblems = (readings: RefReadings): RefProblem[] => {
  const problems: RefProblem[] = [];
  if (readings.givenUp) {
    problems.push({ refusal: 'given-up', detail: '' });
  }
  if (readings.merge === 'unreachable') {
    problems.push({ refusal: 'merge-unaskable', detail: '' });
  } else if (readings.merge !== 'merged') {
    problems.push({ refusal: 'no-merged-pr', detail: '' });
  }
  if (readings.openPrUnaskable === true) {
    problems.push({ refusal: 'open-unaskable', detail: '' });
  }
  if (readings.openPr) {
    problems.push({ refusal: 'open-pr', detail: '' });
  }
  if (readings.checkedOut) {
    problems.push({ refusal: 'checked-out', detail: '' });
  }
  if (readings.branch === readings.defaultBranch) {
    problems.push({ refusal: 'on-default-branch', detail: readings.defaultBranch });
  }
  if (readings.workerPid !== null && readings.workerPid !== '') {
    problems.push({ refusal: 'live-worker', detail: readings.workerPid });
  }
  if (readings.dirtyPath !== '') {
    problems.push({ refusal: 'uncommitted-changes', detail: readings.dirtyPath });
  }
  if (readings.blockedMarker) {
    problems.push({ refusal: 'blocked-marker', detail: '' });
  }
  return problems;
};

/**
 * The one refusal a caller reporting a single reason per branch shows.
 *
 * @param readings What was measured of the branch.
 * @returns The most urgent refusal, or `null` when the ref may be deleted.
 */
export const firstRefRefusal = (readings: RefReadings): RefProblem | null =>
  refDeletionProblems(readings)[0] ?? null;
