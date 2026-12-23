// A story status move decides on the story text it writes onto.
//
// `plot-story-status.mjs` decides once on the story as `origin/<default>`
// holds it, then decides again inside the booking branch cut from it, and
// again on every retry cut (`reapply`,
// `packages/board/src/server/entry/story-status-move.ts`). A clone that is not
// pulled reads a story as `ready` that `main` already holds as `active`; the
// move must ask the domain from `main`'s status, and must keep every line
// another person wrote on `main`.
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
const BUNDLE = path.resolve(here, '../../skills/plot/scripts/board/plot-story-status.mjs');

const SLUG = 'the-story';
const REL = `docs/stories/${SLUG}/STORY-${SLUG}.md`;
const BOOKING = `plot/story-status-${SLUG}`;
const LINE = 'A SESSION NOTE, written on main by another person after clone A was taken.';
const STORY = `---
title: The story
author: sandbox
status: ready
created: 2026-12-01
updated: 2026-12-01
---

# The story

## Sessions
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

/** A bare origin holding the `ready` story, and clones A and B taken from it. */
const estate = () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-story-status-booked-')));
  made.push(root);
  const stub = path.join(root, 'stub');
  fs.mkdirSync(stub);
  fs.writeFileSync(path.join(stub, 'gh'), FAKE_GH, { mode: 0o755 });

  const origin = path.join(root, 'origin.git');
  const seed = path.join(root, 'seed');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, seed);
  fs.mkdirSync(path.join(seed, path.dirname(REL)), { recursive: true });
  fs.writeFileSync(
    path.join(seed, 'CLAUDE.md'),
    '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Story directory:** docs/stories/\n- **People:** sandbox = Sandbox Person\n',
  );
  fs.writeFileSync(path.join(seed, REL), STORY);
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', 'story');
  git(seed, 'push', '-q', 'origin', 'HEAD:main');

  const a = path.join(root, 'A');
  const b = path.join(root, 'B');
  git(root, 'clone', '-q', origin, a);
  git(root, 'clone', '-q', origin, b);
  return { stub, origin, a, b };
};

/** Commits, in clone B, the story moved to `status` with a session note appended, and returns the commit; pushes nothing. */
const commitMove = (b: string, status: string): string => {
  const file = path.join(b, REL);
  const text = fs.readFileSync(file, 'utf8').replace(/^status: .*$/m, `status: ${status}`);
  fs.writeFileSync(file, `${text}\n${LINE}\n`);
  git(b, 'commit', '-qam', `story: ${status} (other clone)`);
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

/** The story as `origin` holds it on `main`. */
const onOrigin = (origin: string): string => git(origin, 'show', `main:${REL}`);

/** Runs the story status bundle in `cwd` with the fake host first on PATH. */
const moveStory = (cwd: string, stub: string, status: string): { code: number; out: string } => {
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
  const r = spawnSync(process.execPath, [BUNDLE, '--who', 'Sandbox Person', SLUG, status], { cwd, env, encoding: 'utf8' });
  return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}` };
};

/** The branches and worktrees a run may leave behind in clone A and on origin. */
const leftovers = (a: string, origin: string): string[] => [
  ...git(a, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(origin, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(a, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).slice(1),
];

test('a stale clone moves the story from main\'s status and keeps the line written on main', () => {
  const { stub, origin, a, b } = estate();
  commitMove(b, 'active');
  git(b, 'push', '-q', 'origin', 'HEAD:main');
  assert.match(fs.readFileSync(path.join(a, REL), 'utf8'), /^status: ready$/m, 'clone A is behind');
  const before = onOrigin(origin);

  const { code, out } = moveStory(a, stub, 'in-review');

  assert.equal(code, 0, out);
  const after = onOrigin(origin);
  assert.ok(after.includes(LINE), "B's line survives the move");
  assert.equal(after, before.replace(/^status: active$/m, 'status: in-review'), 'only the status line changed');
  assert.deepEqual(leftovers(a, origin), []);
});

test('a stale clone refuses a move the domain refuses from main\'s status', () => {
  const { stub, origin, a, b } = estate();
  commitMove(b, 'active');
  git(b, 'push', '-q', 'origin', 'HEAD:main');
  const before = git(origin, 'rev-parse', 'main').trim();

  // `ready -> active` is a move from clone A's status; `main` already holds `active`.
  const { code, out } = moveStory(a, stub, 'active');

  assert.equal(code, 1, out);
  assert.match(out, /status-unchanged/);
  assert.equal(git(origin, 'rev-parse', 'main').trim(), before, 'nothing landed on main');
  assert.deepEqual(leftovers(a, origin), []);
});

test('a retry decides again and refuses a move the story left between the attempts', () => {
  const { stub, origin, a, b } = estate();
  commitMove(b, 'active');
  git(b, 'push', '-q', 'origin', 'HEAD:main');
  git(a, 'pull', '-q', 'origin', 'main');
  const paused = commitMove(b, 'paused');
  git(b, 'push', '-q', 'origin', 'HEAD:refs/heads/staged-edit');
  rejectOnceAndMove(origin, paused);

  // `active -> in-review` is a move from the first cut; `paused -> in-review` is not.
  const { code, out } = moveStory(a, stub, 'in-review');

  assert.equal(code, 1, out);
  assert.match(out, /rejected by the test/, 'the first push was rejected');
  assert.match(out, /status-unreachable/);
  assert.equal(git(origin, 'rev-parse', 'main').trim(), paused, 'main is the edit, and nothing landed on it');
  assert.match(onOrigin(origin), /^status: paused$/m);
  assert.deepEqual(leftovers(a, origin), []);
});
