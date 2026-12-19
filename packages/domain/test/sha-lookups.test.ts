import { describe, expect, it } from 'vitest';

import { SHA_LOOKUPS_PER_PASS, rotateLookups, type PrRowHead } from '../src/rules/sha-lookups.ts';

const row = (headRefName: string, headRefOid: string | null | undefined, updatedAt?: string | null): PrRowHead => ({
  headRefName,
  headRefOid,
  updatedAt,
});

describe('rotateLookups', () => {
  it('reads the most recently updated rows first, a row with no stamp last', () => {
    const rows = [row('a', 'sa'), row('b', 'sb', '2026-01-01T00:00:00Z'), row('c', 'sc', '2026-02-01T00:00:00Z')];
    expect(rotateLookups(rows, (r) => r.headRefName).map((r) => r.branch)).toEqual(['c', 'b', 'a']);
  });

  it('leaves out a row with no head sha and a row the pick answers null for', () => {
    const rows = [row('a', null), row('b', undefined), row('c', ''), row('d', 'sd'), row('e', 'se')];
    expect(rotateLookups(rows, (r) => (r.headRefName === 'e' ? null : 1))).toEqual([{ branch: 'd', sha: 'sd', pick: 1 }]);
  });

  it('puts the rows not bound to their current head first, and keeps at most the limit', () => {
    const rows = [row('a', 'sa', '2026-03-01T00:00:00Z'), row('b', 'sb', '2026-02-01T00:00:00Z'), row('c', 'sc', '2026-01-01T00:00:00Z')];
    expect(rotateLookups(rows, () => true, 2, { a: 'sa', b: 'old' }).map((r) => r.branch)).toEqual(['b', 'c']);
  });

  it('keeps five rows by default', () => {
    const rows = Array.from({ length: 8 }, (_, i) => row(`b${i}`, `s${i}`));
    expect(rotateLookups(rows, () => true)).toHaveLength(SHA_LOOKUPS_PER_PASS);
  });
});
