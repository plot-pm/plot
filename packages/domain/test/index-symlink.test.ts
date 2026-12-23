import { describe, expect, it } from 'vitest';

import { activeLinksOfPlan, indexSymlinkPlacement } from '../src/rules/index-symlink.ts';

describe('indexSymlinkPlacement', () => {
  it('computes the active and delivered link paths and the relative target', () => {
    const placement = indexSymlinkPlacement({
      activeDir: 'docs/plans/active/',
      deliveredDir: 'docs/plans/delivered/',
      slug: 'a-plan',
      planBasename: '2026-10-03-a-plan.md',
    });
    expect(placement).toEqual({
      activeDir: 'docs/plans/active/',
      activeLink: 'docs/plans/active/a-plan.md',
      deliveredLink: 'docs/plans/delivered/a-plan.md',
      target: '../2026-10-03-a-plan.md',
    });
  });

  it('adds exactly one separator when a configured directory has no trailing slash', () => {
    const placement = indexSymlinkPlacement({
      activeDir: 'docs/plans/active',
      deliveredDir: 'docs/plans/delivered',
      slug: 'a-plan',
      planBasename: 'a-plan.md',
    });
    expect(placement.activeLink).toBe('docs/plans/active/a-plan.md');
    expect(placement.deliveredLink).toBe('docs/plans/delivered/a-plan.md');
  });
});

describe('activeLinksOfPlan', () => {
  const ACTIVE = 'docs/plans/active/';
  const TARGET = '../2026-12-12-a-plan.md';

  it('selects a dated link that points at the plan', () => {
    expect(activeLinksOfPlan(ACTIVE, [{ name: '2026-12-12-a-plan.md', target: TARGET }], TARGET)).toEqual([
      'docs/plans/active/2026-12-12-a-plan.md',
    ]);
  });

  it('selects a slug-named link that points at the plan', () => {
    expect(activeLinksOfPlan(ACTIVE, [{ name: 'a-plan.md', target: TARGET }], TARGET)).toEqual(['docs/plans/active/a-plan.md']);
  });

  it('leaves the links of other plans, including one whose name ends in the same words', () => {
    const entries = [
      { name: 'not-a-plan.md', target: '../2026-12-01-not-a-plan.md' },
      { name: '2026-12-01-not-a-plan.md', target: '../2026-12-01-not-a-plan.md' },
      { name: 'a-plan.md', target: '../2026-11-01-a-plan.md' },
      { name: 'README.md', target: null },
    ];
    expect(activeLinksOfPlan(ACTIVE, entries, TARGET)).toEqual([]);
  });

  it('selects both links where a dated and a slug-named link point at the plan', () => {
    const entries = [
      { name: '2026-12-12-a-plan.md', target: TARGET },
      { name: 'a-plan.md', target: TARGET },
      { name: 'other.md', target: '../2026-12-01-other.md' },
    ];
    expect(activeLinksOfPlan('docs/plans/active', entries, TARGET)).toEqual([
      'docs/plans/active/2026-12-12-a-plan.md',
      'docs/plans/active/a-plan.md',
    ]);
  });
});
