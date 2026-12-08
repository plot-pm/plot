import { describe, expect, it } from 'vitest';
import { notOpenHolds } from '../src/rules/merge-not-open.js';
import { OPEN_SWEEP_MS } from '../src/rules/open-sweep.js';

const SINCE = Date.parse('2026-12-08T10:00:00Z');
const hold = { head: 'sha-1', at: '2026-12-08T10:00:00Z', since: SINCE };
const NOW = SINCE + 60_000;

describe('notOpenHolds', () => {
  it('holds where the head and updatedAt are unchanged', () => {
    expect(notOpenHolds(hold, { headSha: 'sha-1', updatedAt: '2026-12-08T10:00:00Z' }, NOW)).toBe(true);
    expect(notOpenHolds(hold, { headSha: 'sha-1', updatedAt: '2026-12-08T09:00:00Z' }, NOW)).toBe(true);
  });

  it('releases where updatedAt is newer than the hold', () => {
    expect(notOpenHolds(hold, { headSha: 'sha-1', updatedAt: '2026-12-08T10:00:01Z' }, NOW)).toBe(false);
  });

  it('releases where the head is another commit', () => {
    expect(notOpenHolds(hold, { headSha: 'sha-2', updatedAt: '2026-12-08T09:00:00Z' }, NOW)).toBe(false);
    expect(notOpenHolds(hold, { updatedAt: '2026-12-08T09:00:00Z' }, NOW)).toBe(false);
  });

  it('an unparseable updatedAt holds, on either side, inside the bound', () => {
    expect(notOpenHolds(hold, { headSha: 'sha-1', updatedAt: 'later' }, NOW)).toBe(true);
    expect(notOpenHolds({ ...hold, at: 'soon' }, { headSha: 'sha-1', updatedAt: '2026-12-08T11:00:00Z' }, NOW)).toBe(true);
    expect(notOpenHolds({ ...hold, at: '' }, { headSha: 'sha-1', updatedAt: '2026-12-08T11:00:00Z' }, NOW)).toBe(true);
    expect(notOpenHolds(hold, { headSha: 'sha-1' }, NOW)).toBe(true);
  });

  it('releases once OPEN_SWEEP_MS has passed since the refusal, whatever the row says', () => {
    const end = SINCE + OPEN_SWEEP_MS;
    expect(notOpenHolds(hold, { headSha: 'sha-1', updatedAt: '2026-12-08T10:00:00Z' }, end - 1)).toBe(true);
    expect(notOpenHolds(hold, { headSha: 'sha-1', updatedAt: '2026-12-08T10:00:00Z' }, end)).toBe(false);
    expect(notOpenHolds(hold, { headSha: 'sha-1' }, end)).toBe(false);
    expect(notOpenHolds({ ...hold, at: '' }, { headSha: 'sha-1', updatedAt: 'later' }, end)).toBe(false);
  });

  it('releases a hold whose refusal time is not a finite number', () => {
    expect(notOpenHolds({ ...hold, since: Number.NaN }, { headSha: 'sha-1', updatedAt: '2026-12-08T10:00:00Z' }, NOW)).toBe(false);
  });

  it('holds nothing without a hold', () => {
    expect(notOpenHolds(undefined, { headSha: 'sha-1', updatedAt: '2026-12-08T09:00:00Z' }, NOW)).toBe(false);
  });
});
