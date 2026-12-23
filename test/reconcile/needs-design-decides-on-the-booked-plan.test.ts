// A Design move decides on the plan text it writes onto.
//
// `plot-needs-design` judged the plan in the caller's checkout and replayed the
// decided writes onto the plan found at `origin/<default>`. A clone one commit
// behind wrote `Design` over an Approved or a Delivered plan (finding 2 of
// `docs/domain/model/README.md`), and replaced a Spec section written on
// `main` with the placeholder (finding 10). The booking now decides again on
// the text at each cut of the booking branch, the first one and every retry.
//
// Each case has a bare origin, a clone A that is not pulled, and a clone B that
// moves `main` on. The plan declares `Review: in-session`, so the move books on
// `plot/needs-design-<slug>` and pushes to `main`. A fake `gh` on PATH stands
// for the host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.resolve(here, '../../skills/plot/scripts');
const BUNDLE = path.join(SCRIPTS, 'board', 'plot-needs-design.mjs');

const SLUG = 'design-me';
const REL = 'docs/plans/2026-12-01-design-me.md';
const BOOKING = `plot/needs-design-${SLUG}`;
const PLACEHOLDER = '_To be filled in during Design._';
const SPEC = 'THE SPEC, written by another person after clone A was taken.';
const PLAN = `# Design me

## Status

- **State:** Draft
- **Type:** feature
- **Review:** in-session
- **Impl:** own branches
- **Approved:**
- **Delivered:**
- **Started:**

## Slices

### Slice one
- \`feature/alpha\` — the first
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

/** A bare origin holding the Draft plan, and clones A and B taken from it. */
const estate = () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-needs-design-booked-')));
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
    '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n- **Delivered index:** docs/plans/delivered/\n',
  );
  fs.writeFileSync(path.join(seed, REL), PLAN);
  fs.writeFileSync(path.join(seed, 'docs/plans/delivered/.gitkeep'), '');
  fs.symlinkSync(`../${path.basename(REL)}`, path.join(seed, `docs/plans/active/${SLUG}.md`));
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', 'plan');
  git(seed, 'push', '-q', 'origin', 'HEAD:main');

  const a = path.join(root, 'A');
  const b = path.join(root, 'B');
  git(root, 'clone', '-q', origin, a);
  git(root, 'clone', '-q', origin, b);
  return { root, stub, origin, a, b };
};

/** The plan text clone B commits: moved to Approved or Delivered, or given a written Spec. */
type Edit = 'approved' | 'delivered' | 'spec';

/** Commits `edit` in clone B and returns the commit; pushes nothing. */
const commitEdit = (b: string, edit: Edit): string => {
  const file = path.join(b, REL);
  let text = fs.readFileSync(file, 'utf8');
  if (edit === 'spec') {
    text += `\n## Spec\n\n${SPEC}\n`;
  } else {
    text = text
      .replace('- **State:** Draft\n', `- **State:** ${edit === 'approved' ? 'Approved' : 'Delivered'}\n`)
      .replace('- **Approved:**\n', '- **Approved:** 2026-12-10, Other Person, in-session\n');
    if (edit === 'delivered') text = text.replace('- **Delivered:**\n', '- **Delivered:** 2026-12-15\n');
  }
  fs.writeFileSync(file, text);
  if (edit === 'delivered') git(b, 'mv', `docs/plans/active/${SLUG}.md`, `docs/plans/delivered/${SLUG}.md`);
  git(b, 'commit', '-qam', `plan: ${edit} (other clone)`);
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

/** The `## Spec` section of a plan text, from its heading to the end. */
const specSection = (text: string): string => text.slice(text.indexOf('## Spec'));

