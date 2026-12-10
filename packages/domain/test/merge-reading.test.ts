import { describe, expect, it } from 'vitest';

import { MERGE_REASK_MS, mergeReadingReusable } from '../src/rules/merge-reading.js';

describe('mergeReadingReusable', () => {
  const at = Date.parse('2026-12-10T12:00:00.000Z');

  it('reuses a merged reading at any age, because a merge cannot revert', () => {
    expect(mergeReadingReusable({ reading: 'merged', at }, at)).toBe(true);
    expect(mergeReadingReusable({ reading: 'merged', at }, at + 24 * 60 * 60 * 1000)).toBe(true);
  });

  it('reuses a not-merged or unanswerable reading below the bound', () => {
    expect(mergeReadingReusable({ reading: 'not-merged', at }, at)).toBe(true);
    expect(mergeReadingReusable({ reading: 'not-merged', at }, at + MERGE_REASK_MS - 1)).toBe(true);
    expect(mergeReadingReusable({ reading: 'unanswerable', at }, at + MERGE_REASK_MS - 1)).toBe(true);
  });

  it('refuses a not-merged or unanswerable reading exactly at the bound', () => {
    expect(mergeReadingReusable({ reading: 'not-merged', at }, at + MERGE_REASK_MS)).toBe(false);
    expect(mergeReadingReusable({ reading: 'unanswerable', at }, at + MERGE_REASK_MS)).toBe(false);
  });

  it('refuses a reading past the bound', () => {
    expect(mergeReadingReusable({ reading: 'unanswerable', at }, at + 2 * MERGE_REASK_MS)).toBe(false);
  });

  it('refuses a reading dated ahead of now', () => {
    expect(mergeReadingReusable({ reading: 'not-merged', at }, at - 1)).toBe(false);
    expect(mergeReadingReusable({ reading: 'unanswerable', at }, at - 1)).toBe(false);
  });

  it('refuses where nothing is held', () => {
    expect(mergeReadingReusable(undefined, at)).toBe(false);
  });

  it('holds the bound at 10 minutes', () => {
    expect(MERGE_REASK_MS).toBe(600_000);
  });
});
