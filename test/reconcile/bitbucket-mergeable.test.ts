// Contract test for the Bitbucket `pr-state` and `pr-list --rich` rows of
// skills/plot/scripts/plot-host.sh.
//
// Bitbucket Cloud's REST API has no merge-conflict field, so a Bitbucket row
// reads `mergeable: unknown` and the adapter runs no local `git fetch` or
// `git merge-tree` to guess one. A row's checks come from the host's build
// statuses, also in a repository that declares `CI: jenkins`, so the answer
// needs no Jenkins bundle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, chmodSync, rmSync, existsSync, readFileSync, readdirSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const temps: string[] = [];
const trackTemp = (dir: string): string => {
  temps.push(dir);
  return dir;
};
process.on('exit', () => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const adapter = path.join(scripts, 'plot-host.sh');

const STATUS = JSON.stringify({
  values: [{ key: 'jenkins-build', state: 'FAILED', created_on: '2026-12-01T00:00:00Z', updated_on: '2026-12-01T00:00:00Z' }],
});

// A `bb` stub: the capability probe answers like the real CLI, a statuses path
// answers one FAILED build status, and every other call answers `prJson`.
// Each call past the probe appends one line to `bb.count`.
const makeBbStub = (prJson: string) => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-bbrow-stub-')));
  const countFile = path.join(dir, 'bb.count');
  const q = (s: string) => s.replace(/'/g, `'\\''`);
  writeFileSync(
    path.join(dir, 'bb'),
    `#!/usr/bin/env bash
if [[ "\$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "\$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
echo "\$*" >> "${countFile}"
if [[ "\$*" == *"/statuses"* ]]; then printf '%s' '${q(STATUS)}'; exit 0; fi
if [[ "\$*" == *"api "*"/pullrequests?state="* || "\$*" == *"api "*"/pullrequests?q="* ]]; then
  printf '{"values":%s}' '${q(prJson)}'
  exit 0
fi
printf '%s' '${q(prJson)}'
`,
  );
  chmodSync(path.join(dir, 'bb'), 0o755);
  const calls = (): string[] => (existsSync(countFile) ? readFileSync(countFile, 'utf8').trim().split('\n').filter(Boolean) : []);
  return { dir, calls };
};

// A `git` ahead of the real one that refuses `fetch` and `merge-tree`, so a
// row that reaches either fails its op.
const makeNoFoldGit = () => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-bbrow-git-')));
  writeFileSync(
    path.join(dir, 'git'),
    `#!/usr/bin/env bash
case "\$1" in fetch|merge-tree) echo "git \$1 must not run" >&2; exit 9 ;; esac
exec /usr/bin/env PATH="${process.env.PATH}" git "$@"
`,
  );
  chmodSync(path.join(dir, 'git'), 0o755);
  return dir;
};

const makeRepo = (ci = '') => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-bbrow-repo-')));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', 'git@bitbucket.org:ws/repo.git']);
  writeFileSync(path.join(dir, 'CLAUDE.md'), `## Plot Config\n\n- **Git host:** bitbucket\n${ci === '' ? '' : `- **CI:** ${ci}\n`}`);
  return dir;
};

// A copy of the scripts directory, linked file by file, with the named board
// bundles left out.
const scriptsWithout = (missing: string[]): string => {
  const root = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-bbrow-scripts-')));
  for (const name of readdirSync(scripts)) {
    if (name !== 'board') symlinkSync(path.join(scripts, name), path.join(root, name));
  }
  mkdirSync(path.join(root, 'board'));
  for (const name of readdirSync(path.join(scripts, 'board'))) {
    if (!missing.includes(name)) symlinkSync(path.join(scripts, 'board', name), path.join(root, 'board', name));
  }
  return root;
};

const run = (args: string[], { repo, pathDirs, host = adapter }: { repo: string; pathDirs: string[]; host?: string }) => {
  const res = spawnSync('bash', [host, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, PATH: [...pathDirs, process.env.PATH].join(':'), PLOT_HOST: 'bitbucket' },
  });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
};

const prRow = ({ id, state = 'OPEN', branch, base = 'main', sha = 'a'.repeat(40) }: { id: number; state?: string; branch: string; base?: string; sha?: string }) =>
  JSON.stringify({
    id,
    state,
    draft: false,
    source: { branch: { name: branch }, commit: { hash: sha } },
    destination: { branch: { name: base } },
    links: { html: { href: `https://example.test/pr/${id}` } },
  });

const rowsOf = (stdout: string) => stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

test('host: bitbucket pr-state by number reads mergeable unknown and runs no git fetch or merge-tree', () => {
  const stub = makeBbStub(prRow({ id: 1, branch: 'feature/a' }));
  const out = run(['pr-state', '1'], { repo: makeRepo(), pathDirs: [makeNoFoldGit(), stub.dir] });
  assert.equal(out.code, 0, out.stderr);
  const row = JSON.parse(out.stdout);
  assert.equal(row.state, 'OPEN');
  assert.equal(row.mergeable, 'unknown');
  assert.doesNotMatch(out.stderr, /must not run/);
});

test('host: bitbucket pr-state by branch name reads the same row as by number', () => {
  const stub = makeBbStub(`[${prRow({ id: 3, branch: 'feature/b' })}]`);
  const out = run(['pr-state', 'feature/b'], { repo: makeRepo(), pathDirs: [makeNoFoldGit(), stub.dir] });
  assert.equal(out.code, 0, out.stderr);
  const row = JSON.parse(out.stdout);
  assert.equal(row.number, 3);
  assert.equal(row.mergeable, 'unknown');
});

test('host: a branch with no pull request reads NONE and carries no mergeable key', () => {
  const stub = makeBbStub('[]');
  const out = run(['pr-state', 'no-such-branch'], { repo: makeRepo(), pathDirs: [stub.dir] });
  assert.equal(out.code, 0, out.stderr);
  const row = JSON.parse(out.stdout);
  assert.equal(row.state, 'NONE');
  assert.equal(row.mergeable, undefined);
});

test('host: bitbucket pr-state asks the host once for a row read without checks', () => {
  const stub = makeBbStub(prRow({ id: 4, branch: 'feature/c' }));
  const out = run(['pr-state', '4'], { repo: makeRepo(), pathDirs: [stub.dir] });
  assert.equal(out.code, 0, out.stderr);
  assert.equal(stub.calls().length, 1, stub.calls().join('\n'));
});

test('host: pr-list --rich on bitbucket prints each row with its base branch and mergeable unknown', () => {
  const stub = makeBbStub(`[${prRow({ id: 12, branch: 'feature/d' })},${prRow({ id: 13, branch: 'feature/e', base: 'sprint/one' })}]`);
  const out = run(['pr-list', '--rich'], { repo: makeRepo(), pathDirs: [makeNoFoldGit(), stub.dir] });
  assert.equal(out.code, 0, out.stderr);
  const rows = rowsOf(out.stdout);
  assert.equal(rows.find((r) => r.number === 12)?.mergeable, 'unknown');
  assert.equal(rows.find((r) => r.number === 13)?.base, 'sprint/one');
  assert.doesNotMatch(out.stderr, /must not run/);
});

test('host: pr-state --with-checks answers in a CI: jenkins repository with no plot-jenkins-pr-checks.mjs present', () => {
  const host = path.join(scriptsWithout(['plot-jenkins-pr-checks.mjs']), 'plot-host.sh');
  const stub = makeBbStub(prRow({ id: 20, branch: 'feature/j' }));
  const out = run(['pr-state', '20', '--with-checks'], { repo: makeRepo('jenkins'), pathDirs: [stub.dir], host });
  assert.equal(out.code, 0, out.stderr);
  const row = JSON.parse(out.stdout);
  assert.equal(row.state, 'OPEN');
  assert.equal(row.checks, 'failing');
  assert.deepEqual(row.failing_checks, ['jenkins-build']);
});

// `bb_state_row`'s exit status survives the `$(...)` capture in `pr-state`,
// on the numeric-ref and the branch-name arm. A `node` stub fails only
// `plot-bitbucket-reading.mjs state`, the command `bb_state_row` pipes into.
const makeBrokenStateNode = () => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-bbrow-node-')));
  writeFileSync(
    path.join(dir, 'node'),
    `#!/usr/bin/env bash
case "\$*" in *plot-bitbucket-reading.mjs\\ state*) exit 7 ;; esac
exec /usr/bin/env PATH="${process.env.PATH}" node "$@"
`,
  );
  chmodSync(path.join(dir, 'node'), 0o755);
  return dir;
};

test('host: pr-state by number exits non-zero when bb_state_row fails', () => {
  const stub = makeBbStub(prRow({ id: 34, branch: 'feature/f' }));
  const out = run(['pr-state', '34'], { repo: makeRepo(), pathDirs: [makeBrokenStateNode(), stub.dir] });
  assert.notEqual(out.code, 0, 'a failing bb_state_row must not be swallowed by the command substitution');
});

test('host: pr-state by branch name exits non-zero when bb_state_row fails', () => {
  const stub = makeBbStub(`[${prRow({ id: 35, branch: 'feature/g' })}]`);
  const out = run(['pr-state', 'feature/g'], { repo: makeRepo(), pathDirs: [makeBrokenStateNode(), stub.dir] });
  assert.notEqual(out.code, 0, 'a failing bb_state_row must not be swallowed by the command substitution');
});