/** Runs the needs-design bundle in `cwd` with the fake host first on PATH. */
const needsDesign = (cwd: string, stub: string): { code: number; out: string } => {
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
  const r = spawnSync(process.execPath, [BUNDLE, '--who', 'Sandbox Person', SLUG], { cwd, env, encoding: 'utf8' });
  return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}` };
};

/** Whether `receipt_clears` accepts a Design receipt for the plan in `repo`. */
const receiptClears = (repo: string): number | null =>
  spawnSync('bash', ['-c', `. "${path.join(SCRIPTS, 'plot-state-receipt.sh')}" && receipt_clears ${REL} Design`], {
    cwd: repo,
    encoding: 'utf8',
  }).status;

/** The branches and worktrees a run may leave behind in clone A and on origin. */
const leftovers = (a: string, origin: string): string[] => [
  ...git(a, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(origin, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(a, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).slice(1),
];

for (const edit of ['approved', 'delivered'] as const) {
  test(`a stale clone refuses to move a plan that main holds as ${edit}`, () => {
    const { stub, origin, a, b } = estate();
    commitEdit(b, edit);
    git(b, 'push', '-q', 'origin', 'HEAD:main');
    const before = onOrigin(origin);
    assert.match(fs.readFileSync(path.join(a, REL), 'utf8'), /- \*\*State:\*\* Draft\n/, 'clone A is behind');

    const { code, out } = needsDesign(a, stub);

    assert.equal(code, 1, out);
    assert.match(out, new RegExp(`'${SLUG}' is (in state '${edit}'|already ${edit})`));
    assert.equal(onOrigin(origin), before, 'origin holds the same plan bytes');
    assert.notEqual(receiptClears(a), 0, 'no state receipt is left');
    assert.deepEqual(leftovers(a, origin), []);
  });
}

test('a stale clone moves a Draft plan to Design and keeps the Spec written on main', () => {
  const { stub, origin, a, b } = estate();
  commitEdit(b, 'spec');
  git(b, 'push', '-q', 'origin', 'HEAD:main');
  const spec = specSection(onOrigin(origin));

  const { code, out } = needsDesign(a, stub);

  assert.equal(code, 0, out);
  const after = onOrigin(origin);
  assert.match(after, /- \*\*State:\*\* Design\n/);
  assert.equal(specSection(after), spec, "B's Spec, byte for byte");
  assert.doesNotMatch(after, new RegExp(PLACEHOLDER.replace(/[.*_]/g, '\\$&')));
});

test('a current clone moves a Draft plan with no Spec to Design and writes the placeholder', () => {
  const { stub, origin, a } = estate();

  const { code, out } = needsDesign(a, stub);

  assert.equal(code, 0, out);
  const after = onOrigin(origin);
  assert.match(after, /- \*\*State:\*\* Design\n/);
  assert.match(specSection(after), new RegExp(`^## Spec\\n\\n${PLACEHOLDER.replace(/[.*_]/g, '\\$&')}`));
});

test('a retry decides again and refuses a plan moved to Approved between the attempts', () => {
  const { stub, origin, a, b } = estate();
  const moved = commitEdit(b, 'approved');
  git(b, 'push', '-q', 'origin', 'HEAD:refs/heads/staged-edit');
  rejectOnceAndMove(origin, moved);

  const { code, out } = needsDesign(a, stub);

  assert.equal(code, 1, out);
  assert.match(out, /rejected by the test/, 'the first push was rejected');
  assert.match(out, new RegExp(`'${SLUG}' is in state 'approved'`));
  assert.equal(git(origin, 'rev-parse', 'main').trim(), moved, 'main is the edit, and nothing landed on it');
  assert.deepEqual(leftovers(a, origin), []);
});

test('a retry keeps a Spec written on main between the attempts', () => {
  const { stub, origin, a, b } = estate();
  const moved = commitEdit(b, 'spec');
  git(b, 'push', '-q', 'origin', 'HEAD:refs/heads/staged-edit');
  rejectOnceAndMove(origin, moved);
  const spec = specSection(git(origin, 'show', `${moved}:${REL}`));

  const { code, out } = needsDesign(a, stub);

  assert.equal(code, 0, out);
  assert.match(out, /rejected by the test/, 'the first push was rejected');
  const after = onOrigin(origin);
  assert.match(after, /- \*\*State:\*\* Design\n/);
  assert.equal(specSection(after), spec, "B's Spec survives the retry");
  assert.equal(git(origin, 'rev-parse', 'main^').trim(), moved, 'the move lands on the edit');
});
