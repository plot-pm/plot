import { describe, expect, it } from 'vitest';

import { buildActions } from '../src/adapters/build/build-actions.ts';
import type { GithubAnswer, GithubApi, GithubRequest } from '../src/adapters/host/github-api.ts';
import type { ShellContext } from '../src/adapters/scripts.ts';
import type { ShaRun } from '../src/entities/build.ts';
import { runFailureCause, type RunFailureReadings } from '../src/rules/run-failure-cause.ts';
import {
  RUN_46899555051,
  RUN_47236711883,
  RUN_47238382825_ATTEMPT_1,
  RUN_47238382825_ATTEMPT_2,
} from './fixtures/runner-failure-runs.ts';

const CONTEXT: ShellContext = { repoRoot: '/nonexistent', scriptDir: '/nonexistent' };
const SHA = 'c'.repeat(40);
const READINGS: RunFailureReadings = {
  runnerSteps: ['Install Playwright system packages'],
  aggregateSteps: ['Require the selected jobs'],
};
const TIME_LIMIT = 'The job has exceeded the maximum execution time of 4m0s';

const reply = (body: unknown): GithubAnswer => ({ ok: true, reply: { status: 200, headers: {}, body } }) as GithubAnswer;
const refused = (said: string): GithubAnswer =>
  ({ ok: false, refusal: { kind: 'failed', said }, reply: { status: 502, headers: {}, body: null } }) as GithubAnswer;

type Job = NonNullable<ShaRun['jobs']>[number];

/** A recorded job as `GET /actions/runs/{id}/jobs` sends it; its id is `base + index`. */
const restJob = (job: Job, id: number): Record<string, unknown> => ({
  id,
  name: job.name,
  status: 'completed',
  conclusion: job.conclusion,
  html_url: `job-${String(id)}`,
  started_at: job.startedAt ?? null,
  completed_at: job.completedAt ?? null,
  steps: job.steps.map((conclusion, index) => ({
    name: job.stepNames?.[index],
    status: conclusion === null ? 'queued' : 'completed',
    conclusion,
    number: index + 1,
  })),
});

interface Run {
  readonly id: number;
  readonly conclusion: string | null;
  readonly status?: string;
  readonly jobs?: readonly Record<string, unknown>[];
}

/** A client over one commit's runs that records every path it is asked. */
const clientOver = (
  runs: readonly Run[],
  options: { annotations?: (checkRunId: number) => GithubAnswer; jobs?: (runId: number) => GithubAnswer | null } = {},
): { api: GithubApi; asked: string[] } => {
  const asked: string[] = [];
  const api = {
    origin: { host: 'github.com', slug: 'o/r' },
    request: async (request: GithubRequest): Promise<GithubAnswer> => {
      asked.push(request.path);
      const annotation = /\/check-runs\/(\d+)\/annotations/.exec(request.path);
      if (annotation !== null) return (options.annotations ?? (() => reply([])))(Number(annotation[1]));
      const jobs = /\/actions\/runs\/(\d+)\/jobs/.exec(request.path);
      if (jobs !== null) {
        const id = Number(jobs[1]);
        return options.jobs?.(id) ?? reply({ jobs: runs.find((run) => run.id === id)?.jobs ?? [] });
      }
      if (request.path.includes('/actions/workflows')) return reply({ total_count: 1, workflows: [{ id: 1, name: 'CI' }] });
      return reply({
        workflow_runs: runs.map((run) => ({
          id: run.id,
          workflow_id: 1,
          head_sha: SHA,
          status: run.status ?? 'completed',
          conclusion: run.conclusion,
          run_started_at: '2026-12-04T00:44:58Z',
          html_url: `run-${String(run.id)}`,
        })),
      });
    },
  } as unknown as GithubApi;
  return { api, asked };
};

const jobsAsked = (asked: readonly string[]): string[] => asked.filter((path) => path.includes('/jobs'));
const annotationsAsked = (asked: readonly string[]): string[] => asked.filter((path) => path.includes('/annotations'));

describe('buildActions.runsForSha — a replay of the recorded runs', () => {
  it.each([
    ['47238382825 attempt 1', RUN_47238382825_ATTEMPT_1],
    ['47238382825 attempt 2', RUN_47238382825_ATTEMPT_2],
    ['46899555051', RUN_46899555051],
    ['47236711883', RUN_47236711883],
  ])('run %s reads as the shape runFailureCause answers runner for', async (_label, recorded) => {
    const recordedJobs = recorded.jobs ?? [];
    const base = 1000;
    const timed = new Set(recordedJobs.flatMap((job, index) => (job.exceededTimeLimit === true ? [base + index] : [])));
    const { api } = clientOver([{ id: 7, conclusion: recorded.conclusion, jobs: recordedJobs.map((job, index) => restJob(job, base + index)) }], {
      annotations: (id) => reply([{ message: timed.has(id) ? TIME_LIMIT : 'Process completed with exit code 1.' }]),
    });

    const read = await buildActions(CONTEXT, api).runsForSha('main', SHA);

    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const [run] = read.value;
    expect(runFailureCause(read.value, READINGS)).toBe('runner');
    expect(run?.jobs?.map((job) => [job.name, job.conclusion, job.steps, job.stepNames])).toEqual(
      recordedJobs.map((job) => [job.name, job.conclusion, job.steps, job.stepNames]),
    );
    expect(run?.jobs?.flatMap((job) => (job.exceededTimeLimit === true ? [job.name] : []))).toEqual(
      recordedJobs.flatMap((job) => (job.exceededTimeLimit === true ? [job.name] : [])),
    );
  });
});

