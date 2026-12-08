import { describe, expect, it } from 'vitest';
import { prOf } from '../src/adapters/host/host-shell.js';
import { prHasLanded } from '../src/entities/pr.js';

describe('prOf reads mergedAt', () => {
  it('reads the empty mergedAt that plot-host.sh prints for an open PR as not merged', () => {
    const actual = prOf({ number: 4015, state: 'OPEN', mergedAt: '' });

    expect(actual.mergedAt).toBeNull();
    expect(prHasLanded(actual)).toBe(false);
  });

  it('keeps a merge time as stated', () => {
    const actual = prOf({ number: 3940, state: 'MERGED', mergedAt: '2026-12-06T10:00:00Z' });

    expect(actual.mergedAt).toBe('2026-12-06T10:00:00Z');
    expect(prHasLanded(actual)).toBe(true);
  });

  it('reads a missing mergedAt as not merged', () => {
    expect(prOf({ number: 1, state: 'OPEN' }).mergedAt).toBeNull();
  });
});
