// A release resolves its tag on the plan text it writes onto.
//
// #4328: `plot-deliver.mjs --release <version> <slug>` resolved the tag from
// the checkout's `→ #N` annotations and booked onto the default branch's plan
// text. A stale clone whose plan named only PR #10, merged before `v1.0.0`,
// booked the plan as Released in `v1.0.0` on origin, where the plan also named
// PR #12, merged after `v1.0.0`.
//
// The booking now reads the annotations, asks the host for each PR and runs
// `releaseTag` on the text of its own cut. A reading from the checkout is an
// early refusal and nothing more.
//
// Each case has a bare origin, a clone A that is not pulled, and a clone B that
// re-delivers the plan with a second slice on `main`. A fake `gh` on PATH
// answers `prState` for #10 and #12 and logs each call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE = path.resolve(here, '../../skills/plot/scripts/board/plot-deliver.mjs');

const SLUG = 'release-me';
const REL = `docs/plans/2026-12-01-${SLUG}.md`;
const BOOKING = `plot/release-${SLUG}`;
const PLAN = `# Release me

## Status

- **State:** Delivered
- **Type:** bug
- **Review:** in-session
- **Impl:** own branches
- **Approved:** 2026-12-01, Sandbox Person, in-session
- **Delivered:** 2026-12-02
- **Released:**

## Slices

### Slice one
- \`bug/one\` — the first → #10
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

/** A host stub that answers `pr view <N>` from `prs.json` and logs every call to `calls.log`. */
const fakeGh = (stub: string): string => `#!/usr/bin/env bash
exec node "${stub}/gh.mjs" "$@"
`;

const fakeGhModule = (stub: string): string => `
import fs from 'node:fs';
const argv = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(path.join(stub, 'calls.log'))}, argv.join(' ') + '\\n');
const prs = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(stub, 'prs.json'))}, 'utf8'));
if (argv[0] === 'pr' && argv[1] === 'view') {
  const pr = prs[argv[2]];
  if (pr === undefined) { process.stderr.write('no pull requests found\\n'); process.exit(1); }
  process.stdout.write(JSON.stringify({
    number: Number(argv[2]), state: 'MERGED', isDraft: false,
    url: 'https://example.invalid/pr/' + argv[2],
    mergeCommit: { oid: pr.sha }, mergedAt: pr.mergedAt,
    headRefName: pr.head, headRefOid: pr.sha, baseRefName: 'main',
  }));
} else if (argv[0] === 'repo' && argv[1] === 'view') {
  process.stdout.write('main');
} else if (argv[0] === 'pr' && argv[1] === 'list') {
  process.stdout.write('[]');
} else {
  process.stdout.write('{}');
}
`;

/** The PRs the fake host answers for, by number. */
type Prs = Record<string, { sha: string; mergedAt: string; head: string }>;

interface Estate {
  stub: string;
  origin: string;
  a: string;
  b: string;
}

/** Commits one file in `cwd` as a merge stand-in and returns its sha. */
const ship = (cwd: string, name: string): string => {
  fs.writeFileSync(path.join(cwd, name), `${name}\n`);
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-qm', `Merge pull request from ${name}`);
  return git(cwd, 'rev-parse', 'HEAD').trim();
};

/**
 * A bare origin holding the Delivered plan with slice `bug/one → #10`, the
 * commit PR #10 merged as, and tag `v1.0.0` on it; and clones A and B taken
 * after the tag.
 */
const estate = (): Estate => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-release-booked-')));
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
  fs.mkdirSync(path.join(seed, 'docs/plans/delivered'), { recursive: true });
  fs.writeFileSync(
    path.join(seed, 'CLAUDE.md'),
    '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n- **Delivered index:** docs/plans/delivered/\n- **Branch prefixes:** idea/, feature/, bug/, docs/, infra/\n',
  );
  fs.writeFileSync(path.join(seed, REL), PLAN);
  fs.symlinkSync(`../${path.basename(REL)}`, path.join(seed, `docs/plans/delivered/${SLUG}.md`));
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', 'plan');
  const sha10 = ship(seed, 'one.txt');
  git(seed, 'tag', '-a', 'v1.0.0', '-m', 'v1.0.0', sha10);
  git(seed, 'push', '-q', 'origin', 'HEAD:main', 'v1.0.0');
  const prs: Prs = { '10': { sha: sha10, mergedAt: '2026-12-01T10:00:00Z', head: 'bug/one' } };
  fs.writeFileSync(path.join(stub, 'prs.json'), JSON.stringify(prs));

  const a = path.join(root, 'A');
  const b = path.join(root, 'B');
  git(root, 'clone', '-q', origin, a);
  git(root, 'clone', '-q', origin, b);
  git(a, 'remote', 'set-head', 'origin', 'main');
  return { stub, origin, a, b };
};

