#!/usr/bin/env node
/**
 * Records the fixtures `bitbucket-pr-listing.corpus.test.ts` reads.
 *
 * For each case it runs `plot-host.sh pr-list` with a stub `bb` on `PATH`.
 * The stub answers `bb api <path>` from a generated dataset the way
 * Bitbucket Cloud pages it: `pagelen` rows a page, a `size` of all matches,
 * and a `next` link on the base `https://api.bitbucket.org/2.0` until the
 * last page. It answers `bb api .../commit/<sha>/statuses` from a generated
 * set of build statuses the same way. The recorder writes, per case:
 *
 * - `calls`: every `bb` argv `plot-host.sh` ran and the stdout the stub printed.
 *   The corpus serves these to `plot-host.sh` through a stub `bb`.
 * - `exchanges`: every request path the stub served, with `{ws}` and `{repo}`
 *   unresolved, and the page it answered. The corpus serves these to the
 *   in-process adapter over a stub HTTP server.
 *
 * It makes no network call and reads no credential. The checkout it runs in
 * has an `origin` that no `git fetch` can reach, so every open row reads
 * `mergeable: unknown` with the failed-fetch reason on both sides.
 *
 * Usage: node packages/domain/corpus/record-bitbucket-pr-listing.ts [case ...]
 */
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { BitbucketCall, BitbucketExchange } from '../test/fixtures/bitbucket-replay.ts';
import { INSTANCE, jenCallsIn, jenShim, jenkinsEnv, jenkinsRoutes, jenkinsScratch, realJen, startJenkins, type JenkinsSpec, type JenkinsSpecBuild } from './jenkins-listing.ts';
import type { JenkinsRecording } from './jenkins-listing-replay.ts';

const ROOT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const HOST = join(ROOT, 'skills/plot/scripts/plot-host.sh');
const OUT = join(ROOT, 'packages/domain/corpus/fixtures/bitbucket-pr-listing');
const OUT_JENKINS = join(ROOT, 'packages/domain/corpus/fixtures/bitbucket-pr-listing-jenkins');
const SLUG = 'plot-fixture/listing';
const BASE = 'https://api.bitbucket.org/2.0';

const sha = (n: number) => {
  let s = '';
  for (let i = 0; s.length < 40; i += 1) s += ((n * 2654435761 + i * 40503) >>> 0).toString(16);
  return s.slice(0, 40);
};
const stamp = (n: number) => new Date(Date.UTC(2026, 9, 1) + n * 3_600_000).toISOString().replace('Z', '123+00:00').replace('.000', '.');

/** One pull request as Bitbucket's `pullrequests` endpoint answers it. */
type BitbucketPullRequest = {
  type: string;
  id: number;
  title: string;
  state: string;
  draft?: boolean;
  updated_on: string;
  links: { html?: { href: string } };
  author: { nickname: string; display_name: string } | null;
  source: { branch: { name: string }; commit: { hash: string } | null };
  destination: { branch: { name: string } | null };
};

/** One pull request row of the dataset, in the shape {@link BitbucketPullRequest} names. */
const pr = (id: number, state: string): BitbucketPullRequest => {
  const row = {
    type: 'pullrequest',
    id,
    title: `Change ${id}${id % 9 === 0 ? ' "quoted" & <tagged>' : ''}`,
    state,
    draft: state === 'OPEN' && id % 7 === 0 ? true : id % 5 === 0 ? false : undefined,
    updated_on: stamp(id),
    links: id % 13 === 0 ? {} : { html: { href: `https://bitbucket.org/${SLUG}/pull-requests/${id}` } },
    author: id % 11 === 0 ? null : { nickname: `dev${id % 4}`, display_name: `Dev ${id % 4}` },
    source: { branch: { name: id % 17 === 0 ? `feature/ünïcode-${id}` : `feature/change-${id}` }, commit: id % 19 === 0 ? null : { hash: sha(id) } },
    destination: id % 23 === 0 ? { branch: null } : { branch: { name: id % 3 === 0 ? 'develop' : 'main' } },
  };
  return JSON.parse(JSON.stringify(row));
};
const range = (from: number, count: number, state: string) => Array.from({ length: count }, (_, i) => pr(from + i, state));
const DATASET = [...range(1, 9, 'OPEN'), ...range(100, 130, 'MERGED'), ...range(300, 5, 'DECLINED')];
// Two more rows on one branch, so a sweep over it holds several rows.
DATASET.push({ ...pr(400, 'MERGED'), source: { branch: { name: 'feature/change-5' }, commit: { hash: sha(400) } } });
DATASET.push({ ...pr(401, 'DECLINED'), source: { branch: { name: 'feature/change-5' }, commit: { hash: sha(401) } } });

