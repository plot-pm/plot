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
   * @returns the start's output, which names the URL; or `failed` with the
   *   output that says why the board did not answer.
   */
  start(): Promise<PortResult<string>>;

  /**
   * Reports the recorded pid, the holder of the port, and whether `/api/board`
   * answers.
   *
   * @returns the report, or `failed` with the same report where the board is
   *   not running.
   */
  status(): Promise<PortResult<string>>;
}
