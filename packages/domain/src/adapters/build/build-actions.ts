import type { BlockingRun, BuildRun, ShaRun, WorkflowShaRun } from '../../entities/build.ts';
import type { LimitReading } from '../../entities/limit.ts';
import { answered, unaskable, type PortResult } from '../../port-result.ts';
import type { BuildPort, BuildSystem } from '../../ports/build.ts';
import type { HostRefusal } from '../../ports/host.ts';
import { activeRunsOf, runsForShaOf, type GhRun } from '../../rules/runs-for-sha.ts';
import type { GithubApi } from '../host/github-api.ts';
import { githubRuns, type GhJob, type GithubRuns } from '../host/github-runs.ts';
import type { ShellContext } from '../scripts.ts';
import { buildReads, workflowShaRunOf } from './build-shell.ts';

/** The system word `plot-host.sh` knows this connector by, and tags its limit with. */
const SYSTEM = 'github-actions';

/** The job conclusions a failed run's job is counted failing by. */
const FAILING_JOB_CONCLUSIONS: ReadonlySet<string> = new Set(['failure', 'timed_out']);

/** The run conclusions whose jobs and steps `runsForSha` reads onto the run's entry. */
const JOBS_READ_CONCLUSIONS: ReadonlySet<string> = new Set(['failure', 'cancelled']);

/** How long a listing `runsForSha` fetched in-process answers `blockingRuns` for the same branch. */
export const LISTING_REUSE_MS = 10_000;

/** The words of the annotation GitHub writes on a job that hit its own `timeout-minutes`. */
const TIME_LIMIT_SENTENCE = 'has exceeded the maximum execution time';

/** One job of a run's `jobs` reading. */
type ShaRunJob = NonNullable<ShaRun['jobs']>[number];

/** The sorted, distinct names of the jobs that concluded `failure` or `timed_out`. */
const failingJobNamesOf = (jobs: readonly GhJob[]): string[] =>
  [...new Set(jobs.filter((job) => FAILING_JOB_CONCLUSIONS.has(job.conclusion ?? '')).map((job) => job.name))].sort();

/** A GitHub Actions build port, with the whole refusal of its last in-process read. */
export interface GithubActionsBuild extends BuildPort {
  /** The kind, wait and message of the last in-process `runsForSha` refusal; null after an answer, and always null on the shell route. */
  lastHostRefusal(): HostRefusal | null;
}

