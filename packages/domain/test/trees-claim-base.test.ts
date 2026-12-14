// `claimBaseTrailer` and `commit`'s trailers, asserted against a real repository.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { treesGit } from '../src/adapters/trees/trees-git.ts';
import { treesFixture, type TreesFixture } from '../src/adapters/trees/trees-fixture.ts';

const git = (cwd: string, args: readonly string[]): string =>
  execFileSync('git', [...args], { cwd, encoding: 'utf8' }).trim();

const branch = 'feature/x';

describe('treesGit.claimBaseTrailer: the oldest empty claim marker names the base', () => {
  let root = '';
  let repo = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'trees-claim-base-'));
    const bare = path.join(root, 'origin.git');
    repo = path.join(root, 'repo');
    execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', bare]);
    execFileSync('git', ['init', '--quiet', '--initial-branch=main', repo]);
    git(repo, ['config', 'user.email', 'test@example.com']);
    git(repo, ['config', 'user.name', 'Test']);
    git(repo, ['remote', 'add', 'origin', bare]);
    fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '--quiet', '-m', 'trunk']);
    git(repo, ['push', '--quiet', 'origin', 'main']);
    git(repo, ['fetch', '--quiet', 'origin']);
    git(repo, ['checkout', '--quiet', '-b', branch]);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  const trees = () => treesGit({ repoRoot: repo, scriptDir: path.join(repo, 'scripts') });

  it('writes each trailer through commit and reads the oldest claim trailer back', async () => {
    expect((await trees().commit(repo, `plot: claim ${branch}`, ['Plot-Base: main@abc'])).ok).toBe(true);
    expect((await trees().commit(repo, `plot: claim ${branch}`, ['Plot-Base: integration/x@def'])).ok).toBe(true);
    const read = await trees().claimBaseTrailer(repo, branch);
    expect(read).toEqual({ ok: true, value: 'main@abc' });
  });

  it('answers empty where the claim carries no trailer', async () => {
    expect((await trees().commit(repo, `plot: claim ${branch}`)).ok).toBe(true);
    expect(await trees().claimBaseTrailer(repo, branch)).toEqual({ ok: true, value: '' });
  });

  it('skips a commit with a claim subject that changes files, and a claim naming another branch', async () => {
    fs.writeFileSync(path.join(repo, 'b.txt'), 'b\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '--quiet', '-m', `plot: claim ${branch}`, '--trailer', 'Plot-Base: work@1']);
    expect((await trees().commit(repo, 'plot: claim feature/other', ['Plot-Base: other@2'])).ok).toBe(true);
    expect((await trees().commit(repo, `plot: claim ${branch}`, ['Plot-Base: integration/x@3'])).ok).toBe(true);
    expect(await trees().claimBaseTrailer(repo, branch)).toEqual({ ok: true, value: 'integration/x@3' });
  });

  it('answers failed where no origin default branch exists', async () => {
    git(repo, ['update-ref', '-d', 'refs/remotes/origin/main']);
    expect((await trees().claimBaseTrailer(repo, branch)).ok).toBe(false);
  });

  it('answers failed where the branch does not exist', async () => {
    expect((await trees().claimBaseTrailer(repo, 'feature/none')).ok).toBe(false);
  });

  it('answers failed where git refuses the commit', async () => {
    expect((await trees().commit(path.join(root, 'nowhere'), 'm')).ok).toBe(false);
  });
});

describe('treesFixture.claimBaseTrailer and commit: the fixture answers as the git adapter does', () => {
  it('answers the table, empty for an absent branch, and failed for null', async () => {
    const trees = treesFixture({ claimBaseTrailers: { [branch]: 'integration/x@abc', 'feature/broken': null } });
    expect(await trees.claimBaseTrailer('/desk', branch)).toEqual({ ok: true, value: 'integration/x@abc' });
    expect(await trees.claimBaseTrailer('/desk', 'feature/none')).toEqual({ ok: true, value: '' });
    expect((await trees.claimBaseTrailer('/desk', 'feature/broken')).ok).toBe(false);
  });

  it('records the trailers a commit carries, and none for a commit without them', async () => {
    const calls: NonNullable<TreesFixture['calls']> = { resets: [], commits: [], pushes: [], commitsAs: [], stages: [] };
    const trees = treesFixture({ calls, commitFailsAt: ['/refused'] });
    await trees.commit('/desk', 'plot: claim x', ['Plot-Base: main@abc']);
    await trees.commit('/desk', 'work');
    expect(calls.commits).toEqual([
      { path: '/desk', message: 'plot: claim x', trailers: ['Plot-Base: main@abc'] },
      { path: '/desk', message: 'work' },
    ]);
    expect((await trees.commit('/refused', 'm')).ok).toBe(false);
  });
});
