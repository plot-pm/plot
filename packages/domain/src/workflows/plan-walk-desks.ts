import type { AgentDesk, ProcessReading } from '../entities/desk-readings.ts';

/** One branch with a worktree on this machine, and every reading about who works it. */
export interface DeskReading {
  /** The branch as the plan names it. */
  branch: string;
  /** The worktree's absolute path. */
  worktree: string;
  /** The desk's markers, question, pid and exit record, from the desk files. */
  desk: AgentDesk;
  /** The process table's reading of the desk's worker. */
  process: ProcessReading;
  /** Whether git holds an index lock on the worktree. */
  locked: boolean;
  /**
   * The commits on the worktree's `HEAD` no remote holds, or `'unknown'` where
   * they could not be counted. Matches `DeskReadings.unpushed`.
   */
  unpushed: readonly string[] | 'unknown';
  /**
   * Seconds since the newest thing in the desk's tree or its worker log
   * changed, or `null` where there is nothing to read. A raw, wall-clock-dependent value: no rule
   * decides from it here.
   */
  quietSeconds: number | null;
  /**
   * The uncommitted paths in the desk, or `'unknown'` where they could not be
   * read.
   */
  dirty: readonly string[] | 'unknown';
}

/** What the desk stage reads: one entry per branch that has a worktree. */
export interface DeskStageReadings {
  /** The default branch's commit the stage read at; the branch stage's. */
  mainSha: string;
  /** One entry per distinct branch with a live worktree, in branch-stage order. */
  desks: readonly DeskReading[];
}
