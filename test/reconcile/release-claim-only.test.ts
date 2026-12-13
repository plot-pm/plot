// `plot-dispatch.sh --release <branch> --claim-only` releases a claim without
// asking the host about a PR, and every other refusal stays in force. The host
// is a stub that fails, which is the 429 the flag exists for.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath, URL, URL } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

delete process.env.PLOT_REPO_ROOT;
// The pin's row goes to the clone's common git dir, where a test reads it.
delete process.env.PLOT_PINNED_TIPS_HOME;

const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsSrc = path.join(here, '..', '..', 'skills', 'plot', 'scripts');

let tmp: fs.PathLike, scripts: string|URL, scriptsNoPin: string|URL;

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'release-claim-only-'));
  scripts = path.join(tmp, 'scripts');
  fs.cpSync(scriptsSrc, scripts, { recursive: true });
  fs.writeFileSync(path.join(scripts, 'plot-host.sh'), '#!/usr/bin/env bash\necho "HTTP 429" >&2\nexit 1\n', { mode: 0o755 });
  assert.ok(fs.existsSync(path.join(scripts, 'board', 'plot-pinned-delete.mjs')), 'run pnpm build:board first');
  scriptsNoPin = path.join(tmp, 'scripts-no-pin');
  fs.cpSync(scripts, scriptsNoPin, { recursive: true });
  fs.rmSync(path.join(scriptsNoPin, 'board', 'plot-pinned-delete.mjs'));
});

after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// A clone with `branch` pushed carrying one empty claim commit, and a second
// clone's view of origin so the first holds a tracking ref to prune.
const claimedRepo = (label: string, { withWork = false } = {}) => {
  const root = fs.mkdtempSync(path.join(tmp, `${label}-`));
  const origin = path.join(root, 'origin.git');
  const repo = path.join(root, 'repo');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, repo);
  git(repo, 'config', 'user.email', 't@t');
  git(repo, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(repo, 'README.md'), 'x\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'init');
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'remote', 'set-head', 'origin', 'main');
  git(repo, 'checkout', '-q', '-b', 'bug/claim-only');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'plot: claim bug/claim-only');
  if (withWork) {
    fs.writeFileSync(path.join(repo, 'work.txt'), 'work\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'work');
  }
  git(repo, 'push', '-q', 'origin', 'bug/claim-only');
  git(repo, 'checkout', '-q', 'main');
  return repo;
};

const release = (repo: string, ...extra: (string|undefined)[]) => releaseWith(scripts, process.env, repo, ...extra);

const releaseWith = (dir: string, env: NodeJS.ProcessEnv, repo: string, ...extra: string[]) =>
  spawnSync('bash', [path.join(dir, 'plot-dispatch.sh'), '--release', 'bug/claim-only', ...extra], {
    cwd: repo,
    encoding: 'utf8',
    env,
  });

const originTip = (repo: string) => git(repo, 'ls-remote', '--heads', 'origin', 'bug/claim-only').split('\t')[0].trim();

const trackingRef = (repo: string) =>
  spawnSync('git', ['rev-parse', '-q', '--verify', 'refs/remotes/origin/bug/claim-only'], { cwd: repo }).status === 0;

test('--release refuses when the host cannot be asked', () => {
  const repo = claimedRepo('plain');
  const out = release(repo);
  assert.equal(out.status, 1, out.stderr);
  assert.match(out.stderr, /host could not be asked/);
  assert.equal(trackingRef(repo), true);
});

test('--release --claim-only releases a claim-only branch with the host failing, and the tracking ref is gone', () => {
  const repo = claimedRepo('claim-only');
  assert.equal(trackingRef(repo), true);
  const out = release(repo, '--claim-only');
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /released bug\/claim-only/);
  assert.match(out.stdout, /^summary: released=1 .* via=claim-only$/m);
  assert.equal(trackingRef(repo), false);
  const remote = git(repo, 'ls-remote', '--heads', 'origin', 'bug/claim-only');
  assert.equal(remote.trim(), '');
});

