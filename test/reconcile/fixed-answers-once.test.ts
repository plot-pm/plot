// Contract test: a script that needs the common git directory reads an
// exported answer when it is correct for the script's cwd, and asks git
// otherwise (plan `fixed-answers-once`, slice *Answers in scripts*).
//
// The subjects are `plot-desk-root.sh` and `plot-host.sh`'s env-file lookup.
//
// A `git` stub on PATH records every `rev-parse` that names `--show-toplevel`
// or `--git-common-dir`, then runs the real git, so each row counts the asks
// and still reads the real answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const realGit = execFileSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();

const git = (cwd: string, ...args: string[]) => execFileSync(realGit, args, { encoding: 'utf8', cwd });

/** A repository with a commit, a desk under `.worktrees/`, and a recording `git` stub. */
const fixture = () => {
  const t = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-fixed-answers-')));
  const repo = path.join(t, 'repo');
  const other = path.join(t, 'other');
  for (const r of [repo, other]) {
    git(t, 'init', '-q', '-b', 'main', r);
    git(r, 'config', 'user.email', 'test@example.invalid');
    git(r, 'config', 'user.name', 'Plot Test');
    git(r, 'config', 'commit.gpgsign', 'false');
    fs.writeFileSync(path.join(r, 'CLAUDE.md'), '# fixture\n');
    git(r, 'add', '-A');
    git(r, 'commit', '-qm', 'init');
  }
  const desk = path.join(repo, '.worktrees', 'desk');
  git(repo, 'worktree', 'add', '-q', '-b', 'feature/desk', desk);
  const outside = path.join(t, 'outside-desk');
  git(repo, 'worktree', 'add', '-q', '-b', 'feature/outside', outside);
  const bin = path.join(t, 'bin');
  fs.mkdirSync(bin);
  const log = path.join(t, 'asks.log');
  fs.writeFileSync(path.join(bin, 'git'),
    '#!/usr/bin/env bash\n'
    + 'case " $* " in *" rev-parse "*) case " $* " in *--show-toplevel*|*--git-common-dir*) '
    + `printf '%s\\n' "$*" >> ${JSON.stringify(log)} ;; esac ;; esac\n`
    + `exec ${JSON.stringify(realGit)} "$@"\n`, { mode: 0o755 });
  const asks = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter((l) => l !== '') : []);
  return { t, repo, other, desk, outside, bin, asks, cleanup: () => fs.rmSync(t, { recursive: true, force: true }) };
};

/** The fixture a test builds once and hands to every runner. */
type Fixture = ReturnType<typeof fixture>;

/** The three variables a caller may export; every runner sets only these. */
type FixedVars = { PLOT_MANIFEST_DIR?: string; PLOT_REPO_ROOT?: string; PLOT_GIT_COMMON_DIR?: string };

// ── The remaining askers (slice *Remaining askers*) ─────────────────────────
// Each row runs one helper with the recording `git` stub on PATH. An exported
// answer for the cwd's repository starts no `git rev-parse` for it; a desk of
// the same repository reuses it; another repository asks for itself.

/** Runs `script` in bash with the stub on PATH and only `env`'s fixed variables set. */
const shell = (f: Fixture, cwd: string, script: string, env: FixedVars = {}, args: string[] = []) => {
  const base: NodeJS.ProcessEnv = { ...process.env, PATH: `${f.bin}${path.delimiter}${process.env.PATH}` };
  for (const k of ['PLOT_MANIFEST_DIR', 'PLOT_REPO_ROOT', 'PLOT_GIT_COMMON_DIR']) delete base[k];
  return execFileSync('bash', ['-c', script, 'bash', ...args],
    { encoding: 'utf8', cwd, env: { ...base, ...env }, timeout: 60_000 }).trim();
};

const deskRoot = path.join(scripts, 'plot-desk-root.sh');
const exported = (f: Fixture): FixedVars => ({ PLOT_GIT_COMMON_DIR: path.join(f.repo, '.git') });