/**
 * Reads the CI system whose runs live with GitHub Actions.
 *
 * A CONNECTOR, not an adapter with a branch. It holds this vendor's account,
 * this vendor's token and this vendor's window, and it never sees another CI
 * connector's — which is why it is a file rather than a `case`.
 *
 * IT SHELLS TO `plot-host.sh`, which stays the ONE place that talks to a host
 * CLI. `gh` is not invoked here: the script already carries the exit-code
 * contract this layer reads, and a connector calling the CLI directly would be
 * a second implementation of the mapping the script exists to hold.
 *
 * THE GATE IT INHERITED IS FIXED, AND ONE HALF OF IT REMAINS BY DESIGN.
 * `plot-host.sh`'s `runs` and `run-for-sha` arms gated on the GIT HOST rather
 * than the CI system until 2026-09-08, so on a repository whose code is not on
 * GitHub they printed nothing and this connector answered an empty list. They
 * now dispatch on the `CI` key this connector passes in `PLOT_CI`.
 *
 * A GITHUB REMOTE IS STILL REQUIRED, and that is a second condition rather
 * than the old one surviving: `gh run list` reads the runs of the repository
 * its remote names, so `CI: github-actions` on a Bitbucket remote names runs
 * nothing can reach. The script exits 4 there and this connector answers
 * `unaskable` — which is the true word, where the empty list was not.
 *
 * GIVEN A CLIENT, `runsForSha` asks GitHub's API in this process instead of
 * `plot-host.sh runs-for-sha`, with the requests `gh run list` sends, and
 * picks the commit's runs with `runsForShaOf`. A refused request answers
 * `unaskable` with GitHub's message, the answer the script gives for a
 * failing `gh`, and records the whole refusal for `lastHostRefusal`. Every
 * other operation keeps the script, except `blockingRuns`, which picks the
 * unconcluded runs of other commits (`activeRunsOf`) from the same listing and
 * reuses a listing `runsForSha` fetched for the branch less than
 * {@link LISTING_REUSE_MS} ago.
 *
 * A declared `<workflow>/<job>` name makes `runsForSha` read that run's jobs
 * (one `GET /actions/runs/{id}/jobs` per run a declared name points into) and
 * add an entry per matching job. The entry carries the job's status,
 * conclusion and end, and its run's start (the job's own start where the run
 * reports none), so a duration measured over it covers the whole run and not
 * only a job that waits on the others. The same jobs read gives the run's own
 * entry its `failingJobs` where the run concluded `failure`; a run whose jobs
 * are not read carries none. The shell route reads no jobs, so a job name has
 * no entry there and folds as `unknown`.
 *
 * A run on the commit that concluded `failure` or `cancelled` carries `jobs`:
 * per job its name, conclusion, start, end, every step's conclusion in `steps`
 * and its name at the same index in `stepNames`. That costs one jobs request
 * per such run, shared with the declared-name read of the same run, and none
 * for a run that passed or is still going. A job that concluded `cancelled`
 * costs one `GET /check-runs/{id}/annotations` more, and carries
 * `exceededTimeLimit`: `true` where an annotation says the job "has exceeded
 * the maximum execution time", `false` where none does, and absent where the
 * annotations read was refused. A refused jobs read answers `unaskable` and
 * records the refusal for `lastHostRefusal`.
 *
 * @param context - where the scripts and the repository are.
 * @param api - the in-process GitHub client; absent, every read runs the script.
 * @returns a `BuildPort` backed by this vendor's connector.
 */
