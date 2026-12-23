// A release finish decides on the plan text it writes onto.
//
// `plot-ask.mjs release-finish <version>` reads the plans and sprints inside
// the booking branch cut from `origin/<default>`, and reads them again on every
// retry cut (`book(wt)`, `packages/board/src/server/entry/release-finish.ts`).
// A clone that is not pulled holds a sprint plan as Delivered that another
// person rejected on `main`; the finish must not book that plan as Released,
// and must leave the sprint open while its Must plan is unfinished.
//
// Each case has a bare origin, a clone A that is not pulled, and a clone B that
// moves `main` on. The release `1.2.3` is tagged on origin before either clone
// is taken. A fake `gh` on PATH stands for the host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE = path.resolve(here, '../../skills/plot/scripts/board/plot-ask.mjs');

const VERSION = '1.2.3';
const BOOKING = `plot/release-v${VERSION}`;
const KEPT = 'kept';
const REJECTED = 'rejected';
const planRel = (slug: string): string => `docs/plans/2026-12-01-${slug}.md`;
const SPRINT_REL = 'docs/sprints/2026-W51-s.md';
const plan = (title: string): string => `# ${title}

## Status

- **State:** Delivered
- **Type:** feature
- **Review:** in-session
- **Approved:** 2026-12-05, Sandbox Person, in-session
- **Delivered:** 2026-12-10

## Notes

- one
`;
const SPRINT = `# Sprint: S

> goal

## Status

- **State:** Active
- **Start:** 2026-12-01
- **End:** 2026-12-31
- **Release:** ${VERSION}

## Sprint Goal

g

### Must Have

- [x] [${KEPT}] the kept plan
- [x] [${REJECTED}] the rejected plan

### Should Have

## Notes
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

/** A bare origin holding two Delivered sprint plans, the active sprint and the release tag, and clones A and B taken from it. */
const estate = () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-release-finish-booked-')));
  made.push(root);
  const stub = path.join(root, 'stub');
  fs.mkdirSync(stub);
  fs.writeFileSync(path.join(stub, 'gh'), FAKE_GH, { mode: 0o755 });

  const origin = path.join(root, 'origin.git');
  const seed = path.join(root, 'seed');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, seed);
  fs.mkdirSync(path.join(seed, 'docs/plans/active'), { recursive: true });
  fs.mkdirSync(path.join(seed, 'docs/plans/delivered'), { recursive: true });
  fs.mkdirSync(path.join(seed, 'docs/sprints/active'), { recursive: true });
  fs.writeFileSync(
    path.join(seed, 'CLAUDE.md'),
    '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n- **Delivered index:** docs/plans/delivered/\n'
      + '- **Sprint directory:** docs/sprints/\n- **People:** sandbox = Sandbox Person\n',
  );
  fs.writeFileSync(path.join(seed, 'package.json'), `{"name":"x","version":"${VERSION}"}\n`);
  for (const slug of [KEPT, REJECTED]) {
    fs.writeFileSync(path.join(seed, planRel(slug)), plan(slug));
    fs.symlinkSync(`../${path.basename(planRel(slug))}`, path.join(seed, `docs/plans/delivered/${slug}.md`));
  }
  fs.writeFileSync(path.join(seed, 'docs/plans/active/.gitkeep'), '');
  fs.writeFileSync(path.join(seed, SPRINT_REL), SPRINT);
  fs.symlinkSync(`../${path.basename(SPRINT_REL)}`, path.join(seed, `docs/sprints/active/${path.basename(SPRINT_REL)}`));
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', `release ${VERSION}`);
  git(seed, 'push', '-q', 'origin', 'HEAD:main');
  git(seed, 'tag', `v${VERSION}`);
  git(seed, 'push', '-q', 'origin', `v${VERSION}`);

  const a = path.join(root, 'A');
  const b = path.join(root, 'B');
  git(root, 'clone', '-q', origin, a);
  git(root, 'clone', '-q', origin, b);
  return { stub, origin, a, b };
};

/** Commits, in clone B, the rejection of the `rejected` plan, as `plot-reject` writes it, and returns the commit; pushes nothing. */
const commitRejection = (b: string): string => {
  const file = path.join(b, planRel(REJECTED));
  const text = fs.readFileSync(file, 'utf8')
    .replace('- **State:** Delivered\n', '- **State:** Approved\n')
    .replace('- **Delivered:** 2026-12-10\n', '- **Rejected:** 2026-12-20 (delivered too early)\n- **Delivered:** 2026-12-10\n');
  fs.writeFileSync(file, text);
  git(b, 'mv', `docs/plans/delivered/${REJECTED}.md`, `docs/plans/active/${REJECTED}.md`);
  git(b, 'commit', '-qam', 'plan: rejected (other clone)');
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

/** A file as `origin` holds it on `main`. */
const onOrigin = (origin: string, rel: string): string => git(origin, 'show', `main:${rel}`);

/** Runs `plot-ask.mjs release-finish <version>` in `cwd` with the fake host first on PATH. */
const releaseFinish = (cwd: string, stub: string): { code: number; out: string } => {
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
  const r = spawnSync(process.execPath, [BUNDLE, 'release-finish', VERSION], { cwd, env, encoding: 'utf8' });
  return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}` };
};

