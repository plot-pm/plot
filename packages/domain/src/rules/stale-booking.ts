/**
 * Which leftover worktree of a killed booking may be removed.
 *
 * A booking cuts its branch into a worktree whose basename ends in `.<pid>`,
 * the pid of the process that made it. A booking killed before its `finally`
 * leaves that worktree holding the branch, and every later `worktree add -B`
 * of the same branch refuses.
 *
 * @concept stale-booking
 */

/** One worktree as the caller listed it: its path and the short name of the branch it holds. */
export interface BookingTreeEntry {
  readonly path: string;
  readonly branch: string;
}

/** A worktree that holds the booking branch and names a pid in its basename. */
export interface BookingTreeCandidate {
  readonly path: string;
  readonly pid: number;
}

/** A basename ending in `.<decimal pid>`; the pid is group 1. */
const PID_SUFFIX = /\.([1-9][0-9]*)$/;

const basenameOf = (path: string): string => {
  const clean = path.replace(/\/+$/, '');
  return clean.slice(clean.lastIndexOf('/') + 1);
};

/**
 * The worktrees that hold the booking branch and name a pid in their basename.
 *
 * @param branch - the booking branch's short name, e.g. `plot/brief-book-<slug>`.
 * @param worktrees - the worktree list; `branch` is the short name, `''` when detached.
 * @returns each matching worktree with its pid, in list order; empty where none matches.
 */
export const bookingTreeCandidates = (branch: string, worktrees: readonly BookingTreeEntry[]): readonly BookingTreeCandidate[] =>
  worktrees.flatMap((tree) => {
    if (branch === '' || tree.branch !== branch) return [];
    const match = PID_SUFFIX.exec(basenameOf(tree.path));
    if (match === null) return [];
    const pid = Number(match[1]);
    return Number.isSafeInteger(pid) ? [{ path: tree.path, pid }] : [];
  });

/**
 * The leftover worktree a booking may remove before it cuts its branch.
 *
 * A worktree is stale where it holds `branch`, its basename ends in `.<pid>`
 * with a decimal pid, and `alive(pid)` answers `false`.
 *
 * @param branch - the booking branch's short name.
 * @param worktrees - the worktree list; `branch` is the short name.
 * @param alive - the liveness answer per pid: `true` alive, `false` gone,
 *   `undefined` where the read failed or the pid was not asked.
 * @returns the path to remove, or `null` where no worktree is stale. A live
 *   pid, an unknown answer and a basename with no pid suffix keep the tree.
 */
export const staleBookingTree = (
  branch: string,
  worktrees: readonly BookingTreeEntry[],
  alive: (pid: number) => boolean | undefined,
): string | null => bookingTreeCandidates(branch, worktrees).find((tree) => alive(tree.pid) === false)?.path ?? null;
