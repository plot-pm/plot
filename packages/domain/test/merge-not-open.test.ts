import { describe, expect, it } from 'vitest';
import { notOpenHolds } from '../src/rules/merge-not-open.js';

const hold = { head: 'sha-1', at: '2026-12-08T10:00:00Z' };

describe('notOpenHolds', () => {
  it('holds where the head and updatedAt are unchanged', () => {
    expect(notOpenHolds(hold, { headSha: 'sha-1', updatedAt: '2026-12-08T10:00:00Z' })).toBe(true);
    expect(notOpenHolds(hold, { headSha: 'sha-1', updatedAt: '2026-12-08T09:00:00Z' })).toBe(true);
  });

  it('releases where updatedAt is newer than the hold', () => {
    expect(notOpenHolds(hold, { headSha: 'sha-1', updatedAt: '2026-12-08T10:00:01Z' })).toBe(false);
  });

  it('releases where the head is another commit', () => {
    expect(notOpenHolds(hold, { headSha: 'sha-2', updatedAt: '2026-12-08T09:00:00Z' })).toBe(false);
    expect(notOpenHolds(hold, { updatedAt: '2026-12-08T09:00:00Z' })).toBe(false);
  });

  it('an unparseable updatedAt holds, on either side', () => {
    expect(notOpenHolds(hold, { headSha: 'sha-1', updatedAt: 'later' })).toBe(true);
    expect(notOpenHolds({ ...hold, at: 'soon' }, { headSha: 'sha-1', updatedAt: '2026-12-08T11:00:00Z' })).toBe(true);
    expect(notOpenHolds({ ...hold, at: '' }, { headSha: 'sha-1', updatedAt: '2026-12-08T11:00:00Z' })).toBe(true);
    expect(notOpenHolds(hold, { headSha: 'sha-1' })).toBe(true);
  });

  it('holds nothing without a hold', () => {
    expect(notOpenHolds(undefined, { headSha: 'sha-1', updatedAt: '2026-12-08T09:00:00Z' })).toBe(false);
  });
});
