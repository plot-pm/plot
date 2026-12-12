import type { PortResult } from '../port-result.js';

/** What one finished child of a verification run reported. */
export interface VerifyRunResult {
  /** The exit code; a timed-out child reports 1. */
  code: number;
  /** Everything the child wrote to stdout. */
  stdout: string;
  /** Everything the child wrote to stderr. */
  stderr: string;
}

/** Where and how long a handed-over command runs. */
export interface HandOverOptions {
  /** The directory the command runs in. */
  cwd: string;
}

/**
 * Starts the two children a pinned verification run needs: the copy of the
 * verify bundle in the tools tree, and the frozen dependency install in the
 * pinned tree.
 *
 * Each call runs to completion or to the adapter's bound, and answers the
 * child's exit code and both streams. A non-zero exit is an answer; `failed`
 * means no child could be started.
 */
export interface VerifyRun {
  /**
   * Runs a command through another copy of the verify bundle, marked so that
   * copy hands over no further.
   *
   * @param bundle - the path of the bundle to run.
   * @param argv - the arguments the command received.
   * @param options - where the command runs.
   * @returns the child's exit code and both streams.
   */
  handOver(bundle: string, argv: readonly string[], options: HandOverOptions): Promise<PortResult<VerifyRunResult>>;

  /**
   * Installs a tree's dependencies exactly as its lockfile names them.
   *
   * @param dir - the tree to install in.
   * @returns the install's exit code and both streams.
   */
  installDependencies(dir: string): Promise<PortResult<VerifyRunResult>>;
}
