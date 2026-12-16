// Contract test for `plot-reconcile-scan.sh` asking the host for the merged-PR
// list, whatever the PR index store holds.
//
// Sections 2, 3, 19, 20 and 21 ask one question of one list: *did a PR with
// this head merge?* The scan fetches that list with one `pr-list --state
// merged` per run and reads no PR index. A store beside the checkout changes
// no call and no line of the report.
//
// Tests never touch the operator's own store: every case sets
// `PLOT_PR_INDEX_HOME` to a temp dir.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const scan = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'plot-reconcile-scan.sh');

const ctx: string[] = [];
const tmp = (tag: string) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `plot-${tag}-`));
  ctx.push(d);
  return d;
};
after(() => { for (const d of ctx) fs.rmSync(d, { recursive: true, force: true }); });

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

/**
 * A `gh` that answers the scan's list calls and records every invocation.
 *
 * `merged` is the host's merged page as `"<number> <head>"` lines. `reachable:
 * false` makes every call fail the way a 503 does, without a network.
 */
type GhStubSpec = { merged?: string[]; reachable?: boolean };

const stubGh = ({ merged = [], reachable = true }: GhStubSpec = {}) => {
  const dir = tmp('scanidx-gh');
  const log = path.join(dir, 'calls.log');
  const page = JSON.stringify(merged.map((l) => {
    const [n, head] = l.split(' ');
    return { number: Number(n), title: head, state: 'MERGED', headRefName: head };
  }));
  fs.writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> ${JSON.stringify(log)}
${reachable ? '' : `echo 'HTTP 503: Service Unavailable' >&2; exit 1`}
case "$*" in
  *"--state merged"*) printf '%s' '${page}' ;;
  *"--state open"*)   printf '%s' '[]' ;;
  *"issue list"*)     printf '%s' '[]' ;;
esac
exit 0
`);
  fs.chmodSync(path.join(dir, 'gh'), 0o755);
  return {
    dir,
    calls: () => (fs.existsSync(log)
      ? fs.readFileSync(log, 'utf8').split('\n').filter((l) => l !== '')
      : []),
  };
};

type GhStub = ReturnType<typeof stubGh>;

const mergedCalls = (stub: GhStub) => stub.calls().filter((l) => l.includes('--state merged'));

/** A merged row, with only the fields the store holds. */
const row = (number: number, head: string, state = 'MERGED') => ({
  number, head, state, draft: false,
  checks: 'green', review: 'approved', url: `https://example.test/pr/${number}`,
});

/** A store directory holding the github connector's file. */
// `v` DEFAULTS TO THE CURRENT `PR_INDEX_VERSION` and must be bumped with it. A
// store whose version this Plot does not recognise decodes as `null`, which
// means *ask the host* — so a stale default does not fail the decoder, it
// silently turns every store-hit test into a host-fallback test that still
// reports the right answer. The call counts below are the only assertion that
// catches it; they did, on the bump to 3, 4, and again to 5. Written `v = 3` rather than `v: 3`,
// so a grep for the entity's literal form does not find it.
type IndexRow = ReturnType<typeof row>;

/** How `storeWith` writes the store: its `complete` and `v` fields, or `raw` text in place of JSON. */
type StoreOpts = { complete?: boolean; v?: number; raw?: string | null };

const storeWith = (rows: IndexRow[], { complete = true, v = 10, raw = null }: StoreOpts = {}) => {
  const dir = tmp('scanidx-store');
  fs.writeFileSync(path.join(dir, 'github.json'), raw !== null ? raw : JSON.stringify({
    v, connector: 'github', watermark: '2026-09-26T12:00:00Z', complete,
    at: new Date().toISOString(), rows,
  }));
  return dir;
};

