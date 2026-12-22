// An approval decides its arm on the plan text it writes onto.
//
// #4327: a clone behind `main` read a plan as Draft with `Review: pr`. Another
// person moved the plan to Design on `main`. Under `PLOT_UNATTENDED=1` with
// `PLOT_APPROVE_WHO` set to a declared handle, `plot-approve.mjs` from the
// stale clone merged the plan PR and booked the Design plan as Approved on the
// plan-PR channel, which is a person's approval that no person gave.
//
// The approval now reads the arm on `origin/main` before the plan-PR merge,
// and again on the booking's cut, and refuses `arm-moved` where either differs
// from the arm the checkout read. An Approved plan is not compared.
//
// Each case has a bare origin, a clone A that is not pulled, and a clone B that
// moves `main` on. A fake `gh` on PATH stands for the host and logs each call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE = path.resolve(here, '../../skills/plot/scripts/board/plot-approve.mjs');

const SLUG = 'arm-moves';
const BASENAME = '2026-12-01-arm-moves';
const REL = `docs/plans/${BASENAME}.md`;
const JUROR = `.plot/panels/${BASENAME}/shape-r1-shape-and-slices.md`;
const BOOKING = `plot/approve-${SLUG}`;
const PLAN = `# Arm moves

## Status

- **State:** Draft
- **Type:** bug
- **Review:** pr
- **Impl:** own branches
- **Shape:** V
- **Approved:**
- **Delivered:**

## Slices

### Slice one

- \`bug/arm-moves-work\` — the work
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

/** A host stub that answers from `state.json` and logs every call to `calls.log`. */
const fakeGh = (stub: string): string => `#!/usr/bin/env bash
exec node "${stub}/gh.mjs" "$@"
`;

const fakeGhModule = (stub: string): string => `
import fs from 'node:fs';
const argv = process.argv.slice(2);
const statePath = ${JSON.stringify(path.join(stub, 'state.json'))};
fs.appendFileSync(${JSON.stringify(path.join(stub, 'calls.log'))}, argv.join(' ') + '\\n');
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
if (argv[0] === 'pr' && argv[1] === 'view') {
  process.stdout.write(JSON.stringify({
    number: state.number, state: state.state, isDraft: false,
    url: 'https://example.invalid/pr/' + state.number, mergeCommit: null,
    headRefOid: state.headSha, headRefName: 'idea/${SLUG}', baseRefName: 'main',
  }));
} else if (argv[0] === 'pr' && argv[1] === 'merge') {
  state.state = 'MERGED';
  fs.writeFileSync(statePath, JSON.stringify(state));
  process.stdout.write('merged');
} else if (argv[0] === 'pr' && argv[1] === 'list') {
  process.stdout.write('[]');
} else if (argv[0] === 'repo' && argv[1] === 'view') {
  process.stdout.write('main');
} else {
  process.stdout.write('{}');
}
`;

/** Where the plan PR stands: merged before the run, or still open with its head on origin. */
type PrState = 'MERGED' | 'OPEN';

interface Estate {
  stub: string;
  origin: string;
  a: string;
  b: string;
}

/**
 * A bare origin holding the plan, its plan PR, and clones A and B.
 *
 * For an OPEN plan PR, `idea/<slug>` carries the plan with one marker line
 * appended, and `main` carries the same text: the default branch holds the
 * plan and the PR changes it, which is the shape whose merge the approval must
 * not reach. Clone A holds `main`'s copy, which equals the head's copy.
 */
const estate = (pr: PrState, config: { gates?: string } = {}): Estate => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-approve-booked-')));
  made.push(root);
  const stub = path.join(root, 'stub');
  fs.mkdirSync(stub);
  fs.writeFileSync(path.join(stub, 'gh'), fakeGh(stub), { mode: 0o755 });
  fs.writeFileSync(path.join(stub, 'gh.mjs'), fakeGhModule(stub));
  fs.writeFileSync(path.join(stub, 'calls.log'), '');

  const origin = path.join(root, 'origin.git');
  const seed = path.join(root, 'seed');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, seed);
  fs.mkdirSync(path.join(seed, 'docs/plans/active'), { recursive: true });
  fs.writeFileSync(
    path.join(seed, 'CLAUDE.md'),
    '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n'
      + '- **People:** jwloka = Jan Wloka\n'
      + (config.gates === undefined ? '' : `- **Shape gates:** ${config.gates}\n`),
  );
  fs.writeFileSync(path.join(seed, REL), PLAN);
  fs.symlinkSync(`../${path.basename(REL)}`, path.join(seed, `docs/plans/active/${SLUG}.md`));
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', 'plan');
  git(seed, 'push', '-q', 'origin', 'HEAD:main');

  let headSha = '';
  if (pr === 'OPEN') {
    const parent = git(seed, 'rev-parse', 'HEAD').trim();
    const marked = `${PLAN}<!-- plan head -->\n`;
    fs.writeFileSync(path.join(seed, REL), marked);
    git(seed, 'commit', '-qam', 'plan on main');
    git(seed, 'push', '-q', 'origin', 'HEAD:main');
    git(seed, 'checkout', '-q', '--detach', parent);
    fs.writeFileSync(path.join(seed, REL), marked);
    git(seed, 'commit', '-qam', 'plan head');
    headSha = git(seed, 'rev-parse', 'HEAD').trim();
    git(seed, 'push', '-q', 'origin', `${headSha}:refs/heads/idea/${SLUG}`);
  }
  fs.writeFileSync(path.join(stub, 'state.json'), JSON.stringify({ number: 42, state: pr, headSha }));

  const a = path.join(root, 'A');
  const b = path.join(root, 'B');
  git(root, 'clone', '-q', origin, a);
  git(root, 'clone', '-q', origin, b);
  git(a, 'remote', 'set-head', 'origin', 'main');
  return { stub, origin, a, b };
};

/** What clone B pushes to `main`. */
type Move = 'design' | 'approved' | 'juror';

/** Commits `move` in clone B and pushes it to `main`. */
const pushMove = (b: string, move: Move): void => {
  if (move === 'juror') {
    fs.mkdirSync(path.join(b, path.dirname(JUROR)), { recursive: true });
    fs.writeFileSync(path.join(b, JUROR), 'Shape: O\n');
    git(b, 'add', '-A');
  } else {
    const file = path.join(b, REL);
    let text = fs.readFileSync(file, 'utf8').replace(/- \*\*State:\*\* \w+\n/, `- **State:** ${move === 'design' ? 'Design' : 'Approved'}\n`);
    if (move === 'approved') text = text.replace('- **Approved:**\n', '- **Approved:** 2026-12-20, jwloka, in-session\n');
    fs.writeFileSync(file, text);
  }
  git(b, 'commit', '-qam', `plan: ${move} (other clone)`);
  git(b, 'push', '-q', 'origin', 'HEAD:main');
};

/** Moves clone A's own copy to Design and commits it locally, as a clone that read Design. */
const readDesignIn = (a: string): void => {
  const file = path.join(a, REL);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('- **State:** Draft\n', '- **State:** Design\n'));
  git(a, 'commit', '-qam', 'plan: design');
  git(a, 'push', '-q', 'origin', 'HEAD:main');
};

/** Runs the approve bundle in `cwd` with the fake host first on PATH. */
const approve = (
  cwd: string,
  stub: string,
  opts: { unattended?: boolean; who?: string; dryRun?: boolean } = {},
): { code: number; out: string } => {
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
  for (const key of ['PLOT_UNATTENDED', 'PLOT_APPROVE_WHO', 'PLOT_REPO_ROOT', 'GH_TOKEN', 'GITHUB_TOKEN']) delete env[key];
  if (opts.unattended === true) {
    env.PLOT_UNATTENDED = '1';
    env.PLOT_APPROVE_WHO = 'jwloka';
  }
  const args = [BUNDLE, ...(opts.dryRun === true ? ['--dry-run'] : []), ...(opts.who === undefined ? [] : ['--who', opts.who]), SLUG];
  const r = spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8' });
  return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}` };
};

