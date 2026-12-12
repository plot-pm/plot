import { describe, expect, it } from 'vitest';

import { answered, failed } from '@plot-pm/domain';
import type { PlanRecord } from '@plot-pm/domain/ports/plan-store';

import { heldPlanNames, PLAN_NAMES_HOLD_MS, readPlanLines, type PlanLines } from '../../src/shared/plan-lines.ts';

const record = (file: string, branches: readonly string[]): PlanRecord =>
  ({ file, slices: [{ branches: branches.map((branch) => ({ branch, deferred: false, deferredReason: '' })) }] }) as unknown as PlanRecord;

const lines = (entries: Record<string, string>): PlanLines =>
  new Map(Object.entries(entries).map(([branch, plan]) => [branch, { plan, prs: [], deferred: false, deferredReason: '' }]));

describe('readPlanLines', () => {
  it('names each branch by the file name of the first plan that names it', async () => {
    const read = await readPlanLines({
      listPlans: async () => answered(['a', 'b']),
      readPlans: async () => answered([record('docs/plans/2026-12-05-a.md', ['feature/x']), record('docs/plans/2026-12-06-b.md', ['feature/x', 'feature/y'])]),
    });
    expect(read?.get('feature/x')?.plan).toBe('2026-12-05-a');
    expect(read?.get('feature/y')?.plan).toBe('2026-12-06-b');
  });

  it('answers null, not an empty map, where the plans cannot be listed or read', async () => {
    expect(await readPlanLines({ listPlans: async () => failed(), readPlans: async () => answered([]) })).toBeNull();
    expect(await readPlanLines({ listPlans: async () => answered(['a']), readPlans: async () => failed() })).toBeNull();
  });
});

describe('heldPlanNames', () => {
  it('reuses one read for the hold and reads again after it', async () => {
    let now = 0;
    let reads = 0;
    const planOf = heldPlanNames(async () => {
      reads += 1;
      return lines({ 'feature/x': 'plan-a' });
    }, () => now);
    expect(await planOf('feature/x')).toBe('plan-a');
    expect(await planOf('feature/other')).toBe('');
    now = PLAN_NAMES_HOLD_MS - 1;
    await planOf('feature/x');
    expect(reads).toBe(1);
    now = PLAN_NAMES_HOLD_MS;
    await planOf('feature/x');
    expect(reads).toBe(2);
  });

  it('answers empty for an unread or failed read and does not hold it', async () => {
    let reads = 0;
    const planOf = heldPlanNames(async () => {
      reads += 1;
      if (reads === 1) return null;
      if (reads === 2) throw new Error('unread');
      return lines({ 'feature/x': 'plan-a' });
    }, () => 0);
    expect(await planOf('feature/x')).toBe('');
    expect(await planOf('feature/x')).toBe('');
    expect(await planOf('feature/x')).toBe('plan-a');
    expect(reads).toBe(3);
  });

  it('asks nothing for a line that names no branch', async () => {
    let reads = 0;
    const planOf = heldPlanNames(async () => {
      reads += 1;
      return lines({});
    });
    expect(await planOf('')).toBe('');
    expect(reads).toBe(0);
  });
});
