import { describe, expect, it } from 'vitest';
import { planCreated, rowOrderDate } from '../src/rules/row-order.ts';

describe('planCreated', () => {
  it('reads the date prefix of the plan file name', () => {
    expect(planCreated('docs/plans/2026-12-20-the-board-sorts.md')).toBe('2026-12-20');
  });

  it('reads the file name, not a dated directory above it', () => {
    expect(planCreated('docs/2026-01-01/plans/a-plan.md')).toBe('');
  });

  it('answers "" for a file name with no date prefix', () => {
    expect(planCreated('docs/plans/no-date.md')).toBe('');
    expect(planCreated('')).toBe('');
  });
});

describe('rowOrderDate', () => {
  it('orders a plan by its creation date, not its phase date', () => {
    const plan = { kind: 'plan' as const, created: '2026-12-01', phaseDate: '2026-12-19' };
    expect(rowOrderDate(plan)).toBe('2026-12-01');
  });

  it('orders a story by its creation date, not its last update', () => {
    const story = { kind: 'story' as const, created: '2026-12-01', updated: '2026-12-19' };
    expect(rowOrderDate(story)).toBe('2026-12-01');
  });

  it('orders an open or in-progress ticket by its creation and a done ticket by its closing', () => {
    const row = { createdAt: '2026-12-01T00:00:00Z', closedAt: '2026-12-19T00:00:00Z' };
    expect(rowOrderDate({ kind: 'ticket', lane: 'open', ...row })).toBe(row.createdAt);
    expect(rowOrderDate({ kind: 'ticket', lane: 'in-progress', ...row })).toBe(row.createdAt);
    expect(rowOrderDate({ kind: 'ticket', lane: 'done', ...row })).toBe(row.closedAt);
  });

  it('answers the absent date as absent', () => {
    expect(rowOrderDate({ kind: 'plan', created: '' })).toBe('');
    expect(rowOrderDate({ kind: 'ticket', lane: 'done', createdAt: '2026-12-01', closedAt: null })).toBeNull();
  });
});