/**
 * Clone B re-delivers the plan on `main`: PR #12 merges after `v1.0.0`, and the
 * plan gains slice `bug/two → #12` with a new `Delivered:` record. Clone A is
 * not pulled.
 */
const redeliverInB = (stub: string, b: string): void => {
  const sha12 = ship(b, 'two.txt');
  const file = path.join(b, REL);
  const text = fs.readFileSync(file, 'utf8').replace('- **Delivered:** 2026-12-02\n', '- **Delivered:** 2026-12-12\n');
  fs.writeFileSync(file, `${text}- \`bug/two\` — the second, added after the rejection → #12\n`);
  git(b, 'commit', '-qam', 'plan: re-deliver with bug/two');
  git(b, 'push', '-q', 'origin', 'HEAD:main');
  const prs = JSON.parse(fs.readFileSync(path.join(stub, 'prs.json'), 'utf8')) as Prs;
  prs['12'] = { sha: sha12, mergedAt: '2026-12-10T10:00:00Z', head: 'bug/two' };
  fs.writeFileSync(path.join(stub, 'prs.json'), JSON.stringify(prs));
};

/** Runs the deliver bundle's release arm in `cwd` with the fake host first on PATH. */
const release = (cwd: string, stub: string, version: string): { code: number; out: string } => {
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
  for (const key of ['PLOT_UNATTENDED', 'PLOT_REPO_ROOT', 'PLOT_DELIVER_WHO', 'GH_TOKEN', 'GITHUB_TOKEN']) delete env[key];
  const r = spawnSync(process.execPath, [BUNDLE, '--release', version, SLUG], { cwd, env, encoding: 'utf8' });
  return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}` };
};

/** The plan as `origin` holds it on `main`. */
const onOrigin = (origin: string): string => git(origin, 'show', `main:${REL}`);

/** The PR numbers the fake host was asked `pr view` for. */
const viewed = (stub: string): string[] =>
  fs
    .readFileSync(path.join(stub, 'calls.log'), 'utf8')
    .split('\n')
    .filter((l) => l.startsWith('pr view '))
    .map((l) => l.split(' ')[2] ?? '');

/** The booking branches and worktrees a run may leave behind in clone A and on origin. */
const leftovers = (a: string, origin: string): string[] => [
  ...git(a, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(origin, 'branch', '--list', BOOKING).split('\n').filter((l) => l.trim() !== ''),
  ...git(a, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).slice(1),
];

test('a stale clone refuses a release whose plan on main names a PR the tag does not contain', () => {
  const { stub, origin, a, b } = estate();
  redeliverInB(stub, b);
  assert.doesNotMatch(fs.readFileSync(path.join(a, REL), 'utf8'), /#12/, 'clone A is behind');

  const { code, out } = release(a, stub, 'v1.0.0');

  assert.equal(code, 1, out);
  assert.match(out, /no 'v\*\.\*\.\*' tag contains the merge commit \([0-9a-f]+, from PR #12\)/);
  const after = onOrigin(origin);
  assert.match(after, /- \*\*State:\*\* Delivered\n/, 'origin still reads Delivered');
  assert.match(after, /- \*\*Released:\*\*\n/, 'origin carries no release record');
  assert.ok(viewed(stub).includes('12'), 'the booking asked the host for PR #12');
  assert.deepEqual(leftovers(a, origin), []);
});

test('the same stale clone with no change on origin releases in v1.0.0', () => {
  const { stub, origin, a } = estate();

  const { code, out } = release(a, stub, 'v1.0.0');

  assert.equal(code, 0, out);
  const after = onOrigin(origin);
  assert.match(after, /- \*\*State:\*\* Released\n/);
  assert.match(after, /- \*\*Released:\*\* \d{4}-\d{2}-\d{2}, v1\.0\.0\n/);
  assert.deepEqual(viewed(stub).filter((n) => n === '12'), [], 'the host was not asked for a PR the plan does not name');
  assert.deepEqual(leftovers(a, origin), []);
});
