// The tier label, grouping mode and tier heading of the Delivery tab's sprint filter.
import { describe, it, expect } from 'vitest';
import { releaseRowTier, tierGrouping, tierHeading, tierOfRow, type ReleaseTierSprint, type TierSprint } from '../src/rules/sprint-tier.ts';
import type { CountedSlice } from '../src/rules/slice-states.ts';

const sprints = new Map<string, TierSprint>([
  ['s1', { title: 'Sprint One', members: [{ slug: 'alpha', tier: 'must', known: true }, { slug: 'beta', tier: 'should' }, { slug: 'gone', tier: 'deferred' }] }],
  ['s2', { title: 'Sprint Two', members: [{ slug: 'gamma', tier: 'should' }, { slug: 'both', tier: 'could' }, { slug: 'both', tier: 'must' }] }],
]);
const merged = (id: string): CountedSlice => ({ id, merge: 'merged' });
const open = (id: string): CountedSlice => ({ id, merge: 'open' });

describe('tierOfRow', () => {
  it('answers null with no sprint selected', () => {
    expect(tierOfRow('alpha', [], sprints)).toBeNull();
  });

  it('answers the bare tier with one sprint selected and the plan under Must', () => {
    expect(tierOfRow('alpha', ['s1'], sprints)).toBe('Must');
  });

  it('answers `<title> · Should` with two sprints selected', () => {
    expect(tierOfRow('gamma', ['s1', 's2'], sprints)).toBe('Sprint Two · Should');
  });

  it('keeps Must for a plan under Must and Could, whatever the line order', () => {
    expect(tierOfRow('both', ['s2'], sprints)).toBe('Must');
    const reversed = new Map<string, TierSprint>([['s', { title: 'S', members: [{ slug: 'p', tier: 'must' }, { slug: 'p', tier: 'could' }] }]]);
    expect(tierOfRow('p', ['s'], reversed)).toBe('Must');
  });

  it('names the sprint that holds the stronger tier where two selected sprints name the plan', () => {
    const two = new Map<string, TierSprint>([
      ['a', { title: 'A', members: [{ slug: 'p', tier: 'could' }] }],
      ['b', { title: 'B', members: [{ slug: 'p', tier: 'should' }] }],
    ]);
    expect(tierOfRow('p', ['a', 'b'], two)).toBe('B · Should');
  });

  it('answers null for a deferred member', () => {
    expect(tierOfRow('gone', ['s1'], sprints)).toBeNull();
  });

  it('answers null for a plan no selected sprint names', () => {
    expect(tierOfRow('gamma', ['s1'], sprints)).toBeNull();
    expect(tierOfRow('nowhere', ['s1', 's2'], sprints)).toBeNull();
    expect(tierOfRow('', ['s1'], new Map([['s1', { title: 'S', members: [{ slug: '', tier: 'must' }] }]]))).toBeNull();
  });

  it('reads no tier from a selected slug the sprints do not hold', () => {
    expect(tierOfRow('alpha', ['missing'], sprints)).toBeNull();
    expect(tierOfRow('alpha', ['missing', 's1'], sprints)).toBe('Sprint One · Must');
  });

  it('answers null for a member the board did not find', () => {
    const lost = new Map<string, TierSprint>([['s', { title: 'S', members: [{ slug: 'p', tier: 'must', known: false }] }]]);
    expect(tierOfRow('p', ['s'], lost)).toBeNull();
  });
});

describe('releaseRowTier', () => {
  const first: ReleaseTierSprint = { slug: 'bitbucket-costs-what-it-reads', members: [{ slug: 'alpha', tier: 'must' }, { slug: 'both', tier: 'must' }, { slug: 'gone', tier: 'deferred' }, { slug: 'lost', tier: 'must', known: false }] };
  const second: ReleaseTierSprint = { slug: 'the-review-findings-close', members: [{ slug: 'beta', tier: 'should' }, { slug: 'both', tier: 'should' }] };

  it('answers the bare tier for a block of one sprint', () => {
    expect(releaseRowTier('alpha', [first])).toBe('Must');
  });

  it('names the sprint by its slug for a block of two sprints', () => {
    expect(releaseRowTier('beta', [first, second])).toBe('the-review-findings-close · Should');
  });

  it('answers the Must and its sprint slug for a plan under Must in one sprint and Should in the other', () => {
    expect(releaseRowTier('both', [first, second])).toBe('bitbucket-costs-what-it-reads · Must');
    expect(releaseRowTier('both', [second, first])).toBe('bitbucket-costs-what-it-reads · Must');
  });

  it('answers null for a plan in no sprint, a deferred member and a member the board did not find', () => {
    expect(releaseRowTier('nowhere', [first, second])).toBeNull();
    expect(releaseRowTier('gone', [first, second])).toBeNull();
    expect(releaseRowTier('lost', [first])).toBeNull();
    expect(releaseRowTier('alpha', [])).toBeNull();
  });
});

describe('tierGrouping', () => {
  it('answers tiers for one selected sprint and stages for zero and for two', () => {
    expect(tierGrouping(['s1'])).toBe('tiers');
    expect(tierGrouping([])).toBe('stages');
    expect(tierGrouping(['s1', 's2'])).toBe('stages');
  });
});

describe('tierHeading', () => {
  it('counts merged slices: two Must slices with one complete', () => {
    expect(tierHeading('must', [{ phase: 'approved', slices: [merged('a'), open('b')] }])).toBe('Must · 1 of 2 merged');
  });

  it('counts a plan with no slice as one unit, merged where it is Delivered and not where it is Approved', () => {
    expect(tierHeading('should', [{ phase: 'delivered', slices: [] }])).toBe('Should · 1 of 1 merged');
    expect(tierHeading('should', [{ phase: 'released', slices: [] }])).toBe('Should · 1 of 1 merged');
    expect(tierHeading('could', [{ phase: 'approved', slices: [] }])).toBe('Could · 0 of 1 merged');
  });

  it('never counts a plan whose slices are unread as merged', () => {
    expect(tierHeading('must', [{ phase: 'delivered', slices: undefined }, { phase: 'approved', slices: [merged('x')] }])).toBe('Must · 1 of 2 merged');
  });
});
