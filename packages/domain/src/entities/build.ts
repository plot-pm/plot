import { z } from 'zod';

/**
 * What a build run is doing, or how it ended.
 *
 * A state rather than a conclusion: a build that has not finished has no
 * conclusion, and a field that must hold `in_progress` is not describing an
 * outcome. The CI system's own word is kept verbatim; normalizing it is lossy.
 */
// plot-state: lifecycle build — queued, then running, then one of four ends,
//                               and the CI system's word is kept verbatim.
//                               NO RULE YET: counted as debt by
//                               scripts/check-state-declarations.sh.
export const BuildStateSchema = z.enum([
  'queued',
  'in_progress',
  'success',
  'failure',
  'cancelled',
  'timed_out',
]);
export type BuildState = z.infer<typeof BuildStateSchema>;

/**
 * The thing that runs, stable across runs.
 *
 * Identity: a natural key — its name, scoped to the repo.
 */
export interface BuildPipeline {
  /** The workflow's name, e.g. `CI` — the identity, stable across runs. */
  name: string;
  /**
   * Its address on the CI system; `''` when unknown.
   *
   * The CI system, not the git host. On a repository where GitHub runs the
   * builds the two are one address and the distinction costs nothing; on a
   * Bitbucket + Jenkins team the pipeline lives on Jenkins and the host is
   * somewhere else entirely.
   */
  url: string;
}

/**
 * One result of one run of a pipeline.
 *
 * Identity: a natural key — its run URL. Two builds of one pipeline minutes
 * apart are different objects: the pipeline is what a reader recognises, the
 * build is what they open. State: foreign, so askability is carried apart from
 * the answer.
 */
export interface Build {
  /** The run's own address — the identity. */
  url: string;
  /** The name of the pipeline that ran. */
  pipeline: string;
  /** The branch or ref it ran against. */
  head: string;
  /** What it is doing, or how it ended, verbatim from the CI system. */
  state: BuildState;
  /** When it started, ISO-8601. */
  startedAt: string;
  /** How long it took in milliseconds; null while it is still running. */
  durationMs: number | null;
}

/**
 * Whether a build is still running.
 *
 * @param build - the build to test.
 * @returns true when the run has not reached an outcome.
 */
export const buildIsRunning = (build: Build): boolean =>
  build.state === 'queued' || build.state === 'in_progress';

/**
 * Whether a build reached an outcome, and what kind.
 *
 * A running build has no conclusion, which is why this may answer null.
 *
 * @param build - the build to read.
 * @returns true when it passed, false when it did not, null while running.
 */
export const buildConclusion = (build: Build): boolean | null =>
  buildIsRunning(build) ? null : build.state === 'success';

/**
 * Whether a build failed, for any of the three reasons it can.
 *
 * @param build - the build to test.
 * @returns true when the run finished without passing.
 */
export const buildFailed = (build: Build): boolean => buildConclusion(build) === false;

/**
 * One entry in a branch's run history, as the CI system lists it.
 *
 * A SECOND SHAPE beside {@link Build}, and the difference is what the CI
 * system answers rather than a preference. `Build` describes one run of one
 * pipeline against one sha and carries a closed {@link BuildState}; a branch's
 * history is asked for as evidence, and its `conclusion` is whatever word the
 * CI system printed — `success`, `failure`, `cancelled`, `in_progress`,
 * `action_required`, and whatever GitHub names next.
 *
 * The word stays verbatim. Narrowing it to an enum would map every unrecognised
 * outcome onto a known one, and a history exists to be read rather than
 * classified: what proved a `403` transient on 2026-08-17 was the neighbouring
 * run, not its category.
 *
 * There is no sha. `gh run list --branch` does not report one, which is why a
 * caller asking *did THIS commit pass* must ask a different question — see
 * `plot-host.sh run-for-sha`.
 */
export interface BuildRun {
  /** The workflow's name; `''` where the CI system did not name it. */
  workflow: string;
  /** How it ended, or what it is doing — verbatim from the CI system. */
  conclusion: string;
  /**
   * When it started, ISO-8601 as the CI system reported it; `''` when absent.
   */
  startedAt: string;
  /** The run's address; `''` renders as plain text. */
  url: string;
}

/**
 * The run for ONE commit, as the CI system reports it.
 *
 * A THIRD SHAPE beside {@link Build} and {@link BuildRun}, and the difference
 * is the sha. `BuildRun` is a branch's history and carries no commit at all —
 * `gh run list --branch` does not report one — so a caller asking *did THIS
 * commit pass* cannot read the answer off it. This carries the sha the run is
 * for, which is the whole reason the question is separate.
 *
 * THE SHA MAY NOT BE THE ONE ASKED ABOUT. A branch with no run for the given
 * commit answers with its newest run instead, and this field says which — a
 * run in flight for a commit the branch has moved past would otherwise report
 * identically to no run at all. Whether a differing sha means *superseded* is
 * the caller's rule; this reports what was found.
 *
 * `status` AND `conclusion` STAY APART. A build awaiting a human click reports
 * `action_required`, and one merely running reports a null conclusion; folding
 * them into one word makes the distinction unrecoverable downstream. Both are
 * the CI system's own words, kept verbatim for the reason `BuildRun` keeps its
 * conclusion verbatim.
 */
