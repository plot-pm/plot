// A PR record decides on the plan text it writes onto.
//
// `plot-record-pr.mjs` finds the plan and annotates the slice inside the
// booking branch cut from `origin/<default>`, and annotates again on every
// retry cut (`reapply`, `packages/board/src/server/entry/record-pr.ts`). A
// clone that is not pulled holds a plan without the slice line another person
// added on `main`; the record must annotate `main`'s text and keep that line.
//
// Each case has a bare origin, a clone A that is not pulled, and a clone B that
// moves `main` on. A fake `gh` on PATH stands for the host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE = path.resolve(here, '../../skills/plot/scripts/board/plot-record-pr.mjs');

const SLUG = 'record-me';
const REL = 'docs/plans/2026-12-01-record-me.md';
const BRANCH = 'feature/alpha';
const BOOKING = 'plot/record-pr-alpha';
const PR = '42';
const ADDED = '- `feature/beta` — the second, added on main by another person after clone A was taken';
const PLAN = `# Record me

## Status

- **State:** Approved
- **Type:** feature
- **Review:** in-session
- **Impl:** own branches
- **Approved:** 2026-12-10, Sandbox Person, in-session
- **Delivered:**

## Slices

### Slice one
- \`${BRANCH}\` — the first
`;

const made: string[] = [];
process.on('exit', () => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=Sandbox Person', '-c', 'user.email=sandbox@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

const FAKE_GH = `#!/usr/bin/env bash
if [ "$1" = repo ] && [ "$2" = view ]; then
  printf 'main'
elif [ "$1" = pr ] && [ "$2" = view ]; then
  echo "no pull requests found" >&2; exit 1
elif [ "$1" = pr ] && [ "$2" = list ]; then
  printf '[]'
elif [ "$1" = api ]; then
  printf '[]'
else
  printf '{}'
fi
`;

/** A bare origin holding the Approved plan, and clones A and B taken from it. */
const estate = () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-record-pr-booked-')));
  made.push(root);
  const stub = path.join(root, 'stub');
  fs.mkdirSync(stub);
  fs.writeFileSync(path.join(stub, 'gh'), FAKE_GH, { mode: 0o755 });

  const origin = path.join(root, 'origin.git');
  const seed = path.join(root, 'seed');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, seed);
  fs.mkdirSync(path.join(seed, 'docs/plans/active'), { recursive: true });
  fs.writeFileSync(
    path.join(seed, 'CLAUDE.md'),
    '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n- **People:** sandbox = Sandbox Person\n',
  );
  fs.writeFileSync(path.join(seed, REL), PLAN);
  fs.symlinkSync(`../${path.basename(REL)}`, path.join(seed, `docs/plans/active/${SLUG}.md`));
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', 'plan');
  git(seed, 'push', '-q', 'origin', 'HEAD:main');

  const a = path.join(root, 'A');
  const b = path.join(root, 'B');
  git(root, 'clone', '-q', origin, a);
  git(root, 'clone', '-q', origin, b);
  return { stub, origin, a, b };
};

/** Commits, in clone B, a second slice line under the first, and returns the commit; pushes nothing. */
const commitSliceLine = (b: string): string => {
  fs.appendFileSync(path.join(b, REL), `${ADDED}\n`);
  git(b, 'commit', '-qam', 'plan: a second slice (other clone)');
  return git(b, 'rev-parse', 'HEAD').trim();
};

/**
 * Makes origin reject the first push to `main` and, inside that same rejection,
 * move `main` to `sha`, which must already be in origin. Every later push is
 * accepted, so the retry decides on the moved `main`.
 */
const rejectOnceAndMove = (origin: string, sha: string): void => {
  const hook = path.join(origin, 'hooks', 'pre-receive');
  const marker = path.join(origin, 'rejected-once');
  fs.writeFileSync(hook, `#!/bin/sh
[ -e "${marker}" ] && exit 0
touch "${marker}"
unset GIT_QUARANTINE_PATH GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES
git update-ref refs/heads/main ${sha}
echo "rejected by the test" >&2
exit 1
`, { mode: 0o755 });
};

/** The plan as `origin` holds it on `main`. */
const onOrigin = (origin: string): string => git(origin, 'show', `main:${REL}`);

/** The plan text with the PR recorded on the first slice line. */
const recorded = (text: string): string => text.replace(`- \`${BRANCH}\` — the first\n`, `- \`${BRANCH}\` — the first → #${PR}\n`);

/** Runs the record-pr bundle in `cwd` with the fake host first on PATH. */
const recordPr = (cwd: string, stub: string): { code: number; out: string } => {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${stub}:${process.env.PATH ?? ''}`,
    PLOT_HOST: 'github',
    PLOT_BUDGET_HOME: stub,
    PLOT_PR_INDEX_HOME: stub,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Sandbox Person',
    GIT_AUTHOR_EMAIL: 'sandbox@example.invalid',
    GIT_COMMITTER_NAME: 'Sandbox Person',
    GIT_COMMITTER_EMAIL: 'sandbox@example.invalid',
  };
  for (const key of ['PLOT_UNATTENDED', 'PLOT_REPO_ROOT', 'GH_TOKEN', 'GITHUB_TOKEN']) delete env[key];
  const r = spawnSync(process.execPath, [BUNDLE, BRANCH, PR], { cwd, env, encoding: 'utf8' });
  return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}` };
};

/** The branches and worktrees a run may leave behind in clone A and on origin. */
const leftovers = (a: string, origin: string): string[] => [
  ...git(a, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(origin, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(a, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).slice(1),
];

test('a stale clone records the PR on main\'s text and keeps the slice line written on main', () => {
  const { stub, origin, a, b } = estate();
  commitSliceLine(b);
  git(b, 'push', '-q', 'origin', 'HEAD:main');
  const before = onOrigin(origin);
  assert.ok(!fs.readFileSync(path.join(a, REL), 'utf8').includes(ADDED), 'clone A is behind');

  const { code, out } = recordPr(a, stub);

  assert.equal(code, 0, out);
  assert.equal(onOrigin(origin), recorded(before), "the record, and B's slice line byte for byte");
  assert.deepEqual(leftovers(a, origin), []);
});

test('a retry records the PR again on a slice line written on main between the attempts', () => {
  const { stub, origin, a, b } = estate();
  const moved = commitSliceLine(b);
  git(b, 'push', '-q', 'origin', 'HEAD:refs/heads/staged-edit');
  rejectOnceAndMove(origin, moved);
  const edited = git(origin, 'show', `${moved}:${REL}`);

  const { code, out } = recordPr(a, stub);

  assert.equal(code, 0, out);
  assert.match(out, /rejected by the test/, 'the first push was rejected');
  assert.equal(onOrigin(origin), recorded(edited), "B's slice line survives the retry");
  assert.equal(git(origin, 'rev-parse', 'main^').trim(), moved, 'the record lands on the edit');
  assert.deepEqual(leftovers(a, origin), []);
});
