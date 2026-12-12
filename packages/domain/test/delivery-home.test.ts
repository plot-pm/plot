import { describe, expect, it } from 'vitest';

import { chainPlanPath, deliveryHome } from '../src/rules/delivery-home.ts';

const refs = { reader: 'clone' };
const source = {
  kind: 'source',
  root: '/plans',
  repo: 'acme/plans',
  mainBranch: 'trunk',
  planDir: 'docs/plans',
  refs,
} as const;

describe('deliveryHome', () => {
  it('roots every step in this repository where no Plan source is declared', () => {
    expect(deliveryHome({ kind: 'own' }, '/code')).toEqual({
      kind: 'deliver',
      deliverRoot: '/code',
      deliverEnv: {},
      chainRoot: '/code',
      chainPlan: null,
      where: '',
      asksRestriction: true,
    });
  });

  it('delivers in the planning clone and keeps the chain in this repository', () => {
    const home = deliveryHome(source, '/code');
    expect(home).toEqual({
      kind: 'deliver',
      deliverRoot: '/plans',
      deliverEnv: { PLOT_REPO_ROOT: '/plans' },
      chainRoot: '/code',
      chainPlan: { refs, ref: 'origin/trunk', planDir: 'docs/plans/' },
      where: ' in acme/plans',
      asksRestriction: false,
    });
    expect(home.kind === 'deliver' && home.chainPlan?.refs).toBe(refs);
  });

  it('refuses with the reader’s sentence where the planning clone does not read', () => {
    expect(deliveryHome({ kind: 'unknown', sentence: 'Plan source /plans could not be fetched' }, '/code')).toEqual({
      kind: 'refused',
      sentence: 'Plan source /plans could not be fetched',
    });
  });
});

describe('chainPlanPath', () => {
  it('names the plan in the clone’s Plan directory by its basename', () => {
    expect(chainPlanPath('docs/plans/', 'docs/plans/2026-12-02-x.md')).toBe('docs/plans/2026-12-02-x.md');
    expect(chainPlanPath('plans', 'elsewhere/2026-12-02-x.md')).toBe('plans/2026-12-02-x.md');
    expect(chainPlanPath('plans/', '2026-12-02-x.md')).toBe('plans/2026-12-02-x.md');
  });
});
