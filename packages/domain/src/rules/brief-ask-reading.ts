/** The run of the implement route that counts for one branch. */
export interface BriefAskRun {
  /** The run's state as its state file records it. */
  state: 'running' | 'done' | 'failed' | 'unknown';
  /** Whether the branch's own state file answered; `false` for a branchless run read per plan. */
  ownBranch: boolean;
  /** Epoch milliseconds of the run's log, or `null` where it cannot be read. */
  logAt: number | null;
  /** Epoch milliseconds of the run's state file, or `null` where it cannot be read. */
  recordedAt: number | null;
  /** The run's log, as the reading reports it. */
  log: string;
}

/** What was measured of one branch's brief asks. */
export interface BriefAskReadings {
  /**
   * Whether the branch's brief exists on a brief ref: `true` where it does,
   * `false` where the ref holds none, `null` where the ref was not read.
   */
  briefPresent: boolean | null;
  /** Epoch milliseconds of each ask log this branch owns that exists. */
  asks: readonly number[];
  /** The implement run that counts for the branch, or `null` where none does. */
  run: BriefAskRun | null;
  /** The spent record fleetd wrote for the branch, or `null` where none exists. */
  spent: { ends: number; log: string } | null;
}

/** What one branch's brief asks say. */
export interface BriefAskReading {
  /** Epoch milliseconds of the earliest ask that counts, or `null`. */
  askedAt: number | null;
  /** The implement run's log where its run failed and no ask is newer than its state file, or `null`. */
  failed: string | null;
  /** Whether the branch's own writer is running now. */
  writing: boolean;
  /** The spent record, or `null`. */
  spent: { ends: number; log: string } | null;
}

/** The reading of a branch with no ask. */
const NO_ASK: BriefAskReading = { askedAt: null, failed: null, writing: false, spent: null };

/**
 * What one branch's brief asks say, from the readings alone.
 *
 * A branch whose brief is present gives no ask, no failure, no writer and no
 * spent record, whatever the run and the logs say. An unread brief (`null`)
 * and an absent one read the asks: each ask log counts with its time; a
 * running run counts with its log's time, and is `writing` only where its
 * own state file answered; a failed run counts with its log's time and
 * reports its log only where its state file's time is known and no ask log is
 * newer; a finished or unknown run counts for nothing. `askedAt` is the
 * earliest counting time.
 *
 * @param readings - what was measured of the branch.
 * @returns the branch's reading.
 */
export const briefAskReading = (readings: BriefAskReadings): BriefAskReading => {
  if (readings.briefPresent === true) return NO_ASK;
  const { asks, run } = readings;
  let runAt: number | null = null;
  let failed: string | null = null;
  let writing = false;
  if (run !== null && run.state === 'running') {
    runAt = run.logAt;
    writing = run.ownBranch;
  } else if (run !== null && run.state === 'failed') {
    const recordedAt = run.recordedAt;
    if (recordedAt !== null && !asks.some((at) => at > recordedAt)) {
      runAt = run.logAt;
      failed = run.log;
    }
  }
  const times = runAt === null ? asks : [...asks, runAt];
  return { askedAt: times.length === 0 ? null : Math.min(...times), failed, writing, spent: readings.spent };
};
