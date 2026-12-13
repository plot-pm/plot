// Contract test for `plot-approve.sh --who <handle> <slug>` on an in-session
// plan with `Impl: same branch` (issue #2528): the approval is booked where
// the plan lives.
//
// A plan only its work branch holds is booked in the caller's checkout, on
// that branch, and nothing is pushed. A plan `origin/main` holds keeps its
// home on the default branch. There is no plan PR on this channel, so no host
// is stubbed: a host call would be the bug.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { git, makeApproveSandbox } from './approve-sandbox.ts';
import { execFailure } from './exec-failure.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const approve = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'plot-approve.sh');
const SLUG = 'books-here';
const PLAN_REL = `docs/plans/2026-12-01-${SLUG}.md`;
const WORK = `feature/${SLUG}`;
const CLAUDE_MD = '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n'
  + '- **People:** jwloka = Jan Wloka\n';

const PLAN = `# Books here

## Status

- **Phase:** Draft
- **Type:** bug
- **Review:** in-session
- **Impl:** same branch
- **Approved:**
- **Started:**
- **Delivered:**

## Branches

### Wave one
- \`${WORK}\` — the work
`;

const made: string[] = [];
after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const run = (repo: string, args: string[]) => {
  const env = { ...process.env };
  delete env.PLOT_UNATTENDED;
  delete env.PLOT_REPO_ROOT;
  try {
    const out = execFileSync('bash', [approve, ...args], { encoding: 'utf8', cwd: repo, env, stdio: ['pipe', 'pipe', 'pipe'] });
    return { code: 0, out, err: '' };
  } catch (e) {
    const f = execFailure(e);
    return { code: f.status, out: f.stdout || '', err: f.stderr || '' };
  }
};

/** A sandbox whose `origin/main` holds no plan, and a checkout on `WORK` that adds it. */
const onWorkBranch = () => {
  const { tmp, repo } = makeApproveSandbox({
    prefix: 'plot-approve-isb-',
    claudeMd: CLAUDE_MD,
    planRel: 'docs/plans/.keep',
    planBody: '',
    activeLinkName: null,
  });
  made.push(tmp);
  git(repo, 'switch', '-q', '-c', WORK);
  fs.writeFileSync(path.join(repo, PLAN_REL), PLAN);
  fs.mkdirSync(path.join(repo, 'docs', 'plans', 'active'), { recursive: true });
  fs.symlinkSync(path.join('..', path.basename(PLAN_REL)), path.join(repo, 'docs', 'plans', 'active', `${SLUG}.md`));
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'plan on its work branch');
  git(repo, 'push', '-q', 'origin', WORK);
  return repo;
};

/** A sandbox whose `origin/main` holds the plan. */
const onMain = () => {
  const { tmp, repo } = makeApproveSandbox({
    prefix: 'plot-approve-isb-',
    claudeMd: CLAUDE_MD,
    planRel: PLAN_REL,
    planBody: PLAN,
    activeLinkName: `${SLUG}.md`,
  });
  made.push(tmp);
  return repo;
};

const originMain = (repo: string) => git(repo, 'ls-remote', 'origin', 'refs/heads/main').split('\t')[0];

/** Booking worktrees under the desk root, and worktrees git still lists beyond the checkout. */
const bookings = (repo: string) => {
  const desk = path.join(repo, '.worktrees');
  const dirs = fs.existsSync(desk) ? fs.readdirSync(desk).filter((d) => d.startsWith('.plot-approve-')) : [];
  const listed = git(repo, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).length;
  return { dirs, extra: listed - 1 };
};

test('an in-session same-branch plan only its work branch holds is booked there, in a commit, and nothing is pushed', () => {
  const repo = onWorkBranch();
  const mainBefore = originMain(repo);
  const workBefore = git(repo, 'ls-remote', 'origin', `refs/heads/${WORK}`).split('\t')[0];

  const r = run(repo, [SLUG, '--who', 'jwloka']);
  assert.equal(r.code, 0, `the approval should succeed:\n${r.out}\n${r.err}`);
  assert.match(r.out, new RegExp(`step: recorded on ${WORK} `), r.out);

  const booked = git(repo, 'show', `${WORK}:${PLAN_REL}`);
  assert.match(booked, /- \*\*Phase:\*\* Approved/, booked);
  assert.match(booked, /- \*\*Approved:\*\* \d{4}-\d{2}-\d{2}, jwloka, in-session/, booked);
  assert.equal(git(repo, 'log', '-1', '--format=%s', WORK).trim(), `plot: approve ${SLUG}`);
  assert.equal(git(repo, 'status', '--porcelain', '--', 'docs').trim(), '', 'the record is committed, not left in the tree');

  assert.equal(originMain(repo), mainBefore, 'origin/main is untouched');
  assert.equal(git(repo, 'ls-remote', 'origin', `refs/heads/${WORK}`).split('\t')[0], workBefore, 'nothing is pushed');
  assert.deepEqual(bookings(repo), { dirs: [], extra: 0 }, 'no booking worktree is created');
});

