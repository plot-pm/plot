import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { bitbucketApi } from '@plot-pm/domain/adapters/host/bitbucket-api';
import { githubApi } from '@plot-pm/domain/adapters/host/github-api';
import { githubIssueList } from '@plot-pm/domain/adapters/host/github-issue-list';
import { githubPrListing } from '@plot-pm/domain/adapters/host/github-pr-listing';
import { githubRuns } from '@plot-pm/domain/adapters/host/github-runs';
import { jiraApi } from '@plot-pm/domain/adapters/tracker/jira-api';

import {
  buildSandbox,
  CENSUS_JENKINS_INSTANCE,
  CENSUS_TOKEN,
  describeSize,
  JENKINS_ENV_VARS,
  type Sandbox,
} from './sandbox.ts';

const open: Sandbox[] = [];

afterEach(async () => {
  for (const box of open.splice(0)) await box.remove();
});

const sandbox = async (...args: Parameters<typeof buildSandbox>): Promise<Sandbox> => {
  const box = await buildSandbox(...args);
  open.push(box);
  return box;
};

const host = (box: Sandbox, ...args: string[]): string =>
  execFileSync('bash', [join(box.scriptsDir, 'plot-host.sh'), ...args], {
    cwd: box.repo,
    env: box.env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

describe('the census sandbox', () => {
  it('states its fixture size', () => {
    expect(describeSize({ host: 'github', desks: 3, openPrs: 5 })).toBe('host=github desks=3 open-prs=5');
  });

  it('answers plot-host.sh pr-list on GitHub from the stub gh, with every open PR', async () => {
    const box = await sandbox({ host: 'github', desks: 0, openPrs: 5 });

    expect(host(box, 'backend').trim()).toBe('github');
    const rows = host(box, 'pr-list', '--state', 'open', '--rich').trim().split('\n').map((l) => JSON.parse(l));

    expect(rows.map((r) => r.number)).toEqual([1, 2, 3, 4, 5]);
    expect(rows[0]).toMatchObject({ head: 'feature/census-slice-1', checks: 'pending' });
    expect(readFileSync(box.stubLog, 'utf8')).toMatch(/^gh pr list --state open/m);
  });

  it('turns a PR green by rewriting its answer file', async () => {
    const box = await sandbox({ host: 'github', desks: 0, openPrs: 1 });
    const { githubPr } = await import('./sandbox.ts');
    const sha = box.git(box.repo, 'rev-parse', 'HEAD');
    box.answer('gh', 'pr-list-open', [githubPr(1, 'feature/census-slice-1', sha, 'SUCCESS')]);

    const [row] = host(box, 'pr-list', '--state', 'open', '--rich').trim().split('\n').map((l) => JSON.parse(l));

    expect(row).toMatchObject({ number: 1, checks: 'green' });
  });

  it('answers plot-host.sh pr-list on Bitbucket from the stub bb', async () => {
    const box = await sandbox({ host: 'bitbucket', desks: 0, openPrs: 5 });

    expect(host(box, 'backend').trim()).toBe('bitbucket');
    const out = host(box, 'pr-list', '--state', 'open').trim();

    expect(out.split('\n')).toHaveLength(5);
    expect(readFileSync(box.stubLog, 'utf8')).toMatch(/^bb /m);
  });

  it('answers the Bitbucket fixture tracker, Jira, from the stub curl', async () => {
    const box = await sandbox({ host: 'bitbucket', desks: 0, openPrs: 0 });

    host(box, 'issue-list', '--state', 'open');

    expect(readFileSync(box.stubLog, 'utf8')).toContain(`${box.api?.url}/rest/api/2/search`);
    expect(box.env['PLOT_JIRA_BASE_URL']).toBe(box.api?.url);
  });

  it('counts one stub-server request per in-process Jira page, answered from the curl stub answer files', async () => {
    const box = await sandbox({ host: 'bitbucket', desks: 0, openPrs: 0 });
    const page = { issues: [{ key: 'CEN-1', fields: { summary: 'one' } }], isLast: true };
    writeFileSync(join(box.fixtures, 'jira', '_rest_api_2_search_jql.json'), `${JSON.stringify(page)}\n`);
    const api = jiraApi({ repoRoot: box.repo, baseUrl: 'https://jira.census.invalid', env: box.env });
    const read = { method: 'GET' as const, path: '/rest/api/2/search/jql', query: { jql: 'project IN (CEN)' }, label: 'open issues' };

    const first = await api.request(read);
    const second = await api.request(read);

    expect(first.ok && first.reply.body).toEqual(page);
    expect(second.ok).toBe(true);
    expect(box.api?.count('/rest/api/2/search/jql')).toBe(2);
    const empty = await api.request({ method: 'GET', path: '/rest/api/2/serverInfo', label: 'server' });
    expect(empty.ok && empty.reply.body).toEqual({ issues: [], isLast: true, total: 0 });
    const refused = await jiraApi({ repoRoot: box.repo, env: { ...box.env, JIRA_API_TOKEN: 'not-the-fixture' } }).request(read);
    expect(refused.ok || refused.refusal.kind).toBe('auth');
  });

  it('holds each desk with a live stub worker whose pid is in .plot-worker.pid, and stops each one', async () => {
    const box = await sandbox({ host: 'github', desks: 3, openPrs: 5 });

    expect(box.desks).toHaveLength(3);
    for (const desk of box.desks) {
      expect(readFileSync(join(desk.worktree, '.plot-worker.pid'), 'utf8').trim()).toBe(String(desk.worker.pid));
      expect(() => process.kill(desk.worker.pid, 0)).not.toThrow();
    }

    const codes = await Promise.all(box.desks.map((d) => d.worker.stop()));

    expect(codes).toEqual([0, 0, 0]);
  });

  it('counts one stub-server request per in-process read, under the fixture GH_TOKEN, and asks no account', async () => {
    const box = await sandbox({ host: 'github', desks: 0, openPrs: 1 });
    const api = githubApi({ origin: box.origin, env: box.env });
    const read = { method: 'POST' as const, path: '/graphql', body: { query: '{}' }, label: 'graphql' };

    expect(box.env['GH_TOKEN']).toBe(CENSUS_TOKEN);
    expect(box.env['GITHUB_API_URL']).toBe(box.api?.url);
    expect((await api.request(read)).ok).toBe(true);
    expect(box.api?.count('/graphql')).toBe(1);
    expect((await api.request(read)).ok).toBe(true);

    expect(box.api?.count('/graphql')).toBe(2);
    expect(box.api?.count('/user')).toBe(0);
    expect(box.api?.requests().every((r) => r.authorization === `Bearer ${CENSUS_TOKEN}`)).toBe(true);
  });

  it('answers the in-process reads from the stub gh answer files, so both transports read one fixture', async () => {
    const box = await sandbox({ host: 'github', desks: 0, openPrs: 3 });
    const api = githubApi({ origin: box.origin, env: box.env });
    const shell = (args: string[]) =>
      host(box, 'pr-list', ...args).trim().split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as Record<string, unknown>);
    const pick = (rows: readonly Record<string, unknown>[]) => rows.map((r) => [r['number'], r['head'], r['state'], r['checks'] ?? null]);
    for (const query of [
      { state: 'open' as const, rich: true, limit: 100 },
      { state: 'all' as const, limit: 100 },
      { state: 'all' as const, rich: true, limit: 100, since: '2025-12-31T00:00:00Z' },
      { state: 'merged' as const, limit: 500 },
    ]) {
      const args = ['--state', query.state, ...(query.rich ? ['--rich'] : []), '--limit', String(query.limit), ...(query.since ? ['--since', query.since] : [])];
      const listed = await githubPrListing(api).prListing(query);
      expect(listed.answer).toBe('answered');
      expect(listed.rows).toHaveLength(query.state === 'merged' ? 0 : 3);
      expect(pick(listed.rows as unknown as Record<string, unknown>[])).toEqual(pick(shell(args)));
    }
    const issues = await githubIssueList(api).list({ state: 'open' }, 100);
    expect(issues.ok && issues.issues).toEqual([]);
    const runs = await githubRuns(api).list('main');
    expect(runs.ok && runs.runs.map((r) => [r.headSha, r.conclusion, r.workflowName])).toEqual([[box.git(box.repo, 'rev-parse', 'main'), 'success', 'CI']]);
  });

  it('answers a request with another token 401, and points no GitHub client at the Bitbucket fixture', async () => {
    const box = await sandbox({ host: 'github', desks: 0, openPrs: 0 });
    const api = githubApi({ origin: box.origin, env: { ...box.env, GH_TOKEN: 'not-the-fixture' } });

    const answer = await api.request({ method: 'POST', path: '/graphql', body: {}, label: 'graphql' });

    expect(answer.ok || answer.refusal.kind).toBe('auth');
    const bitbucket = await sandbox({ host: 'bitbucket', desks: 0, openPrs: 0 });
    expect(bitbucket.env['GITHUB_API_URL']).toBeUndefined();
    expect(box.env['PLOT_JIRA_BASE_URL']).toBeUndefined();
    expect(box.env['BITBUCKET_API_BASE']).toBeUndefined();
  });

  it('counts one stub-server request per in-process Bitbucket page, from the stub bb answer files', async () => {
    const box = await sandbox({ host: 'bitbucket', desks: 0, openPrs: 5 });
    const api = bitbucketApi({ origin: 'git@bitbucket.org:census/fixture.git', env: box.env });
    const page = { method: 'GET' as const, path: '/repositories/{ws}/{repo}/pullrequests?state=OPEN&pagelen=50', label: 'pr-list state=OPEN' };
    const path = '/2.0/repositories/census/fixture/pullrequests';

    expect(box.env['BITBUCKET_API_BASE']).toBe(`${box.api?.url}/2.0`);
    expect(await api.credentialSource()).toBe('environment');
    const first = await api.request(page);
    expect(first.ok && (first.reply.body as { values: unknown[] }).values).toHaveLength(5);
    expect(box.api?.count(path)).toBe(1);
    const branch = await api.request({
      ...page,
      path: `/repositories/{ws}/{repo}/pullrequests?q=${encodeURIComponent('state="OPEN" AND source.branch.name="feature/census-slice-2"')}&pagelen=50`,
    });
    expect(branch.ok && (branch.reply.body as { values: Array<{ id: number }> }).values.map((v) => v.id)).toEqual([2]);
    expect(box.api?.count(path)).toBe(2);
    const none = await api.request({ ...page, path: '/repositories/{ws}/{repo}/pullrequests?state=MERGED&pagelen=50' });
    expect(none.ok && none.reply.body).toEqual({ values: [], size: 0, pagelen: 50 });
    expect(box.api?.count(path)).toBe(3);

    const refused = await bitbucketApi({ origin: 'git@bitbucket.org:census/fixture.git', env: { ...box.env, BB_TOKEN: 'not-the-fixture' } }).request(page);
    expect(refused.ok || refused.refusal.kind).toBe('auth');
  });

  it('removes its root by name', async () => {
    const box = await buildSandbox({ host: 'github', desks: 1, openPrs: 0 });

    await box.remove();

    expect(existsSync(box.root)).toBe(false);
  });
});

const jen = (box: Sandbox, ...args: string[]): string =>
  execFileSync('jen', args, { cwd: box.repo, env: box.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const JENKINS = { host: 'bitbucket', desks: 3, openPrs: 5, ci: 'jenkins' } as const;

describe('the Jenkins census sandbox', () => {
  it('states ci in its fixture size', () => {
    expect(describeSize(JENKINS)).toBe('host=bitbucket ci=jenkins desks=3 open-prs=5');
  });

  it('pins the Jenkins environment and drops every variable that would hide a missing store', async () => {
    const before = Object.fromEntries(JENKINS_ENV_VARS.map((k) => [k, process.env[k]]));
    JENKINS_ENV_VARS.forEach((k) => (process.env[k] = 'leaked'));
    try {
      const box = await sandbox(JENKINS);
      for (const key of JENKINS_ENV_VARS) expect(box.env[key]).toBeUndefined();
      expect(box.env['JEN_URL']).toMatch(/\/jenkins$/);
      expect(box.env['JEN_REALM_URL']).toMatch(/\/realm$/);
      expect(box.env['XDG_CONFIG_HOME']).toBeDefined();
      expect(box.env['JEN_CONFIG_DIR']).toBeDefined();
      const blob = join(String(box.env['XDG_CONFIG_HOME']), 'jen', 'keycloak-token.secret');
      expect(JSON.parse(readFileSync(blob, 'utf8'))).toMatchObject({ expires_at: 1 });
    } finally {
      JENKINS_ENV_VARS.forEach((k) => (before[k] === undefined ? delete process.env[k] : (process.env[k] = before[k])));
    }
  });

  it('leaves the Jenkins environment out of a fixture with no ci', async () => {
    const box = await sandbox({ host: 'bitbucket', desks: 0, openPrs: 1 });
    for (const key of ['JEN_URL', 'JEN_REALM_URL', 'JEN_CONFIG_DIR']) expect(box.env[key]).toBeUndefined();
  });

  it('answers each run with the first PR built and green, and the others not built', async () => {
    const box = await sandbox(JENKINS);
    const job = (n: number): string => `/job/team/job/portal/job/feature%2Fcensus-slice-${n}/api/json?tree=builds[number]`;
    const first = JSON.parse(jen(box, '-I', CENSUS_JENKINS_INSTANCE, 'api', job(1))) as { builds: { result: string; actions: { lastBuiltRevision?: { SHA1: string } }[] }[] };
    expect(first.builds[0]?.result).toBe('SUCCESS');
    expect(first.builds[0]?.actions[1]?.lastBuiltRevision?.SHA1).toMatch(/^[0-9a-f]{40}$/);
    expect(JSON.parse(jen(box, '-I', CENSUS_JENKINS_INSTANCE, 'api', job(2)))).toEqual({ _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', builds: [] });
  });

  it('prints null for a path it holds no answer for, as the recorded jen does', async () => {
    const box = await sandbox(JENKINS);
    expect(jen(box, 'api', '/job/none/api/json').trim()).toBe('null');
  });

  it('prints the shapes the recorded jen prints', async () => {
    const box = await sandbox(JENKINS);
    const recorded = JSON.parse(
      readFileSync(resolve(__dirname, '../../../domain/corpus/fixtures/jenkins-reads/jen-outputs.json'), 'utf8'),
    ) as { cases: { name: string; stdout: string }[] };
    const out = (name: string): string => recorded.cases.find((c) => c.name === name)?.stdout ?? '';
    const labels = (text: string): string[] => text.split('\n').map((l) => l.split(':')[0] ?? '').filter((l) => /^[A-Z][A-Za-z ]+$/.test(l));
    expect(labels(jen(box, 'auth', 'status'))).toEqual(labels(out('auth-ok')));
    const keys = (text: string): string[] => Object.keys(JSON.parse(text) as object).sort();
    expect(keys(jen(box, 'job', 'view', 'team/portal', '--json'))).toEqual(keys(out('view-multibranch')));
    const row = (text: string): string[] => Object.keys((JSON.parse(text) as object[])[0] ?? {}).sort();
    expect(row(jen(box, 'job', 'list', 'team/portal', '--json'))).toEqual(row(out('list-multibranch')));
  });
});