/**
 * The build statuses of the open rows' head commits, keyed by head sha, as
 * Bitbucket's `commit/<sha>/statuses` answers them. Row 9 reads green, row 8
 * failing, row 7 pending, row 6 has none, row 5 holds 55 successful builds, a
 * `plot/review` status and a stopped build over two pages, and row 3 a key
 * whose newer build succeeded after an older one failed. A rich read names
 * rows 9 to 5 and reads rows 4 to 1 past the cap; the rich sweep names 3 and 7.
 */
const build = (_n: number, key: string, state: string, created: number) => ({ type: 'build', key, state, name: `build ${key}`, created_on: stamp(created), updated_on: stamp(created + 1) });
const STATUSES = {
  [sha(9)]: [build(9, 'ci/test', 'SUCCESSFUL', 20)],
  [sha(8)]: [build(8, 'ci/test', 'FAILED', 21), build(8, 'ci/lint', 'SUCCESSFUL', 22)],
  [sha(7)]: [build(7, 'ci/test', 'INPROGRESS', 23), build(7, 'ci/lint', 'SUCCESSFUL', 24)],
  [sha(6)]: [],
  [sha(5)]: [
    ...Array.from({ length: 55 }, (_, i) => build(5, `ci/job-${i}`, 'SUCCESSFUL', 30 + i)),
    build(5, 'plot/review', 'FAILED', 90),
    build(5, 'ci/deploy', 'STOPPED', 91),
  ],
  [sha(3)]: [build(3, 'ci/test', 'FAILED', 25), build(3, 'ci/test', 'SUCCESSFUL', 27)],
};

/** One case: a name, the query the port is asked, the `plot-host.sh` arguments, and for a Jenkins case its scenario. */
type ListingCase = {
  name: string;
  query: { state: string; limit?: number; rich?: boolean; richOpen?: boolean; since?: string; branches?: string[] };
  args: string[];
  jenkins?: { refused?: boolean };
};

