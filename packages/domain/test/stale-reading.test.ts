import { describe, expect, it } from 'vitest';

import { FOREIGN_PR_INDEX_VERSION, type ForeignPrIndex } from '../src/entities/foreign-pr-index.js';
import { foreignStoreReadTimes, readingAgeLabel, staleReadingAt } from '../src/rules/stale-reading.js';

describe('staleReadingAt', () => {
  it('answers the read time only where the host was asked and refused', () => {
    for (const reach of ['throttled', 'secondary', 'failed'] as const) {
      expect(staleReadingAt(reach, '2026-11-28T10:05:00Z')).toBe('2026-11-28T10:05:00.000Z');
    }
    expect(staleReadingAt('ok', '2026-11-28T10:05:00Z')).toBeUndefined();
    expect(staleReadingAt('unasked', '2026-11-28T10:05:00Z')).toBeUndefined();
  });

  it('answers none for a missing or unparseable read time, never zero', () => {
    expect(staleReadingAt('throttled', undefined)).toBeUndefined();
    expect(staleReadingAt('throttled', '')).toBeUndefined();
    expect(staleReadingAt('throttled', 'yesterday')).toBeUndefined();
  });
});

describe('readingAgeLabel', () => {
  it('spells the read time in UTC to the minute', () => {
    expect(readingAgeLabel('2026-11-28T10:05:42.000Z')).toBe('as of 2026-11-28 10:05 UTC');
    expect(readingAgeLabel('2026-11-28T11:05:00+01:00')).toBe('as of 2026-11-28 10:05 UTC');
  });

  it('answers the empty string for a time that does not parse', () => {
    expect(readingAgeLabel('not a time')).toBe('');
  });
});

describe('foreignStoreReadTimes', () => {
  const store: ForeignPrIndex = {
    v: FOREIGN_PR_INDEX_VERSION,
    at: '2026-11-28T12:00:00Z',
    rows: [
      { backend: 'bitbucket', repo: 'ws/portal', number: 31, at: '2026-11-27T08:30:00Z' },
      { backend: 'github', repo: 'acme/other', number: 4, at: '2026-11-26T08:30:00Z' },
    ],
  };

  it('maps each row of the backend to its own read time', () => {
    expect([...foreignStoreReadTimes(store, 'bitbucket')]).toEqual([['ws/portal#31', '2026-11-27T08:30:00Z']]);
  });

  it('answers empty for a missing store and an unread backend', () => {
    expect(foreignStoreReadTimes(null, 'bitbucket').size).toBe(0);
    expect(foreignStoreReadTimes(store, '').size).toBe(0);
  });
});
