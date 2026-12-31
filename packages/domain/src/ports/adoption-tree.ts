import type { AdoptionSnapshot } from '../entities/adoption-snapshot.ts';
import type { PortResult } from '../port-result.ts';

/**
 * The git reads and the one commit an adoption needs in the repository it adopts.
 *
 * Every path is relative to the repository's top level, as
 * `git status --porcelain` names it.
 */
export interface AdoptionTree {
  /**
   * Reads `git status --porcelain=v1 -z --untracked-files=all` verbatim.
   *
   * @returns the NUL-separated text; `failed` where git cannot read the tree.
   */
  status(): Promise<PortResult<string>>;

  /**
   * Hashes the work-tree content of each path with `git hash-object`.
   *
   * @param paths - the paths to hash.
   * @returns one entry per path: the hash, `null` where no file exists at the
   *   path, and `''` where a file exists and git cannot hash it.
   */
  hashes(paths: readonly string[]): Promise<PortResult<Readonly<Record<string, string | null>>>>;

  /**
   * Names the commit `HEAD` points to.
   *
   * @returns the full hash, or `null` where `HEAD` names no commit.
   */
  head(): Promise<PortResult<string | null>>;

  /**
   * Names the branch `HEAD` is on, a branch with no commit included.
   *
   * @returns the short branch name, or `''` where `HEAD` is detached.
   */
  branch(): Promise<PortResult<string>>;

  /**
   * Stages the paths and commits them alone with `git commit -- <paths>`.
   *
   * Changes staged on other paths stay staged and out of the commit. Where the
   * commit fails, the paths are unstaged again.
   *
   * @param paths - the paths to commit; must not be empty.
   * @param subject - the commit's subject line.
   * @returns the new commit's hash; `failed` with git's first error line as
   *   `reason` where staging or the commit fails.
   */
  commit(paths: readonly string[], subject: string): Promise<PortResult<string>>;
}

/** Keeps the adoption snapshot of one repository. */
export interface AdoptionSnapshotStore {
  /**
   * Reads the snapshot.
   *
   * @returns the snapshot; `null` where no file exists or it does not parse.
   */
  read(): Promise<PortResult<AdoptionSnapshot | null>>;

  /**
   * Replaces the snapshot, whole or not at all.
   *
   * @param snapshot - the snapshot to store.
   * @returns nothing; `failed` where the write breaks.
   */
  write(snapshot: AdoptionSnapshot): Promise<PortResult<void>>;
}
