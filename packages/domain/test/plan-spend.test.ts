import { describe, expect, it } from 'vitest';

import { planSpendOf, planSpendSummary, type PlanSpendRead } from '../src/rules/plan-spend.ts';
import type { TokenCountsRecord } from '../src/entities/token-counts.ts';

const tokens = (scale: number): TokenCountsRecord => ({
  inputTokens: scale,
  outputTokens: 10 * scale,
  cacheCreationTokens: 100 * scale,
  cacheReadTokens: 1000 * scale,
});

const measured = (scale: number, runCount = 0): PlanSpendRead => ({ state: 'measured', tokens: tokens(scale), runCount });
const ABSENT: PlanSpendRead = { state: 'absent', tokens: null, runCount: 0 };
const UNREADABLE: PlanSpendRead = { state: 'unreadable', tokens: null, runCount: 0 };

/** Sums the plan's branches over the readings a record holds; a branch with no reading is absent. */
const planSpend = (readings: Readonly<Record<string, PlanSpendRead>> | null, branches: readonly string[]) =>
  planSpendOf((branch) => (readings === null ? UNREADABLE : (readings[branch] ?? ABSENT)), branches);

describe('planSpendOf sums the measured slices', () => {
  it('sums each counter across a plan whose slices were all measured', () => {
    const actual = planSpend({ 'feature/a': measured(1), 'feature/b': measured(2) }, ['feature/a', 'feature/b']);

    expect(actual.tokens).toEqual({
      inputTokens: 3,
      outputTokens: 30,
      cacheCreationTokens: 300,
      cacheReadTokens: 3000,
    });
    expect(actual.measured).toBe(2);
    expect(actual.absent).toBe(0);
    expect(actual.unreadable).toBe(0);
  });

  it('writes NO combined fifth total — asserted on the key set, not on prose', () => {
    const actual = planSpend({ 'feature/a': measured(1) }, ['feature/a']);

    expect(Object.keys(actual.tokens!).sort()).toEqual([
      'cacheCreationTokens',
      'cacheReadTokens',
      'inputTokens',
      'outputTokens',
    ]);
    expect(Object.keys(actual).sort()).toEqual(['absent', 'fromRuns', 'measured', 'slices', 'tokens', 'unreadable']);
  });

  it('counts only run-line slices in fromRuns', () => {
    const actual = planSpend({ 'feature/a': measured(1, 2), 'feature/b': measured(1, 0) }, ['feature/a', 'feature/b']);

    expect(actual.measured).toBe(2);
    expect(actual.fromRuns).toBe(1);
  });
});

describe('planSpendOf refuses to report a zero', () => {
  it('reports NO total for a plan with zero measured slices', () => {
    const actual = planSpend({}, ['feature/a', 'feature/b']);

    expect(actual.tokens).toBeNull();
    expect(actual.measured).toBe(0);
    expect(actual.absent).toBe(2);
  });

  it('reports every slice absent when the record holds none of them', () => {
    const actual = planSpend({}, ['feature/a']);

    expect(actual.tokens).toBeNull();
    expect(actual.slices).toEqual([{ branch: 'feature/a', state: 'absent', tokens: null }]);
  });

  it('reports every slice unreadable when the record itself could not be read', () => {
    const actual = planSpend(null, ['feature/a', 'feature/b']);

    expect(actual.tokens).toBeNull();
    expect(actual.unreadable).toBe(2);
    expect(actual.absent).toBe(0);
  });

  it('reports no total for a plan that names no branches at all', () => {
    const actual = planSpend({ 'feature/a': measured(1) }, []);

    expect(actual.tokens).toBeNull();
    expect(actual.measured).toBe(0);
    expect(actual.slices).toEqual([]);
  });
});

describe('planSpendOf keeps absent and unreadable apart', () => {
  it('reports the sum plus BOTH counts separately for a mixed plan', () => {
    const actual = planSpend({ 'feature/measured': measured(1), 'feature/torn': UNREADABLE }, [
      'feature/measured',
      'feature/never-ran',
      'feature/torn',
    ]);

    expect(actual.tokens).toEqual(tokens(1));
    expect(actual.measured).toBe(1);
    expect(actual.absent).toBe(1);
    expect(actual.unreadable).toBe(1);
  });

  it('names every branch the plan named, in plan order, whatever its state', () => {
    const actual = planSpend({ 'feature/b': measured(1) }, ['feature/a', 'feature/b']);

    expect(actual.slices.map((slice) => [slice.branch, slice.state])).toEqual([
      ['feature/a', 'absent'],
      ['feature/b', 'measured'],
    ]);
  });

  it('asks only for the branches the plan names', () => {
    const asked: string[] = [];
    planSpendOf((branch) => {
      asked.push(branch);
      return ABSENT;
    }, ['feature/mine']);

    expect(asked).toEqual(['feature/mine']);
  });
});

describe('planSpendSummary', () => {
  it('never renders a number where nothing was measured', () => {
    expect(planSpendSummary(planSpend({}, ['feature/a']))).toBe('not measured here (1 not measured here)');
  });

  it('names an unreadable record as unreadable rather than absent', () => {
    expect(planSpendSummary(planSpend(null, ['feature/a']))).toBe('not measured here (1 unreadable)');
  });

  it('says so for a plan that names no branches', () => {
    expect(planSpendSummary(planSpend({}, []))).toBe('not measured here (no slices)');
  });

  it('carries the counts beside the sum, and prints no total', () => {
    const actual = planSpendSummary(planSpend({ 'feature/a': measured(1) }, ['feature/a']));

    expect(actual).toBe('in 1, out 10, cache-write 100, cache-read 1000 over 1 of 1 slices measured');
    expect(actual).not.toContain('1111');
  });

  it('names what was not measured beside a partial sum', () => {
    const actual = planSpendSummary(planSpend({ 'feature/a': measured(1) }, ['feature/a', 'feature/b']));

    expect(actual).toContain('1 of 2 slices measured');
    expect(actual).toContain('1 not measured here');
  });

  it('names both kinds of absence when a plan has one of each', () => {
    const mixed = planSpend({ 'feature/a': measured(1), 'feature/c': UNREADABLE }, ['feature/a', 'feature/b', 'feature/c']);

    expect(planSpendSummary(mixed)).toContain('1 not measured here, 1 unreadable');
  });
});
