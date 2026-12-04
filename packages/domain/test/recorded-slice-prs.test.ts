import { describe, expect, it } from 'vitest';

import { planRecord } from '../src/adapters/plan-store/plan-store-fixture.js';
import type { PlanRecordBranch } from '../src/ports/plan-store.js';
import { recordedPrNumbers } from '../src/rules/recorded-slice-prs.js';

const branch = (name: string, line?: string): PlanRecordBranch =>
  ({ branch: name, deferred: false, deferredReason: '', claimed: '', waitsOn: [], ...(line === undefined ? {} : { line }) });

const plan = (phase: string, ...branches: PlanRecordBranch[]) =>
  planRecord({ phase, slices: [{ name: 's', branches }] });

describe('recordedPrNumbers', () => {
  it('answers the short and own-repository numbers of live plans, highest first and each once', () => {
    const plans = [
      plan('approved', branch('feature/a', '- `feature/a` — x → #12'), branch('feature/b', '- `feature/b` — y → Acme/Repo#40 → #12')),
      plan('draft', branch('feature/c', '- `feature/c` — z PR: #7')),
      plan('design', branch('feature/d', '- `feature/d` — w → #3')),
      plan('delivered', branch('feature/e', '- `feature/e` — v → #9')),
    ];
    expect(recordedPrNumbers(plans, 'acme/repo')).toEqual([40, 12, 9, 7, 3]);
  });

  it('answers no number of a finished plan', () => {
    const plans = ['released', 'superseded', 'rejected'].map((phase) => plan(phase, branch('feature/a', '- `feature/a` — x → #12')));
    expect(recordedPrNumbers(plans, 'acme/repo')).toEqual([]);
  });

  it('answers no number of another repository', () => {
    const plans = [plan('approved', branch('feature/a', '- `feature/a` — x → ws/portal#31'), branch('feature/b'))];
    expect(recordedPrNumbers(plans, 'acme/repo')).toEqual([]);
    expect(recordedPrNumbers(plans, null)).toEqual([]);
  });

  it('reads a short number in a plan from another planning repository as that repository\'s', () => {
    const plans = [plan('approved', branch('feature/a', '- `feature/a` — x → #12'), branch('feature/b', '- `feature/b` — y → acme/repo#5'))];
    expect(recordedPrNumbers(plans, 'acme/repo', 'acme/plans')).toEqual([5]);
    expect(recordedPrNumbers(plans, 'acme/repo', 'ACME/repo')).toEqual([12, 5]);
  });
});
