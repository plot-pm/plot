import { describe, expect, it } from 'vitest';

import { bookingTreeCandidates, staleBookingTree } from '../src/rules/stale-booking.js';

const BRANCH = 'plot/brief-book-smoke';
const LEFTOVER = '/repo/.worktrees/.plot-brief-book-smoke.4242';

const trees = (...extra: { path: string; branch: string }[]) => [{ path: '/repo', branch: 'main' }, ...extra];

describe('staleBookingTree', () => {
  it('names the leftover worktree whose pid is gone', () => {
    expect(staleBookingTree(BRANCH, trees({ path: LEFTOVER, branch: BRANCH }), () => false)).toBe(LEFTOVER);
  });

  it('keeps a worktree whose pid is alive', () => {
    expect(staleBookingTree(BRANCH, trees({ path: LEFTOVER, branch: BRANCH }), () => true)).toBeNull();
  });

  // A rule that reads "not alive" as "dead" removes a tree on a failed read.
  it('keeps a worktree whose liveness read failed', () => {
    expect(staleBookingTree(BRANCH, trees({ path: LEFTOVER, branch: BRANCH }), () => undefined)).toBeNull();
  });

  it('keeps a worktree whose basename names no pid', () => {
    const asked: number[] = [];
    const alive = (pid: number) => {
      asked.push(pid);
      return false;
    };
    expect(staleBookingTree(BRANCH, trees({ path: '/repo/.worktrees/.plot-brief-book-smoke', branch: BRANCH }), alive)).toBeNull();
    expect(staleBookingTree(BRANCH, trees({ path: '/repo/.worktrees/.plot-brief-book-smoke.x42', branch: BRANCH }), alive)).toBeNull();
    expect(asked).toEqual([]);
  });

  it('keeps a pid-suffixed worktree that holds another branch', () => {
    expect(staleBookingTree(BRANCH, trees({ path: LEFTOVER, branch: 'plot/brief-book-other' }), () => false)).toBeNull();
  });

  it('keeps a worktree whose pid suffix is past the largest safe integer', () => {
    expect(staleBookingTree(BRANCH, trees({ path: '/repo/.worktrees/.plot-brief-book-smoke.99999999999999999999', branch: BRANCH }), () => false)).toBeNull();
  });

  it('reads the pid from a path with a trailing slash or no directory', () => {
    expect(staleBookingTree(BRANCH, trees({ path: `${LEFTOVER}/`, branch: BRANCH }), () => false)).toBe(`${LEFTOVER}/`);
    expect(staleBookingTree(BRANCH, trees({ path: '.plot-brief-book-smoke.4242', branch: BRANCH }), () => false)).toBe('.plot-brief-book-smoke.4242');
  });

  it('reads the pid from the basename, not from a parent directory', () => {
    expect(staleBookingTree(BRANCH, trees({ path: '/repo.4242/.worktrees/desk', branch: BRANCH }), () => false)).toBeNull();
  });
});

describe('bookingTreeCandidates', () => {
  it('lists each worktree holding the branch with its pid', () => {
    expect(bookingTreeCandidates(BRANCH, trees({ path: LEFTOVER, branch: BRANCH }, { path: '/x/.plot-approve-a.7', branch: 'plot/approve-a' }))).toEqual([
      { path: LEFTOVER, pid: 4242 },
    ]);
  });

  it('lists nothing for a detached worktree when asked for an empty branch', () => {
    expect(bookingTreeCandidates('', [{ path: '/x/.plot-brief-book-a.7', branch: '' }])).toEqual([]);
  });
});
