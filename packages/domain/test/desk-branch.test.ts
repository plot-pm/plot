import { describe, expect, it } from 'vitest';

import { deskBranch } from '../src/rules/desk-branch.ts';

const LINK = '/var/folders/x/desk';
const REAL = '/private/var/folders/x/desk';

describe('deskBranch', () => {
  it('answers the listed branch for a desk in symlinked form listed in real form', () => {
    expect(
      deskBranch({
        desk: LINK,
        deskReal: REAL,
        worktrees: [{ path: REAL, pathReal: REAL, branch: 'bug/listed' }],
        manifestBranch: '',
      }),
    ).toBe('bug/listed');
  });

  it('answers the listed branch for a desk in real form listed in symlinked form', () => {
    expect(
      deskBranch({
        desk: REAL,
        deskReal: REAL,
        worktrees: [{ path: LINK, pathReal: REAL, branch: 'bug/listed' }],
        manifestBranch: '',
      }),
    ).toBe('bug/listed');
  });

  it('matches by exact path when the desk carries no resolved form', () => {
    expect(
      deskBranch({
        desk: LINK,
        worktrees: [{ path: LINK, branch: 'bug/listed' }],
        manifestBranch: 'bug/manifest',
      }),
    ).toBe('bug/listed');
  });

  it('answers the manifest branch for an empty desk path although a listed worktree carries a path', () => {
    expect(
      deskBranch({
        desk: '',
        worktrees: [{ path: '', branch: 'bug/empty' }, { path: REAL, pathReal: REAL, branch: 'bug/listed' }],
        manifestBranch: 'bug/manifest',
      }),
    ).toBe('bug/manifest');
  });

  it('skips a listed worktree with an empty branch', () => {
    expect(
      deskBranch({
        desk: REAL,
        deskReal: REAL,
        worktrees: [{ path: REAL, pathReal: REAL, branch: '' }],
        manifestBranch: 'bug/manifest',
      }),
    ).toBe('bug/manifest');
  });

  it('answers the manifest branch when no listed worktree matches', () => {
    expect(
      deskBranch({
        desk: REAL,
        deskReal: REAL,
        worktrees: [{ path: '/elsewhere', pathReal: '/elsewhere', branch: 'bug/other' }],
        manifestBranch: 'bug/manifest',
      }),
    ).toBe('bug/manifest');
  });
});
