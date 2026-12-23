// Reproduction and fix for docs/plans/2026-10-23-recording-a-slice-pr-number-writes.md.
//
// main-checkout-writers.test.ts's own last test named the gap: "The
// `#<number>` append to a plan's Branches section is a manual step this
// slice's own brief performs by hand on the main checkout after the PR
// exists — not something plot-open-pr.sh does." That manual step was prose in
// `.plot/worker-prompt.sh` — "append the PR number... check git branch
// --show-current is main" — with no concrete recipe. Measured 2026-10-23: a
// plan file's bytes were written directly into the main checkout's working
// tree while an identical change was separately committed and pushed from a
// different tree, leaving the main checkout permanently dirty with a HEAD
// that never advanced.
//
// `plot-record-pr.sh` replaces the prose with a disposable-worktree write —
// modeled on `write_started_record` in plot-dispatch.sh — so the file write
// and the commit happen in the SAME tree by construction. The script is a
// launcher over `board/plot-record-pr.mjs`, so these tests need a built
// board (`pnpm build:board`). The first test
// below reproduces the OLD failure mode directly (a write into the main
// checkout with no commit there); the rest prove the new script's behaviour.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertCleared, deadPid, plantLeftover, runBoth, withOwnPins } from './leftover-booking.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const recordPr = path.join(scripts, 'plot-record-pr.sh');

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

const temps: string[] = [];
after(() => {
  for (const t of temps) fs.rmSync(t, { recursive: true, force: true, maxRetries: 3 });
});

const PLAN_NAME = '2099-01-01-smoke-test.md';
const PLAN_BODY = (branch: string) => `# Smoke Test\n\nStatus: Approved\n\n## Slices\n\n### Fix\n\n- \`${branch}\` — do the thing\n`;

/** A bare origin plus a `main` checkout clone carrying one plan, and a desk worktree for the branch the plan names. */
const makeEstate = (label: string, branch: string, body = PLAN_BODY(branch)) => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-recordpr-${label}-`)));
  temps.push(tmp);
  const origin = path.join(tmp, 'origin.git');
  const main = path.join(tmp, 'main-checkout');
  git(tmp, 'init', '--bare', '-q', '-b', 'main', origin);
  git(tmp, 'clone', '-q', origin, main);
  git(main, 'config', 'user.email', 'test@example.invalid');
  git(main, 'config', 'user.name', 'Plot Test');
  git(main, 'config', 'commit.gpgsign', 'false');
  fs.mkdirSync(path.join(main, 'docs', 'plans'), { recursive: true });
  fs.writeFileSync(path.join(main, 'docs', 'plans', PLAN_NAME), body);
  git(main, 'add', '-A');
  git(main, 'commit', '-qm', 'init');
  git(main, 'push', '-q', 'origin', 'main');
  git(main, 'remote', 'set-head', 'origin', 'main');

  const desk = path.join(tmp, 'desks', branch.replace(/\//g, '-'));
  git(main, 'worktree', 'add', '-q', '-b', branch, desk, 'origin/main');

  return { tmp, origin, main, desk };
};

/** Clears the two env vars the brief requires a sandboxed child to run without. */
const childEnv = () => {
  const env = { ...process.env };
  delete env.PLOT_UNATTENDED;
  delete env.PLOT_REPO_ROOT;
  return env;
};

test('reproduction: writing the plan file directly into the main checkout and committing from elsewhere leaves it permanently dirty', () => {
  const { main } = makeEstate('repro', 'bug/old-behaviour');
  const planPath = path.join(main, 'docs', 'plans', PLAN_NAME);

  // The OLD behaviour: an agent edits the plan file's bytes directly in the
  // main checkout's working tree (e.g. by resolving "the repo root" and
  // writing there) ...
  const text = fs.readFileSync(planPath, 'utf8');
  fs.writeFileSync(planPath, text.replace('do the thing', 'do the thing → #4242'));

  // ... and separately, from another tree entirely, commits and pushes the
  // identical content — exactly the booking-branch shape, but landing on a
  // DIFFERENT file write than the one just made.
  const booker = path.join(main, '..', 'booker');
  git(main, 'worktree', 'add', '-q', '-B', 'book', booker, 'origin/main');
  fs.writeFileSync(path.join(booker, 'docs', 'plans', PLAN_NAME), text.replace('do the thing', 'do the thing → #4242'));
  git(booker, 'add', '-A');
  git(booker, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'plot: record PR #4242 for old-behaviour');
  git(booker, 'push', '-q', 'origin', 'HEAD:main');

  // The bug: the main checkout's working tree now holds an uncommitted
  // change identical to a commit already on origin, and `git status
  // --porcelain` is NOT clean even though nothing is lost.
  const porcelain = git(main, 'status', '--porcelain');
  assert.notEqual(porcelain, '', 'expected the reproduction to leave the main checkout dirty');
});

