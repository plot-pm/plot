import type { ShaRun } from '../entities/build.ts';
import { runWasNotAcquired } from './checks-verdict.ts';

/**
 * The cause of a head's failed runs.
 *
 * - `runner`: every failed or cancelled job failed for a reason outside the change.
 * - `change`: at least one job failed in a step that is not a runner step.
 * - `unknown`: the reading carries too few job or step facts to tell.
 */
export type RunFailureCause = 'runner' | 'change' | 'unknown';

/** The step names {@link runFailureCause} reads from the repository's config. */
export interface RunFailureReadings {
  /** The `Runner steps` config key: step names that read as runner steps besides GitHub's own. */
  readonly runnerSteps: readonly string[];
  /** The `Aggregate steps` config key: step names that only report the result of other jobs. */
  readonly aggregateSteps: readonly string[];
}

type Job = NonNullable<ShaRun['jobs']>[number];

type JobCause = RunFailureCause | 'aggregate';

const FAILED = new Set(['failure', 'cancelled', 'timed_out']);

const isFailed = (conclusion: string | null): boolean => conclusion !== null && FAILED.has(conclusion);

const isRunnerStep = (name: string, readings: RunFailureReadings): boolean =>
  name === 'Set up job' || name === 'Complete job' || name.startsWith('Post ') || readings.runnerSteps.includes(name);

const jobCause = (job: Job, readings: RunFailureReadings): JobCause => {
  if (job.steps.length === 0) return 'runner';
  const names = job.stepNames;
  if (names === undefined || names.length !== job.steps.length) return 'unknown';
  const failedAt = job.steps.flatMap((s, i) => (isFailed(s) ? [i] : []));
  if (failedAt.length > 0 && failedAt.every((i) => readings.aggregateSteps.includes(names[i]))) return 'aggregate';
  const timeLimit = job.exceededTimeLimit === true || job.conclusion === 'timed_out';
  if (timeLimit && !job.steps.includes('failure')) return 'runner';
  const first = failedAt[0];
  if (first === undefined) return 'unknown';
  return isRunnerStep(names[first], readings) ? 'runner' : 'change';
};

const runCause = (run: ShaRun, readings: RunFailureReadings): RunFailureCause => {
  if (run.jobs === undefined || run.jobs.length === 0) return 'unknown';
  const failed = run.jobs.filter((job) => isFailed(job.conclusion));
  if (failed.length === 0) return 'unknown';
  if (runWasNotAcquired(run)) return 'runner';
  const causes = failed.map((job) => jobCause(job, readings));
  const carried = causes.filter((c) => c !== 'aggregate');
  return carried.length > 0 ? worst(carried) : 'change';
};

const worst = (causes: readonly RunFailureCause[]): RunFailureCause => {
  if (causes.length === 0) return 'unknown';
  if (causes.includes('change')) return 'change';
  if (causes.includes('unknown')) return 'unknown';
  return 'runner';
};

/**
 * Names the cause of the failed runs of one head.
 *
 * Reads only the runs that concluded `failure` or `cancelled`. A run answers
 * `unknown` where its `jobs` is `undefined` or empty. It answers `runner` where
 * {@link runWasNotAcquired} holds, or where every job that concluded `failure`,
 * `cancelled` or `timed_out` ran 0 steps, ended by its own time limit with no
 * step concluding `failure`, or first failed or was cancelled in a runner step.
 * A runner step is `Set up job`, `Complete job`, a step whose name starts with
 * `Post `, or a name in `readings.runnerSteps`. A job whose first failed or
 * cancelled step is any other step makes the run `change`. A job with no step
 * names, step names that do not match its steps, or no failed step and no time
 * limit reads `unknown`.
 *
 * A job whose every failed or cancelled step is in `readings.aggregateSteps`
 * is ignored where another failed job of the same run carries a cause, and
 * reads `change` where none does.
 *
 * Over several runs, any `change` answers `change`, else any `unknown`
 * answers `unknown`, else `runner`. No failed run, and a failed run with no
 * failed job, answers `unknown`.
 *
 * @param runs - the runs of one head, as the build connector reports them.
 * @param readings - the runner and aggregate step names from the config.
 * @returns the cause of the head's failed runs.
 */
export const runFailureCause = (runs: readonly ShaRun[], readings: RunFailureReadings): RunFailureCause =>
  worst(
    runs
      .filter((run) => run.conclusion === 'failure' || run.conclusion === 'cancelled')
      .map((run) => runCause(run, readings)),
  );
