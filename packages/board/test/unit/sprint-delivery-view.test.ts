// The Release delivery section follows the Delivery scope: title, plans and groups.
import { describe, it, expect } from 'vitest';
import { deliveryScope, parsePersonDirectory } from '@plot-pm/domain';
import type { AgentRow, Slice } from '../../src/contract/schema.ts';
import { deliveryMapping } from '../../src/app/lib/agent-rows/delivery-readings.ts';
import { placeMapping } from '../../src/app/lib/agent-rows/delivery-view.ts';

const reader = { hostUser: 'me', directory: parsePersonDirectory('me = Me; them = Them') };
type Tier = 'must' | 'should' | 'could' | 'deferred';
const sprint = (slug: string, owner: string, members: string[], release = '', tiers: Record<string, Tier> = {}) => ({
  slug, title: `Title ${slug}`, release, ownerHandle: owner, members: members.map((m) => ({ slug: m, tier: tiers[m] ?? 'must' })),
});
const alpha = sprint('alpha', 'me', ['p1', 'p2']);
const beta = sprint('beta', 'me', ['p2', 'p3']);
const theirs = sprint('theirs', 'them', ['p4']);
const ownerless = sprint('nobody', '', ['p5']);

const mergedSlice = (plan: string): Slice =>
  ({ plan, name: 'a', branches: [], verdict: 'complete', section: 'done', complete: true, planSliceCount: 1, merge: 'merged' }) as unknown as Slice;
const unreadSlice = (plan: string): Slice =>
  ({ plan, name: 'a', branches: [], verdict: 'eligible', section: 'building', complete: false, planSliceCount: 1 }) as unknown as Slice;
const mergedRow = (plan: string): AgentRow => ({
  branch: `feature/${plan}-a`, plan, wave: 'a', kind: 'branch', phase: 'Testing', planState: 'delivered', state: 'merged', group: 'done',
  pr: null, question: null, blockedBy: null, assignee: '', author: '', approver: '',
}) as unknown as AgentRow;

const slices = ['p1', 'p2', 'p3', 'p4', 'p5'].map(mergedSlice);
const place = (selected: string[], active = [alpha, beta, theirs, ownerless], who = reader, sl: Slice[] = slices) => {
  const scope = deliveryScope(selected, who, active);
  const mapping = deliveryMapping({
    rows: sl.map((s) => mergedRow(s.plan)), slices: sl, agents: [], drafts: [], reader: who, mode: 'all',
    config: { autoReview: true, correctionBudget: 2 },
  });
  const v = placeMapping(mapping, sl, active as never[], scope as never);
  return { v, label: v.sections.find((s) => s.key === 'release-delivery')!.label };
};

