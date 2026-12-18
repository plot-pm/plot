import { describe, expect, it } from 'vitest';

import { planningCloneSentence, planningCloneVerdict, type PlanningCloneFacts } from '../src/rules/planning-clone.ts';
import { sliceForeignReference, sliceForeignRepo } from '../src/rules/slice-foreign-repo.ts';

const CODE = 'acme/code';
const PLANS = 'acme/plans';

const facts = (over: Partial<PlanningCloneFacts> = {}): PlanningCloneFacts => ({
  configured: '/work/plans',
  thisRepo: CODE,
  cloneReadable: true,
  cloneRepo: PLANS,
  cloneDefault: 'main',
  fetched: 'ok',
  ownUnfinished: 0,
  ...over,
});

describe('planningCloneVerdict — where a fleet reads its plans', () => {
  it('reads this repository where the key is absent, whatever else holds', () => {
    expect(planningCloneVerdict(facts({ configured: '', cloneReadable: false, ownUnfinished: 4 }))).toEqual({ kind: 'own' });
  });

  it('reads the clone where every fact answers', () => {
    expect(planningCloneVerdict(facts())).toEqual({ kind: 'source', root: '/work/plans', repo: PLANS, mainBranch: 'main' });
  });

  it('reads the clone on an offline read that fetched nothing', () => {
    expect(planningCloneVerdict(facts({ fetched: 'skipped' })).kind).toBe('source');
  });

  it.each([
    ['clone-unreadable', { cloneReadable: false }],
    ['no-origin', { cloneRepo: null }],
    ['not-fetched', { fetched: 'none' }],
    ['fetch-failed', { fetched: 'failed' }],
    ['no-default-branch', { cloneDefault: '' }],
    ['same-repository', { cloneRepo: 'ACME/Code' }],
    ['own-plans-unread', { ownUnfinished: null }],
    ['two-homes', { ownUnfinished: 1 }],
  ] as const)('answers unknown by name: %s', (reason, over) => {
    expect(planningCloneVerdict(facts(over as Partial<PlanningCloneFacts>))).toEqual({ kind: 'unknown', reason });
  });

  it('answers a failed fetch as unknown even where this repository holds no plan, never as its own plans', () => {
    expect(planningCloneVerdict(facts({ fetched: 'failed', ownUnfinished: 0 })).kind).toBe('unknown');
  });

  it.each([
    'clone-unreadable', 'no-origin', 'no-default-branch', 'not-fetched',
    'fetch-failed', 'own-plans-unread', 'same-repository', 'two-homes',
  ] as const)('names the path in the sentence for %s', (reason) => {
    expect(planningCloneSentence(reason, '/work/plans')).toContain('/work/plans');
  });

  it('names this repository in the same-repository sentence', () => {
    expect(planningCloneSentence('same-repository', '/work/plans')).toContain('this repository');
  });
});

describe('sliceForeignRepo — a line read from a planning clone', () => {
  it('reads a line that names this repository by prefix as native', () => {
    expect(sliceForeignRepo('- `feature/x` — acme/code: ship it', CODE, PLANS)).toBeNull();
  });

  it('reads a line that names this repository by arrow as native', () => {
    expect(sliceForeignRepo('- `feature/x` — ship it → acme/code#4', CODE, PLANS)).toBeNull();
  });

  it('reads a line that places no repository as the planning repository, so foreign', () => {
    expect(sliceForeignRepo('- `feature/x` — ship it', CODE, PLANS)).toBe(PLANS);
  });

  it('reads a short arrow as a PR of the planning repository', () => {
    expect(sliceForeignRepo('- `feature/x` — ship it → #12', CODE, PLANS)).toBe(PLANS);
    expect(sliceForeignReference('- `feature/x` — ship it → #12', CODE, PLANS)).toEqual({ repo: PLANS, number: 12 });
  });

  it('reads a line that names another repository as that repository', () => {
    expect(sliceForeignRepo('- `feature/x` — acme/other: ship it', CODE, PLANS)).toBe('acme/other');
  });

  it('reads the same line as foreign against a different thisRepo', () => {
    const line = '- `feature/x` — acme/code: ship it';
    expect(sliceForeignRepo(line, CODE, PLANS)).toBeNull();
    expect(sliceForeignRepo(line, 'acme/other', PLANS)).toBe(CODE);
  });

  it('reads a line that places no repository as native where no home is given', () => {
    expect(sliceForeignRepo('- `feature/x` — ship it', CODE)).toBeNull();
  });
});
