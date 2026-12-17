// Contract test for the Bitbucket build-status checks reading in
// skills/plot/scripts/plot-host.sh (`bb_status_overlay`, `bb_state_row`).
//
// Where no Jenkins answered, `pr-list --rich` and `pr-state --with-checks` read
// `GET /repositories/{ws}/{repo}/commit/<sha>/statuses` for each OPEN head, at
// most SHA_LOOKUPS_PER_PASS per pass, and fold the newest status per key into
// the row's `checks`. The `bb` stub answers each head's statuses from a file
// and logs every call, so a test counts the status requests a pass made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const tempDirs: string[] = [];
const trackTemp = (dir: string) => {
  tempDirs.push(dir);
  return dir;
};
process.on('exit', () => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

const here = path.dirname(fileURLToPath(import.meta.url));
const adapter = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'plot-host.sh');
const SHA_LOOKUPS_PER_PASS = 5;
const API = 'https://api.bitbucket.org/2.0';

const sq = (s: string) => s.replace(/'/g, `'\\''`);

/** One Bitbucket commit status, as `GET .../commit/<sha>/statuses` lists it. */
type BbStatus = { key: string; state: string; created_on: string };

/** A head's statuses, a read that fails on its first page, or a first page whose `next` page fails. */
type StatusAnswer = BbStatus[] | { fail: true } | { failPage2: BbStatus[] };

/** A Bitbucket pull request, as `pr` builds it for the stub to answer. */
type BbPr = ReturnType<typeof pr>;

type BbStubSpec = { prs: BbPr[]; statuses?: Record<string, StatusAnswer> };

// `statuses` maps a head sha to its statuses (an array), to `{ fail: true }`
// for a read that fails on its first page, or to `{ failPage2: [...] }` for a
// first page that names a `next` page whose read fails.
const makeBbStub = ({ prs, statuses = {} }: BbStubSpec) => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-bs-stub-')));
  const calls = path.join(dir, 'bb.calls');
  writeFileSync(calls, '');
  const sdir = path.join(dir, 'statuses');
  mkdirSync(sdir);
  for (const [sha, answer] of Object.entries(statuses)) {
    if ('fail' in answer) writeFileSync(path.join(sdir, `${sha}.fail`), '');
    else if ('failPage2' in answer) {
      writeFileSync(path.join(sdir, `${sha}.json`), JSON.stringify({
        values: answer.failPage2, next: `${API}/repositories/{ws}/{repo}/commit/${sha}/statuses?page=2`,
      }));
      writeFileSync(path.join(sdir, `${sha}.p2fail`), '');
    } else writeFileSync(path.join(sdir, `${sha}.json`), JSON.stringify({ values: answer }));
  }
  const list = JSON.stringify(prs);
  writeFileSync(path.join(dir, 'bb'), `#!/usr/bin/env bash
if [[ "$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
printf '%s\\n' "$*" >> '${calls}'
if [[ "$*" =~ /commit/([^/]+)/statuses ]]; then
  sha="\${BASH_REMATCH[1]}"
  [ -e '${sdir}'/"$sha.fail" ] && { echo "HTTP 503" >&2; exit 1; }
  [[ "$*" == *"page=2"* ]] && [ -e '${sdir}'/"$sha.p2fail" ] && { echo "HTTP 503" >&2; exit 1; }
  if [ -e '${sdir}'/"$sha.json" ]; then cat '${sdir}'/"$sha.json"; else printf '{"values":[]}'; fi
  exit 0
fi
if [[ "$*" == *"api "*"/pullrequests?"* ]]; then printf '{"values":%s}' '${sq(list)}'; exit 0; fi
printf '%s' '${sq(JSON.stringify(prs[0] ?? null))}'
`);
  chmodSync(path.join(dir, 'bb'), 0o755);
  return { dir, statusCalls: () => readFileSync(calls, 'utf8').split('\n').filter((l) => /\/statuses/.test(l)) };
};

// A `jen` whose auth check answers unreachable — `jen` exits 0 while printing
// it — so `jenkins_build_map` reads a status other than `ok`.
const makeUnreachableJen = (dir: string) => {
  writeFileSync(path.join(dir, 'jen'), `#!/usr/bin/env bash
if [[ "$*" == *"auth status"* ]]; then echo "Jenkins auth:  NOT reachable"; exit 0; fi
exit 1
`);
  chmodSync(path.join(dir, 'jen'), 0o755);
};

const makeRepo = (config = '') => {
  const repo = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-bs-repo-')));
  writeFileSync(path.join(repo, 'CLAUDE.md'), `## Plot Config\n\n- **Git host:** bitbucket\n${config}`);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  return repo;
};

type BbStub = ReturnType<typeof makeBbStub>;

/** What one `plot-host.sh` run printed and how it exited. */
type RunResult = { code: number | null; stdout: string; stderr: string };

const run = (args: string[], { repo, stub }: { repo: string; stub: BbStub }): RunResult => {
  const env: NodeJS.ProcessEnv = {
    ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, PLOT_HOST: '',
    PLOT_BUDGET_HOME: path.join(stub.dir, 'budget-home'), PLOT_BUDGET_ACCOUNT: 'bitbucket-build-statuses-test',
    JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok',
  };
  delete env.JENKINS_INSTANCE;
  const res = spawnSync('bash', [adapter, ...args], { cwd: repo, encoding: 'utf8', env });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
};

type PrSpec = { id: number; sha: string; state?: string; updated?: string };

const pr = ({ id, sha, state = 'OPEN', updated = `2026-12-01T10:${String(id % 60).padStart(2, '0')}:00Z` }: PrSpec) => ({
  id, title: `b${id}`, state, draft: false,
  source: { branch: { name: `b${id}` }, commit: { hash: sha } },
  destination: { branch: { name: 'main' } },
  links: { html: { href: `https://example.test/pr/${id}` } },
  updated_on: updated, author: { nickname: 'x' },
});

const status = (key: string, state: string, created_on = '2026-12-01T10:00:00Z') => ({ key, state, created_on });

/** One row `pr-list --rich` prints, in the fields these tests read. */
type ListRow = {
  head: string;
  checks: string;
  checksSha?: string;
  failing_checks?: string[];
  checksLookup?: string;
  ciChecks?: string;
  plotReview?: string;
  plotReviewSha?: string;
  plotReviewAt?: string;
};

const listRows = (out: RunResult) => {
  assert.equal(out.code, 0, out.stderr);
  return new Map(out.stdout.trim().split('\n').filter(Boolean).map((l: string): ListRow => JSON.parse(l)).map((r) => [r.head, r]));
};

/** The row for `head`; a missing row throws, as reading a field of it would. */
const rowAt = (rows: Map<string, ListRow>, head: string): ListRow => {
  const row = rows.get(head);
  if (row === undefined) throw new Error(`no row for ${head}`);
  return row;
};

test('bitbucket build statuses: each state folds into the row on pr-list', () => {
  const stub = makeBbStub({
    prs: [pr({ id: 1, sha: 'aaa111' }), pr({ id: 2, sha: 'bbb222' }), pr({ id: 3, sha: 'ccc333' }), pr({ id: 4, sha: 'ddd444' })],
    statuses: {
      aaa111: [status('ci/build', 'SUCCESSFUL')],
      bbb222: [status('ci/build', 'SUCCESSFUL'), status('ci/lint', 'FAILED')],
      ccc333: [status('ci/build', 'INPROGRESS')],
      ddd444: [status('ci/build', 'STOPPED')],
    },
  });
  const rows = listRows(run(['pr-list', '--rich'], { repo: makeRepo(), stub }));
  const pick = (r: ListRow) => ({ checks: r.checks, checksSha: r.checksSha, failing_checks: r.failing_checks });
  assert.deepEqual(pick(rowAt(rows, 'b1')), { checks: 'green', checksSha: 'aaa111', failing_checks: [] });
  assert.deepEqual(pick(rowAt(rows, 'b2')), { checks: 'failing', checksSha: 'bbb222', failing_checks: ['ci/lint'] });
  assert.deepEqual(pick(rowAt(rows, 'b3')), { checks: 'pending', checksSha: 'ccc333', failing_checks: [] });
  assert.deepEqual(pick(rowAt(rows, 'b4')), { checks: 'unknown', checksSha: 'ddd444', failing_checks: [] });
  for (const r of rows.values()) assert.equal(r.checksLookup, undefined);
});

test('bitbucket build statuses: pr-list answers while its own stdin stays open', async () => {
  // A caller that never closes the op's stdin (a terminal, a parent holding a
  // pipe) must not wait on it: the status read takes its rows from argv.
  const stub = makeBbStub({ prs: [pr({ id: 1, sha: 'aaa111' })], statuses: { aaa111: [status('ci/build', 'SUCCESSFUL')] } });
  const env = { ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, PLOT_HOST: '', PLOT_BUDGET_HOME: path.join(stub.dir, 'budget-home'), PLOT_BUDGET_ACCOUNT: 'bitbucket-build-statuses-test' };
  const child = spawn('bash', [adapter, 'pr-list', '--rich'], { cwd: makeRepo(), env, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  child.stdout.on('data', (d) => (stdout += d));
  const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
  const code = await new Promise((resolve) => child.on('close', (c) => resolve(c)));
  clearTimeout(timer);
  child.stdin.destroy();
  assert.equal(code, 0, 'pr-list waited on its open stdin and was killed');
  assert.equal(JSON.parse(stdout.trim().split('\n')[0]).checks, 'green');
});

test('bitbucket build statuses: a head with no status reads unknown, never none or green', () => {
  const stub = makeBbStub({ prs: [pr({ id: 1, sha: 'aaa111' })] });
  const row = rowAt(listRows(run(['pr-list', '--rich'], { repo: makeRepo(), stub })), 'b1');
  assert.equal(row.checks, 'unknown');
  assert.equal(row.checksSha, '');
  assert.deepEqual(row.failing_checks, []);
  assert.equal(stub.statusCalls().length, 1);
});

test('bitbucket build statuses: a newer SUCCESSFUL after an older FAILED of the same key reads green', () => {
  const stub = makeBbStub({
    prs: [pr({ id: 1, sha: 'aaa111' })],
    statuses: { aaa111: [status('ci/build', 'SUCCESSFUL', '2026-12-01T11:00:00Z'), status('ci/build', 'FAILED', '2026-12-01T10:00:00Z')] },
  });
  assert.equal(rowAt(listRows(run(['pr-list', '--rich'], { repo: makeRepo(), stub })), 'b1').checks, 'green');
});

test('bitbucket build statuses: plot/review is not a check', () => {
  const stub = makeBbStub({
    prs: [pr({ id: 1, sha: 'aaa111' }), pr({ id: 2, sha: 'bbb222' })],
    statuses: {
      aaa111: [status('plot/review', 'SUCCESSFUL')],
      bbb222: [status('plot/review', 'SUCCESSFUL'), status('ci/build', 'FAILED')],
    },
  });
  const rows = listRows(run(['pr-list', '--rich'], { repo: makeRepo(), stub }));
  assert.equal(rowAt(rows, 'b1').checks, 'unknown', 'a head whose only status is the review has no build');
  assert.equal(rowAt(rows, 'b2').checks, 'failing');
  assert.deepEqual(rowAt(rows, 'b2').failing_checks, ['ci/build']);
});

test('bitbucket build statuses: the cap holds over 50 open rows', () => {
  const prs = Array.from({ length: 50 }, (_, i) => pr({ id: i + 1, sha: `sha${i + 1}` }));
  const statuses = Object.fromEntries(prs.map((p) => [p.source.commit.hash, [status('ci/build', 'SUCCESSFUL')]]));
  const stub = makeBbStub({ prs, statuses });
  const rows = listRows(run(['pr-list', '--rich'], { repo: makeRepo(), stub }));
  assert.equal(rows.size, 50);
  assert.ok(stub.statusCalls().length <= SHA_LOOKUPS_PER_PASS, `${stub.statusCalls().length} status requests`);
  const read = [...rows.values()].filter((r) => r.checks === 'green');
  const skipped = [...rows.values()].filter((r) => r.checks === 'unknown' && r.checksLookup === 'skipped');
  assert.equal(read.length, SHA_LOOKUPS_PER_PASS);
  assert.equal(skipped.length, 50 - SHA_LOOKUPS_PER_PASS);
});

test('bitbucket build statuses: a settled row spends no lookup', () => {
  const stub = makeBbStub({
    prs: [pr({ id: 1, sha: 'aaa111', state: 'MERGED' }), pr({ id: 2, sha: 'bbb222', state: 'DECLINED' })],
    statuses: { aaa111: [status('ci/build', 'SUCCESSFUL')], bbb222: [status('ci/build', 'FAILED')] },
  });
  const rows = listRows(run(['pr-list', '--rich', '--state', 'all'], { repo: makeRepo(), stub }));
  assert.equal(stub.statusCalls().length, 0);
  for (const r of rows.values()) {
    assert.equal(r.checks, 'unknown');
    assert.equal(r.checksLookup, undefined);
  }
});

test('bitbucket build statuses: a read that fails mid-walk reads broken and the op exits 0', () => {
  const stub = makeBbStub({
    prs: [pr({ id: 1, sha: 'aaa111' })],
    statuses: { aaa111: { failPage2: [status('ci/build', 'SUCCESSFUL')] } },
  });
  const row = rowAt(listRows(run(['pr-list', '--rich'], { repo: makeRepo(), stub })), 'b1');
  assert.equal(row.checks, 'unknown', 'a partial walk is never green');
  assert.equal(row.checksLookup, 'broken');
  assert.equal(row.checksSha, '');
});

test('bitbucket build statuses: CI jenkins reads the host statuses and never asks Jenkins', () => {
  const stub = makeBbStub({ prs: [pr({ id: 1, sha: 'aaa111' })], statuses: { aaa111: [status('ci/build', 'FAILED')] } });
  makeUnreachableJen(stub.dir);
  const repo = makeRepo('- **CI:** jenkins\n- **Jenkins instance:** ci.test/webbloqs/continuous-build-multi\n');
  const out = run(['pr-list', '--rich'], { repo, stub });
  const row = rowAt(listRows(out), 'b1');
  assert.doesNotMatch(out.stderr, /jenkins/);
  assert.equal(row.checks, 'failing');
  assert.deepEqual(row.failing_checks, ['ci/build']);
  assert.equal(stub.statusCalls().length, 1);
});

test('bitbucket build statuses: CI jenkins with no instance reads the host statuses on pr-list', () => {
  const stub = makeBbStub({ prs: [pr({ id: 1, sha: 'aaa111' })], statuses: { aaa111: [status('ci/build', 'SUCCESSFUL')] } });
  const out = run(['pr-list', '--rich'], { repo: makeRepo('- **CI:** jenkins\n'), stub });
  assert.equal(out.code, 0, out.stderr);
  assert.equal(rowAt(listRows(out), 'b1').checks, 'green');
  assert.equal(stub.statusCalls().length, 1);
});

test('bitbucket build statuses: pr-state --with-checks folds the head statuses', () => {
  const stub = makeBbStub({
    prs: [pr({ id: 7, sha: 'abc777' })],
    statuses: { abc777: [status('plot/review', 'SUCCESSFUL'), status('ci/build', 'FAILED')] },
  });
  const out = run(['pr-state', '7', '--with-checks'], { repo: makeRepo(), stub });
  assert.equal(out.code, 0, out.stderr);
  const row = JSON.parse(out.stdout);
  assert.equal(row.checks, 'failing');
  assert.equal(row.checksSha, 'abc777');
  assert.deepEqual(row.failing_checks, ['ci/build']);
});

test('bitbucket build statuses: pr-state without --with-checks makes no status request', () => {
  const stub = makeBbStub({ prs: [pr({ id: 7, sha: 'abc777' })], statuses: { abc777: [status('ci/build', 'SUCCESSFUL')] } });
  const out = run(['pr-state', '7'], { repo: makeRepo(), stub });
  assert.equal(out.code, 0, out.stderr);
  assert.equal(JSON.parse(out.stdout).checks, 'unknown');
  assert.equal(stub.statusCalls().length, 0);
});

test('bitbucket build statuses: pr-state --with-checks reads broken where the read fails', () => {
  const stub = makeBbStub({ prs: [pr({ id: 7, sha: 'abc777' })], statuses: { abc777: { fail: true } } });
  const out = run(['pr-state', '7', '--with-checks'], { repo: makeRepo(), stub });
  assert.equal(out.code, 0, out.stderr);
  const row = JSON.parse(out.stdout);
  assert.equal(row.checks, 'unknown');
  assert.equal(row.checksLookup, 'broken');
  assert.ok(existsSync(stub.dir));
});

// The `plot/review` fields the review arm and the merge arm read (`plotReview`,
// `plotReviewSha`, `plotReviewAt`, beside `ciChecks`), in the words the GitHub
// rollup arm uses. They come from the same statuses read as `checks`, so they
// cost no request of their own.
test('bitbucket build statuses: pr-list reads plot/review in GitHub\'s words, bound to the head, from the same read', () => {
  const stub = makeBbStub({
    prs: [pr({ id: 1, sha: 'aaa111' }), pr({ id: 2, sha: 'bbb222' }), pr({ id: 3, sha: 'ccc333' }), pr({ id: 4, sha: 'ddd444' })],
    statuses: {
      aaa111: [status('ci/build', 'SUCCESSFUL')],
      bbb222: [status('ci/build', 'SUCCESSFUL'), status('plot/review', 'SUCCESSFUL', '2026-12-01T10:30:00Z')],
      ccc333: [status('ci/build', 'SUCCESSFUL'), status('plot/review', 'FAILED')],
      ddd444: [status('ci/build', 'SUCCESSFUL'), status('plot/review', 'INPROGRESS')],
    },
  });
  const rows = listRows(run(['pr-list', '--rich'], { repo: makeRepo(), stub }));
  const pick = (r: ListRow) => ({ plotReview: r.plotReview, plotReviewSha: r.plotReviewSha, plotReviewAt: r.plotReviewAt });
  assert.deepEqual(pick(rowAt(rows, 'b1')), { plotReview: 'absent', plotReviewSha: undefined, plotReviewAt: undefined });
  assert.deepEqual(pick(rowAt(rows, 'b2')), { plotReview: 'success', plotReviewSha: 'bbb222', plotReviewAt: '2026-12-01T10:30:00Z' });
  assert.equal(rowAt(rows, 'b3').plotReview, 'failure');
  assert.equal(rowAt(rows, 'b3').plotReviewSha, 'ccc333');
  assert.equal(rowAt(rows, 'b4').plotReview, 'pending');
  assert.equal(stub.statusCalls().length, 4, 'one status read per open head, the review included');
});

test('bitbucket build statuses: a plot/review on an older commit is not the head\'s', () => {
  const stub = makeBbStub({
    prs: [pr({ id: 1, sha: 'newhead' })],
    statuses: {
      oldhead: [status('ci/build', 'SUCCESSFUL'), status('plot/review', 'SUCCESSFUL')],
      newhead: [status('ci/build', 'SUCCESSFUL')],
    },
  });
  const row = rowAt(listRows(run(['pr-list', '--rich'], { repo: makeRepo(), stub })), 'b1');
  assert.equal(row.plotReview, 'absent');
  assert.equal(row.plotReviewSha, undefined);
  assert.ok(stub.statusCalls().every((l) => l.includes('/commit/newhead/')), stub.statusCalls().join('\n'));
});

test('bitbucket build statuses: plot/review leaves the CI colour alone', () => {
  const stub = makeBbStub({
    prs: [pr({ id: 1, sha: 'aaa111' }), pr({ id: 2, sha: 'bbb222' })],
    statuses: {
      aaa111: [status('ci/build', 'SUCCESSFUL'), status('plot/review', 'INPROGRESS')],
      bbb222: [status('ci/build', 'SUCCESSFUL'), status('plot/review', 'FAILED')],
    },
  });
  const rows = listRows(run(['pr-list', '--rich'], { repo: makeRepo(), stub }));
  for (const head of ['b1', 'b2']) {
    assert.equal(rowAt(rows, head).checks, 'green', `${head}: a review is not a check`);
    assert.equal(rowAt(rows, head).ciChecks, 'green', `${head}: ciChecks leaves plot/review out`);
    assert.deepEqual(rowAt(rows, head).failing_checks, []);
  }
});

test('bitbucket build statuses: a row whose read failed or was skipped carries no plotReview', () => {
  const prs = [pr({ id: 1, sha: 'aaa111' }), ...Array.from({ length: SHA_LOOKUPS_PER_PASS }, (_, i) => pr({ id: i + 10, sha: `sha${i + 10}` }))];
  const statuses: Record<string, StatusAnswer> = { aaa111: { fail: true }, ...Object.fromEntries(prs.slice(1).map((p) => [p.source.commit.hash, [status('ci/build', 'SUCCESSFUL')]])) };
  const rows = listRows(run(['pr-list', '--rich'], { repo: makeRepo(), stub: makeBbStub({ prs, statuses }) }));
  const notAsked = [...rows.values()].filter((r) => r.checksLookup !== undefined);
  assert.ok(notAsked.length >= 1);
  for (const r of notAsked) {
    assert.equal(r.plotReview, undefined, `${r.head} was not asked, so it is not absent either`);
    assert.equal(r.ciChecks, undefined);
  }
});