/** The plan as `origin` holds it on `main`. */
const onOrigin = (origin: string): string => git(origin, 'show', `main:${REL}`);

/** The host calls the run made, one per line. */
const hostCalls = (stub: string): string[] => fs.readFileSync(path.join(stub, 'calls.log'), 'utf8').split('\n').filter((l) => l !== '');

/** The booking branches and worktrees a run may leave behind in clone A and on origin. */
const leftovers = (a: string, origin: string): string[] => [
  ...git(a, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(origin, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(a, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).slice(1),
];

test('a stale clone refuses arm-moved for a plan moved to Design after its plan PR merged', () => {
  const { stub, origin, a, b } = estate('MERGED');
  pushMove(b, 'design');
  assert.match(fs.readFileSync(path.join(a, REL), 'utf8'), /- \*\*State:\*\* Draft\n/, 'clone A is behind');

  const { code, out } = approve(a, stub, { unattended: true });

  assert.equal(code, 1, out);
  assert.match(out, /moved under this approval/);
  assert.match(out, /'pr' arm/);
  assert.match(out, /'person' arm/);
  assert.match(onOrigin(origin), /- \*\*State:\*\* Design\n/, 'origin still reads Design');
  assert.match(onOrigin(origin), /- \*\*Approved:\*\*\n/, 'origin carries no approval record');
  assert.deepEqual(leftovers(a, origin), []);
});

test('a stale clone refuses arm-moved before it merges an open plan PR', () => {
  const { stub, origin, a, b } = estate('OPEN');
  pushMove(b, 'design');

  const { code, out } = approve(a, stub, { unattended: true });

  assert.equal(code, 1, out);
  assert.match(out, /moved under this approval/);
  assert.match(out, /Nothing was merged/);
  assert.deepEqual(hostCalls(stub).filter((c) => c.startsWith('pr merge')), [], 'the host was asked to merge nothing');
  assert.match(onOrigin(origin), /- \*\*State:\*\* Design\n/);
  assert.deepEqual(leftovers(a, origin), []);
});

test('a stale clone that read Design answers already recorded where main approved the plan', () => {
  const { stub, origin, a, b } = estate('MERGED');
  readDesignIn(a);
  git(b, 'pull', '-q', 'origin', 'main');
  pushMove(b, 'approved');
  const before = git(origin, 'rev-parse', 'main').trim();

  const { code, out } = approve(a, stub, { who: 'jwloka' });

  assert.equal(code, 0, out);
  assert.doesNotMatch(out, /moved under this approval/);
  assert.match(out, /record=already/);
  assert.equal(git(origin, 'rev-parse', 'main').trim(), before, 'nothing landed on main');
  assert.deepEqual(leftovers(a, origin), []);
});

test('a clone with no move on main approves the plan', () => {
  const { stub, origin, a } = estate('MERGED');

  const { code, out } = approve(a, stub, { unattended: true });

  assert.equal(code, 0, out);
  const after = onOrigin(origin);
  assert.match(after, /- \*\*State:\*\* Approved\n/);
  assert.match(after, /- \*\*Approved:\*\* \d{4}-\d{2}-\d{2}, jwloka, plan-PR #42 merged\n/);
  assert.deepEqual(leftovers(a, origin), []);
});

test('a stale clone refuses arm-moved where a juror file on main makes the shape disagree', () => {
  const { stub, origin, a, b } = estate('OPEN', { gates: 'disagree' });
  pushMove(b, 'juror');

  const { code, out } = approve(a, stub, { unattended: true });

  assert.equal(code, 1, out);
  assert.match(out, /moved under this approval/);
  assert.match(out, /'pr' arm/);
  assert.match(out, /'person' arm/);
  assert.deepEqual(hostCalls(stub).filter((c) => c.startsWith('pr merge')), [], 'the host was asked to merge nothing');
  assert.match(onOrigin(origin), /- \*\*State:\*\* Draft\n/);
  assert.deepEqual(leftovers(a, origin), []);
});

test('a dry run from a stale clone refuses arm-moved and writes nothing to origin', () => {
  const { stub, origin, a, b } = estate('OPEN');
  pushMove(b, 'design');
  const before = git(origin, 'for-each-ref').trim();

  const { code, out } = approve(a, stub, { unattended: true, dryRun: true });

  assert.equal(code, 1, out);
  assert.match(out, /moved under this approval/);
  assert.equal(git(origin, 'for-each-ref').trim(), before, 'origin holds the same refs');
  assert.deepEqual(hostCalls(stub).filter((c) => c.startsWith('pr merge') || c.startsWith('api')), [], 'the host was asked to write nothing');
  assert.deepEqual(leftovers(a, origin), []);
});
