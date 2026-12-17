import { z } from 'zod';

/**
 * Where a worktree sits in its life.
 *
 * `created`   `git worktree add` ran; no worker yet.
 * `occupied`  an agent's process is alive in it.
 * `finished`  the worker exited; the tree may still hold work.
 * `reapable`  every refusal passes.
 * `gone`      removed — the branch and its refs survive.
 */
// plot-state: lifecycle worktree — created, occupied, finished, reapable,
//                                  gone. transitions/worktree.ts holds the
//                                  legal moves and the asymmetry that licenses
//                                  removal: a checkout is re-creatable and a
//                                  ref is not.
export const WorktreeStateSchema = z.enum(['created', 'occupied', 'finished', 'reapable', 'gone']);
export type WorktreeState = z.infer<typeof WorktreeStateSchema>;

/**
 * Why a worktree may not be removed.
 *
 * Each is a measurement rather than a judgement, and each asks about the agent
 * or what it left behind — never about the tree itself.
 */
// plot-state: classification — WHY a removal was refused. Several hold at
//                              once and each is an independent measurement, so
//                              they are reasons rather than stages.
export const ReapRefusalSchema = z.enum([
  'live-worker',
  'continue-lock-held',
  'uncommitted-changes',
  'unpushed-commits',
  'blocked-marker',
  'on-default-branch',
  'no-merged-pr',
  'open-pr',
]);
export type ReapRefusal = z.infer<typeof ReapRefusalSchema>;

/**
 * A desk: one checkout, one branch, one agent.
 *
 * Identity: a natural key — the path, which git enforces as unique. State:
 * derived, so it goes stale and is re-run rather than stored.
 *
 * The branch is not the identity: a worktree may hold a detached HEAD.
 */
export interface Worktree {
  /** The absolute path — the identity. */
  path: string;
  /** The branch checked out, or `''` when detached. */
  branch: string;
  /**
   * Whether HEAD is detached — git's own word, not an inference from
   * {@link Worktree.branch}.
   *
   * THE READING IS THE REGISTRATION. `git worktree list --porcelain` emits a
   * `detached` line for exactly this case, and it has emitted one since before
   * any caller asked. An empty `branch` is the same value a record git could
   * not be parsed out of leaves behind, so deriving detachment from it answers
   * *no branch was read* where the question is *there is no branch to read*.
   *
   * This is what makes a tree askable without one. Twelve worktrees measured
   * 2026-09-08 were cut `--detach` and none could be named by `forBranch`,
   * `presence` or `cleanliness`, each of which takes a branch — unreachable
   * rather than `unknown`, which would at least have been an answer.
   */
  detached: boolean;
  /** Whether this is the main checkout; never reapable. */
  isMain: boolean;
  /** No uncommitted changes AND no unpushed commits; false when uncheckable. */
  clean: boolean;
  /** The owning agent's session id, or null when the tree is orphaned. */
  agentSession: string | null;
  /** Git's own view that the directory is gone; not Plot's question. */
  prunable: boolean;
}

/**
 * Whether a worktree carries work that has not landed.
 *
 * A tree that could not be checked reports unclean, so it stays visible rather
 * than being silently dropped — absent is not false, applied to a filesystem.
 *
 * @param tree - the worktree to test.
 * @returns true when the tree holds uncommitted changes or unpushed commits.
 */
export const holdsUnlandedWork = (tree: Worktree): boolean => !tree.clean;

/**
 * Whether a worktree is an orphan — one Plot did not create and does not own.
 *
 * An orphan is not an unoccupied desk. The ownership runs the other way: the
 * worktree is the agent's desk, so a tree with no agent is a different thing to
 * report rather than a free one to take.
 *
 * @param tree - the worktree to test.
 * @returns true when no agent owns it.
 */
export const isOrphan = (tree: Worktree): boolean => tree.agentSession === null;