export interface ShaRun {
  /** The commit this run is for — not necessarily the one asked about. */
  sha: string;
  /** What the run is doing, verbatim; `''` where the system did not say. */
  status: string;
  /** How it ended, verbatim; null while it is still going. */
  conclusion: string | null;
  /** The run's address; `''` renders as plain text. */
  url: string;
  /** When it started, ISO-8601 as the system reported it; `''` when absent. */
  startedAt: string;
  /** When it ended, ISO-8601, as a job entry of a GitHub Actions run reports it; absent for a run entry and for a job still going. */
  completedAt?: string;
  /**
   * Each job's own conclusion, start/completion time and the verbatim
   * conclusion of every one of its steps, for a run that concluded `failure`
   * or `cancelled`; `undefined` where the collector did not report it (a run
   * still going or that succeeded, or a CI system other than GitHub Actions).
   *
   * ABSENT IS NOT EMPTY. A rule reading this field for "every failed job ran
   * 0 steps" must tell a run with no `jobs` reading apart from a run whose
   * `jobs` array is empty — the first has not been measured and the second
   * has been measured as having none, which are different facts.
   *
   * STEPS CARRY THEIR OWN CONCLUSION, NOT A COUNT. `runWasNotAcquired` reads
   * a bare count; `runWasTimedOut` cannot, because GitHub always appends
   * "Post " cleanup steps that read `success` at job teardown regardless of
   * why the job was cancelled — measured on three real runs (2026-10-20): a
   * confirmed `timeout-minutes` cap and a confirmed concurrency supersession
   * both produced the identical shape `success*, cancelled, skipped*,
   * success*`. The step fingerprint alone cannot tell them apart; see
   * `runWasTimedOut` for the elapsed-time reading that does.
   *
   * `startedAt`/`completedAt` ARE THAT READING. Both are ISO-8601 as GitHub
   * reports them, `undefined`/`null` where the job never started or has not
   * finished, or where a caller building a fixture does not care about timing
   * — read from the same `gh run view --json jobs` call the step fingerprint
   * already pays for, never a second API call.
   *
   * `name`, `stepNames` AND `exceededTimeLimit` ARE OPTIONAL READINGS.
   * `stepNames[i]` names the step whose conclusion is `steps[i]`. Each is
   * `undefined` where the collector did not read it, and `exceededTimeLimit`
   * is `true` only where the CI system reported that the job hit its own
   * time limit.
   */
  jobs?: readonly {
    /** The job's name, verbatim; `undefined` where the collector did not read it. */
    name?: string;
    conclusion: string | null;
    startedAt?: string | null;
    completedAt?: string | null;
    steps: readonly (string | null)[];
    /** Each step's name, in the order of `steps`; `undefined` where the collector did not read them. */
    stepNames?: readonly string[];
    /** `true` where the CI system reported that the job hit its own time limit; `undefined` where it was not read. */
    exceededTimeLimit?: boolean;
  }[];
}

/**
 * One run of one workflow for a known commit — an entry in the listing
 * `runsForSha` returns.
 *
 * A {@link ShaRun} that also names its workflow, because a commit carries one
 * run per workflow and a reader folding them into one answer must not lose the
 * workflow that failed. Jenkins has one job rather than many named workflows,
 * so its runs carry the job path here.
 */
export interface WorkflowShaRun extends ShaRun {
  /** The workflow's name; the job path for Jenkins. */
  workflow: string;
  /**
   * The sorted names of the jobs that concluded `failure` or `timed_out`, for
   * a run that concluded `failure` and whose jobs the connector read; `[]`
   * where it read them and none failed. Absent where the connector read no
   * jobs for the run: a run that did not fail, a run no declared
   * `<workflow>/<job>` name points into, the shell route, or a CI system
   * other than GitHub Actions.
   */
  failingJobs?: readonly string[];
}

/**
 * One run of another commit that has not concluded, as `blockingRuns` lists it.
 *
 * A run a waiting head can queue behind in a concurrency group. It carries the
 * run's id, because a person cancels a run by id or by its address.
 */
export interface BlockingRun {
  /** The CI system's id for the run, as text. */
  id: string;
  /** The commit the run is for. */
  sha: string;
  /** The workflow's name; `''` where the CI system did not name it. */
  workflow: string;
  /** What the run is doing, verbatim from the CI system. */
  status: string;
  /** When it started, ISO-8601 as the CI system reported it; `''` when absent. */
  startedAt: string;
  /** The run's address; `''` renders as plain text. */
  url: string;
}