test('plot-record-pr.sh: appends the PR number and leaves the main checkout clean', () => {
  const branch = 'bug/record-pr-ok';
  const { main, desk } = makeEstate('ok', branch);

  const out = execFileSync('bash', [recordPr, branch, '4242'], { cwd: desk, encoding: 'utf8', env: childEnv() });
  assert.match(out, /push: clean/);

  git(main, 'fetch', '-q', 'origin', 'main');
  git(main, 'merge', '-q', '--ff-only', 'origin/main');

  const porcelain = git(main, 'status', '--porcelain');
  assert.equal(porcelain, '', `main checkout must stay clean:\n${porcelain}`);

  const text = fs.readFileSync(path.join(main, 'docs', 'plans', PLAN_NAME), 'utf8');
  assert.match(text, new RegExp('`' + branch + '` — do the thing → #4242'));
});

test('plot-record-pr.sh: writes PR: #N into a heading that names the branch', () => {
  const branch = 'bug/record-pr-heading';
  const body = `# Smoke Test\n\nStatus: Approved\n\n## Slices\n\n### Fix (Branch: ${branch})\n\nProse about the slice.\n`;
  const { main, desk } = makeEstate('heading', branch, body);

  execFileSync('bash', [recordPr, branch, '4243'], { cwd: desk, encoding: 'utf8', env: childEnv() });

  git(main, 'fetch', '-q', 'origin', 'main');
  git(main, 'merge', '-q', '--ff-only', 'origin/main');
  const text = fs.readFileSync(path.join(main, 'docs', 'plans', PLAN_NAME), 'utf8');
  assert.match(text, new RegExp(`### Fix \\(Branch: ${branch}, PR: #4243\\)`));
});

test('plot-record-pr.sh: the write and the commit are the same tree — no desk-local uncommitted change is left behind', () => {
  const branch = 'bug/record-pr-same-tree';
  const { desk } = makeEstate('sametree', branch);

  execFileSync('bash', [recordPr, branch, '7'], { cwd: desk, encoding: 'utf8', env: childEnv() });

  // The desk itself — the tree the agent actually runs in — must show no
  // trace of the plan edit: the write happened in a disposable worktree that
  // was torn down, never here.
  const porcelain = git(desk, 'status', '--porcelain');
  assert.equal(porcelain, '', `the desk running plot-record-pr.sh must be untouched:\n${porcelain}`);
});

test('plot-record-pr.sh: refuses to double-annotate a line that already carries a PR number', () => {
  const branch = 'bug/record-pr-twice';
  const { desk } = makeEstate('twice', branch);

  execFileSync('bash', [recordPr, branch, '1'], { cwd: desk, encoding: 'utf8', env: childEnv() });

  assert.throws(() => {
    execFileSync('bash', [recordPr, branch, '2'], { cwd: desk, encoding: 'utf8', env: childEnv(), stdio: 'pipe' });
  }, /already carries a PR annotation on the .* line/);
});

test('plot-record-pr.sh: refuses when no plan names the given branch', () => {
  const branch = 'bug/unnamed-anywhere';
  const { desk } = makeEstate('unnamed', 'bug/record-pr-ok2');

  assert.throws(() => {
    execFileSync('bash', [recordPr, branch, '1'], { cwd: desk, encoding: 'utf8', env: childEnv(), stdio: 'pipe' });
  }, /no plan in .* names branch/);
});

