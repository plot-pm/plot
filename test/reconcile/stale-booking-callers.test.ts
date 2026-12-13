// docs/plans/2026-12-07-a-killed-booking-frees-its-branch.md: the leftover
// step runs inside `cutBooking`, so every caller of it clears a dead booking's
// leftover worktree, and the `--branch` route of deliver runs it before its
// `resetBranch`. One test per route proves the step runs where the plan says,
// not only in the two direct callers `brief-book` and `record-pr`.
//
// These tests run the built bundles (`pnpm build:board`).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertCleared, deadPid, plantLeftover, runBoth, withOwnPins } from './leftover-booking.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const board = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'board');

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8', cwd, stdio: 'pipe' });

const temps: string[] = [];
after(() => {
  for (const t of temps) fs.rmSync(t, { recursive: true, force: true, maxRetries: 3 });
});

/** A bare origin and a clone on `main`, with `files` committed and pushed. */
const makeRepo = (label: string, files: Record<string, string>) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-stale-booking-${label}-`)));
  temps.push(root);
  const origin = path.join(root, 'origin.git');
  const repo = path.join(root, 'repo');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, repo);
  git(repo, 'config', 'user.name', 't');
  git(repo, 'config', 'user.email', 't@t');
  git(repo, 'config', 'commit.gpgsign', 'false');
  git(repo, 'switch', '-q', '-c', 'main');
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.join(repo, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(repo, rel), body);
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'init');
  git(repo, 'push', '-q', 'origin', 'main');
  git(repo, 'remote', 'set-head', 'origin', 'main');
  return { root, origin, repo };
};

const childEnv = () => {
  const env = withOwnPins(process.env);
  delete env.PLOT_UNATTENDED;
  delete env.PLOT_REPO_ROOT;
  return env;
};

test('plot-story-status.mjs: a cutBooking caller clears a dead booking\'s leftover worktree and moves the story', () => {
  const story = 'docs/stories/a-story/STORY-a-story.md';
  const text = '---\ntitle: A story\nauthor: jw\nstatus: ready\ncreated: 2026-11-01\nupdated: 2026-11-02\n---\n\n# A story\n';
  const { repo, origin } = makeRepo('story', { [story]: text });
  const bookbr = 'plot/story-status-a-story';
  const planted = plantLeftover(repo, '.plot-story-status-a-story', deadPid(), bookbr);

  const r = runBoth('node', [path.join(board, 'plot-story-status.mjs'), '--who', 'jw', 'a-story', 'active'], { cwd: repo, env: childEnv(), encoding: 'utf8' });
  assert.equal(r.code, 0, r.out);
  assertCleared(repo, bookbr, planted, r.out);
  assert.match(git(origin, 'show', `main:${story}`), /\nstatus: active\n/);
});

test('plot-deliver.mjs --branch: clears a dead booking\'s leftover worktree before its reset, and delivers on the named branch', () => {
  const plan = 'docs/plans/2026-11-07-p.md';
  const { repo, origin } = makeRepo('deliver', { [plan]: '# P\n\n## Status\n\n- **State:** Draft\n' });
  git(repo, 'switch', '-q', '-c', 'sprint/leftover');
  fs.writeFileSync(path.join(repo, plan), '# P\n\n## Status\n\n- **State:** Approved\n- **Approved:** 2026-11-07 by jw\n');
  fs.mkdirSync(path.join(repo, 'docs', 'plans', 'active'), { recursive: true });
  fs.symlinkSync('../2026-11-07-p.md', path.join(repo, 'docs', 'plans', 'active', 'p.md'));
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'approve p on the sprint branch');
  git(repo, 'push', '-q', 'origin', 'sprint/leftover');
  git(repo, 'switch', '-q', 'main');
  git(repo, 'branch', '-q', '-D', 'sprint/leftover');
  git(repo, 'fetch', '-q', 'origin');
  const bookbr = 'plot/deliver-p';
  const planted = plantLeftover(repo, '.plot-deliver-p', deadPid(), bookbr);

  const r = runBoth('node', [path.join(board, 'plot-deliver.mjs'), '--who', 'jw', '--branch', 'sprint/leftover', 'p'], { cwd: repo, env: childEnv(), encoding: 'utf8' });
  assert.equal(r.code, 0, r.out);
  assertCleared(repo, bookbr, planted, r.out);
  assert.match(git(origin, 'show', `sprint/leftover:${plan}`), /- \*\*State:\*\* Delivered/);
});