/** The cases: a name, the query the port is asked, and the `plot-host.sh` arguments. */
const CASES: ListingCase[] = [
  { name: 'open-plain-no-limit', query: { state: 'open' }, args: ['--state', 'open'] },
  { name: 'open-plain-limit', query: { state: 'open', limit: 100 }, args: ['--state', 'open', '--limit', '100'] },
  { name: 'open-plain-limit-below-rows', query: { state: 'open', limit: 4 }, args: ['--state', 'open', '--limit', '4'] },
  { name: 'merged-plain-three-pages', query: { state: 'merged', limit: 200 }, args: ['--state', 'merged', '--limit', '200'] },
  { name: 'merged-plain-trimmed', query: { state: 'merged', limit: 120 }, args: ['--state', 'merged', '--limit', '120'] },
  { name: 'all-plain-limit', query: { state: 'all', limit: 200 }, args: ['--state', 'all', '--limit', '200'] },
  { name: 'all-plain-no-limit', query: { state: 'all' }, args: ['--state', 'all'] },
  { name: 'all-rich', query: { state: 'all', rich: true, limit: 200 }, args: ['--rich', '--state', 'all', '--limit', '200'] },
  { name: 'open-rich-open', query: { state: 'open', richOpen: true, limit: 50 }, args: ['--rich-open', '--state', 'open', '--limit', '50'] },
  { name: 'declined-plain', query: { state: 'closed', limit: 50 }, args: ['--state', 'closed', '--limit', '50'] },
  { name: 'merged-window', query: { state: 'merged', since: stamp(150).replace('+00:00', 'Z').slice(0, 19) + 'Z' }, args: ['--state', 'merged', '--since', stamp(150).replace('+00:00', 'Z').slice(0, 19) + 'Z'] },
  { name: 'all-window-rich', query: { state: 'all', rich: true, since: '2026-10-01T00:00:00Z' }, args: ['--rich', '--state', 'all', '--since', '2026-10-01T00:00:00Z'] },
  { name: 'sweep-plain', query: { state: 'all', branches: ['feature/change-5', 'feature/change-2', 'feature/ünïcode-17'] }, args: ['--state', 'all', '--branch', 'feature/change-5', '--branch', 'feature/change-2', '--branch', 'feature/ünïcode-17'] },
  { name: 'sweep-rich', query: { state: 'open', rich: true, branches: ['feature/change-3', 'feature/change-7'] }, args: ['--rich', '--state', 'open', '--branch', 'feature/change-3', '--branch', 'feature/change-7'] },
  { name: 'sweep-window', query: { state: 'merged', since: '2026-10-05T00:00:00Z', branches: ['feature/change-5', 'feature/change-120'] }, args: ['--state', 'merged', '--since', '2026-10-05T00:00:00Z', '--branch', 'feature/change-5', '--branch', 'feature/change-120'] },
];
// `closed` is the shell's word for DECLINED; the port asks `all`, `open` or `merged`, so drop the case the port cannot ask.
CASES.splice(CASES.findIndex((one) => one.name === 'declined-plain'), 1);

/**
 * The cases that run the Jenkins arm (`CI: jenkins`), written to
 * `fixtures/bitbucket-pr-listing-jenkins/`. `jenkins.refused` leaves every
 * branch without builds, so a read by commit fails.
 */
const JENKINS_CASES: ListingCase[] = [
  { name: 'jenkins-open-rich-open', query: { state: 'open', richOpen: true, limit: 50 }, args: ['--rich-open', '--state', 'open', '--limit', '50'], jenkins: {} },
  { name: 'jenkins-all-rich-open', query: { state: 'all', richOpen: true, limit: 200 }, args: ['--rich-open', '--state', 'all', '--limit', '200'], jenkins: {} },
  { name: 'jenkins-open-rich-open-refused', query: { state: 'open', richOpen: true, limit: 50 }, args: ['--rich-open', '--state', 'open', '--limit', '50'], jenkins: { refused: true } },
];

/**
 * One scenario's Jenkins answers. The open rows 1 to 9 carry colours; rows 9
 * and 8 have a build of their head, row 6 has only a build of another commit,
 * row 4 fails the builds read, so rows 4 and 3 read broken, and rows 2 and 1 fall past the cap of
 * five lookups. Two merged rows carry colours too, which stay plain.
 */
const jenkinsSpec = ({ refused = false }: { refused?: boolean } = {}): JenkinsSpec => {
  const palette = { 9: 'blue', 8: 'red', 7: 'yellow', 6: 'blue', 5: 'notbuilt', 4: 'red', 3: 'blue', 2: 'red', 1: 'blue', 100: 'blue', 101: 'red' };
  const colours = Object.fromEntries(Object.entries(palette).map(([n, colour]) => [`feature/change-${n}`, colour]));
  const builds: Record<string, JenkinsSpecBuild[]> = {};
  if (!refused) {
    builds['feature/change-9'] = [{ number: 1, result: 'SUCCESS', sha: sha(9) }];
    builds['feature/change-8'] = [{ number: 2, result: 'FAILURE', sha: sha(8) }];
    builds['feature/change-6'] = [{ number: 3, result: 'SUCCESS', sha: sha(60) }];
  }
  return { colours, builds, failing: refused ? [] : ['feature/change-4'] };
};

