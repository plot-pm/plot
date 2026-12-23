import { describe, expect, it } from 'vitest';
import { reusedBranchNames, reusedSliceBranches } from '../src/rules/branch-reuse.ts';

describe('reusedSliceBranches — a branch name two plans\' slices share', () => {
  const plan = (file: string, phase: string, ...branches: string[]) => ({
    file,
    phase,
    slices: [{ branches: branches.map((branch) => ({ branch })) }],
  });

  const OLD = 'docs/plans/2026-01-01-old.md';
  const NEW = 'docs/plans/2026-12-01-new.md';

  it('answers the live plan\'s slice and not the finished plan\'s', () => {
    const plans = [plan(OLD, 'released', 'bug/x'), plan(NEW, 'approved', 'bug/x', 'bug/y')];
    expect(reusedSliceBranches(plans)).toEqual([{ plan: NEW, branch: 'bug/x', others: [OLD] }]);
    expect([...reusedBranchNames(plans)]).toEqual(['bug/x']);
  });

  it('answers a live plan once where two of its slices name a reused branch', () => {
    const live = { file: NEW, phase: 'approved', slices: [{ branches: [{ branch: 'bug/x' }] }, { branches: [{ branch: 'bug/x' }] }] };
    expect(reusedSliceBranches([plan(OLD, 'released', 'bug/x'), live])).toEqual([{ plan: NEW, branch: 'bug/x', others: [OLD] }]);
  });

  it('answers nothing where one plan names the branch, twice included', () => {
    expect(reusedSliceBranches([plan(NEW, 'approved', 'bug/x'), plan(OLD, 'draft', 'bug/y')])).toEqual([]);
    expect(reusedSliceBranches([{ file: NEW, phase: 'design', slices: [{ branches: [{ branch: 'bug/x' }] }, { branches: [{ branch: 'bug/x' }] }] }])).toEqual([]);
  });

  it('holds only the later of two live plans, so the earlier keeps its own merged PR', () => {
    const plans = [plan(NEW, 'approved', 'bug/x'), plan(OLD, 'approved', 'bug/x')];
    expect(reusedSliceBranches(plans)).toEqual([{ plan: NEW, branch: 'bug/x', others: [OLD] }]);
  });

  it('holds both plans where the dates do not order them', () => {
    const twin = 'docs/plans/2026-12-01-twin.md';
    expect(reusedSliceBranches([plan(NEW, 'approved', 'bug/x'), plan(twin, 'draft', 'bug/x')]).map((r) => r.plan)).toEqual([NEW, twin]);
    expect(reusedSliceBranches([plan('a.md', 'approved', 'bug/x'), plan(OLD, 'design', 'bug/x')]).map((r) => r.plan)).toEqual(['a.md', OLD]);
    expect(reusedSliceBranches([plan(NEW, 'approved', 'bug/x'), plan(OLD, 'released', 'bug/x'), plan('a.md', 'delivered', 'bug/x')])[0].others).toEqual(['a.md', OLD]);
  });

  it('counts no Superseded or Rejected plan as another plan naming the branch', () => {
    const plans = [plan(OLD, 'superseded', 'bug/x'), plan('docs/plans/2026-02-01-no.md', 'Rejected', 'bug/x'), plan(NEW, 'approved', 'bug/x')];
    expect(reusedSliceBranches(plans)).toEqual([]);
  });

  it('holds each Draft, Design or Approved side and no Delivered one, lists the others oldest first, and skips an empty name', () => {
    const plans = [
      plan('docs/plans/2026-12-03-a.md', 'Draft', 'bug/x', ''),
      plan('docs/plans/2026-12-02-b.md', 'design', 'bug/x', ''),
      plan('docs/plans/2026-12-04-c.md', 'delivered', 'bug/x'),
      plan(OLD, 'released', 'bug/x'),
    ];
    expect(reusedSliceBranches(plans)).toEqual([
      { plan: 'docs/plans/2026-12-03-a.md', branch: 'bug/x', others: [OLD, 'docs/plans/2026-12-02-b.md', 'docs/plans/2026-12-04-c.md'] },
      { plan: 'docs/plans/2026-12-02-b.md', branch: 'bug/x', others: [OLD, 'docs/plans/2026-12-03-a.md', 'docs/plans/2026-12-04-c.md'] },
    ]);
  });
});