export const buildActions = (context: ShellContext, api?: GithubApi): GithubActionsBuild => {
  const reads = buildReads({ context, system: SYSTEM }, { PLOT_CI: SYSTEM });
  const runs = api === undefined ? null : githubRuns(api);
  let hostRefusal: HostRefusal | null = null;
  let inProcessRefusal: string | null = null;
  let lastWasInProcess = false;
  let lastListing: { branch: string; runs: readonly GhRun[]; at: number } | null = null;

  /** One job as `ShaRun.jobs` holds it; a cancelled job also asks its annotations for the time-limit sentence. */
  const shaRunJobOf = async (job: GhJob): Promise<ShaRunJob> => {
    const read: ShaRunJob = {
      name: job.name,
      conclusion: job.conclusion,
      startedAt: job.startedAt === '' ? null : job.startedAt,
      completedAt: job.completedAt === '' ? null : job.completedAt,
      steps: job.steps.map((step) => step.conclusion),
      stepNames: job.steps.map((step) => step.name),
    };
    if (job.conclusion !== 'cancelled' || job.id === null) return read;
    const said = await (runs as GithubRuns).annotations(job.id);
    if (!said.ok) return read;
    return { ...read, exceededTimeLimit: said.messages.some((message) => message.includes(TIME_LIMIT_SENTENCE)) };
  };

  const runsForShaInProcess = async (
    branch: string,
    sha: string,
    declared: readonly string[],
  ): Promise<PortResult<readonly WorkflowShaRun[]>> => {
    lastWasInProcess = true;
    const asked = await (runs as GithubRuns).list(branch);
    if (!asked.ok) {
      hostRefusal = asked.refusal;
      inProcessRefusal = asked.refusal.said;
      return unaskable(asked.refusal.said);
    }
    lastListing = { branch, runs: asked.runs, at: Date.now() };
    const rows: WorkflowShaRun[] = runsForShaOf(asked.runs, sha).map(workflowShaRunOf);
    const jobRows: WorkflowShaRun[] = [];
    const ofSha = asked.runs.filter((one) => one.headSha === sha);
    for (const [index, run] of ofSha.entries()) {
      const row = rows[index];
      if (row === undefined || run.databaseId === undefined) continue;
      const flow = run.workflowName ?? '';
      const wanted =
        flow === '' ? [] : declared.filter((name) => name.startsWith(`${flow}/`) && !rows.some((one) => one.workflow === name));
      const ended = JOBS_READ_CONCLUSIONS.has(row.conclusion ?? '');
      if (wanted.length === 0 && !ended) continue;
      const jobs = await (runs as GithubRuns).jobs(run.databaseId);
      if (!jobs.ok) {
        hostRefusal = jobs.refusal;
        inProcessRefusal = jobs.refusal.said;
        return unaskable(jobs.refusal.said);
      }
      if (wanted.length > 0 && row.conclusion === 'failure') {
        row.failingJobs = failingJobNamesOf(jobs.jobs);
      }
      if (ended) row.jobs = await Promise.all(jobs.jobs.map(shaRunJobOf));
      for (const name of wanted) {
        const job = jobs.jobs.find((one) => `${flow}/${one.name}` === name);
        if (job === undefined) continue;
        jobRows.push({
          sha,
          workflow: name,
          status: job.status,
          conclusion: job.conclusion,
          url: job.url,
          startedAt: Date.parse(run.startedAt) > 0 ? run.startedAt : job.startedAt,
          ...(job.completedAt === '' ? {} : { completedAt: job.completedAt }),
        });
      }
    }
    hostRefusal = null;
    inProcessRefusal = null;
    return answered([...rows, ...jobRows]);
  };

  const blockingRunsInProcess = async (branch: string, headSha: string): Promise<PortResult<readonly BlockingRun[]>> => {
    lastWasInProcess = true;
    const held = lastListing;
    if (held !== null && held.branch === branch && Date.now() - held.at < LISTING_REUSE_MS) {
      inProcessRefusal = null;
      return answered(activeRunsOf(held.runs, headSha));
    }
    const asked = await (runs as GithubRuns).list(branch);
    if (!asked.ok) {
      hostRefusal = asked.refusal;
      inProcessRefusal = asked.refusal.said;
      return unaskable(asked.refusal.said);
    }
    lastListing = { branch, runs: asked.runs, at: Date.now() };
    hostRefusal = null;
    inProcessRefusal = null;
    return answered(activeRunsOf(asked.runs, headSha));
  };

  /** Runs one script read, after which `lastRefusal` reads the script's refusal again. */
  const scripted = <T>(call: () => Promise<T>): Promise<T> => {
    lastWasInProcess = false;
    return call();
  };

  return {
    system: (): BuildSystem => SYSTEM,

    runs: (branch, limit): Promise<PortResult<readonly BuildRun[]>> => scripted(() => reads.runs(branch, limit)),

    runForSha: (branch, sha, limit): Promise<PortResult<ShaRun | null>> =>
      scripted(() => reads.runForSha(branch, sha, limit)),

    runsForSha: (branch, sha, declared = []): Promise<PortResult<readonly WorkflowShaRun[]>> =>
      runs === null ? scripted(() => reads.runsForSha(branch, sha)) : runsForShaInProcess(branch, sha, declared),

    blockingRuns: (branch, headSha): Promise<PortResult<readonly BlockingRun[]>> =>
      runs === null ? scripted(() => reads.blockingRuns(branch, headSha)) : blockingRunsInProcess(branch, headSha),

    rerunFailed: (branch, sha): Promise<PortResult<null>> => scripted(() => reads.rerunFailed(branch, sha)),

    rerunAll: (branch, sha): Promise<PortResult<null>> => scripted(() => reads.rerunAll(branch, sha)),

    limit: (): Promise<PortResult<readonly LimitReading[]>> => scripted(() => reads.limit()),

    lastRefusal: (): string | null => (lastWasInProcess ? inProcessRefusal : reads.lastRefusal()),

    lastHostRefusal: (): HostRefusal | null => hostRefusal,
  };
};