/**
 * The stub `bb`: answers `bb api <path>` from the dataset and appends each exchange to a log.
 * It reads every `state=` parameter, or every `state="X"` term of `q=`, and keeps only the
 * keys a `fields` filter names, as Bitbucket does.
 */
const STUB = String.raw`
import { appendFileSync, readFileSync } from 'node:fs';
const [data, log, ...argv] = process.argv.slice(2);
const dataset = JSON.parse(readFileSync(data, 'utf8'));
const at = argv.indexOf('api');
if (at === -1) { console.error('stub bb: only api is answered'); process.exit(1); }
const path = argv[at + 1];
const url = new URL('https://x' + path);
const statusesOf = /\/commit\/([0-9a-f]+)\/statuses$/.exec(url.pathname);
const q = url.searchParams.get('q');
let states = url.searchParams.getAll('state');
let branch = null;
let since = null;
if (q !== null) {
  states = [...q.matchAll(/state="(\w+)"/g)].map((m) => m[1]);
  branch = /source\.branch\.name="([^"]*)"/.exec(q)?.[1] ?? null;
  since = /updated_on>="([^"]*)"/.exec(q)?.[1] ?? null;
}
const pagelen = Number(url.searchParams.get('pagelen') ?? 10);
const page = Number(url.searchParams.get('page') ?? 1);
const matches = statusesOf !== null
  ? [...(${JSON.stringify(STATUSES)}[statusesOf[1]] ?? [])].sort((a, b) => (a.created_on < b.created_on ? 1 : -1))
  : dataset
  .filter((row) => states.length === 0 || states.includes(row.state))
  .filter((row) => branch === null || row.source.branch.name === branch)
  .filter((row) => since === null || row.updated_on >= since)
  .sort((a, b) => (a.updated_on < b.updated_on ? 1 : -1));
const values = matches.slice((page - 1) * pagelen, page * pagelen);
const body = { pagelen, page, size: matches.length, values };
if (page * pagelen < matches.length) {
  const raw = path.replace('{ws}/{repo}', ${JSON.stringify(SLUG)}).replace(/&page=\d+/, '');
  body.next = ${JSON.stringify(BASE)} + raw + '&page=' + (page + 1);
}
const pick = (value, paths) => {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((each) => pick(each, paths));
  const out = {};
  for (const head of new Set(paths.map((p) => p.split('.')[0]))) {
    if (!Object.hasOwn(value, head)) continue;
    const rest = paths.filter((p) => p.split('.')[0] === head).map((p) => p.split('.').slice(1).join('.'));
    out[head] = rest.includes('') ? value[head] : pick(value[head], rest);
  }
  return out;
};
const fields = url.searchParams.get('fields');
const stdout = JSON.stringify(fields === null ? body : pick(body, fields.split(',')));
appendFileSync(log, JSON.stringify({ argv, path, stdout }) + '\n');
process.stdout.write(stdout);
`;

/** One stub `bb` log line: the argv it ran, the request path, and the page it printed. */
type StubLogLine = { argv: string[]; path: string; stdout: string };

/** What one `plot-host.sh pr-list` run printed, and for a Jenkins case what the stub Jenkins and `jen` recorded. */
type HostRun = { status: number | null; stdout: string; stderr: string; recording?: JenkinsRecording };

/** One fixture this recorder writes; a Jenkins case also carries the Jenkins recording. */
type RecordedFixture = { query: ListingCase['query']; args: string[]; calls: BitbucketCall[]; exchanges: BitbucketExchange[]; jenkins?: JenkinsRecording };

