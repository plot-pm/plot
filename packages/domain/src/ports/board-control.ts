import type { PortResult } from '../port-result.ts';

/**
 * Probes, starts and reports on the local board of one repository.
 *
 * Each operation answers the output a person reads, verbatim. A refusal
 * carries that output as its reason, so a caller can print why the board did
 * not start without reading an exit code.
 */
export interface BoardControl {
  /**
   * Reports what the board needs: the artifact, its source and the git host's
   * CLI sign-in, as one JSON object.
   *
   * @returns the report, or `failed` with the probe's output.
   */
  probe(): Promise<PortResult<string>>;

  /**
   * Starts this repository's board, proved by a fetch of `/api/board`.
   *
   * A board already serving this repository answers; a port held by anything
   * else is refused with the holder named, and the holder is left running.
   *
   * @param port - the port to start on; absent, the `Board port` key or the
   *   default gives it.
   * @returns the start's output, which names the URL; or `failed` with the
   *   output that says why the board did not answer.
   */
  start(port?: number): Promise<PortResult<string>>;

  /**
   * Chooses the port for a board that cannot take the port the key or the
   * default gives it.
   *
   * @returns the port this repository's recorded board already listens on,
   *   else a port free on 127.0.0.1 at the time of asking; `failed` where
   *   neither can be read.
   */
  secondPort(): Promise<PortResult<number>>;

  /**
   * Reports the recorded pid, the holder of the port, and whether `/api/board`
   * answers.
   *
   * @returns the report, or `failed` with the same report where the board is
   *   not running.
   */
  status(): Promise<PortResult<string>>;
}
