// Plants the worktree a killed booking leaves behind, and reads what a later
// booking did with it.
//
// A booking runs in `<desk root>/<prefix>.<pid>` on its booking branch. A
// booking killed before its `finally` leaves that worktree, still holding the
// branch. `plantLeftover` makes one at the default desk root of `main` with a
// commit of its own on the branch, so the pin has a tip the booking did not
// cut. `deadPid` is a pid this process spawned and reaped, so "gone" is a
// fact rather than a guess.
import { execFileSync, spawnSync, type SpawnSyncOptionsWithStringEncoding } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

/**
 * A pid that named a process this test started and that has exited.
 *
 * @returns the pid.
 */
export const deadPid = () => {
  const run = spawnSync('true');
  assert.equal(run.status, 0, 'the throwaway process must exit');
  return run.pid;
};

/**
 * Creates `<main>/.worktrees/<prefix>.<pid>` on `branch` at `start`, with one
 * commit of its own, the way a killed booking leaves it.
 *
 * @param main - the main checkout.
 * @param prefix - the booking's path prefix, such as `.plot-brief-book-<slug>`.
 * @param pid - the pid the path names.
 * @param branch - the booking branch.
 * @param start - the revision to cut from.
 * @returns the leftover's path and its tip.
 */
export const plantLeftover = (main: string, prefix: string, pid: number, branch: string, start = 'origin/main') => {
  const leftover = path.join(main, '.worktrees', `${prefix}.${pid}`);
  git(main, 'worktree', 'add', '-q', '-B', branch, leftover, start);
  fs.writeFileSync(path.join(leftover, 'killed-booking.txt'), 'a booking that never reached its finally\n');
  git(leftover, 'add', '-A');
  git(leftover, '-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'the killed booking');
  return { leftover, tip: git(leftover, 'rev-parse', 'HEAD').trim() };
};

/**
 * Asserts the leftover is gone and its tip is pinned with a `reaped.tsv` row.
 *
 * @param main - the main checkout.
 * @param branch - the booking branch.
 * @param planted - what {@link plantLeftover} returned.
 * @param output - the booking's combined output.
 */
export const assertCleared = (main: string, branch: string, planted: { leftover: any; tip: any; }, output: string) => {
  assert.equal(fs.existsSync(planted.leftover), false, 'the leftover path must be gone');
  assert.doesNotMatch(git(main, 'worktree', 'list', '--porcelain'), new RegExp(planted.leftover.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const ref = `refs/plot/reaped/${branch}/${planted.tip}`;
  assert.equal(git(main, 'rev-parse', '--verify', '-q', ref).trim(), planted.tip, `${ref} must hold the leftover's tip`);
  const tsv = fs.readFileSync(path.join(main, '.git', '.plot', 'state', 'reaped.tsv'), 'utf8');
  assert.match(tsv, new RegExp(`^${ref}\\t${planted.tip}\\t`, 'm'), 'reaped.tsv must carry the pin row');
  assert.match(output, new RegExp(`removed a leftover booking worktree .*\\(pid \\d+ is gone\\); its tip is pinned at ${ref}`));
};

/**
 * Asserts the leftover is still there, still holds `branch`, and nothing was pinned.
 *
 * @param main - the main checkout.
 * @param branch - the booking branch.
 * @param planted - what {@link plantLeftover} returned.
 * @param output - the booking's combined output.
 */
export const assertKept = (main: string, branch: string, planted: { leftover: any; tip?: string; }, output: string) => {
  assert.equal(fs.existsSync(planted.leftover), true, 'the leftover must stay');
  assert.match(git(main, 'worktree', 'list', '--porcelain'), new RegExp(`branch refs/heads/${branch}\\n`), 'the leftover must still hold the booking branch');
  assert.doesNotMatch(output, /removed a leftover booking worktree/, 'no removal line for a removal that did not happen');
  assert.match(output, new RegExp(`a leftover booking worktree ${planted.leftover.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} holds ${branch}`), 'the refusal must name the leftover');
  assert.match(output, new RegExp(`git worktree remove --force .* && git branch -D ${branch}`), 'the refusal must name the command that clears it');
};

/**
 * Runs a command and returns its exit code and combined output, never throwing.
 *
 * @param cmd - the program.
 * @param args - its arguments.
 * @param opts - `execFileSync`-style options.
 * @returns `{ code, out }`.
 */
export const runBoth = (cmd: string, args: readonly string[], opts: SpawnSyncOptionsWithStringEncoding) => {
  const run = spawnSync(cmd, args, { ...opts, encoding: 'utf8' });
  return { code: run.status, out: `${run.stdout}${run.stderr}` };
};

/**
 * The environment a booking child runs with, its pin record left at the clone's own place.
 *
 * @param env - the base environment.
 * @returns a copy with no `PLOT_PINNED_TIPS_HOME`.
 */
export const withOwnPins = (env: NodeJS.ProcessEnv) => {
  const copy = { ...env };
  delete copy.PLOT_PINNED_TIPS_HOME;
  return copy;
};