test('--release --claim-only still refuses a branch carrying a file-changing commit', () => {
  const repo = claimedRepo('with-work', { withWork: true });
  const out = release(repo, '--claim-only');
  assert.equal(out.status, 1, out.stdout);
  assert.match(out.stderr, /carries 1 commit\(s\) that change files/);
  assert.equal(trackingRef(repo), true);
});

test('--release --claim-only pins the tip it deletes, records it, and prints the restore command', () => {
  const repo = claimedRepo('pinned');
  const tip = originTip(repo);
  const out = release(repo, '--claim-only');
  assert.equal(out.status, 0, out.stderr);
  const pin = `refs/plot/reaped/bug/claim-only/${tip}`;
  assert.equal(git(repo, 'rev-parse', pin).trim(), tip);
  const commonDir = path.resolve(repo, git(repo, 'rev-parse', '--git-common-dir').trim());
  const rows = fs.readFileSync(path.join(commonDir, '.plot', 'state', 'reaped.tsv'), 'utf8');
  assert.match(rows, new RegExp(`^${pin}\t${tip}\t`, 'm'));
  assert.match(out.stdout, new RegExp(`pinned at ${pin}; restore: git push origin ${pin}:refs/heads/bug/claim-only`));
  assert.match(out.stdout, new RegExp(`^summary: .* pin=${pin} via=claim-only$`, 'm'));
  assert.equal(originTip(repo), '');
});

test('--release keeps origin/<branch> when a push lands between the read and the delete', () => {
  const repo = claimedRepo('moved');
  const tip = originTip(repo);
  const root = path.dirname(repo);
  // A second clone pushes one more claim-only commit the moment the delete runs.
  const other = path.join(root, 'other');
  git(root, 'clone', '-q', '-b', 'bug/claim-only', path.join(root, 'origin.git'), other);
  git(other, 'config', 'user.email', 't@t');
  git(other, 'config', 'user.name', 't');
  const realGit = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'git'), [
    '#!/usr/bin/env bash',
    'case " $* " in',
    `  *" push "*" --delete "*) "${realGit}" -C "${other}" commit -q --allow-empty -m late && "${realGit}" -C "${other}" push -q origin HEAD:refs/heads/bug/claim-only ;;`,
    'esac',
    `exec "${realGit}" "$@"`,
    '',
  ].join('\n'), { mode: 0o755 });
  const out = releaseWith(scripts, { ...process.env, PATH: `${bin}:${process.env.PATH}` }, repo, '--claim-only');
  assert.notEqual(out.status, 0, out.stdout);
  const moved = originTip(repo);
  assert.notEqual(moved, '');
  assert.notEqual(moved, tip);
  assert.match(out.stderr, new RegExp(`origin/bug/claim-only moved since the read \\(${tip} → ${moved}\\); nothing was deleted\n`));
  assert.match(out.stderr, /plot-dispatch: nothing was deleted, and the manifests are already free/);
});

test('--release refuses to delete without the pin bundle, and keeps origin/<branch>', () => {
  const repo = claimedRepo('no-bundle');
  const tip = originTip(repo);
  const out = releaseWith(scriptsNoPin, process.env, repo, '--claim-only');
  assert.equal(out.status, 1, out.stdout);
  assert.match(out.stderr, /board\/plot-pinned-delete\.mjs is missing — refusing to delete origin\/bug\/claim-only without a pin; run pnpm build:board\./);
  assert.equal(originTip(repo), tip);
});

// A copy of the scripts dir whose pin bundle is `body`, a stand-in for a
// crash or a failure the real bundle would report.
const scriptsWithPinStub = (label: string, body: string|NodeJS.ArrayBufferView<ArrayBufferLike>) => {
  const dir = path.join(tmp, `scripts-${label}`);
  fs.cpSync(scripts, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'board', 'plot-pinned-delete.mjs'), body);
  return dir;
};