/** An estate whose plan only `origin/sprint/<sprint>` holds, and a desk cut from that sprint branch. */
const makeSprintEstate = (label: string, branch: string, sprint: string) => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-recordpr-${label}-`)));
  temps.push(tmp);
  const origin = path.join(tmp, 'origin.git');
  const main = path.join(tmp, 'main-checkout');
  git(tmp, 'init', '--bare', '-q', '-b', 'main', origin);
  git(tmp, 'clone', '-q', origin, main);
  git(main, 'config', 'user.email', 'test@example.invalid');
  git(main, 'config', 'user.name', 'Plot Test');
  git(main, 'config', 'commit.gpgsign', 'false');
  fs.mkdirSync(path.join(main, 'docs', 'plans'), { recursive: true });
  fs.writeFileSync(path.join(main, 'docs', 'plans', '.keep'), '');
  git(main, 'add', '-A');
  git(main, 'commit', '-qm', 'init');
  git(main, 'push', '-q', 'origin', 'main');
  git(main, 'remote', 'set-head', 'origin', 'main');
  const sprintBranch = `sprint/${sprint}`;
  git(main, 'checkout', '-q', '-b', sprintBranch);
  fs.writeFileSync(path.join(main, 'docs', 'plans', PLAN_NAME), PLAN_BODY(branch).replace('Status: Approved', `Status: Approved\nSprint: ${sprint}`));
  git(main, 'add', '-A');
  git(main, 'commit', '-qm', 'plan on the sprint branch');
  git(main, 'push', '-q', 'origin', sprintBranch);
  git(main, 'checkout', '-q', 'main');
  git(main, 'fetch', '-q', 'origin');

  const desk = path.join(tmp, 'desks', branch.replace(/\//g, '-'));
  git(main, 'worktree', 'add', '-q', '-b', branch, desk, `origin/${sprintBranch}`);
  return { tmp, origin, main, desk, sprintBranch };
};

test('plot-record-pr.sh: a plan only a sprint branch holds is recorded on that sprint branch', () => {
  const branch = 'bug/record-pr-sprint';
  const { main, desk, sprintBranch } = makeSprintEstate('sprint', branch, 'two-weeks');

  const out = execFileSync('bash', [recordPr, branch, '77'], { cwd: desk, encoding: 'utf8', env: childEnv() });
  assert.match(out, /push: clean/);

  git(main, 'fetch', '-q', 'origin');
  const onSprint = git(main, 'show', `origin/${sprintBranch}:docs/plans/${PLAN_NAME}`);
  assert.match(onSprint, new RegExp('`' + branch + '` — do the thing → #77'));
  assert.equal(git(main, 'ls-tree', '--name-only', 'origin/main', 'docs/plans/').trim(), 'docs/plans/.keep');
});

test('plot-record-pr.sh: --branch names the branch the plan is recorded on', () => {
  const branch = 'bug/record-pr-named';
  const { main, sprintBranch } = makeSprintEstate('named', branch, 'named-one');

  const out = execFileSync('bash', [recordPr, '--branch', sprintBranch, branch, '78'], { cwd: main, encoding: 'utf8', env: childEnv() });
  assert.match(out, /push: clean/);

  git(main, 'fetch', '-q', 'origin');
  assert.match(git(main, 'show', `origin/${sprintBranch}:docs/plans/${PLAN_NAME}`), /do the thing → #78/);
});

test('plot-record-pr.sh: a launcher that execs its bundle and decides nothing', () => {
  const text = fs.readFileSync(recordPr, 'utf8');
  assert.match(text, /bundle="\$script_dir\/board\/plot-record-pr\.mjs"/, 'the launcher must resolve board/plot-record-pr.mjs');
  assert.match(text, /^exec node "\$bundle" "\$@"$/m, 'the launcher must exec the bundle with its arguments');
  assert.doesNotMatch(text, /^\s*git /m, 'the launcher must run no git command of its own');
});

// docs/plans/2026-12-07-a-killed-booking-frees-its-branch.md: a record killed
// before its `finally` leaves `.plot-record-pr-<slug>.<pid>` holding
// `plot/record-pr-<slug>`, and every later record for the slug used to refuse.

test('plot-record-pr.sh: a dead record\'s leftover worktree is pinned, removed, and the PR is recorded', () => {
  const branch = 'bug/record-pr-leftover';
  const { main, desk } = makeEstate('leftover', branch);
  const bookbr = 'plot/record-pr-record-pr-leftover';
  const planted = plantLeftover(main, '.plot-record-pr-record-pr-leftover', deadPid(), bookbr);

  const r = runBoth('bash', [recordPr, branch, '91'], { cwd: desk, env: withOwnPins(childEnv()), encoding: 'utf8' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /push: clean/);
  assertCleared(main, bookbr, planted, r.out);
  git(main, 'fetch', '-q', 'origin');
  assert.match(git(main, 'show', `origin/main:docs/plans/${PLAN_NAME}`), /do the thing → #91/);
});

test('plot-record-pr.sh: --branch clears a dead record\'s leftover worktree and records on the named branch', () => {
  const branch = 'bug/record-pr-leftover-named';
  const { main, sprintBranch } = makeSprintEstate('leftover-named', branch, 'leftover-one');
  const bookbr = 'plot/record-pr-record-pr-leftover-named';
  const planted = plantLeftover(main, '.plot-record-pr-record-pr-leftover-named', deadPid(), bookbr, `origin/${sprintBranch}`);

  const r = runBoth('bash', [recordPr, '--branch', sprintBranch, branch, '92'], { cwd: main, env: withOwnPins(childEnv()), encoding: 'utf8' });
  assert.equal(r.code, 0, r.out);
  assertCleared(main, bookbr, planted, r.out);
  git(main, 'fetch', '-q', 'origin');
  assert.match(git(main, 'show', `origin/${sprintBranch}:docs/plans/${PLAN_NAME}`), /do the thing → #92/);
});

// docs/plans/2026-12-21-a-same-branch-plan-works-after-the-path.md: a one-slice
// `Impl: same branch` plan lives only on its work branch, and the record goes
// into the person's checkout of that branch, so their next push fast-forwards.

const SAME_BRANCH_BODY = (branches: readonly string[]) =>
  `# Same Branch\n\n## Status\n\n- **State:** Approved\n- **Impl:** same branch\n\n## Slices\n\n### Fix\n\n${branches.map((b) => `- \`${b}\` — do the thing`).join('\n')}\n`;

