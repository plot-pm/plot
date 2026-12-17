import type { PortResult } from '../port-result.ts';
import type { WorkerActivity } from '../entities/fleet.ts';
import type { ProcessRow } from '../rules/pid-current.ts';
import { type ProcessReading, type KnownDeskReadings } from '../entities/desk-readings.ts';

export type { ProcessRow } from '../rules/pid-current.ts';

/**
 * Reads the process table — the DERIVED source of truth about running work.
 *
 * The port answers about processes only. Whether the WORK is done is a
 * question about the desk rather than the process, because every worker exits
 * zero: the one that opened its PR, the one that stopped to ask, and the one
 * that left work on the floor all landed on the same exit code.
 */
export interface Processes {
  /**
   * Whether a pid is alive.
   *
   * @param pid - the process id to test.
   * @returns true when a process holds the pid.
   */
  isAlive(pid: number): Promise<PortResult<boolean>>;

  /**
   * Reads the worker state of the agent whose desk is this worktree.
   *
   * @param worktree - the worktree's absolute path.
   * @param hasPr - whether the branch already has a PR; refines `finished`.
   * @param known - what the caller already read of the desk in this pass.
   * @returns what the process table and the desk together report; a failure
   *   where the process table could not be read.
   */
  workerState(worktree: string, hasPr: boolean, known?: KnownDeskReadings): Promise<PortResult<ProcessReading>>;

  /**
   * Reads the whole process table: one row per process.
   *
   * @returns the rows; a failure where `ps` exits non-zero.
   */
  table(): Promise<PortResult<readonly ProcessRow[]>>;

  /**
   * When a process started, as epoch milliseconds.
   *
   * Pids are reused, so liveness alone can name a process Plot never started.
   * A start time at or after the moment a claim was stamped is what closes
   * that window.
   *
   * @param pid - the process id to ask about.
   * @returns the start time; a failure where the process is gone.
   */
  startedAt(pid: number): Promise<PortResult<number>>;

  /**
   * The direct child pids of a process, read from the process table.
   *
   * **THE SNAPSHOT A GROUP STOP TAKES BEFORE IT KILLS THE ROOT.** `boundedRun`
   * reads this BEFORE signalling the root process, never after: once the root
   * dies its children reparent to pid 1, and a read taken then finds none of
   * them — `_kill_tree` (`plot-worker-loop.sh:2054`) collects child pids first
   * for exactly this reason.
   *
   * @param pid - the parent process id to ask about.
   * @returns the direct child pids; empty where none are running or the pid is
   *   gone — an answer, not a failure.
   */
  childrenOf(pid: number): Promise<PortResult<readonly number[]>>;

  /**
   * How long a process has been up, in seconds.
   *
   * `null` where nothing is running under the pid, and that emptiness is the
   * READING rather than a failure — which is what makes this a separate
   * operation from {@link Processes.startedAt} instead of arithmetic on it.
   * A start time reports `failed` for a dead pid; elapsed time reports
   * *nothing is running*, and a panel renders the two differently.
   *
   * Deriving one from the other would also measure against the caller's own
   * clock, adding a second source of error to an answer the process table
   * already gives directly.
   *
   * @param pid - the process id to ask about.
   * @returns the elapsed seconds, or null where the pid holds no process.
   */
  uptimeSeconds(pid: number): Promise<PortResult<number | null>>;

  /**
   * Whether the process tree under a pid is burning CPU.
   *
   * Samples the CPU time of the pid and every descendant twice, a short
   * interval apart, and compares: any growth reads `working`, none reads
   * `idle`. A child on a core vetoes `idle`; a caller reads it beside a live
   * pid and never as liveness.
   *
   * @param pid - the root of the subtree to sample.
   * @returns `working` or `idle`; `''` where the pid names no process or is
   *   not a number — nothing to measure is an answer, not a failure.
   */
  activity(pid: number): Promise<PortResult<WorkerActivity>>;
}

export { type ProcessReading, type KnownDeskReadings } from '../entities/desk-readings.ts';
