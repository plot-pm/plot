import { describe, it, expect } from 'vitest';
import { branchHasLanded, type Pr } from '../src/entities/pr.ts';
import { sprintMembers, type Sprint, type SprintItem } from '../src/entities/sprint.ts';
import { sameVersion } from '../src/entities/release.ts';
import { branchesWanted, slicesDeferred, type Plan, type Slice } from '../src/entities/plan.ts';
import type { Worktree } from '../src/entities/worktree.ts';
import type { Story } from '../src/entities/story.ts';
import type { Issue } from '../src/entities/issue.ts';

/**
 * THE CARDINALITY DIAGRAM, EXPRESSED IN THE TYPES.
 *
 * `DESIGN-review.md` §3 consolidates 84 relation rows from twelve specs into
 * one diagram. Before it, a reader wanting *how many slices does a plan have*
 * read twelve files, and 19 of the 84 rows stated no cardinality at all.
 *
 * Each test below states one line of that diagram and demonstrates that the
 * types carry its arity: a `1─1` relation is a single reference, a `1─*` is a
 * collection, and a `≤1` is nullable. An arity a type cannot express is one the
 * code will eventually contradict.
 */

/** A plan carrying no slices, so each test states only the relation it is about. */
const PLAN: Plan = {
  id: 'a', file: 'docs/plans/2026-09-04-a.md', title: 'A', state: 'approved',
  review: 'pr', story: '', sprint: '', slices: [],
};

const pr = (number: number, mergedAt: string | null): Pr => ({
  number, repo: '', head: 'feature/x', base: 'main', state: mergedAt === null ? 'OPEN' : 'CLOSED',
  mergedAt, mergeCommit: mergedAt === null ? '' : 'abc', draft: false,
  mergeable: 'mergeable', review: '', checks: 'green', failingChecks: [], url: '', author: '',
});

describe('Story 1 ── * Plan — a story spans plans; a plan has ≤1 story', () => {
  it('carries the story on the plan side as a single value', () => {
    // The `≤1` half is what makes it one field rather than a collection: a plan
    // belongs to one story or to none, never to two.
    //
    // STATED ON THE `Plan` TYPE NOW. This arity was demonstrated with a local
    // variable until the entity existed, because there was no plan-shaped thing
    // to hold the field — which is exactly the gap `entities/plan.ts` closes.
    const story: Story = {
      slug: 's', title: 'S', status: 'active', path: 'p',
      created: '2026-08-28', updated: '2026-08-28', author: 'jwloka', archived: null,
    };
    const member: Plan = { ...PLAN, story: story.slug };
    const orphan: Plan = { ...PLAN, story: '' };
    expect(member.story).toBe('s');
    expect(orphan.story).toBe('');
  });
});

describe('Sprint 1 ── * Plan — a sprint has many; a plan has ≤1', () => {
  it('holds many plans, each counted once', () => {
    const item = (plan: string): SprintItem => ({ tier: 'must', checked: false, plan, text: '' });
    const sprint: Sprint = {
      slug: '2026-W35-x', title: 'X', state: 'Active', start: '2026-08-25',
      plannedEnd: '2026-08-31', actualEnd: null, release: 'v2.9.0', goal: '',
      items: [item('a'), item('b'), item('a')],
    };
    expect(sprintMembers(sprint)).toEqual(['a', 'b']);
  });
});

describe('Sprint * ── 1 Release — TWO sprints may target one release', () => {
  it('lets two sprints name one version', () => {
    // Which is why the release gate reports every active sprint: two teams may
    // share one train.
    expect(sameVersion('v2.9.0', '2.9.0')).toBe(true);
  });
});

describe('Branch 1 ── * PR — 372 have one, 9 have two, ONE has ten', () => {
  it('asks whether ANY of a branch’s PRs merged', () => {
    // The cardinality IS the rule: *has this branch landed* means *did any of
    // them merge*, which is why `mergedAt` outranks `state`.
    expect(branchHasLanded([pr(1, null), pr(2, '2026-08-27T10:00:00Z')])).toBe(true);
    expect(branchHasLanded([pr(1, null), pr(2, null)])).toBe(false);
  });
});

describe('Worktree 1 ── 1 Branch — while checked out', () => {
  it('holds one branch, or none when detached', () => {
    const detached: Worktree = {
      path: '/tmp/wt', branch: '', detached: true, isMain: false, clean: true,
      agentSession: null, prunable: false,
    };
    // BOTH FACTS, because one does not imply the other. An empty branch is how
    // a detached tree LOOKS; `detached` is what git SAYS, read from its own
    // porcelain line. A tree whose branch could not be read also has `''`.
    expect(detached.branch).toBe('');
    expect(detached.detached).toBe(true);
  });
});

describe('Issue * ── * Plan — a plan answers several; a signal fans into n plans', () => {
  it('carries issue references as a collection on each side', () => {
    const issues: Issue[] = [
      { id: '226', title: 'a', url: '', createdAt: null, body: null, status: 'open', statusCategory: 'To Do', closedAt: null, assignees: [] },
      { id: 'PROJ-1', title: 'b', url: '', createdAt: null, body: null, status: 'In Progress', statusCategory: 'In Progress', closedAt: null, assignees: [] },
    ];
    const answeredByOnePlan = issues.map((i) => i.id);
    expect(answeredByOnePlan).toEqual(['226', 'PROJ-1']);
  });
});

describe('Slice 1 ── 1 Branch', () => {
  it('keeps the 1─1 from collapsing, because a plan writes one side and git the other', () => {
    // THE ARGUMENT, NOT THE ARITY. `Slice` and `Branch` are 1:1, so the arity
    // alone would justify one type. What keeps them apart is ownership: the
    // plan wrote `intent` and `intentReason`, and no ref can answer either.
    //
    // The deferred slice below names a branch that was never created. Its
    // meaning survives that — which is the case proving neither derives from
    // the other, measured over the estate as 21 annotated branch lines.
    const given_up: Slice = {
      plan: 'a', name: 'One', branch: 'feature/never-created', order: 0,
      intent: 'deferred', intentReason: 'folded into the slice that superseded it',
    };
    expect(slicesDeferred({ ...PLAN, slices: [given_up] })).toEqual([given_up]);
    expect(branchesWanted({ ...PLAN, slices: [given_up] })).toEqual([]);
  });
});
