/**
 * The branch checked out at a desk.
 *
 * Both the registry and the drop ask this rule which branch a desk holds, so
 * they cannot answer differently. A desk path and a listed worktree path may
 * name one directory in two forms, a symlinked one and its resolved one, and
 * either form of one side matches either form of the other.
 *
 * It is string work and reaches no filesystem. The caller resolves the paths
 * and hands in the readings as values.
 *
 * @concept desk-manifest
 */

/** One worktree as `git worktree list` printed it, with its resolved path. */
export interface ListedWorktreeReading {
  /** The path the listing printed. */
  readonly path: string;
  /** The path resolved through `realpath`; absent when it could not be resolved. */
  readonly pathReal?: string;
  /** The branch checked out there; empty for a detached or branchless worktree. */
  readonly branch: string;
}

/** What the caller read before asking which branch a desk holds. */
export interface DeskBranchReading {
  /** The desk's path as its manifest records it; empty when it records none. */
  readonly desk: string;
  /** The desk's path resolved through `realpath`; absent when it could not be resolved. */
  readonly deskReal?: string;
  /** The repository's worktrees, as listed. */
  readonly worktrees: readonly ListedWorktreeReading[];
  /** The branch the manifest records; empty after its assignment was cleared. */
  readonly manifestBranch: string;
}

/**
 * Answer the branch checked out at a desk.
 *
 * @param reading - the desk's path forms, the listed worktrees and the manifest's branch.
 * @returns the branch of the first listed worktree with a non-empty branch
 *   whose path or resolved path equals the desk's path or resolved path, and
 *   otherwise the manifest's branch. An empty desk path matches nothing. An
 *   absent resolved form adds no form to match on; it is never a non-match.
 */
export const deskBranch = (reading: DeskBranchReading): string => {
  if (reading.desk === '') return reading.manifestBranch;
  const deskForms = [reading.desk, reading.deskReal].filter((p): p is string => !!p);
  const found = reading.worktrees.find(
    (wt) =>
      wt.branch !== ''
      && [wt.path, wt.pathReal].some((p) => !!p && deskForms.includes(p)),
  );
  return found ? found.branch : reading.manifestBranch;
};