test('remaining askers: plot_repo_root reads the exported answer from the main checkout and a desk, with no ask', () => {
  const f = fixture();
  try {
    for (const cwd of [f.repo, f.desk, f.outside]) {
      assert.equal(shell(f, cwd, '. "$1" && plot_repo_root', exported(f), [deskRoot]), f.repo, `asked from ${cwd}`);
    }
    assert.deepEqual(f.asks(), []);
  } finally { f.cleanup(); }
});

test('remaining askers: plot_repo_root in another repository asks git and names that repository', () => {
  const f = fixture();
  try {
    assert.equal(shell(f, f.other, '. "$1" && plot_repo_root', exported(f), [deskRoot]), f.other);
    assert.equal(f.asks().length, 1, f.asks().join('\n'));
    assert.equal(shell(f, f.desk, '. "$1" && plot_repo_root', { PLOT_GIT_COMMON_DIR: '/nonexistent' }, [deskRoot]), f.repo);
    assert.equal(f.asks().length, 2, 'a wrong variable falls back to git');
  } finally { f.cleanup(); }
});

test('remaining askers: plot_exclude_desk_root writes into the common dir with no ask', () => {
  const f = fixture();
  try {
    // `PLOT_REPO_ROOT` is what `plot-config.sh` reads for the key; with it,
    // the whole call starts no `git rev-parse`.
    shell(f, f.desk, '. "$1" && plot_exclude_desk_root "$2"', { ...exported(f), PLOT_REPO_ROOT: f.repo }, [deskRoot, f.repo]);
    assert.match(fs.readFileSync(path.join(f.repo, '.git', 'info', 'exclude'), 'utf8'), /^\/\.worktrees\/$/m);
    assert.deepEqual(f.asks(), []);
  } finally { f.cleanup(); }
});

test('remaining askers: plot_exclude_desk_root for another repository asks git and writes into that repository', () => {
  const f = fixture();
  try {
    shell(f, f.other, '. "$1" && plot_exclude_desk_root "$2"', { ...exported(f), PLOT_REPO_ROOT: f.other }, [deskRoot, f.other]);
    assert.match(fs.readFileSync(path.join(f.other, '.git', 'info', 'exclude'), 'utf8'), /^\/\.worktrees\/$/m);
    const mine = path.join(f.repo, '.git', 'info', 'exclude');
    assert.ok(!fs.existsSync(mine) || !/^\/\.worktrees\/$/m.test(fs.readFileSync(mine, 'utf8')), 'nothing written into the exported repository');
    assert.equal(f.asks().filter((a) => a.includes('--git-common-dir')).length, 1, f.asks().join('\n'));
  } finally { f.cleanup(); }
});

test('remaining askers: plot_env_file reads a desk\'s own .env, then the main checkout\'s, with no ask', () => {
  const f = fixture();
  try {
    const host = path.join(scripts, 'plot-host.sh');
    const fns = '/^read_env_var()/,/^}/p; /^plot_env_file()/,/^}/p; /^plot_env_file_qualifies()/,/^}/p';
    const run = (cwd: string, env?: FixedVars) => shell(f, cwd, `here="$2"; eval "$(sed -n '${fns}' "$1")"; plot_env_file A B`, env, [host, scripts]);
    fs.writeFileSync(path.join(f.repo, '.env'), 'A=1\nB=2\n');
    assert.equal(run(f.desk, exported(f)), `${path.join(f.repo, '.env')}|the main checkout's`);
    fs.writeFileSync(path.join(f.desk, '.env'), 'A=3\nB=4\n');
    assert.equal(run(f.desk, exported(f)), `${path.join(f.desk, '.env')}|`);
    assert.deepEqual(f.asks(), []);
    fs.writeFileSync(path.join(f.other, '.env'), 'A=5\nB=6\n');
    assert.equal(run(f.other, exported(f)), `${path.join(f.other, '.env')}|`);
    assert.equal(f.asks().length, 1, f.asks().join('\n'));
  } finally { f.cleanup(); }
});
