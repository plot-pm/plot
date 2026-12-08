// The tier label, grouping mode and tier heading of the Delivery tab's sprint filter.
import { describe, it, expect } from 'vitest';
import { tierGrouping, tierHeading, tierOfRow, type TierSprint } from '../src/rules/sprint-tier.js';
import type { CountedSlice } from '../src/rules/slice-states.js';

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