const step = (name: string, conclusion: string | null): Record<string, unknown> => ({ name, conclusion });
const failedJob = { id: 11, name: 'unit', status: 'completed', conclusion: 'failure', html_url: 'j11', started_at: 't0', completed_at: 't1', steps: [step('Set up job', 'success'), step('Unit tests', 'failure'), step('Lint', null), step('Complete job', 'success')] };
const cancelledJob = { id: 12, name: 'gates', status: 'completed', conclusion: 'cancelled', html_url: 'j12', started_at: 't0', completed_at: 't1', steps: [step('Set up job', 'success'), step('Gate', 'cancelled')] };

describe('buildActions.runsForSha — which runs it reads', () => {
  const head: readonly Run[] = [
    { id: 1, conclusion: 'success', jobs: [] },
    { id: 2, conclusion: 'failure', jobs: [failedJob] },
    { id: 3, conclusion: null, status: 'in_progress', jobs: [] },
  ];

  it('asks one jobs request for a head with a passed, a failed and a running run, and no annotation for a failed job', async () => {
    const { api, asked } = clientOver(head);
    const read = await buildActions(CONTEXT, api).runsForSha('main', SHA);
    expect(read.ok).toBe(true);
    expect(jobsAsked(asked)).toEqual(['/repos/o/r/actions/runs/2/jobs?per_page=100']);
    expect(annotationsAsked(asked)).toEqual([]);
  });

  it('puts jobs only on the failed run, with skipped and unconcluded steps in their place', async () => {
    const { api } = clientOver(head);
    const read = await buildActions(CONTEXT, api).runsForSha('main', SHA);
    expect(read.ok && read.value.map((run) => run.jobs)).toEqual([
      undefined,
      [
        {
          name: 'unit',
          conclusion: 'failure',
          startedAt: 't0',
          completedAt: 't1',
          steps: ['success', 'failure', null, 'success'],
          stepNames: ['Set up job', 'Unit tests', 'Lint', 'Complete job'],
        },
      ],
      undefined,
    ]);
  });

  it('reads a run that was cancelled, and asks one annotation request for its cancelled job', async () => {
    const { api, asked } = clientOver([{ id: 4, conclusion: 'cancelled', jobs: [cancelledJob, { ...failedJob, id: 13 }] }], {
      annotations: () => reply([{ message: TIME_LIMIT }]),
    });
    const read = await buildActions(CONTEXT, api).runsForSha('main', SHA);
    expect(annotationsAsked(asked)).toEqual(['/repos/o/r/check-runs/12/annotations?per_page=100']);
    expect(read.ok && read.value[0]?.jobs?.map((job) => [job.name, job.exceededTimeLimit])).toEqual([
      ['gates', true],
      ['unit', undefined],
    ]);
  });

  it('reads a cancelled job whose annotations name no time limit as not exceeding it', async () => {
    const { api } = clientOver([{ id: 4, conclusion: 'cancelled', jobs: [cancelledJob] }], {
      annotations: () => reply([{ message: 'The operation was canceled.' }]),
    });
    const read = await buildActions(CONTEXT, api).runsForSha('main', SHA);
    expect(read.ok && read.value[0]?.jobs?.[0]?.exceededTimeLimit).toBe(false);
  });

  it('reads a run and its declared job once, where the run is both declared and failed', async () => {
    const { api, asked } = clientOver([{ id: 2, conclusion: 'failure', jobs: [failedJob] }]);
    const read = await buildActions(CONTEXT, api).runsForSha('main', SHA, ['CI/unit']);
    expect(jobsAsked(asked)).toHaveLength(1);
    expect(read.ok && read.value.map((run) => [run.workflow, run.failingJobs, run.jobs?.length])).toEqual([
      ['CI', ['unit'], 1],
      ['CI/unit', undefined, undefined],
    ]);
  });
});

describe('buildActions.runsForSha — a refused read', () => {
  it('answers unaskable on a refused jobs read and records the refusal', async () => {
    const { api } = clientOver([{ id: 2, conclusion: 'failure', jobs: [failedJob] }], { jobs: () => refused('Bad Gateway') });
    const build = buildActions(CONTEXT, api);
    const read = await build.runsForSha('main', SHA);
    expect(read).toEqual({ ok: false, why: 'unaskable', reason: 'Bad Gateway' });
    expect(build.lastHostRefusal()).toEqual({ kind: 'failed', said: 'Bad Gateway' });
    expect(build.lastRefusal()).toBe('Bad Gateway');
  });

  it('answers on a refused annotations read and leaves the time limit unread', async () => {
    const { api } = clientOver([{ id: 4, conclusion: 'cancelled', jobs: [cancelledJob] }], {
      annotations: () => refused('Bad Gateway'),
    });
    const build = buildActions(CONTEXT, api);
    const read = await build.runsForSha('main', SHA);
    expect(read.ok).toBe(true);
    const job = read.ok ? read.value[0]?.jobs?.[0] : undefined;
    expect(job?.name).toBe('gates');
    expect(job !== undefined && 'exceededTimeLimit' in job).toBe(false);
    expect(build.lastHostRefusal()).toBeNull();
  });
});
