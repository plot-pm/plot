import { describe, expect, it } from 'vitest';
import { planIsFinished, planNamesBranch } from '../src/rules/plan-names-branch.ts';

const BRANCH = 'feature/one-pr-reader-per-machine-and';

const plan = (phase: string, branch = BRANCH) => ({
  phase,
  slices: [
    { branches: [{ branch: 'feature/landed-slice' }] },
    { branches: [{ branch, deferred: true }] },
  ],
});

describe('planNamesBranch', () => {
  it.each(['draft', 'design', 'approved', 'delivered'])('a deferred slice of a %s plan names its branch', (phase) => {
    expect(planNamesBranch(plan(phase), BRANCH)).toBe(true);
  });

  it.each(['released', 'superseded', 'rejected'])('a deferred slice of a %s plan names no branch', (phase) => {
    expect(planNamesBranch(plan(phase), BRANCH)).toBe(false);
  });

  it('reads the phase in any letter case', () => {
    expect(planNamesBranch(plan('Released'), BRANCH)).toBe(false);
    expect(planNamesBranch(plan('Delivered'), BRANCH)).toBe(true);
    expect(planIsFinished('Superseded')).toBe(true);
  });

  it('names no branch that no slice line holds', () => {
    expect(planNamesBranch(plan('approved'), 'feature/elsewhere')).toBe(false);
  });
});
