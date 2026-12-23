import { describe, expect, it } from 'vitest';

import { planHeaderRows, type PlanHeaderInput } from '../src/index.ts';

const declared: PlanHeaderInput = {
  path: 'docs/plans/2026-12-19-x.md',
  state: 'approved',
  sprint: 'one-person-one-agent-path',
  issues: ['#4317'],
  shape: 'V',
  approver: 'jwloka',
};

describe('planHeaderRows', () => {
  it('answers Path, State, Sprint, Issue, Shape and Approver in that order for a plan that declares all four', () => {
    expect(planHeaderRows(declared)).toEqual([
      { key: 'path', label: 'Path', text: 'docs/plans/2026-12-19-x.md' },
      { key: 'state', label: 'State', text: 'Approved' },
      { key: 'sprint', label: 'Sprint', text: 'one-person-one-agent-path' },
      { key: 'issues', label: 'Issue', text: '#4317' },
      { key: 'shape', label: 'Shape', text: 'V' },
      { key: 'approver', label: 'Approver', text: 'jwloka' },
    ]);
  });

  it('answers no Sprint row for an empty sprint', () => {
    expect(planHeaderRows({ ...declared, sprint: '' }).map((r) => r.key)).toEqual(['path', 'state', 'issues', 'shape', 'approver']);
  });

  it('labels two issues Issues and joins them', () => {
    const row = planHeaderRows({ ...declared, issues: ['#4317', 'ABC-12'] }).find((r) => r.key === 'issues');
    expect(row).toEqual({ key: 'issues', label: 'Issues', text: '#4317, ABC-12' });
  });

  it('answers no Issue row for a plan with no issue', () => {
    expect(planHeaderRows({ ...declared, issues: [] }).some((r) => r.key === 'issues')).toBe(false);
  });

  it.each(['NONE', 'UNKNOWN', undefined] as const)('answers no Shape row for %s', (shape) => {
    expect(planHeaderRows({ ...declared, shape }).some((r) => r.key === 'shape')).toBe(false);
  });

  it('answers no State row where the state was not read', () => {
    expect(planHeaderRows({ ...declared, state: 'none' }).some((r) => r.key === 'state')).toBe(false);
    expect(planHeaderRows({ ...declared, state: null }).some((r) => r.key === 'state')).toBe(false);
  });

  it('answers no Path row for an empty path', () => {
    expect(planHeaderRows({ ...declared, path: '' }).some((r) => r.key === 'path')).toBe(false);
  });

  it('answers no Approver row where the plan records none', () => {
    expect(planHeaderRows({ ...declared, approver: undefined }).some((r) => r.key === 'approver')).toBe(false);
  });
});
