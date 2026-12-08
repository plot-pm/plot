import { describe, expect, it } from 'vitest';
import {
  briefPushDirs,
  briefPushFinding,
  briefPushFindingRefusal,
  briefPushRefusal,
  gatesBriefPush,
} from '../src/rules/brief-push.js';
import { gitCallsAny } from '../src/rules/main-checkout-write.js';

const B = 'bug/the-slice';

const calls = (command: string) => gitCallsAny(command, (sub) => sub === 'push');

/** The finding for `command`, with the working directory on `cwd` and each named directory on its own branch. */
const finding = (command: string, brief: string, cwd: string, dirs: Record<string, string> = {}, defaultBranch = 'main') =>
  briefPushFinding(calls(command), brief, defaultBranch, (dir) => (dir === null ? cwd : dirs[dir] ?? ''));

describe('briefPushFinding with a brief branch', () => {
  it.each([
    ['git push -u origin bug/the-slice', 'main'],
    ['git push origin bug/the-slice', 'main'],
    ['git push origin HEAD:bug/the-slice', 'main'],
    ['git push origin +bug/the-slice', 'main'],
    ['git push origin refs/heads/x:refs/heads/bug/the-slice', 'main'],
    ['git push', B],
    ['git push origin', B],
    ['git push origin HEAD', B],
    ['git push -o ci.skip origin', B],
    ['git push --push-option ci.skip origin', B],
    ['git push --repo origin', B],
    ['git add -A && git commit -m x && git push --all', 'main'],
    ['git push --mirror', 'main'],
  ])('refuses %s on %s', (command, current) => {
    expect(finding(command, B, current)).toEqual({ kind: 'brief-branch', branch: B });
  });

  it.each([
    ['git push origin main', B],
    ['git push', 'main'],
    ['git push origin HEAD', 'main'],
    ['git push -o ci.skip origin', 'main'],
    ['git push origin --delete bug/the-slice', 'main'],
    ['git push origin :bug/the-slice', 'main'],
    ['git push --tags', B],
    ['git status', B],
    ['echo "git push origin bug/the-slice"', 'main'],
  ])('allows %s on %s', (command, current) => {
    expect(finding(command, B, current)).toBeNull();
  });

  it('reads the branch a -C push writes in that directory, not the working directory', () => {
    expect(finding('git -C /tmp/x push origin HEAD', B, 'main', { '/tmp/x': B })).toEqual({ kind: 'brief-branch', branch: B });
    expect(finding('git -C /tmp/x push origin HEAD', B, B, { '/tmp/x': 'main' })).toBeNull();
  });

  it('reads the branch after a cd', () => {
    expect(finding('cd /wt && git push', B, 'main', { '/wt': B })).toEqual({ kind: 'brief-branch', branch: B });
  });

  it('refuses a push that writes the checked-out branch in a directory the text does not give', () => {
    expect(finding('cd "$wt" && git push', B, 'main')).toEqual({ kind: 'unplaced' });
    expect(finding('cd "$wt" && git push origin HEAD', B, 'main')).toEqual({ kind: 'unplaced' });
    expect(finding('cd "$wt" && git push origin main', B, B)).toBeNull();
  });

  it('never matches an unread branch to the brief branch', () => {
    expect(finding('git push', B, '')).toBeNull();
  });
});

describe('briefPushFinding with no brief branch', () => {
  it.each([
    ['git push origin bug/x', 'bug/x'],
    ['git push -u origin bug/x', 'bug/x'],
    ['git push origin main bug/x', 'bug/x'],
  ])('refuses %s', (command, branch) => {
    expect(finding(command, '', 'main')).toEqual({ kind: 'not-default', branch, defaultBranch: 'main' });
  });

  it.each(['git push --all', 'git push --mirror origin'])('refuses %s', (command) => {
    expect(finding(command, '', 'main')?.kind).toBe('not-default');
  });

  it('refuses a no-refspec push from a checkout on another branch, or an unread one', () => {
    expect(finding('git push', '', 'bug/x')).toEqual({ kind: 'not-default', branch: 'bug/x', defaultBranch: 'main' });
    expect(finding('git push', '', '')).toEqual({ kind: 'not-default', branch: '', defaultBranch: 'main' });
  });

  it.each([
    ['git push origin main', 'bug/x'],
    ['git push origin HEAD:main', 'bug/x'],
    ['git push', 'main'],
    ['git push origin --delete bug/x', 'main'],
    ['git push origin :bug/x', 'main'],
    ['git push --tags', 'bug/x'],
  ])('allows %s on %s', (command, current) => {
    expect(finding(command, '', current)).toBeNull();
  });

  it('refuses every push where the default branch is unread', () => {
    expect(finding('git push origin main', '', 'main', {}, '')).toEqual({ kind: 'default-unread' });
    expect(finding('git status', '', 'main', {}, '')).toBeNull();
  });
});

describe('briefPushDirs', () => {
  it('names each directory whose checked-out branch a push writes', () => {
    expect(briefPushDirs(calls('git -C /a push && git push origin main && cd /b && git push origin HEAD && git push'))).toEqual(['/a', '/b']);
    expect(briefPushDirs(calls('git push'))).toEqual([null]);
    expect(briefPushDirs(calls('cd "$wt" && git push'))).toEqual([]);
  });
});

describe('gatesBriefPush', () => {
  it('applies only to a brief-only run', () => {
    expect(gatesBriefPush({ PLOT_BRIEF_ONLY: '1' })).toBe(true);
    expect(gatesBriefPush({})).toBe(false);
  });
});

describe('briefPushRefusal', () => {
  it('names the branch and where the brief goes instead', () => {
    const text = briefPushRefusal(B);
    expect(text).toContain(`pushes ${B}`);
    expect(text).toContain('default branch');
  });

  it('asks for an explicit refspec for an unplaced push', () => {
    expect(briefPushFindingRefusal({ kind: 'unplaced' })).toContain('git push origin <default branch>');
  });

  it('names the branch and the default branch for a non-default push', () => {
    const text = briefPushFindingRefusal({ kind: 'not-default', branch: 'bug/x', defaultBranch: 'main' });
    expect(text).toContain('pushes bug/x');
    expect(text).toContain('only main may be pushed');
  });

  it('gives the brief-branch refusal for a push of the brief branch', () => {
    expect(briefPushFindingRefusal({ kind: 'brief-branch', branch: B })).toBe(briefPushRefusal(B));
  });

  it('names every branch for --all and an unnamed branch for an unread checkout', () => {
    expect(briefPushFindingRefusal({ kind: 'not-default', branch: '--all', defaultBranch: 'main' })).toContain('pushes every branch');
    expect(briefPushFindingRefusal({ kind: 'not-default', branch: '', defaultBranch: 'main' })).toContain('pushes a branch git did not name');
  });

  it('says the default branch did not read', () => {
    expect(briefPushFindingRefusal({ kind: 'default-unread' })).toContain('default branch could not be read');
  });
});