describe('the Release delivery section under the My sprint scope', () => {
  it('names the owned sprint and lists only its plans', () => {
    const { v, label } = place(['alpha'], [alpha, theirs]);
    expect(label).toBe('Sprint delivery · Title alpha');
    expect(v.releaseBlocks).toHaveLength(1);
    expect(v.releaseBlocks[0]!.plans.map((p) => p.plan)).toEqual(['p1', 'p2']);
    expect(v.releaseBlocks[0]!.header).toBe('2 plans · 2 of 2 slices delivered · 0 blocked · 0 at a gate · 0 being built · 0 not started');
    expect(v.releaseBlocks[0]!.cards).toEqual([]);
  });

  it('groups two owned sprints, each with its name and counts, and lists a shared plan under both', () => {
    const { v, label } = place(['alpha', 'beta']);
    expect(label).toBe('Sprint delivery');
    expect(v.releaseBlocks.map((b) => [b.sprint, b.plans.map((p) => p.plan), b.header])).toEqual([
      ['alpha', ['p1', 'p2'], 'Title alpha · 2 plans · 2 of 2 slices delivered · 0 blocked · 0 at a gate · 0 being built · 0 not started'],
      ['beta', ['p2', 'p3'], 'Title beta · 2 plans · 2 of 2 slices delivered · 0 blocked · 0 at a gate · 0 being built · 0 not started'],
    ]);
    expect(v.releasePlanCount).toBe(3);
  });

  it('gives the header line the one sprint as its scope and links each non-zero count to a plan row', () => {
    const { v } = place(['alpha'], [alpha, theirs]);
    expect(v.releaseHeader.scope).toBe('alpha');
    expect(v.releaseHeader.title).toBe('2 plans · 2 of 2 slices delivered · 0 blocked · 0 at a gate · 0 being built · 0 not started');
    expect(v.releaseHeader.counts.map((c) => [c.key, c.count, c.anchor])).toEqual([
      ['plans', 2, 'delivery-plan-p1'],
      ['delivered', 2, 'delivery-plan-p1'],
      ['blocked', 0, null],
      ['at-a-gate', 0, null],
      ['being-built', 0, null],
      ['not-started', 0, null],
    ]);
  });

  it('gives the header line no scope and the totals, each plan once, over two sprints', () => {
    const { v } = place(['alpha', 'beta']);
    expect(v.releaseHeader.scope).toBe('');
    expect(v.releaseHeader.title).toBe('');
    expect(v.releaseHeader.counts.slice(0, 2).map((c) => c.count)).toEqual([3, 3]);
  });

  it('keeps a plan with an unread merge answer at progress not read', () => {
    const { v } = place(['alpha'], [alpha], reader, [unreadSlice('p1'), mergedSlice('p2')]);
    const p1 = v.releaseBlocks[0]!.plans.find((p) => p.plan === 'p1')!;
    expect(p1.stripText).not.toMatch(/^0 \//);
  });
});

describe('the Release delivery section under the release scope', () => {
  it('reads Release delivery with every plan and the toggle off', () => {
    const { v, label } = place([], [alpha, beta, theirs]);
    expect(label).toBe('Release delivery');
    expect(v.releaseBlocks[0]!.plans.map((p) => p.plan)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
  });

  it('reads Release delivery for a sprint with no Owner and for a reader with no host login', () => {
    expect(place(['nobody'], [ownerless]).label).toBe('Release delivery');
    expect(place(['nobody'], [ownerless], { hostUser: '', directory: reader.directory }).label).toBe('Release delivery');
  });

  it('reads Release delivery for a reader who owns none of the sprints', () => {
    const { v, label } = place(['theirs'], [theirs]);
    expect(label).toBe('Release delivery');
    expect(v.releaseBlocks[0]!.plans.map((p) => p.plan)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
  });
});

describe('the Work items tier groups and the row tier label under the sprint filter', () => {
  const tiered = sprint('tiered', 'me', ['p1', 'p2', 'p3', 'p4'], '', { p1: 'must', p2: 'should', p3: 'could', p4: 'deferred' });
  const other = sprint('other', 'me', ['p1'], '', { p1: 'should' });
  const row = (over: Record<string, unknown>): AgentRow => ({
    branch: '', plan: '', wave: '', kind: 'branch', phase: 'Development', planState: 'approved', state: 'not-started',
    group: 'not-started', pr: null, question: null, blockedBy: null, assignee: '', author: '', approver: '', ...over,
  }) as unknown as AgentRow;
  const openSlice = (plan: string, name: string): Slice =>
    ({ plan, name, branches: [`feature/${plan}-${name}`], verdict: 'eligible', section: 'building', complete: false, planSliceCount: 1 }) as unknown as Slice;
  const tierSlices = [openSlice('p1', 'a'), mergedSlice('p1'), openSlice('p1', 'b'), openSlice('p2', 'a'), openSlice('p4', 'a')]
    .map((s, i) => (i === 1 ? { ...s, name: 'm' } as Slice : s));
  const tierRows = [
    row({ branch: 'feature/p1-a', plan: 'p1', wave: 'a' }),
    row({ branch: 'feature/p2-a', plan: 'p2', wave: 'a' }),
    row({ branch: 'feature/p4-a', plan: 'p4', wave: 'a' }),
    row({ branch: 'feature/p1-b', plan: 'p1', wave: 'b', question: 'Which one?', state: 'blocked', group: 'working' }),
  ];
  const tierPlace = (selected: string[]) => {
    const active = [tiered, other];
    const mapping = deliveryMapping({
      rows: tierRows, slices: tierSlices, agents: [], drafts: [], reader, mode: 'all',
      config: { autoReview: true, correctionBudget: 2 },
    });
    return placeMapping(mapping, tierSlices, active as never[], deliveryScope(selected, reader, active) as never);
  };
  const section = (v: ReturnType<typeof tierPlace>, key: string) => v.sections.find((s) => s.key === key)!;
  const labels = (v: ReturnType<typeof tierPlace>) =>
    v.sections.flatMap((s) => s.groups.flatMap((g) => g.items.map((i) => [i.label, i.tier?.text ?? null])));
  const youGroups = (v: ReturnType<typeof tierPlace>) =>
    section(v, 'you').groups.map((g) => [g.key, g.heading, g.items.map((i) => i.label)]);
  // The You groups the stage view gave before tiers existed, which a selection must not change.
  const YOU_BEFORE = [
    ['blocks-delivery', 'Blocks delivery', ['p1 › b']],
    ['input-to-the-fleet', 'Input to the fleet', []],
    ['unblock', 'Unblock', []],
  ];

  it('groups Work items under Must, Should and No tier with one sprint selected, each heading its tierHeading text', () => {
    const work = section(tierPlace(['tiered']), 'work-items');
    expect(work.groups.map((g) => g.key)).toEqual(['must', 'should', 'no-tier']);
    expect(work.groups.map((g) => g.heading)).toEqual(['Must · 1 of 3 merged', 'Should · 0 of 1 merged', 'No tier']);
    expect(work.groups.map((g) => g.items.map((i) => i.label))).toEqual([['p1 › a'], ['p2 › a'], ['p4 › a']]);
    expect(work.groups.map((g) => g.items.map((i) => i.tier?.text ?? null))).toEqual([['Must'], ['Should'], [null]]);
  });

  it('keeps the You groups by who acts, and their rows carry the label', () => {
    const v = tierPlace(['tiered']);
    expect(youGroups(v)).toEqual(YOU_BEFORE);
    expect(youGroups(tierPlace([]))).toEqual(YOU_BEFORE);
    expect(section(v, 'you').groups[0]!.items[0]!.tier).toEqual({ text: 'Must', emphasis: 'secondary' });
  });

  it('keeps the stage groups with two sprints selected, and a label names the sprint', () => {
    const v = tierPlace(['tiered', 'other']);
    expect(section(v, 'work-items').groups.map((g) => g.key)).toEqual(['at-a-gate', 'being-built', 'queued']);
    expect(labels(v)).toContainEqual(['p1 › a', 'Title tiered · Must']);
    expect(labels(v)).toContainEqual(['p2 › a', 'Title tiered · Should']);
  });

  it('gives no row a label and keeps the stage groups with no sprint selected', () => {
    const v = tierPlace([]);
    expect(section(v, 'work-items').groups.map((g) => g.key)).toEqual(['at-a-gate', 'being-built', 'queued']);
    expect(labels(v).every(([, tier]) => tier === null)).toBe(true);
  });
});
