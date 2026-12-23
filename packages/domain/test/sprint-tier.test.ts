// The tier cell, tier order, grouping mode and tier heading of the Delivery tab's sprint filter.
import { describe, it, expect } from 'vitest';
import { releaseRowTier, tierCell, tierGrouping, tierHeading, tierOfRow, tierOrdered, type ReleaseTierSprint, type TierCell, type TierSprint } from '../src/rules/sprint-tier.ts';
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

  it('answers the tier and its sprint with one sprint selected and the plan under Must', () => {
    expect(tierOfRow('alpha', ['s1'], sprints)).toEqual({ tier: 'must', sprint: 'Sprint One' });
  });

  it('answers the sprint that gives the tier with two sprints selected', () => {
    expect(tierOfRow('gamma', ['s1', 's2'], sprints)).toEqual({ tier: 'should', sprint: 'Sprint Two' });
  });

  it('keeps Must for a plan under Must and Could, whatever the line order', () => {
    expect(tierOfRow('both', ['s2'], sprints)?.tier).toBe('must');
    const reversed = new Map<string, TierSprint>([['s', { title: 'S', members: [{ slug: 'p', tier: 'must' }, { slug: 'p', tier: 'could' }] }]]);
    expect(tierOfRow('p', ['s'], reversed)?.tier).toBe('must');
  });

  it('names the sprint that holds the stronger tier where two selected sprints name the plan', () => {
    const two = new Map<string, TierSprint>([
      ['a', { title: 'A', members: [{ slug: 'p', tier: 'could' }] }],
      ['b', { title: 'B', members: [{ slug: 'p', tier: 'should' }] }],
    ]);
    expect(tierOfRow('p', ['a', 'b'], two)).toEqual({ tier: 'should', sprint: 'B' });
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
    expect(tierOfRow('alpha', ['missing', 's1'], sprints)).toEqual({ tier: 'must', sprint: 'Sprint One' });
  });

  it('answers null for a member the board did not find', () => {
    const lost = new Map<string, TierSprint>([['s', { title: 'S', members: [{ slug: 'p', tier: 'must', known: false }] }]]);
    expect(tierOfRow('p', ['s'], lost)).toBeNull();
  });
});

describe('tierCell', () => {
  it('gives the letter, the word and the rank of each tier', () => {
    expect(tierCell({ tier: 'must', sprint: 'S' }, false)).toEqual({ key: 'must', letter: 'M', label: 'Must', rank: 0 });
    expect(tierCell({ tier: 'should', sprint: 'S' }, false)).toEqual({ key: 'should', letter: 'S', label: 'Should', rank: 1 });
    expect(tierCell({ tier: 'could', sprint: 'S' }, false)).toEqual({ key: 'could', letter: 'C', label: 'Could', rank: 2 });
  });

  it('names the sprint in the label where the row reads two or more sprints', () => {
    expect(tierCell({ tier: 'must', sprint: 'week-12-checkout' }, true).label).toBe('Must — week-12-checkout');
  });

  it('gives an empty cell that ranks last for a row with no tier', () => {
    expect(tierCell(null, true)).toEqual({ key: null, letter: '', label: '', rank: 3 });
  });
});

describe('releaseRowTier', () => {
  const first: ReleaseTierSprint = { slug: 'bitbucket-costs-what-it-reads', members: [{ slug: 'alpha', tier: 'must' }, { slug: 'both', tier: 'must' }, { slug: 'gone', tier: 'deferred' }, { slug: 'lost', tier: 'must', known: false }] };
  const second: ReleaseTierSprint = { slug: 'the-review-findings-close', members: [{ slug: 'beta', tier: 'should' }, { slug: 'both', tier: 'should' }] };
  const both = [first.slug, second.slug];

  it('answers null with an empty selection, whatever sprints the block holds', () => {
    expect(releaseRowTier('alpha', [], [first])).toBeNull();
    expect(releaseRowTier('beta', [], [first, second])).toBeNull();
  });

  it('answers the letter and the bare word where the row reads one selected sprint', () => {
    expect(releaseRowTier('alpha', [first.slug], [first])).toEqual({ key: 'must', letter: 'M', label: 'Must', rank: 0 });
  });

  it('names the sprint by its slug where the row reads two selected sprints', () => {
    expect(releaseRowTier('beta', both, [first, second])?.label).toBe('Should — the-review-findings-close');
  });

  it('reads only the selected sprints of the block', () => {
    expect(releaseRowTier('beta', [first.slug], [first, second])).toEqual({ key: null, letter: '', label: '', rank: 3 });
    expect(releaseRowTier('both', [second.slug], [first, second])?.label).toBe('Should');
  });

  it('answers the Must and its sprint slug for a plan under Must in one sprint and Should in the other', () => {
    expect(releaseRowTier('both', both, [first, second])?.label).toBe('Must — bitbucket-costs-what-it-reads');
    expect(releaseRowTier('both', both, [second, first])?.label).toBe('Must — bitbucket-costs-what-it-reads');
  });

  it('answers an empty cell for a plan in no sprint, a deferred member and a member the board did not find', () => {
    const empty = { key: null, letter: '', label: '', rank: 3 };
    expect(releaseRowTier('nowhere', both, [first, second])).toEqual(empty);
    expect(releaseRowTier('gone', both, [first, second])).toEqual(empty);
    expect(releaseRowTier('lost', [first.slug], [first])).toEqual(empty);
    expect(releaseRowTier('alpha', [first.slug], [])).toEqual(empty);
  });
});

describe('tierOrdered', () => {
  const block: ReleaseTierSprint = { slug: 'week-12', members: [
    { slug: 'could-a', tier: 'could' }, { slug: 'must-a', tier: 'must' }, { slug: 'should-a', tier: 'should' },
    { slug: 'deferred-a', tier: 'deferred' }, { slug: 'must-b', tier: 'must' },
  ] };
  const cellOf = (plan: string): TierCell | null => releaseRowTier(plan, ['week-12'], [block]);

  it('puts a Must row listed after a Could row first', () => {
    expect(tierOrdered(['could-a', 'must-a'], cellOf)).toEqual(['must-a', 'could-a']);
  });

  it('orders Must, Should, Could, then the rows with no tier, and keeps the given order within a tier', () => {
    const rows = ['bare', 'could-a', 'deferred-a', 'must-a', 'should-a', 'must-b'];
    expect(tierOrdered(rows, cellOf)).toEqual(['must-a', 'must-b', 'should-a', 'could-a', 'bare', 'deferred-a']);
  });

  it('keeps the given order where no cell shows', () => {
    const rows = ['could-a', 'must-a'];
    expect(tierOrdered(rows, (plan) => releaseRowTier(plan, [], [block]))).toEqual(rows);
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
