import type { BlockingRun } from '../entities/build.js';
import { ageValue } from './delivery-row-form.js';

/** The run statuses of a run that has not concluded and that a head can wait behind. */
export const WAITING_RUN_STATUSES: ReadonlySet<string> = new Set(['queued', 'in_progress', 'waiting', 'pending']);

/** The run a waiting head is named as waiting behind. */
export interface MainRunBlockedReading {
  /** The oldest unconcluded run of another commit. */
  readonly run: BlockingRun;
  /** How long ago the run started, in milliseconds; null where `startedAt` is unparseable or in the future. */
  readonly ageMs: number | null;
  /** The head that waits. */
  readonly headSha: string;
  /** Whether the run started longer than `Checks wait` ago; false where `ageMs` is null. */
  readonly blocking: boolean;
  /** How many unconcluded runs of other commits there are, the named one included. */
  readonly count: number;
}

/**
 * Names the run of another commit that the default branch's head waits behind.
 *
 * A candidate is a run whose commit is not `headSha` and whose status is in
 * {@link WAITING_RUN_STATUSES}. The named run is the candidate with the oldest
 * parseable `startedAt`; a candidate whose `startedAt` is unparseable or in the
 * future is named only where no other candidate has a parseable one. The named
 * run is `blocking` where it started longer than `checksWaitMs` ago.
 *
 * The bound is `Checks wait` because GitHub documents no queue limit for a job
 * on a GitHub-hosted runner. Its limits page
 * (https://docs.github.com/en/actions/reference/limits, read 2026-12-10)
 * states three: a job on a self-hosted runner "can be in the queue for 24
 * hours before it is automatically cancelled"; a job on a GitHub-hosted runner
 * "can run for up to 6 hours of execution time", which starts when a runner
 * takes the job; and a workflow run is limited to 35 days, after which "the
 * workflow run is cancelled", a period that "includes execution duration, and
 * time spent on waiting and approval". A run whose hosted job never gets a
 * runner can therefore stay unconcluded for up to 35 days, and it then reads
 * `cancelled`.
 *
 * @param runs - the unconcluded runs of other commits, as `blockingRuns` lists them.
 * @param headSha - the head that waits.
 * @param now - the current time, epoch milliseconds.
 * @param checksWaitMs - the `Checks wait` bound, in milliseconds.
 * @returns `none` where no candidate exists; otherwise the named run, its age, the head, whether it blocks, and the number of candidates.
 */
export const mainRunBlocked = (
  runs: readonly BlockingRun[],
  headSha: string,
  now: number,
  checksWaitMs: number,
): 'none' | MainRunBlockedReading => {
  const candidates = runs
    .filter((run) => run.sha !== headSha && WAITING_RUN_STATUSES.has(run.status))
    .map((run) => {
      const started = run.startedAt === '' ? NaN : Date.parse(run.startedAt);
      const ageMs = Number.isFinite(started) && started <= now ? now - started : null;
      return { run, ageMs };
    });
  if (candidates.length === 0) return 'none';
  const named = candidates.reduce((oldest, one) =>
    one.ageMs !== null && (oldest.ageMs === null || one.ageMs > oldest.ageMs) ? one : oldest,
  );
  return {
    run: named.run,
    ageMs: named.ageMs,
    headSha,
    blocking: named.ageMs !== null && named.ageMs > checksWaitMs,
    count: candidates.length,
  };
};

/**
 * The tick line for a named blocking run.
 *
 * @param reading - the named run, from {@link mainRunBlocked}.
 * @returns `plot-fleetd: main's CI run <id> for <sha7> has run <n> min; the tip <sha7> waits behind it (<url>)`.
 */
export const mainRunBlockedLine = (reading: MainRunBlockedReading): string =>
  `plot-fleetd: main's CI run ${reading.run.id} for ${reading.run.sha.slice(0, 7)} has run ${Math.floor((reading.ageMs ?? 0) / 60_000)} min; the tip ${reading.headSha.slice(0, 7)} waits behind it (${reading.run.url})`;

/** The cells of the Delivery row for a named run. */
export interface MainRunBlockedRow {
  /** `run <id>`. */
  object: string;
  /** `for <sha7> · tip <sha7> waits`, with `· <n> more` where other candidates exist. */
  where: string;
  /** The run's status, verbatim. */
  status: string;
  /** The run's age as the AGE column shows it; `?` where `ageMs` is null. */
  age: string;
  /** The link the DO cell shows: its label and the run's address. */
  open: { label: string; url: string };
}

/**
 * The Delivery row of a named run under You › Unblock.
 *
 * @param reading - the named run, from {@link mainRunBlocked}.
 * @returns the row's cells; the DO link is always enabled, because a person cancels the run at its address.
 */
export const mainRunBlockedRow = (reading: MainRunBlockedReading): MainRunBlockedRow => ({
  object: `run ${reading.run.id}`,
  where: `for ${reading.run.sha.slice(0, 7)} · tip ${reading.headSha.slice(0, 7)} waits${reading.count > 1 ? ` · ${reading.count - 1} more` : ''}`,
  status: reading.run.status,
  age: reading.ageMs === null ? '?' : ageValue(reading.ageMs / 60_000),
  open: { label: 'Open run', url: reading.run.url },
});