/** The branches and worktrees a run may leave behind in clone A and on origin. */
const leftovers = (a: string, origin: string): string[] => [
  ...git(a, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(origin, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(a, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).slice(1),
];

/** Asserts what origin holds after a finish that decided on the rejection. */
const assertDecidedOnTheRejection = (origin: string, rejectedText: string, out: string): void => {
  assert.match(onOrigin(origin, planRel(KEPT)), /- \*\*State:\*\* Released\n/);
  assert.match(onOrigin(origin, planRel(KEPT)), new RegExp(`- \\*\\*Released:\\*\\* \\d{4}-\\d{2}-\\d{2}, v${VERSION.replace(/\./g, '\\.')}`));
  assert.equal(onOrigin(origin, planRel(REJECTED)), rejectedText, 'the rejected plan is not booked, byte for byte');
  assert.match(onOrigin(origin, SPRINT_REL), /- \*\*State:\*\* Active\n/, 'the sprint stays open');
  assert.match(out, new RegExp(`${REJECTED} \\(must, phase approved\\)`, 'i'));
};

test('a stale clone does not book a sprint plan that main holds as rejected', () => {
  const { stub, origin, a, b } = estate();
  commitRejection(b);
  git(b, 'push', '-q', 'origin', 'HEAD:main');
  const rejectedText = onOrigin(origin, planRel(REJECTED));
  assert.match(fs.readFileSync(path.join(a, planRel(REJECTED)), 'utf8'), /- \*\*State:\*\* Delivered\n/, 'clone A is behind');

  const { code, out } = releaseFinish(a, stub);

  assert.equal(code, 0, out);
  assertDecidedOnTheRejection(origin, rejectedText, out);
  assert.deepEqual(leftovers(a, origin), []);
});

test('a retry decides again and does not book a sprint plan rejected between the attempts', () => {
  const { stub, origin, a, b } = estate();
  const moved = commitRejection(b);
  git(b, 'push', '-q', 'origin', 'HEAD:refs/heads/staged-edit');
  rejectOnceAndMove(origin, moved);
  const rejectedText = git(origin, 'show', `${moved}:${planRel(REJECTED)}`);

  const { code, out } = releaseFinish(a, stub);

  assert.equal(code, 0, out);
  assert.match(out, /rejected by the test/, 'the first push was rejected');
  assertDecidedOnTheRejection(origin, rejectedText, out);
  assert.equal(git(origin, 'rev-parse', 'main^').trim(), moved, 'the booking lands on the rejection');
  assert.deepEqual(leftovers(a, origin), []);
});
