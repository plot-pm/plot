import { describe, expect, it } from 'vitest';
import { DRAFT_LANDED, draftLanded, type DraftLandedReading } from '../src/rules/draft-landed.ts';

const FILE = 'docs/plans/2026-12-01-landed.md';

const reading = (over: Partial<DraftLandedReading> = {}): DraftLandedReading => ({
  file: FILE,
  phase: 'draft',
  onDefaultBranch: true,
  slices: [
    { branch: 'feature/a', merged: true },
    { branch: 'feature/b', merged: true },
  ],
  ...over,
});

describe('draftLanded', () => {
  it('names a Draft plan on the default branch whose every slice merged, with approve then deliver', () => {
    expect(draftLanded(reading())).toEqual({
      kind: DRAFT_LANDED,
      file: FILE,
      slug: 'landed',
      merged: ['feature/a', 'feature/b'],
      pending: [],
      fix: '/plot-approve landed, then /plot-deliver landed',
    });
  });

  it('names a Draft plan with one merged slice and one open, with approve alone', () => {
    const answer = draftLanded(reading({ slices: [{ branch: 'feature/a', merged: true }, { branch: 'feature/b', merged: false }] }));
    expect(answer).toMatchObject({ kind: DRAFT_LANDED, merged: ['feature/a'], pending: ['feature/b'], fix: '/plot-approve landed' });
  });

  it('is clean for a Draft plan that exists only on an idea branch', () => {
    expect(draftLanded(reading({ onDefaultBranch: false }))).toEqual({ kind: 'clean' });
  });

  it('is clean for a Draft plan whose slices have not merged', () => {
    expect(draftLanded(reading({ slices: [{ branch: 'feature/a', merged: false }] }))).toEqual({ kind: 'clean' });
  });

  it('is clean for a Draft plan with no slice', () => {
    expect(draftLanded(reading({ slices: [] }))).toEqual({ kind: 'clean' });
  });

  it.each(['approved', 'design', 'delivered', 'NONE'])('is clean for a %s plan', (phase) => {
    expect(draftLanded(reading({ phase }))).toEqual({ kind: 'clean' });
  });

  it('reads the phase in any letter case', () => {
    expect(draftLanded(reading({ phase: 'Draft' }))).toMatchObject({ kind: DRAFT_LANDED });
  });

  it('answers unknown where the default branch could not be read', () => {
    expect(draftLanded(reading({ onDefaultBranch: 'unknown' }))).toEqual({ kind: 'unknown', file: FILE, reason: 'default-branch-unread' });
  });

  it('answers unknown where no slice reads merged and one could not be read', () => {
    const answer = draftLanded(reading({ slices: [{ branch: 'feature/a', merged: false }, { branch: 'feature/b', merged: 'unknown' }] }));
    expect(answer).toEqual({ kind: 'unknown', file: FILE, reason: 'merge-unread' });
  });

  it('counts an unread slice as pending and asks for approval alone where another merged', () => {
    const answer = draftLanded(reading({ slices: [{ branch: 'feature/a', merged: true }, { branch: 'feature/b', merged: 'unknown' }] }));
    expect(answer).toMatchObject({ kind: DRAFT_LANDED, merged: ['feature/a'], pending: ['feature/b'], fix: '/plot-approve landed' });
  });
});
