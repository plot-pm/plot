import { describe, expect, it } from 'vitest';

import { buildActions } from '../src/adapters/build/build-actions.js';
import type { GithubAnswer, GithubApi, GithubRequest } from '../src/adapters/host/github-api.js';
import type { ShellContext } from '../src/adapters/scripts.js';

const FIRST_RED = '35539a20c'.padEnd(40, '0');
const LATER_RED = '501d32861'.padEnd(40, '0');

const reply = (body: unknown): GithubAnswer => ({ ok: true, reply: { status: 200, headers: {}, body } }) as GithubAnswer;

const job = (name: string, conclusion: string): Record<string, string> => ({
  name,
  status: 'completed',
  conclusion,
  html_url: `job-${name}`,
  started_at: '2026-11-06T10:00:10Z',
  completed_at: '2026-11-06T10:16:10Z',
});

/** Two failed runs of the one `CI` workflow, each failing in another job. */
const api = {
  origin: { host: 'github.com', slug: 'o/r' },
  request: async (request: GithubRequest): Promise<GithubAnswer> => {
    if (request.path.includes('/runs/1/jobs')) return reply({ jobs: [job('board-integration', 'failure'), job('validate', 'failure')] });
    if (request.path.includes('/runs/2/jobs')) return reply({ jobs: [job('ports-real-state', 'failure'), job('validate', 'failure')] });
    if (request.path.includes('/actions/workflows')) return reply({ total_count: 1, workflows: [{ id: 1, name: 'CI' }] });
    return reply({
      workflow_runs: [
        { id: 2, workflow_id: 1, head_sha: LATER_RED, status: 'completed', conclusion: 'failure', run_started_at: '2026-11-06T10:43:00Z', html_url: 'run-2' },
        { id: 1, workflow_id: 1, head_sha: FIRST_RED, status: 'completed', conclusion: 'failure', run_started_at: '2026-11-06T10:18:00Z', html_url: 'run-1' },
      ],
    });
  },
} as unknown as GithubApi;

const CONTEXT: ShellContext = { repoRoot: '/nonexistent', scriptDir: '/nonexistent' };

describe('buildActions.runsForSha — failing job names under one declared check', () => {
  it("names a failed run's failing jobs on its own entry, sorted, so two failures of one workflow differ", async () => {
    const build = buildActions(CONTEXT, api);
    const first = await build.runsForSha('main', FIRST_RED, ['CI/validate']);
    const later = await build.runsForSha('main', LATER_RED, ['CI/validate']);
    expect(first.ok && first.value.map((run) => [run.workflow, run.failingJobs])).toEqual([
      ['CI', ['board-integration', 'validate']],
      ['CI/validate', undefined],
    ]);
    expect(later.ok && later.value[0]?.failingJobs).toEqual(['ports-real-state', 'validate']);
  });

  it('carries no failing jobs where no declared job name points into the run', async () => {
    const read = await buildActions(CONTEXT, api).runsForSha('main', FIRST_RED, ['CI']);
    expect(read.ok && read.value.map((run) => run.failingJobs)).toEqual([undefined]);
  });
});

describe('buildActions.runsForSha — a run that did not fail', () => {
  const green = {
    origin: { host: 'github.com', slug: 'o/r' },
    request: async (request: GithubRequest): Promise<GithubAnswer> => {
      if (request.path.includes('/jobs')) return reply({ jobs: [job('validate', 'success'), job('census', 'timed_out')] });
      if (request.path.includes('/actions/workflows')) return reply({ total_count: 1, workflows: [{ id: 1, name: 'CI' }] });
      return reply({
        workflow_runs: [
          { id: 3, workflow_id: 1, head_sha: FIRST_RED, status: 'completed', conclusion: 'success', run_started_at: '2026-11-06T10:18:00Z', html_url: 'run-3' },
        ],
      });
    },
  } as unknown as GithubApi;

  it('carries no failing jobs on a run that concluded success', async () => {
    const read = await buildActions(CONTEXT, green).runsForSha('main', FIRST_RED, ['CI/validate']);
    expect(read.ok && read.value.map((run) => run.failingJobs)).toEqual([undefined, undefined]);
  });
});
