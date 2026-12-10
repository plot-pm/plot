import type { FixerAttempt, FixerAttemptsRecord, FixerInFlight, FixerReroute, FixerRerun } from '../entities/fixer-attempts.js';
import type { PortResult } from '../port-result.js';

/**
 * Keeps one PR's fixer attempts — one file per PR, under `.plot/state/` in
 * the common git dir.
 *
 * **ONE WRITER.** fleetd's fixer tick is the only caller of
 * {@link FixerAttemptsStore.append} and {@link FixerAttemptsStore.markInFlight}.
 * Every other reader of this port only calls `read`.
 *
 * **THE ATTEMPT IS WRITTEN BEFORE THE FIXER STARTS.** The caller refuses the
 * start when `append` does not land — see {@link FixerAttemptsStore.append}.
 * A crash between the write and the start spends an attempt and adds no
 * writer; reversing the order would let a crash AFTER the start leave a
 * running fixer with no record, so a restart starts a second one.
 */
export interface FixerAttemptsStore {
  /**
   * Reads one PR's attempts.
   *
   * @param pr - the PR number.
   * @returns `'none'` where no record has ever been written for this PR,
   *   `'unreadable'` where the file exists but cannot be read as a record
   *   this version recognises (corrupt JSON, another `v`), or the record.
   *   `failed` only where the read itself could not be attempted at all —
   *   distinct from `'unreadable'`, which IS an answer the caller decides on.
   */
  read(pr: number): Promise<PortResult<FixerAttemptsRecord | 'none' | 'unreadable'>>;

  /**
   * Appends one attempt to the PR's record, creating the record where none
   * exists.
   *
   * **CALLED BEFORE THE FIXER STARTS, NEVER AFTER.** The caller refuses to
   * start the fixer when this answers anything but success — a swallowed
   * failure here is exactly the unrecorded fixer the plan exists to prevent.
   *
   * @param pr - the PR number.
   * @param attempt - the attempt to append, carrying its own `inFlight` mark.
   * @returns nothing on success; `failed` where the write did not land.
   */
  append(pr: number, attempt: FixerAttempt): Promise<PortResult<void>>;

  /**
   * Sets or removes the in-flight mark of one recorded attempt.
   *
   * The starter calls it with the fixer's own pid once the process runs, and
   * with `null` once the fixer has ended. Every other field of the attempt
   * stays as written.
   *
   * @param pr - the PR number.
   * @param index - the attempt's position in the record's `attempts`, from 0.
   * @param mark - the new mark, or `null` to remove it.
   * @returns nothing on success; `failed` where the record is missing or
   *   unreadable, `index` names no attempt, or the write did not land.
   */
  markInFlight(pr: number, index: number, mark: FixerInFlight | null): Promise<PortResult<void>>;

  /**
   * Sets `start: 'failed'` on one recorded attempt; every other field stays.
   *
   * Idempotent: an attempt already marked reads success.
   *
   * @param pr - the PR number.
   * @param index - the attempt's position in the record's `attempts`, from 0.
   * @returns nothing on success; `failed` where the record is missing or
   *   unreadable, `index` names no attempt, or the write did not land.
   */
  markStart(pr: number, index: number): Promise<PortResult<void>>;

  /**
   * Sets `pushedSha` on one recorded attempt; every other field stays.
   *
   * @param pr - the PR number.
   * @param index - the attempt's position in the record's `attempts`, from 0.
   * @param sha - the head the PR carried when the attempt ended.
   * @returns nothing on success; `failed` where the record is missing or
   *   unreadable, `index` names no attempt, or the write did not land.
   */
  markPushed(pr: number, index: number, sha: string): Promise<PortResult<void>>;

  /**
   * Sets `rerouted` on one recorded attempt; every other field stays.
   *
   * Sets the field once: an attempt that already carries `rerouted` keeps it
   * and reads success.
   *
   * @param pr - the PR number.
   * @param index - the attempt's position in the record's `attempts`, from 0.
   * @param reroute - the route and reason the fixer's `PLOT-REROUTE` file gave.
   * @returns nothing on success; `failed` where the record is missing or
   *   unreadable, `index` names no attempt, or the write did not land.
   */
  markRerouted(pr: number, index: number, reroute: FixerReroute): Promise<PortResult<void>>;

  /**
   * Records the re-run of one head's failed CI jobs: replaces the entry with
   * the same `headSha` and `at`, or appends the entry where none has both.
   *
   * Creates a version-1 record with `attempts: []` where the PR has none.
   *
   * @param pr - the PR number.
   * @param rerun - the entry to record.
   * @returns nothing on success; `failed` where the record is unreadable or
   *   the write did not land.
   */
  markRerun(pr: number, rerun: FixerRerun): Promise<PortResult<void>>;

  /**
   * Sets `cleared` on the last re-run entry of one head; an entry already cleared keeps its time.
   *
   * @param pr - the PR number.
   * @param head - the head whose entry is cleared.
   * @param at - ISO-8601, the time of the reading.
   * @returns nothing on success; `failed` where the record is missing or
   *   unreadable, no entry names `head`, or the write did not land.
   */
  markRerunCleared(pr: number, head: string, at: string): Promise<PortResult<void>>;
}
