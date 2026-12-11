import { describe, expect, it } from 'vitest';

import { openMemoAnswer, type OpenListingMemo } from '../src/rules/open-listing-memo.js';

const T = 1_700_000_000_000;
const BEAT = 60_000;
const memoOf = (rows: OpenListingMemo['rows'], at = T): OpenListingMemo => ({ at, rows });

describe('openMemoAnswer', () => {
  it('answers a number whose memo row read its checks fresh', () => {
    const row = { number: 9, state: 'OPEN', checks: 'green' };
    expect(openMemoAnswer(memoOf([row]), T + 1_000, BEAT, [9], [])).toEqual({ rows: [row], ask: [] });
  });

  it('asks every number where the memo is older than the beat', () => {
    const memo = memoOf([{ number: 9, state: 'OPEN', checks: 'green' }], T - BEAT - 1);
    expect(openMemoAnswer(memo, T, BEAT, [9], [4])).toEqual({ rows: [], ask: [9, 4] });
  });

  it('asks every number where the memo read lies after now', () => {
    const memo = memoOf([{ number: 9, state: 'OPEN' }], T + 1);
    expect(openMemoAnswer(memo, T, BEAT, [9], []).ask).toEqual([9]);
  });

  it('asks every number where no memo is held', () => {
    expect(openMemoAnswer(null, T, BEAT, [9], [4])).toEqual({ rows: [], ask: [9, 4] });
  });

  it('asks a number the memo does not hold', () => {
    const row = { number: 9, state: 'OPEN', checks: 'green' };
    expect(openMemoAnswer(memoOf([row]), T, BEAT, [9, 10], [11])).toEqual({ rows: [row], ask: [10, 11] });
  });

  it('asks a number whose memo row is not OPEN or carries no numeric number', () => {
    const memo = memoOf([
      { number: 9, state: 'MERGED', checks: 'green' },
      { number: '10', state: 'OPEN', checks: 'green' },
    ]);
    expect(openMemoAnswer(memo, T, BEAT, [9, 10], [])).toEqual({ rows: [], ask: [9, 10] });
  });

  it('asks a checks number whose memo row carried its checks past a capped lookup', () => {
    const memo = memoOf([
      { number: 9, state: 'OPEN', checks: 'unknown', checksLookup: 'skipped' },
      { number: 10, state: 'OPEN', checks: 'unknown', checksLookup: 'broken' },
    ]);
    expect(openMemoAnswer(memo, T, BEAT, [9, 10], []).ask).toEqual([9, 10]);
  });

  it('answers a mergeable-only number from a row whose checks lookup was skipped', () => {
    const row = { number: 9, state: 'OPEN', mergeable: 'conflicting', checksLookup: 'skipped' };
    expect(openMemoAnswer(memoOf([row]), T, BEAT, [], [9])).toEqual({ rows: [row], ask: [] });
  });

  it('names a number in both lists once, and reads it as a checks number', () => {
    const row = { number: 9, state: 'OPEN', checksLookup: 'skipped' };
    expect(openMemoAnswer(memoOf([row]), T, BEAT, [9], [9])).toEqual({ rows: [], ask: [9] });
  });

  it('asks a number that a newer listing already answered, for checks and mergeable alike', () => {
    const memo = memoOf([{ number: 9, state: 'OPEN' }, { number: 4, state: 'OPEN' }]);
    expect(openMemoAnswer(memo, T, BEAT, [9], [4], new Set([9, 4]))).toEqual({ rows: [], ask: [9, 4] });
  });

  it('asks a number whose stored row names another head than the memo row', () => {
    const memo = memoOf([{ number: 9, state: 'OPEN', headSha: 'old9', updatedAt: '2026-12-10T10:00:00Z' }]);
    const held = new Map([[9, { headSha: 'pushed9', updatedAt: '2026-12-10T10:00:00Z' }]]);
    expect(openMemoAnswer(memo, T, BEAT, [9], [], new Set(), held)).toEqual({ rows: [], ask: [9] });
  });

  it('asks a number whose stored row carries a later updatedAt than the memo row', () => {
    const memo = memoOf([{ number: 9, state: 'OPEN', headSha: 'sha9', updatedAt: '2026-12-10T10:00:00Z' }]);
    const held = new Map([[9, { headSha: 'sha9', updatedAt: '2026-12-10T11:00:00Z' }]]);
    expect(openMemoAnswer(memo, T, BEAT, [], [9], new Set(), held)).toEqual({ rows: [], ask: [9] });
  });

  it('answers a number whose memo row is as new as the stored row', () => {
    const row = { number: 9, state: 'OPEN', headSha: 'sha9', updatedAt: '2026-12-10T11:00:00Z' };
    const held = new Map([[9, { headSha: 'sha9', updatedAt: '2026-12-10T10:00:00Z' }]]);
    expect(openMemoAnswer(memoOf([row]), T, BEAT, [9], [], new Set(), held)).toEqual({ rows: [row], ask: [] });
  });

  it('answers a number whose stored row carries no head and no readable updatedAt', () => {
    const rows = [
      { number: 9, state: 'OPEN', headSha: 'sha9' },
      { number: 10, state: 'OPEN', headSha: 'sha10' },
      { number: 11, state: 'OPEN', headSha: 'sha11' },
    ];
    const held = new Map<number, { headSha?: unknown; updatedAt?: unknown }>([
      [9, {}],
      [10, { headSha: '', updatedAt: '' }],
      [11, { headSha: 7, updatedAt: 'not a date' }],
    ]);
    expect(openMemoAnswer(memoOf(rows), T, BEAT, [9, 10, 11], [], new Set(), held)).toEqual({ rows, ask: [] });
  });

  it('asks a number whose memo row carries no readable updatedAt while the stored row does', () => {
    const memo = memoOf([
      { number: 9, state: 'OPEN', headSha: 'sha9' },
      { number: 10, state: 'OPEN', headSha: 'sha10', updatedAt: 'not a date' },
    ]);
    const held = new Map([
      [9, { headSha: 'sha9', updatedAt: '2026-12-10T10:00:00Z' }],
      [10, { headSha: 'sha10', updatedAt: '2026-12-10T10:00:00Z' }],
    ]);
    expect(openMemoAnswer(memo, T, BEAT, [9, 10], [], new Set(), held)).toEqual({ rows: [], ask: [9, 10] });
  });
});
