import { describe, expect, it } from 'vitest';

import { gitIdentityFixture } from '../src/adapters/git-identity/git-identity-fixture.ts';
import { treesFixture } from '../src/adapters/trees/trees-fixture.ts';
import type { Trees } from '../src/ports/trees.ts';
import { answered } from '../src/port-result.ts';

const D = '/desk';
const OTHER = '/other';

const calls = () => ({
  resets: [] as { path: string; branch: string; base: string }[],
  commits: [] as { path: string; message: string; trailers?: readonly string[] }[],
  pushes: [] as { path: string; branch: string }[],
  commitsAs: [] as { path: string; who: string; message: string }[],
  fetches: [] as { path: string; branch: string | readonly string[] }[],
  stages: [] as { path: string; pathspecs: readonly string[] }[],
  excludes: [] as { path: string; line: string }[],
  deletesRemote: [] as { branch: string; expectedTip: string }[],
  checkouts: [] as { path: string; branch: string }[],
});

describe('treesFixture — reads', () => {
  const trees = treesFixture({
    worktrees: [{ path: '/main', branch: 'main' }, { path: D, branch: 'feature/a' }, { path: '/gone', branch: 'feature/g', prunable: true }],
    markers: { [D]: ['PLOT-BLOCKED', 'PLOT-DONE', 'other'] },
    dirtyWithStatus: { [D]: ['?? half.txt'] },
    continueLocks: { [D]: 'unread' },
    changed: { [D]: ['docs/a.md', 'src/b.ts'] },
    commits: { [D]: 'no' },
    claimCommits: { [D]: 'yes' },
    mergeConflicts: { [D]: 'conflicting' },
    branches: { [D]: 'feature/a' },
    ahead: { [D]: 2 },
    statuses: { [D]: ' M x' },
    unpushed: { [D]: ['s1'] },
    unpushedPatches: { [D]: ['p1'] },
    claimBaseTrailers: { 'feature/a': 'Plot-Base: main', 'feature/x': null },
    originHead: 'main',
    names: { [D]: 'Ann' },
    refs: ['refs/heads/x'],
  });

  it('answers each read from its table', async () => {
    expect(await trees.forBranch('feature/a')).toEqual(answered(expect.objectContaining({ path: D, isMain: false })));
    expect(await trees.forBranch('nope')).toEqual(answered(null));
    expect(await trees.presence('feature/a')).toEqual(answered('present'));
    expect(await trees.presence('feature/g')).toEqual(answered('vanished'));
    expect(await trees.presence('nope')).toEqual(answered('absent'));
    expect(await trees.markers(D, 'PLOT-')).toEqual(answered(['PLOT-BLOCKED', 'PLOT-DONE']));
    expect(await trees.markers(OTHER, 'PLOT-')).toEqual(answered([]));
    expect(await trees.dirtyPathsWithStatus(D)).toEqual(answered(['?? half.txt']));
    expect(await trees.dirtyPathsWithStatus(OTHER)).toEqual(answered([]));
    expect((await trees.continueLock(D)).ok).toBe(false);
    expect(await trees.continueLock(OTHER)).toEqual(answered({ held: false }));
    expect(await trees.changedUnder(D, ['docs/'])).toEqual(answered(['docs/a.md']));
    expect(await trees.changedUnder(OTHER, ['docs/'])).toEqual(answered([]));
    expect(await trees.locked(D)).toEqual(answered(false));
    expect(await trees.isClean(D)).toEqual(answered(false));
    expect(await treesFixture({ clean: [D] }).isClean(D)).toEqual(answered(true));
    expect(await trees.hasCommits(D)).toEqual(answered('no'));
    expect(await trees.hasCommits(OTHER)).toEqual(answered('unanswerable'));
    expect(await trees.commitBeyondClaim(D)).toEqual(answered('yes'));
    expect(await trees.commitBeyondClaim(OTHER)).toEqual(answered('unanswerable'));
    expect(await trees.mergeConflict(D, 'main')).toEqual(answered('conflicting'));
    expect(await trees.mergeConflict(OTHER, 'main')).toEqual(answered('unknown'));
    expect(await trees.currentBranch(D)).toEqual(answered('feature/a'));
    expect((await trees.currentBranch(OTHER)).ok).toBe(false);
    expect(trees.currentBranchSync(D)).toEqual(answered('feature/a'));
    expect(trees.currentBranchSync(OTHER).ok).toBe(false);
    expect(await trees.aheadOfUpstream(D)).toEqual(answered(2));
    expect((await trees.aheadOfUpstream(OTHER)).ok).toBe(false);
    expect(await trees.unpushedCommits(D, [])).toEqual(answered(['s1']));
    expect((await trees.unpushedCommits(OTHER, [])).ok).toBe(false);
    expect(await trees.unpushedPatches(D, 'origin/main')).toEqual(answered(['p1']));
    expect((await trees.unpushedPatches(OTHER, 'origin/main')).ok).toBe(false);
    expect(trees.statusSync(D)).toEqual(answered(' M x'));
    expect(trees.statusSync(OTHER)).toEqual(answered(''));
    expect(trees.listSync()).toEqual(answered(expect.arrayContaining([expect.objectContaining({ path: '/main', isMain: true })])));
    expect(await trees.claimBaseTrailer(D, 'feature/a')).toEqual(answered('Plot-Base: main'));
    expect(await trees.claimBaseTrailer(D, 'feature/y')).toEqual(answered(''));
    expect((await trees.claimBaseTrailer(D, 'feature/x')).ok).toBe(false);
    expect(await trees.originHead(D)).toEqual(answered('main'));
    expect(await trees.userName(D)).toEqual(answered('Ann'));
    expect((await trees.userName(OTHER)).ok).toBe(false);
    expect(await trees.hasRef(D, 'refs/heads/x')).toEqual(answered(true));
    expect(await trees.hasRef(D, 'refs/heads/y')).toEqual(answered(false));
    expect(await trees.mainRoot(D)).toEqual(answered(D));
  });

  it('fails originHead where the fixture names none, and answers mainRoot from the fixture', async () => {
    const bare = treesFixture({ mainRoot: '/root' });
    expect((await bare.originHead(D)).ok).toBe(false);
    expect(await bare.mainRoot(D)).toEqual(answered('/root'));
    expect(await bare.list()).toEqual(answered([]));
  });
});