/** Runs `plot-host.sh pr-list` for one case; a Jenkins case runs against a stub Jenkins and the real `jen`. */
const runHost = async (one: ListingCase, repo: string, bin: string): Promise<HostRun> => {
  let ci: Record<string, string> = { PLOT_CI: 'github-actions' };
  let path = `${bin}:${process.env.PATH}`;
  let jenkins: { scratch: ReturnType<typeof jenkinsScratch>; server: Awaited<ReturnType<typeof startJenkins>> } | null = null;
  if (one.jenkins !== undefined) {
    const scratch = jenkinsScratch(tmpdir());
    const server = await startJenkins(jenkinsRoutes(jenkinsSpec(one.jenkins)));
    jenShim(scratch.bin, scratch.calls, realJen().jen);
    jenkins = { scratch, server };
    ci = jenkinsEnv(server.port, scratch.store);
    path = `${scratch.bin}:${path}`;
  }
  const ran = await new Promise<HostRun>((resolve) => {
    const child = spawn('bash', [HOST, 'pr-list', ...one.args], {
      cwd: repo,
      env: { ...process.env, PATH: path, PLOT_HOST: 'bitbucket', PLOT_BUDGET_OFF: '1', ...ci },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
  if (jenkins === null) return ran;
  const recording = {
    instance: INSTANCE,
    routes: jenkinsRoutes(jenkinsSpec(one.jenkins)),
    calls: jenCallsIn(jenkins.scratch.calls, jenkins.server.port),
    requests: jenkins.server.seen.map((u) => u.replace(/^\/jenkins/, '')),
  };
  await jenkins.server.close();
  rmSync(jenkins.scratch.root, { recursive: true, force: true });
  return { ...ran, recording };
};

const only = process.argv.slice(2);
const work = mkdtempSync(join(tmpdir(), 'plot-bitbucket-record-'));
try {
  const bin = join(work, 'bin');
  mkdirSync(bin);
  writeFileSync(join(work, 'dataset.json'), JSON.stringify(DATASET));
  writeFileSync(join(work, 'stub.mjs'), STUB);
  const repo = join(work, 'repo');
  mkdirSync(repo);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  execFileSync('git', ['remote', 'add', 'origin', join(work, 'no-such-origin.git')], { cwd: repo });
  mkdirSync(OUT, { recursive: true });
  mkdirSync(OUT_JENKINS, { recursive: true });
  for (const one of [...CASES, ...JENKINS_CASES].filter((c) => only.length === 0 || only.includes(c.name))) {
    const log = join(work, `${one.name}.log`);
    writeFileSync(log, '');
    writeFileSync(join(bin, 'bb'), `#!/usr/bin/env bash\nexec node ${JSON.stringify(join(work, 'stub.mjs'))} ${JSON.stringify(join(work, 'dataset.json'))} ${JSON.stringify(log)} "$@"\n`);
    chmodSync(join(bin, 'bb'), 0o755);
    const ran = await runHost(one, repo, bin);
    if (ran.status !== 0) throw new Error(`${one.name}: plot-host.sh exited ${ran.status}\n${ran.stderr}`);
    const lines = readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l): StubLogLine => JSON.parse(l));
    const unresolved = (p: string) => p.replace(`/repositories/${SLUG}/`, '/repositories/{ws}/{repo}/');
    const fixture: RecordedFixture = {
      query: one.query,
      args: one.args,
      calls: lines.map((l) => ({ argv: l.argv, stdout: l.stdout })),
      exchanges: lines.map((l) => ({ path: unresolved(l.path), response: JSON.parse(l.stdout) })),
    };
    if (ran.recording !== undefined) fixture.jenkins = ran.recording;
    writeFileSync(join(one.jenkins === undefined ? OUT : OUT_JENKINS, `${one.name}.json`), `${JSON.stringify(fixture, null, 1)}\n`);
    console.log(`${one.name}: ${lines.length} calls, ${ran.stdout.split('\n').filter(Boolean).length} rows`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
