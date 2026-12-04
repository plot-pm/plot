import { FLEET_STOPPED_VERSION, type FleetStopped } from '../entities/fleet-stopped.js';

/** One branch a `--stop` run confirmed stopped, with the desk path it computed, if any. */
export interface StoppedRow {
  readonly branch: string;
  readonly worktree?: string;
}

/**
 * Merges one `--stop` run's stopped branches into the existing stopped-branches record.
 *
 * @param existing - the record on disk, or `null` where there is none to merge into.
 * @param rows - the branches this run stopped, in the order it stopped them.
 * @param at - when this run writes, ISO-8601.
 * @returns `null` where `rows` is empty, so nothing is written; otherwise a record
 *   whose branches are the existing ones in their order, then each new branch
 *   once, in row order. A branch keeps its existing desk path unless a row gives
 *   it a non-empty one, which replaces it. `at` is the given time.
 */
export const mergeStopped = (
  existing: FleetStopped | null,
  rows: readonly StoppedRow[],
  at: string,
): FleetStopped | null => {
  if (rows.length === 0) return null;
  const branches = [...(existing?.branches ?? [])];
  const worktrees: Record<string, string> = { ...(existing?.worktrees ?? {}) };
  for (const { branch, worktree } of rows) {
    if (!branches.includes(branch)) branches.push(branch);
    if (worktree) worktrees[branch] = worktree;
  }
  return { v: FLEET_STOPPED_VERSION, branches, worktrees, at };
};
