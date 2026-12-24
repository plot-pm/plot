// A release resolves its tag from the `→ #N` that the opener's record wrote on
// a same-branch plan's work branch (#4362).
//
// The record runs in the checkout of the work branch, the branch merges with a
// merge commit, and the release resolves its tag from `→ #10`. The control case
// skips the record and shows the refusal that the record removes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const DELIVER = path.resolve(here, '../../skills/plot/scripts/board/plot-deliver.mjs');
const RECORD = path.resolve(here, '../../skills/plot/scripts/plot-record-pr.sh');

const SLUG = 'same-branch-release';
const REL = `docs/plans/2026-12-01-${SLUG}.md`;
const BRANCH = 'bug/one';
const PLAN = `# Same branch release

## Status

- **State:** Delivered
- **Type:** bug
- **Review:** in-session
- **Impl:** same branch
- **Approved:** 2026-12-01, Sandbox Person, in-session
- **Delivered:** 2026-12-02
- **Released:**

## Slices

### Slice one
- \`${BRANCH}\` — the work
`;

const made: string[] = [];
process.on('exit', () => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const IDENTITY = ['-c', 'user.name=Sandbox Person', '-c', 'user.email=sandbox@example.invalid', '-c', 'commit.gpgsign=false'];
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', [...IDENTITY, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** A host stub that answers `pr view <N>` from `prs.json`. */
const fakeGhModule = (stub: string): string => `
import fs from 'node:fs';
const argv = process.argv.slice(2);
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

const env = (stub: string): NodeJS.ProcessEnv => {
  const out: NodeJS.ProcessEnv = {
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
  for (const key of ['PLOT_UNATTENDED', 'PLOT_REPO_ROOT', 'PLOT_DELIVER_WHO', 'GH_TOKEN', 'GITHUB_TOKEN']) delete out[key];
  return out;
};

/**
 * A bare origin whose `main` holds no plan, and a checkout of `bug/one` that
 * holds the plan and its work, pushed with its upstream. With `record`, the
 * checkout runs `plot-record-pr.sh bug/one 10`. The branch then merges into
 * `main` with a merge commit, tagged `v1.0.0`, and a clone is taken.
 */
const estate = (record: boolean): { stub: string; origin: string; clone: string; recorded: string } => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-release-same-branch-')));
  made.push(root);
  const stub = path.join(root, 'stub');
  fs.mkdirSync(stub);
  fs.writeFileSync(path.join(stub, 'gh'), `#!/usr/bin/env bash\nexec node "${stub}/gh.mjs" "$@"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(stub, 'gh.mjs'), fakeGhModule(stub));
  fs.writeFileSync(path.join(stub, 'prs.json'), '{}');

  const origin = path.join(root, 'origin.git');
  const work = path.join(root, 'work');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, work);
  fs.mkdirSync(path.join(work, 'docs/plans/delivered'), { recursive: true });
  fs.writeFileSync(
    path.join(work, 'CLAUDE.md'),
    '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n- **Delivered index:** docs/plans/delivered/\n- **Branch prefixes:** idea/, feature/, bug/, docs/, infra/\n',
  );
  fs.writeFileSync(path.join(work, 'docs/plans/.keep'), '');
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', 'init');
  git(work, 'push', '-q', 'origin', 'HEAD:main');
  git(work, 'remote', 'set-head', 'origin', 'main');

  git(work, 'checkout', '-q', '-b', BRANCH);
  fs.writeFileSync(path.join(work, REL), PLAN);
  fs.symlinkSync(`../${path.basename(REL)}`, path.join(work, `docs/plans/delivered/${SLUG}.md`));
  fs.writeFileSync(path.join(work, 'one.txt'), 'one\n');
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', 'the plan and its work');
  git(work, 'push', '-q', '-u', 'origin', BRANCH);

  let recorded = '';
  if (record) {
    const r = spawnSync('bash', [RECORD, BRANCH, '10'], { cwd: work, env: env(stub), encoding: 'utf8' });
    recorded = `${r.stdout}${r.stderr}`;
    assert.equal(r.status, 0, recorded);
  }

  git(work, 'checkout', '-q', 'main');
  git(work, 'pull', '-q', 'origin', 'main');
  git(work, 'fetch', '-q', 'origin');
  git(work, 'merge', '-q', '--no-ff', '-m', `Merge pull request #10 from sandbox/${BRANCH}`, `origin/${BRANCH}`);
  const merge = git(work, 'rev-parse', 'HEAD').trim();
  git(work, 'tag', '-a', 'v1.0.0', '-m', 'v1.0.0', merge);
  git(work, 'push', '-q', 'origin', 'HEAD:main', 'v1.0.0');
  fs.writeFileSync(path.join(stub, 'prs.json'), JSON.stringify({ '10': { sha: merge, mergedAt: '2026-12-02T10:00:00Z', head: BRANCH } }));

  const clone = path.join(root, 'clone');
  git(root, 'clone', '-q', origin, clone);
  git(clone, 'remote', 'set-head', 'origin', 'main');
  return { stub, origin, clone, recorded };
};

const release = (cwd: string, stub: string): { code: number; out: string } => {
  const r = spawnSync(process.execPath, [DELIVER, '--release', 'v1.0.0', SLUG], { cwd, env: env(stub), encoding: 'utf8' });
  return { code: r.status ?? 1, out: `${r.stdout}${r.stderr}` };
};

test('a same-branch plan recorded in its work branch checkout releases in the tag that contains its merge', () => {
  const { stub, origin, clone } = estate(true);
  assert.match(git(origin, 'show', `main:${REL}`), /`bug\/one` — the work → #10/, 'the record reached main with the merge');

  const { code, out } = release(clone, stub);

  assert.equal(code, 0, out);
  const after = git(origin, 'show', `main:${REL}`);
  assert.match(after, /- \*\*State:\*\* Released\n/);
  assert.match(after, /- \*\*Released:\*\* \d{4}-\d{2}-\d{2}, v1\.0\.0\n/);
});

test('control: the same plan with no record refuses the release for a missing → #N', () => {
  const { stub, clone } = estate(false);

  const { code, out } = release(clone, stub);

  assert.equal(code, 1, out);
  assert.match(out, /names no '→ #N' annotation/);
});
