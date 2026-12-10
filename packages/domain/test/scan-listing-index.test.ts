import { describe, expect, it } from 'vitest';

import {
  SCAN_LISTING_BOUND_MS,
  SCAN_LISTING_INDEX_VERSION,
  carriedListingOf,
  decodeScanListingIndex,
  encodeScanListingIndex,
  scanListingIndexOf,
  usableScanListing,
  type ScanListingIndex,
} from '../src/entities/scan-listing-index.js';

const NOW = 1_800_000_000_000;

const file = (over: Partial<ScanListingIndex> = {}): ScanListingIndex => ({
  v: SCAN_LISTING_INDEX_VERSION,
  backend: 'bitbucket',
  at: NOW - 1_000,
  fullReadAt: NOW - 10_000,
  complete: true,
  tracked: ['feature/a', 'feature/b'],
  rows: [
    { head: 'feature/a', state: 'OPEN', updatedAt: '2026-12-10T10:00:00Z', checks: 'SUCCESS', draft: false },
    { head: 'feature/b', state: 'MERGED', updatedAt: '2026-12-10T09:00:00Z' },
  ],
  ...over,
});

describe('the scan listing file', () => {
  it('round-trips a listing', () => {
    expect(decodeScanListingIndex(encodeScanListingIndex(file()))).toEqual(file());
  });

  it('refuses a wrong version, a missing field and non-array rows', () => {
    expect(decodeScanListingIndex(JSON.stringify({ ...file(), v: SCAN_LISTING_INDEX_VERSION + 1 }))).toBeNull();
    const { backend: _dropped, ...missing } = file();
    expect(decodeScanListingIndex(JSON.stringify(missing))).toBeNull();
    expect(decodeScanListingIndex(JSON.stringify({ ...file(), rows: { head: 'feature/a' } }))).toBeNull();
  });

  it('refuses empty text, a torn file and a row with no head', () => {
    expect(decodeScanListingIndex('')).toBeNull();
    expect(decodeScanListingIndex(encodeScanListingIndex(file()).slice(0, 40))).toBeNull();
    expect(decodeScanListingIndex(JSON.stringify({ ...file(), rows: [{ head: '', state: 'OPEN', updatedAt: '' }] }))).toBeNull();
  });

  it('builds from a carried listing and reads back into one', () => {
    const held = carriedListingOf(file());
    expect(scanListingIndexOf('bitbucket', NOW - 1_000, held, ['feature/b', 'feature/a'])).toEqual(file());
    expect(scanListingIndexOf('github', NOW, held, null).tracked).toBeNull();
  });
});

describe('usableScanListing', () => {
  const reader = { backend: 'bitbucket', now: NOW, tracked: ['feature/a'] as readonly string[] | null };

  it('serves a fresh, complete file for the reader backend whose tracked set holds the reader set', () => {
    expect(usableScanListing(file(), reader)).toEqual(file());
    expect(usableScanListing(file({ at: NOW - SCAN_LISTING_BOUND_MS }), reader)).not.toBeNull();
  });

  it('serves a file that names no tracked set without reading the reader set', () => {
    expect(usableScanListing(file({ backend: 'github', tracked: null }), { backend: 'github', now: NOW, tracked: null })).not.toBeNull();
  });

  it.each([
    ['no file', null, reader],
    ['another backend', file(), { ...reader, backend: 'github' }],
    ['an incomplete listing', file({ complete: false }), reader],
    ['a file older than the bound', file({ at: NOW - SCAN_LISTING_BOUND_MS - 1 }), reader],
    ['a file from the future', file({ at: NOW + 1 }), reader],
    ['a reader tracking a branch the file did not', file(), { ...reader, tracked: ['feature/a', 'feature/c'] }],
    ['a reader whose tracked set is unread', file(), { ...reader, tracked: null }],
  ])('asks the host for %s', (_name, index, who) => {
    expect(usableScanListing(index, who)).toBeNull();
  });
});
