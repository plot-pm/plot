// A supersession decides on the plan text it writes onto.
//
// `plot-supersede.mjs` decides once on the caller's checkout, then decides
// again on the booking branch cut from `origin/<default>` (`bookSupersession`,
// `packages/board/src/server/entry/supersession.ts`), and again on every retry
// cut. A clone that is not pulled reads a plan as Draft that `main` already
// holds as Delivered; the booking must refuse that plan, and must keep every
// line another person wrote on `main`.
//
// The successor is read in the booking worktree first, and in the caller's
// checkout where the cut does not hold it (`successorElsewhere`), so a
// successor plan that exists only in the caller's clone still books.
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
const BUNDLE = path.resolve(here, '../../skills/plot/scripts/board/plot-supersede.mjs');

const SLUG = 'old-plan';
const REL = 'docs/plans/2026-12-01-old-plan.md';
const SUCCESSOR = 'new-plan';
const SUCCESSOR_REL = 'docs/plans/2026-12-02-new-plan.md';
const BOOKING = `plot/supersede-${SLUG}`;
const NOTE = 'A NOTE, written on main by another person after clone A was taken.';
const plan = (title: string): string => `# ${title}

## Status

- **State:** Draft
- **Type:** feature
- **Review:** in-session
- **Impl:** own branches
- **Approved:**
- **Delivered:**

## Slices

### Slice one
- \`feature/${title.toLowerCase().replace(/ /g, '-')}\` — the work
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

/**
 * A bare origin holding the Draft plan, and clones A and B taken from it.
 * `successorOnOrigin` puts the successor plan on origin too; without it no
 * clone holds the successor until a case writes one.
 */
const estate = (successorOnOrigin: boolean) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-supersede-booked-')));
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
  fs.writeFileSync(
    path.join(seed, 'CLAUDE.md'),
    '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n- **Delivered index:** docs/plans/delivered/\n'
      + '- **People:** sandbox = Sandbox Person\n',
  );
  fs.writeFileSync(path.join(seed, REL), plan('Old plan'));
  fs.writeFileSync(path.join(seed, 'docs/plans/delivered/.gitkeep'), '');
  fs.symlinkSync(`../${path.basename(REL)}`, path.join(seed, `docs/plans/active/${SLUG}.md`));
  if (successorOnOrigin) fs.writeFileSync(path.join(seed, SUCCESSOR_REL), plan('New plan'));
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', 'plan');
  git(seed, 'push', '-q', 'origin', 'HEAD:main');

  const a = path.join(root, 'A');
  const b = path.join(root, 'B');
  git(root, 'clone', '-q', origin, a);
  git(root, 'clone', '-q', origin, b);
  return { stub, origin, a, b };
};

/** Commits, in clone B, the plan approved and delivered, and returns the commit; pushes nothing. */
const commitDelivered = (b: string): string => {
  const file = path.join(b, REL);
  const text = fs.readFileSync(file, 'utf8')
    .replace('- **State:** Draft\n', '- **State:** Delivered\n')
    .replace('- **Approved:**\n', '- **Approved:** 2026-12-10, Other Person, in-session\n')
    .replace('- **Delivered:**\n', '- **Delivered:** 2026-12-15\n');
  fs.writeFileSync(file, text);
  git(b, 'mv', `docs/plans/active/${SLUG}.md`, `docs/plans/delivered/${SLUG}.md`);
  git(b, 'commit', '-qam', 'plan: approved and delivered (other clone)');
  return git(b, 'rev-parse', 'HEAD').trim();
};

/** Commits, in clone B, a note appended to the plan; pushes nothing. */
const commitNote = (b: string): void => {
  fs.appendFileSync(path.join(b, REL), `\n## Notes\n\n${NOTE}\n`);
  git(b, 'commit', '-qam', 'plan: a note (other clone)');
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

/** Runs the supersede bundle in `cwd` with the fake host first on PATH. */
const supersede = (cwd: string, stub: string): { code: number; out: string } => {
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
  const r = spawnSync(process.execPath, [BUNDLE, '--who', 'Sandbox Person', '--by', SUCCESSOR, SLUG], { cwd, env, encoding: 'utf8' });
  return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}` };
};

/** The branches and worktrees a run may leave behind in clone A and on origin. */
const leftovers = (a: string, origin: string): string[] => [
  ...git(a, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(origin, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(a, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).slice(1),
];

test('a stale clone refuses to supersede a plan that main holds as Delivered', () => {
  const { stub, origin, a, b } = estate(true);
  commitDelivered(b);
  git(b, 'push', '-q', 'origin', 'HEAD:main');
  const before = git(origin, 'rev-parse', 'main').trim();
  assert.match(fs.readFileSync(path.join(a, REL), 'utf8'), /- \*\*State:\*\* Draft\n/, 'clone A is behind');

  const { code, out } = supersede(a, stub);

  assert.equal(code, 1, out);
  assert.match(out, /delivered/i);
  assert.equal(git(origin, 'rev-parse', 'main').trim(), before, 'nothing landed on main');
  assert.match(onOrigin(origin), /- \*\*State:\*\* Delivered\n/);
  assert.deepEqual(leftovers(a, origin), []);
});

test('a stale clone supersedes onto main\'s text with a successor that only clone A holds', () => {
  const { stub, origin, a, b } = estate(false);
  commitNote(b);
  git(b, 'push', '-q', 'origin', 'HEAD:main');
  fs.writeFileSync(path.join(a, SUCCESSOR_REL), plan('New plan'));
  git(a, 'add', SUCCESSOR_REL);
  git(a, 'commit', '-qm', 'successor plan, not pushed');

  const { code, out } = supersede(a, stub);

  assert.equal(code, 0, out);
  const after = onOrigin(origin);
  assert.match(after, /- \*\*State:\*\* Superseded\n/);
  assert.match(after, new RegExp(`- \\*\\*Superseded:\\*\\* \\d{4}-\\d{2}-\\d{2}, by \`${SUCCESSOR}\``));
  assert.ok(after.includes(NOTE), "B's note survives the booking");
  assert.throws(() => git(origin, 'cat-file', '-e', `main:${SUCCESSOR_REL}`), 'the successor plan stays in clone A');
  assert.deepEqual(leftovers(a, origin), []);
});

test('a retry decides again and refuses a plan delivered between the attempts', () => {
  const { stub, origin, a, b } = estate(true);
  const moved = commitDelivered(b);
  git(b, 'push', '-q', 'origin', 'HEAD:refs/heads/staged-edit');
  rejectOnceAndMove(origin, moved);

  const { code, out } = supersede(a, stub);

  assert.equal(code, 1, out);
  assert.match(out, /rejected by the test/, 'the first push was rejected');
  assert.match(out, /delivered/i);
  assert.equal(git(origin, 'rev-parse', 'main').trim(), moved, 'main is the edit, and nothing landed on it');
  assert.deepEqual(leftovers(a, origin), []);
});