describe('treesFixture — writes', () => {
  it('records each write it accepts and fails each one it is told to refuse', async () => {
    const seen = calls();
    const ok = treesFixture({ calls: seen, staged: [D] });
    expect(await ok.prune()).toEqual(answered(undefined));
    expect(await ok.add(D, 'main')).toEqual(answered(undefined));
    expect(await ok.addBranch(D, 'b', 'main')).toEqual(answered(undefined));
    expect(await ok.addTracking(D, 'b')).toEqual(answered(undefined));
    expect(await ok.resetBranch(D, 'b', 'main')).toEqual(answered(undefined));
    expect(ok.checkoutSync(D, 'b')).toEqual(answered(undefined));
    expect(await ok.removeWithBranch(D, 'b')).toEqual(answered(undefined));
    expect(await ok.removeOnly(D)).toEqual(answered(undefined));
    expect(await ok.deleteBranch('b')).toEqual(answered(undefined));
    expect(await ok.dropRemoteTracking('b')).toEqual(answered(undefined));
    expect(await ok.deleteRemoteBranch('b', 'tip')).toEqual(answered(undefined));
    expect(await ok.resetOnto(D, 'b', 'main')).toEqual(answered(undefined));
    expect(await ok.commit(D, 'm')).toEqual(answered(undefined));
    expect(await ok.commit(D, 'm2', ['Plot-Base: main'])).toEqual(answered(undefined));
    expect(await ok.push(D, 'b')).toEqual(answered(undefined));
    expect(await ok.stage(D, ['docs/'])).toEqual(answered(undefined));
    expect(await ok.hasStagedChanges(D)).toEqual(answered(true));
    expect(await ok.hasStagedChanges(OTHER)).toEqual(answered(false));
    expect(await ok.commitAs(D, 'Ann', 'm')).toEqual(answered(undefined));
    expect(await ok.fetchRef(D, 'r', 'i')).toEqual(answered(false));
    expect(await ok.mergeIn(D, 'r', 'Ann')).toEqual(answered([]));
    expect(await ok.commitStaged(D, 's')).toEqual(answered(undefined));
    expect(await ok.fetch(D, 'b')).toEqual(answered(undefined));
    expect(await ok.excludePath(D, '/x')).toEqual(answered(undefined));
    expect(await ok.excludePath(D, '/x')).toEqual(answered(undefined));
    expect(seen.checkouts).toEqual([{ path: D, branch: 'b' }]);
    expect(seen.deletesRemote).toEqual([{ branch: 'b', expectedTip: 'tip' }]);
    expect(seen.resets).toEqual([{ path: D, branch: 'b', base: 'main' }]);
    expect(seen.commits).toEqual([{ path: D, message: 'm' }, { path: D, message: 'm2', trailers: ['Plot-Base: main'] }, { path: D, message: 's' }]);
    expect(seen.pushes).toEqual([{ path: D, branch: 'b' }]);
    expect(seen.stages).toEqual([{ path: D, pathspecs: ['docs/'] }]);
    expect(seen.commitsAs).toEqual([{ path: D, who: 'Ann', message: 'm' }]);
    expect(seen.fetches).toEqual([{ path: D, branch: 'b' }]);
    expect(seen.excludes).toEqual([{ path: D, line: '/x' }]);

    const no = treesFixture({
      calls: calls(),
      resetBranchRefusedAt: [D],
      checkoutRefusedAt: [D],
      removeRefusedAt: [D],
      deleteRefusedFor: ['b'],
      deleteRemoteRefusedFor: ['b'],
      resetRefusedAt: [D],
      resetRefusalCause: { [D]: 'dirty' },
      commitFailsAt: [D],
      pushFailsAt: [D],
      stageFailsAt: [D],
      stagedCheckFailsAt: [D],
      commitAsFailsAt: [D],
      commitStagedFailsAt: [D],
      ignored: ['/x'],
    });
    expect((await no.resetBranch(D, 'b', 'main')).ok).toBe(false);
    expect(no.checkoutSync(D, 'b').ok).toBe(false);
    expect((await no.removeOnly(D)).ok).toBe(false);
    expect((await no.deleteBranch('b')).ok).toBe(false);
    expect((await no.deleteRemoteBranch('b', 'tip')).ok).toBe(false);
    expect(await no.resetOnto(D, 'b', 'main')).toEqual({ ok: false, why: 'failed', reason: 'dirty' });
    expect((await no.commit(D, 'm')).ok).toBe(false);
    expect((await no.push(D, 'b')).ok).toBe(false);
    expect((await no.stage(D, ['x'])).ok).toBe(false);
    expect((await no.hasStagedChanges(D)).ok).toBe(false);
    expect((await no.commitAs(D, 'Ann', 'm')).ok).toBe(false);
    expect((await no.commitStaged(D, 'm')).ok).toBe(false);
    expect(await no.excludePath(D, '/x')).toEqual(answered(undefined));
  });
});

describe('gitIdentityFixture — reads', () => {
  it('answers a stated email, and an unstated path as failed', async () => {
    const identity = gitIdentityFixture({ emails: { [D]: 'a@b' } });
    expect(await identity.userEmail(D)).toEqual(answered('a@b'));
    expect((await identity.userEmail(OTHER)).ok).toBe(false);
  });
});

describe('Trees', () => {
  it('names no userEmail operation, which only GitIdentity answers', () => {
    // A compile-time assertion: the bundler keeps a `Trees` adapter whole, so a
    // copy of the read left on the port would reach every controller bundle.
    const noEmail: 'userEmail' extends keyof Trees ? false : true = true;
    expect(noEmail).toBe(true);
  });
});
