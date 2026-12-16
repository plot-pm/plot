import type { PortResult } from '../port-result.ts';
import { type RunLogLine } from '../entities/run-log-line.ts';

/**
 * Reads and appends `.plot/state/run-log.tsv` — one line per action the
 * delivery loop takes: a dispatch, a CI correction, a fresh session, a
 * delivery start, or an idle notification.
 *
 * **AN ACTION RECORD, NOT AN INDEX.** It records what the loop did, the way
 * `fresh-agents.tsv` and `escalations.tsv` do. No rule reads a host fact
 * (merged, checks, review state) from it — those come from the PR index and
 * the default-branch reading. Only the idle-slice rule (wave 2) reads it, and
 * only to find when a slice last moved.
 *
 * **TWO READERS READ `route` LINES, AND NO DECISION READS EITHER NEW STEP.**
 * fleetd reads `route` lines to check, per PR, head and finding key, whether
 * a line exists before it writes one; the sprint close reads `route` and
 * `person` lines to report each finding's result and the person touches. No
 * lifecycle decision reads a `route` or a `person` line: `highArm` reads the
 * verdict file and the attempts record. Neither outcome is `moved`, so neither
 * resets a slice's idle clock.
 *
 * **A LINE IS WRITTEN ONLY WHEN THE LOOP ACTS**, never on a per-tick
 * evaluation that answers the same thing every pass. A rule that logged on
 * every 60 s tick would write about 1,440 lines a day per waiting slice, and
 * the slice would never read idle.
 *
 * **MACHINE-LOCAL, UNDER THE COMMON GIT DIR, NEVER A DESK'S OWN.** The same
 * placement {@link FreshAgentRecordStore} uses: `plot-reap.sh` removes a
 * finished desk, and a line written to one is destroyed by the reap that
 * measured it.
 *
 * **A MISSING FILE READS AS NO LINES; AN UNREADABLE ONE READS `failed`.**
 * Absence is not false — a repository that has taken no loop action yet and a
 * repository this read could not open must never answer the same way to a
 * caller that tells them apart.
 *
 * **A TORN OR UNPARSEABLE LINE IS SKIPPED**, the same choice every other
 * `.plot/state/` reader makes: a corrupted line contributing a wrong reading
 * is worse than it contributing nothing.
 *
 * **APPEND-ONLY, NO ROTATION.** Each append is one `O_APPEND` write of one
 * line under `PIPE_BUF`, so two processes — the looping board and a desk's
 * worker loop — never interleave. The existing append-only records on this
 * estate hold 277 and 208 lines with no cap; this one carries the same
 * contract.
 */
export interface RunLog {
  /**
   * Every line the log holds, in file order.
   *
   * @returns the lines, oldest first. A missing file answers `answered([])`.
   *   Any other read error answers `failed()`.
   */
  read(): Promise<PortResult<readonly RunLogLine[]>>;

  /**
   * Appends one line — one action the loop took.
   *
   * @param line - the slice, the step, the outcome and when it happened.
   * @returns nothing on success; `failed` where the write itself could not
   *   land. Never throws.
   */
  append(line: RunLogLine): Promise<PortResult<void>>;
}

export { type RunLogLine, type RunLogOutcome, RunLogOutcomeSchema, type RunLogStep, RunLogStepSchema } from '../entities/run-log-line.ts';