test('the dry-run names the work branch as the booking home and writes nothing', () => {
  const repo = onWorkBranch();
  const headBefore = git(repo, 'rev-parse', 'HEAD').trim();

  const r = run(repo, [SLUG, '--who', 'jwloka', '--dry-run']);
  assert.equal(r.code, 0, `the dry-run should pass:\n${r.out}\n${r.err}`);
  assert.match(r.out, new RegExp(`step: would record the approval on ${WORK} in this checkout and push nothing`), r.out);
  assert.equal(git(repo, 'rev-parse', 'HEAD').trim(), headBefore);
  assert.match(fs.readFileSync(path.join(repo, PLAN_REL), 'utf8'), /- \*\*Phase:\*\* Draft/);
});

test('an in-session same-branch plan that origin/main holds is booked on the default branch', () => {
  const repo = onMain();
  const headBefore = git(repo, 'rev-parse', 'HEAD').trim();

  const dry = run(repo, [SLUG, '--who', 'jwloka', '--dry-run']);
  assert.equal(dry.code, 0, `${dry.out}\n${dry.err}`);
  assert.doesNotMatch(dry.out, /in this checkout and push nothing/, dry.out);

  const r = run(repo, [SLUG, '--who', 'jwloka']);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  git(repo, 'fetch', '-q', 'origin', 'main');
  const landed = git(repo, 'show', `origin/main:${PLAN_REL}`);
  assert.match(landed, /- \*\*Phase:\*\* Approved/, landed);
  assert.match(landed, /- \*\*Approved:\*\* \d{4}-\d{2}-\d{2}, jwloka, in-session/, landed);
  assert.equal(git(repo, 'rev-parse', 'HEAD').trim(), headBefore, 'the checkout gains no commit');
});

test('an in-session same-branch plan read from origin/main, absent from the checkout, is booked on the default branch', () => {
  const repo = onMain();
  git(repo, 'switch', '-q', '-c', 'elsewhere');
  git(repo, 'rm', '-q', PLAN_REL, `docs/plans/active/${SLUG}.md`);
  git(repo, 'commit', '-qm', 'no plan here');
  const headBefore = git(repo, 'rev-parse', 'HEAD').trim();

  const r = run(repo, [SLUG, '--who', 'jwloka']);
  assert.equal(r.code, 0, `${r.out}\n${r.err}`);
  assert.match(r.out, /read it from origin\/main/, r.out);
  git(repo, 'fetch', '-q', 'origin', 'main');
  assert.match(git(repo, 'show', `origin/main:${PLAN_REL}`), /- \*\*Phase:\*\* Approved/);
  assert.equal(git(repo, 'rev-parse', 'HEAD').trim(), headBefore, 'the checkout gains no commit');
});

test('an origin/main that cannot be read refuses rather than booking here, and writes nothing', () => {
  const repo = onWorkBranch();
  git(repo, 'remote', 'set-url', 'origin', path.join(repo, 'no-such-origin.git'));
  git(repo, 'update-ref', '-d', 'refs/remotes/origin/main');
  const headBefore = git(repo, 'rev-parse', 'HEAD').trim();

  for (const args of [[SLUG, '--who', 'jwloka', '--dry-run'], [SLUG, '--who', 'jwloka']]) {
    const r = run(repo, args);
    assert.notEqual(r.code, 0, `${args.join(' ')} must refuse:\n${r.out}\n${r.err}`);
    assert.match(r.err, /origin\/main cannot be read/, r.err);
    assert.equal(git(repo, 'rev-parse', 'HEAD').trim(), headBefore);
    assert.equal(git(repo, 'status', '--porcelain', '--', 'docs').trim(), '');
  }
});
