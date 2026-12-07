/**
 * Which leftover worktree a booking may remove before it cuts its branch.
 *
 * A booking runs in a worktree named `<desk root>/<prefix>.<pid>` on a branch
 * such as `plot/brief-book-<slug>`. A booking killed before its cleanup leaves
 * that worktree behind, and git then refuses every later cut of the same
 * branch. These functions name the leftover and decide whether it is stale.
 *
 * @concept stale-booking
 */

/** One worktree, reduced to what {@link staleBookingTree} reads. */
export interface BookingTreeReading {
  /** The worktree's absolute path, as git lists it. */
  readonly path: string;
  /** The short branch name checked out, or `''` when detached. */
  readonly branch: string;
  /** Whether this is the main checkout. */
  readonly isMain: boolean;
}

/** A worktree that holds the booking branch at the booking's own path prefix. */
export interface BookingLeftover {
  /** The leftover worktree's absolute path. */
  readonly path: string;
  /** The pid its path names. */
  readonly pid: number;
}

/** The readings {@link staleBookingTree} decides from. */
export interface StaleBookingReadings {
  /** The caller's own booking worktree path, `<prefix>.<pid>`. */
  readonly ownPath: string;
  /** The booking branch, as a short name. */
  readonly bookbr: string;
  /** Every worktree on this machine. */
  readonly trees: readonly BookingTreeReading[];
  /**
   * The liveness answer for one pid: `true` alive, `false` gone, and `null`
   * where the answer failed.
   */
  readonly alive: (pid: number) => boolean | null;
}

/** A decimal pid of 1 or more with no leading zero. */
const PID = /^[1-9][0-9]*$/;

/**
 * The caller's own booking path less its final `.<decimal>` segment.
 *
 * @param ownPath - the caller's own booking worktree path.
 * @returns the prefix, or `null` where the path ends in no `.<decimal>` segment.
 */
export const bookingPrefix = (ownPath: string): string | null => {
  const match = /^(.*)\.[0-9]+$/.exec(ownPath);
  return match === null || match[1] === undefined || match[1] === '' ? null : match[1];
};

/**
 * The worktrees that hold `bookbr` at the caller's own path prefix with a pid.
 *
 * A worktree qualifies where it is not the main checkout, its branch equals
 * `bookbr`, and its path is the prefix, `.`, and a decimal pid of 1 or more
 * with no leading zero. A path in another directory, with another prefix, with
 * no pid suffix or with pid `0` does not qualify.
 *
 * @param ownPath - the caller's own booking worktree path.
 * @param bookbr - the booking branch, as a short name.
 * @param trees - every worktree on this machine.
 * @returns the qualifying worktrees with the pid each path names.
 */
export const bookingLeftovers = (
  ownPath: string,
  bookbr: string,
  trees: readonly BookingTreeReading[],
): readonly BookingLeftover[] => {
  const prefix = bookingPrefix(ownPath);
  if (prefix === null) return [];
  return trees.flatMap((tree) => {
    if (tree.isMain || tree.branch !== bookbr || !tree.path.startsWith(`${prefix}.`)) return [];
    const suffix = tree.path.slice(prefix.length + 1);
    return PID.test(suffix) ? [{ path: tree.path, pid: Number(suffix) }] : [];
  });
};

/**
 * The leftover booking worktree to remove before the booking cuts its branch.
 *
 * A worktree is stale only where {@link bookingLeftovers} names it and its pid
 * reads not alive. A live pid and a failed liveness answer keep the tree: an
 * unknown is never read as gone.
 *
 * The rule assumes one pid namespace per clone. A booking that runs in another
 * pid namespace and shares the desk root, such as a container with the
 * repository mounted, reads as gone from the host; that case is out of scope.
 *
 * @param readings - the caller's own path, the booking branch, the worktree
 *   list and the liveness answer per pid.
 * @returns the path to remove, or `null` where no worktree is stale.
 */
export const staleBookingTree = (readings: StaleBookingReadings): string | null =>
  bookingLeftovers(readings.ownPath, readings.bookbr, readings.trees).find((leftover) => readings.alive(leftover.pid) === false)
    ?.path ?? null;
