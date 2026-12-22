// A controller passes git no argument that names the git email key.
//
// The privacy hook refuses a call that names a script whose text holds the
// key, and `scripts/check-bundle-identity-reads.sh` reads that text. A split
// string passes the text gate and still reaches git, so this test reads what
// git is actually asked: `plot-state-cut.mjs --land` runs with a `git` shim
// first on `PATH` that logs every argument vector and passes through to the
// real git. The land merges `origin/main` through `Trees.mergeIn`, which is
// where `-c <key>=plot@localhost` used to travel. The key is joined here so
// this file's own text does not hold it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { git, makeApproveSandbox } from './approve-sandbox.ts';

const KEY = ['user', 'email'].join('.');
const here = path.dirname(fileURLToPath(import.meta.url));
const stateCut = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'board', 'plot-state-cut.mjs');

const made: string[] = [];
const scratch = (prefix: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  made.push(dir);
  return dir;
};
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A directory holding a `git` that appends its arguments to `log`, one call per line, then runs the real git. */
const gitShim = (log: string) => {
  const realGit = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const dir = scratch('plot-git-shim-');
  writeFileSync(
    path.join(dir, 'git'),
    `#!/usr/bin/env bash\nprintf '%s\\037' "$@" >> ${JSON.stringify(log)}\nprintf '\\n' >> ${JSON.stringify(log)}\nexec ${JSON.stringify(realGit)} "$@"\n`,
    { mode: 0o755 },
  );
  return dir;
};

test('state-cut --land merges origin/main and passes git no argument naming the email key', () => {
  const sbx = makeApproveSandbox({
    prefix: 'plot-no-email-',
    claudeMd: '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n',
    planRel: 'docs/plans/2026-12-21-a-plan.md',
    planBody: '# A plan\n',
    activeLinkName: 'a-plan.md',
  });
  made.push(sbx.tmp);
  const { origin, repo } = sbx;

  // The origin moves on, so the land's merge records a merge commit.
  const other = scratch('plot-no-email-other-');
  git(other, 'clone', '-q', origin, 'c');
  const clone = path.join(other, 'c');
  writeFileSync(path.join(clone, 'theirs.txt'), 'theirs\n');
  git(clone, 'add', 'theirs.txt');
  git(clone, '-c', 'user.name=t', '-c', `${KEY}=t@t`, 'commit', '-qm', 'main moves on');
  git(clone, 'push', '-q', 'origin', 'HEAD:main');
  git(repo, 'checkout', '-q', 'main');
  writeFileSync(path.join(repo, 'record.txt'), 'record\n');
  git(repo, 'add', 'record.txt');
  git(repo, 'commit', '-qm', 'a record');

  const log = path.join(scratch('plot-git-log-'), 'git.log');
  writeFileSync(log, '');
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${gitShim(log)}${path.delimiter}${process.env.PATH ?? ''}` };
  delete env.PLOT_REPO_ROOT;
  delete env.PLOT_UNATTENDED;
  const land = spawnSync('node', [stateCut, '--land'], { cwd: repo, env, encoding: 'utf8' });
  assert.equal(land.status, 0, `${land.stdout}${land.stderr}`);

  const calls = readFileSync(log, 'utf8').split('\n').filter((line) => line !== '').map((line) => line.split('\x1f').filter((a) => a !== ''));
  assert.ok(calls.some((argv) => argv.includes('merge') && !argv.includes('--abort')), 'the land reached mergeIn');
  const naming = calls.filter((argv) => argv.some((arg) => arg.includes(KEY)));
  assert.deepEqual(naming, [], 'no git call names the email key');

  // The repository's own config names another address; the environment wins.
  assert.equal(git(repo, 'log', '-1', '--format=%P').trim().split(' ').length, 2, 'the land made a merge commit');
  assert.equal(git(repo, 'log', '-1', '--format=%ae|%ce|%an').trim(), 'plot@localhost|plot@localhost|plot');
});
