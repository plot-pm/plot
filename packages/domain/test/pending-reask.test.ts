import { describe, it, expect } from 'vitest';
import {
  PR_PENDING_REASK_LIMIT, PR_PENDING_REASK_SLOW_MS, pendingReaskNumbers,
} from '../src/rules/pending-reask.js';

const T = 1_700_000_000_000;
const spent = new Map([[1, PR_PENDING_REASK_LIMIT], [2, PR_PENDING_REASK_LIMIT]]);

describe('pendingReaskNumbers', () => {
  it('answers both spent numbers when only the older one is due', () => {
    const lastReaskAt = new Map([[1, T], [2, T + 150_000]]);
    expect(pendingReaskNumbers([1, 2], spent, lastReaskAt, T + PR_PENDING_REASK_SLOW_MS))
      .toEqual([1, 2]);
  });

  it('answers the empty list when no number is due', () => {
    const lastReaskAt = new Map([[1, T], [2, T + 150_000]]);
    expect(pendingReaskNumbers([1, 2], spent, lastReaskAt, T + PR_PENDING_REASK_SLOW_MS - 1))
      .toEqual([]);
  });

  it('answers every number when one is under its streak limit', () => {
    const streak = new Map([[1, PR_PENDING_REASK_LIMIT], [2, PR_PENDING_REASK_LIMIT - 1]]);
    const lastReaskAt = new Map([[1, T], [2, T]]);
    expect(pendingReaskNumbers([1, 2], streak, lastReaskAt, T + 60_000)).toEqual([1, 2]);
  });

  it('counts a number with no streak and no stamp as due', () => {
    expect(pendingReaskNumbers([3], new Map(), new Map(), T)).toEqual([3]);
  });

  it('counts a spent number with no stamp as due', () => {
    expect(pendingReaskNumbers([1, 2], spent, new Map([[2, T]]), T)).toEqual([1, 2]);
  });

  it('answers the empty list for no pending numbers', () => {
    expect(pendingReaskNumbers([], new Map(), new Map(), T)).toEqual([]);
  });
});