// ONE FIXTURE, read-only for every test. Two branches are asked about:
//   * `idea/solo` — named by an Approved plan, ref deleted at merge (PR #40);
//   * `feature/landed` — on origin, named by no plan (PR #50).
// The main checkout is the only worktree, and `main` is never asked about.
let repo: string;
before(() => {
  const t = tmp('scanidx');
  const origin = path.join(t, 'origin.git');
  repo = path.join(t, 'repo');
  git(t, 'init', '--bare', '-q', '-b', 'main', origin);
  git(t, 'clone', '-q', origin, repo);
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'user.name', 'Plot Test');
  git(repo, 'config', 'commit.gpgsign', 'false');
  git(repo, 'remote', 'set-url', 'origin', 'https://github.com/plot-pm/fixture.git');
  git(repo, 'remote', 'add', 'store', origin);

  const w = (rel: string, content: string|NodeJS.ArrayBufferView<ArrayBufferLike>) => {
    const p = path.join(repo, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  };
  w('CLAUDE.md', ['# Fixture', '', '## Plot Config', '',
    '- **Branch prefixes:** idea/, feature/, bug/, docs/, infra/',
    '- **Plan directory:** plans/', '- **Active index:** plans/active/',
    '- **Delivered index:** plans/delivered/', ''].join('\n'));
  w('plans/2026-01-10-solo.md', ['# Solo', '', '## Status', '',
    '- **Phase:** Approved', '- **Type:** feature', '', '## Branches', '',
    '- `idea/solo` — plan + impl, one PR', ''].join('\n'));
  fs.mkdirSync(path.join(repo, 'plans', 'active'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'plans', 'delivered'), { recursive: true });
  fs.symlinkSync('../2026-01-10-solo.md', path.join(repo, 'plans', 'active', 'solo.md'));
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'plans');

  git(repo, 'checkout', '-q', '-b', 'feature/landed');
  w('landed.txt', 'done\n');
  git(repo, 'add', 'landed.txt');
  git(repo, 'commit', '-qm', 'landed');
  git(repo, 'checkout', '-q', 'main');

  git(repo, 'push', '-q', 'store', 'main', 'feature/landed');
  git(repo, 'fetch', '-q', 'store');
  for (const b of ['main', 'feature/landed']) {
    git(repo, 'update-ref', `refs/remotes/origin/${b}`, `refs/remotes/store/${b}`);
  }
  git(repo, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
});

/** Run the scan with a stubbed host and a store home (a fresh empty one by default). */
//
// A PRIVATE TMPDIR AND BUDGET HOME, shared by every run in this file: tests
// here compare two reports byte for byte, and section 25 counts what the temp
// directory holds, which other processes on the machine change between runs.
let scanTmpdir: string | undefined;

/** Where `runScan` reads the store, which directory it runs in, and what it adds to or removes from the environment. */
type ScanOpts = { storeHome?: string; cwd?: string; extraEnv?: NodeJS.ProcessEnv };

const runScan = (stub: GhStub, { storeHome, cwd = repo, extraEnv = {} }: ScanOpts = {}) => {
  scanTmpdir ??= tmp('scanidx-tmpdir');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    TMPDIR: scanTmpdir,
    PLOT_BUDGET_HOME: scanTmpdir,
    PATH: `${stub.dir}:${process.env.PATH}`,
    PLOT_PR_INDEX_HOME: storeHome ?? tmp('scanidx-empty'),
    ...extraEnv,
  };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
  return execFileSync('bash', [scan, '--no-fetch'], { encoding: 'utf8', cwd, env });
};

const lineMatching = (out: string, re: RegExp) => out.split('\n').filter((l) => re.test(l));

test('a store answering every asked branch still asks the host once', () => {
  const baseline = stubGh({ merged: ['40 idea/solo', '50 feature/landed'] });
  const expected = runScan(baseline);
  assert.equal(mergedCalls(baseline).length, 1, 'with no store the host page is asked once');

  const stub = stubGh({ merged: ['40 idea/solo', '50 feature/landed'] });
  const out = runScan(stub, { storeHome: storeWith([row(40, 'idea/solo'), row(50, 'feature/landed')]) });

  assert.equal(mergedCalls(stub).length, 1, 'the merged list is asked with a store present');
  assert.deepEqual(stub.calls(), baseline.calls(), 'the same host calls as with no store');
  assert.equal(out, expected);
  assert.equal(lineMatching(out, /merged PR head: #40 \(idea\/solo\)/).length, 1);
  assert.equal(lineMatching(out, /origin\/feature\/landed — PR #50 merged/).length, 1);
});

test('a store MERGED row for a branch the host holds open reports no merge', () => {
  const stub = stubGh({ merged: ['40 idea/solo'] });
  const out = runScan(stub, { storeHome: storeWith([row(40, 'idea/solo'), row(50, 'feature/landed')]) });

  assert.equal(mergedCalls(stub).length, 1);
  assert.equal(lineMatching(out, /PR #50 merged/).length, 0, "the store's MERGED row must not testify");
  assert.equal(lineMatching(out, /merged PR head: #40 \(idea\/solo\)/).length, 1);
});

test('an unreachable host with a store reports no merged PR', () => {
  const none = stubGh({ reachable: false });
  const out = runScan(none);
  assert.match(out, /^PR state: FAILED — .*HTTP 503/m);
  assert.equal(lineMatching(out, /merged PR head:/).length, 0);

  const withStore = stubGh({ reachable: false });
  const out2 = runScan(withStore, { storeHome: storeWith([row(40, 'idea/solo')]) });
  assert.equal(out2, out, 'the store does not turn an outage into answers');
});

test('the scan reads no PR index bundle', () => {
  assert.ok(!fs.readFileSync(scan, 'utf8').includes('plot-pr-index-lookup'));
});
