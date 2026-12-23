// The tier group, row label and group heading of the Delivery tab's sprint filter.
import { describe, it, expect } from 'vitest';
import { TIER_GROUP_ORDER, tierGroupHeading, tierGroupOf, tierLabelOf } from '../src/rules/sprint-tier-groups.ts';
import type { TierPlanReading, TierSprint } from '../src/rules/sprint-tier.ts';

const sprints = new Map<string, TierSprint>([
  ['s1', { title: 'Sprint One', members: [
    { slug: 'alpha', tier: 'must' }, { slug: 'beta', tier: 'must' }, { slug: 'gamma', tier: 'should' },
    { slug: 'gone', tier: 'deferred' }, { slug: 'lost', tier: 'could', known: false }, { slug: 'both', tier: 'could' }, { slug: 'both', tier: 'must' },
  ] }],
  ['s2', { title: 'Sprint Two', members: [{ slug: 'alpha', tier: 'could' }] }],
]);

describe('tierLabelOf', () => {
  it('gives no cell with one sprint selected, because the group heading names the tier', () => {
    expect(tierLabelOf('alpha', ['s1'], sprints)).toBeNull();
    expect(tierLabelOf('gone', ['s1'], sprints)).toBeNull();
  });

  it('gives the letter with the sprint title in its label with two sprints selected', () => {
    expect(tierLabelOf('alpha', ['s1', 's2'], sprints)).toEqual({ key: 'must', letter: 'M', label: 'Must — Sprint One', rank: 0 });
    expect(tierLabelOf('alpha', ['s2', 's1'], sprints)?.label).toBe('Must — Sprint One');
  });

  it('gives an empty cell for a row with no tier with two sprints selected', () => {
    expect(tierLabelOf('gone', ['s1', 's2'], sprints)).toEqual({ key: null, letter: '', label: '', rank: 3 });
    expect(tierLabelOf('', ['s1', 's2'], sprints)).toEqual({ key: null, letter: '', label: '', rank: 3 });
  });

  it('answers null with the filter off', () => {
    expect(tierLabelOf('alpha', [], sprints)).toBeNull();
  });
});

describe('tierGroupOf', () => {
  it('answers the tier the label names with one sprint selected', () => {
    expect(tierGroupOf('alpha', ['s1'], sprints)).toBe('must');
    expect(tierGroupOf('gamma', ['s1'], sprints)).toBe('should');
    expect(tierGroupOf('both', ['s1'], sprints)).toBe('must');
  });

  it('answers no-tier for a deferred member, an unknown member, a row with no plan and a plan outside the sprint', () => {
    expect(tierGroupOf('gone', ['s1'], sprints)).toBe('no-tier');
    expect(tierGroupOf('lost', ['s1'], sprints)).toBe('no-tier');
    expect(tierGroupOf('', ['s1'], sprints)).toBe('no-tier');
    expect(tierGroupOf('other', ['s1'], sprints)).toBe('no-tier');
  });

  it('answers no-tier unless exactly one sprint is selected', () => {
    expect(tierGroupOf('alpha', [], sprints)).toBe('no-tier');
    expect(tierGroupOf('alpha', ['s1', 's2'], sprints)).toBe('no-tier');
  });

  it('orders the groups Must, Should, Could, No tier', () => {
    expect(TIER_GROUP_ORDER).toEqual(['must', 'should', 'could', 'no-tier']);
  });
});

describe('tierGroupHeading', () => {
  const readings: Record<string, TierPlanReading> = {
    alpha: { phase: 'approved', slices: [{ id: 'a1', merge: 'merged' }, { id: 'a2', merge: 'open' }] },
    beta: { phase: 'delivered', slices: [] },
    gamma: { phase: 'approved', slices: [{ id: 'g1', merge: 'open' }] },
  };
  const readingOf = (plan: string): TierPlanReading => readings[plan] ?? { phase: '', slices: undefined };

  it('counts every plan the sprint puts in the tier, a plan with no reading as one open unit', () => {
    // alpha 1 of 2, beta 1 of 1, both unread 0 of 1.
    expect(tierGroupHeading('must', ['s1'], sprints, readingOf)).toBe('Must · 2 of 4 merged');
    expect(tierGroupHeading('should', ['s1'], sprints, readingOf)).toBe('Should · 0 of 1 merged');
  });

  it('counts nothing unless exactly one known sprint is selected', () => {
    expect(tierGroupHeading('must', [], sprints, readingOf)).toBe('Must · 0 of 0 merged');
    expect(tierGroupHeading('must', ['s1', 's2'], sprints, readingOf)).toBe('Must · 0 of 0 merged');
    expect(tierGroupHeading('must', ['closed'], sprints, readingOf)).toBe('Must · 0 of 0 merged');
  });

  it('reads No tier for the no-tier group', () => {
    expect(tierGroupHeading('no-tier', ['s1'], sprints, readingOf)).toBe('No tier');
  });
});