/** An origin whose `main` holds no plan, and a checkout of `branch` that tracks `origin/<branch>` and holds the plan. */
const makeSameBranchEstate = (label: string, branch: string, branches: readonly string[] = [branch]) => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `plot-recordpr-${label}-`)));
  temps.push(tmp);
  const origin = path.join(tmp, 'origin.git');
  const main = path.join(tmp, 'main-checkout');
  git(tmp, 'init', '--bare', '-q', '-b', 'main', origin);
  git(tmp, 'clone', '-q', origin, main);
  git(main, 'config', 'user.email', 'test@example.invalid');
  git(main, 'config', 'user.name', 'Plot Test');
  git(main, 'config', 'commit.gpgsign', 'false');
  fs.mkdirSync(path.join(main, 'docs', 'plans'), { recursive: true });
  fs.writeFileSync(path.join(main, 'docs', 'plans', '.keep'), '');
  fs.writeFileSync(path.join(main, 'README.md'), 'readme\n');
  git(main, 'add', '-A');
  git(main, 'commit', '-qm', 'init');
  git(main, 'push', '-q', 'origin', 'main');
  git(main, 'remote', 'set-head', 'origin', 'main');
  const desk = path.join(tmp, 'desks', branch.replace(/\//g, '-'));
  git(main, 'worktree', 'add', '-q', '-b', branch, desk, 'origin/main');
  fs.writeFileSync(path.join(desk, 'docs', 'plans', PLAN_NAME), SAME_BRANCH_BODY(branches));
  git(desk, 'add', '-A');
  git(desk, 'commit', '-qm', 'the plan and its work');
  git(desk, 'push', '-q', '-u', 'origin', branch);
  return { tmp, origin, main, desk };
};

test('plot-record-pr.sh: a same-branch plan is recorded in the checkout of its work branch, and the next push fast-forwards', () => {
  const branch = 'bug/record-pr-same-branch';
  const { main, desk } = makeSameBranchEstate('samebranch', branch);
  const mainBefore = git(main, 'rev-parse', 'origin/main').trim();

  const r = runBoth('bash', [recordPr, branch, '4400'], { cwd: desk, env: childEnv(), encoding: 'utf8' });
  assert.equal(r.code, 0, r.out);

  assert.deepEqual(git(desk, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n'), [`docs/plans/${PLAN_NAME}`]);
  assert.match(fs.readFileSync(path.join(desk, 'docs', 'plans', PLAN_NAME), 'utf8'), /do the thing → #4400/);
  assert.equal(git(desk, 'status', '--porcelain'), '');
  git(desk, 'fetch', '-q', 'origin');
  assert.equal(git(desk, 'rev-parse', `origin/${branch}`).trim(), git(desk, 'rev-parse', 'HEAD').trim());
  assert.equal(git(desk, 'rev-parse', 'origin/main').trim(), mainBefore, 'origin/main must gain no commit');

  fs.writeFileSync(path.join(desk, 'later.txt'), 'later\n');
  git(desk, 'add', 'later.txt');
  git(desk, 'commit', '-qm', 'later work');
  git(desk, 'push', '-q', 'origin', branch); // no --force: it must fast-forward
  assert.equal(git(desk, 'rev-parse', `origin/${branch}`).trim(), git(desk, 'rev-parse', 'HEAD').trim());
});

test('plot-record-pr.sh: a same-branch checkout with a modified or staged file refuses by name and commits nothing', () => {
  for (const staged of [false, true]) {
    const branch = `bug/record-pr-dirty-${staged ? 'staged' : 'modified'}`;
    const { desk } = makeSameBranchEstate(`dirty${staged}`, branch);
    const head = git(desk, 'rev-parse', 'HEAD').trim();
    fs.writeFileSync(path.join(desk, 'README.md'), 'changed\n');
    if (staged) git(desk, 'add', 'README.md');
    const status = git(desk, 'status', '--porcelain');

    const r = runBoth('bash', [recordPr, branch, '4401'], { cwd: desk, env: childEnv(), encoding: 'utf8' });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /checkout-dirty/);
    assert.match(r.out, new RegExp(`plot-record-pr\\.sh ${branch} 4401`));
    assert.equal(git(desk, 'rev-parse', 'HEAD').trim(), head, 'no commit');
    assert.equal(git(desk, 'status', '--porcelain'), status, 'the file stays as it was');
    assert.equal(fs.readFileSync(path.join(desk, 'README.md'), 'utf8'), 'changed\n');
    assert.doesNotMatch(fs.readFileSync(path.join(desk, 'docs', 'plans', PLAN_NAME), 'utf8'), /→ #4401/);
  }
});

test('plot-record-pr.sh: a same-branch checkout that does not track origin/<branch> refuses by name', () => {
  const branch = 'bug/record-pr-untracked';
  const { desk } = makeSameBranchEstate('untracked', branch);
  git(desk, 'branch', '--unset-upstream');
  const head = git(desk, 'rev-parse', 'HEAD').trim();

  const r = runBoth('bash', [recordPr, branch, '4402'], { cwd: desk, env: childEnv(), encoding: 'utf8' });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /checkout-untracked/);
  assert.match(r.out, new RegExp(`plot-record-pr\\.sh ${branch} 4402`));
  assert.equal(git(desk, 'rev-parse', 'HEAD').trim(), head);
});

test('plot-record-pr.sh: a rejected push undoes the checkout record and refuses by name', () => {
  const branch = 'bug/record-pr-rejected';
  const { tmp, origin, desk } = makeSameBranchEstate('rejected', branch);
  const head = git(desk, 'rev-parse', 'HEAD').trim();
  // Someone else moves origin/<branch> ahead.
  const other = path.join(tmp, 'other');
  git(tmp, 'clone', '-q', '-b', branch, origin, other);
  fs.writeFileSync(path.join(other, 'theirs.txt'), 'theirs\n');
  git(other, 'add', '-A');
  git(other, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'theirs');
  git(other, 'push', '-q', 'origin', branch);

  const r = runBoth('bash', [recordPr, branch, '4403'], { cwd: desk, env: childEnv(), encoding: 'utf8' });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /push-rejected/);
  assert.match(r.out, new RegExp(`plot-record-pr\\.sh ${branch} 4403`));
  assert.equal(git(desk, 'rev-parse', 'HEAD').trim(), head, 'no local-only record commit stays behind');
  assert.equal(git(desk, 'status', '--porcelain'), '');
  assert.equal(git(desk, 'rev-parse', '--abbrev-ref', '@{upstream}').trim(), `origin/${branch}`);
});

test('plot-record-pr.sh: a same-branch plan recorded from a caller not on its work branch goes through the disposable worktree', () => {
  const branch = 'bug/record-pr-elsewhere';
  const { main, desk } = makeSameBranchEstate('elsewhere', branch);
  // The caller is the main checkout on `main`, which holds the plan in its tree.
  fs.copyFileSync(path.join(desk, 'docs', 'plans', PLAN_NAME), path.join(main, 'docs', 'plans', PLAN_NAME));
  const r = runBoth('bash', [recordPr, branch, '4404'], { cwd: main, env: childEnv(), encoding: 'utf8' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /push: clean/);
  git(main, 'fetch', '-q', 'origin');
  assert.match(git(main, 'show', `origin/${branch}:docs/plans/${PLAN_NAME}`), /do the thing → #4404/);
});