test('--release prints no pin when the pinned delete exits 127, even with origin/<branch> gone', () => {
  const repo = claimedRepo('exit-127');
  const dir = scriptsWithPinStub('exit-127', [
    "import { execFileSync } from 'node:child_process';",
    "execFileSync('git', ['push', '-q', 'origin', '--delete', process.argv[2]]);",
    'process.exit(127);',
    '',
  ].join('\n'));
  const out = releaseWith(dir, process.env, repo, '--claim-only');
  assert.equal(out.status, 1, out.stdout);
  assert.equal(originTip(repo), '');
  assert.doesNotMatch(out.stdout + out.stderr, /pinned at/);
  assert.match(out.stderr, /the pinned delete exited 127; nothing is known to be deleted/);
  assert.match(out.stderr, /run pnpm build:board, then: plot-dispatch\.sh --release bug\/claim-only/);
});

test("--release carries git's text and the verified pin when the pinned delete exits 1", () => {
  const repo = claimedRepo('exit-1');
  const tip = originTip(repo);
  const pin = `refs/plot/reaped/bug/claim-only/${tip}`;
  const dir = scriptsWithPinStub('exit-1', [
    "process.stderr.write('could not delete origin/bug/claim-only: error: failed to push some refs\\n');",
    `process.stdout.write('pinned ${pin}\\n');`,
    'process.exit(1);',
    '',
  ].join('\n'));
  const out = releaseWith(dir, process.env, repo, '--claim-only');
  assert.equal(out.status, 1, out.stdout);
  assert.equal(originTip(repo), tip);
  assert.match(out.stderr, /error: failed to push/);
  assert.match(out.stderr, new RegExp(`pinned at ${pin}; restore: git push origin ${pin}:refs/heads/bug/claim-only`));
  assert.match(out.stderr, /plot-dispatch\.sh --release bug\/claim-only/);
});

test('--release says origin/<branch> was already gone when the bundle answers gone', () => {
  const repo = claimedRepo('gone');
  const tip = originTip(repo);
  const pin = `refs/plot/reaped/bug/claim-only/${tip}`;
  const dir = scriptsWithPinStub('gone', [
    "import { execFileSync } from 'node:child_process';",
    "execFileSync('git', ['push', '-q', 'origin', '--delete', process.argv[2]]);",
    `process.stdout.write('gone ${pin}\\n');`,
    '',
  ].join('\n'));
  const out = releaseWith(dir, process.env, repo, '--claim-only');
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /origin\/bug\/claim-only was already gone/);
  assert.doesNotMatch(out.stdout, /deleted the claim ref/);
  assert.match(out.stdout, new RegExp(`pinned at ${pin}; restore`));
  assert.match(out.stdout, new RegExp(`^summary: .* ref=gone .*pin=${pin} via=claim-only$`, 'm'));
});

test('--release prints the verified pin and its restore command when the pinned delete throws after the read-back', () => {
  const repo = claimedRepo('exit-5-pinned');
  const tip = originTip(repo);
  const pin = `refs/plot/reaped/bug/claim-only/${tip}`;
  const dir = scriptsWithPinStub('exit-5-pinned', [
    "import { execFileSync } from 'node:child_process';",
    "execFileSync('git', ['push', '-q', 'origin', '--delete', process.argv[2]]);",
    "process.stderr.write('plot-pinned-delete: threw: boom\\n');",
    `process.stdout.write('pinned ${pin}\\n');`,
    'process.exit(5);',
    '',
  ].join('\n'));
  const out = releaseWith(dir, process.env, repo, '--claim-only');
  assert.equal(out.status, 1, out.stdout);
  assert.match(out.stderr, /the pinned delete exited 5; nothing is known to be deleted/);
  assert.match(out.stderr, new RegExp(`pinned at ${pin}; restore: git push origin ${pin}:refs/heads/bug/claim-only`));
});

test('--release prints no pin when the pinned delete throws before the pin', () => {
  const repo = claimedRepo('exit-5-unpinned');
  const dir = scriptsWithPinStub('exit-5-unpinned', [
    "process.stderr.write('plot-pinned-delete: threw: boom\\n');",
    'process.exit(5);',
    '',
  ].join('\n'));
  const out = releaseWith(dir, process.env, repo, '--claim-only');
  assert.equal(out.status, 1, out.stdout);
  assert.doesNotMatch(out.stdout + out.stderr, /pinned at|may still lock/);
  assert.match(out.stderr, /the pinned delete exited 5; nothing is known to be deleted/);
});
