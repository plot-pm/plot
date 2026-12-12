// «Mine» filters the Release delivery plan rows, in the release scope and in the My sprint scope (#3908).
import { describe, it, expect } from 'vitest';
import { chipRow, deliveryScope, parsePersonDirectory, type MineMode } from '@plot-pm/domain';
import type { AgentRow, Slice } from '../../src/contract/schema.ts';
import { deliveryMapping } from '../../src/app/lib/agent-rows/delivery-readings.ts';
import { placeMapping, sectionHiddenCounts, type DeliveryView } from '../../src/app/lib/agent-rows/delivery-view.ts';
import { deliveryEmpties } from '../../src/app/lib/agent-rows/section-empty.ts';

const reader = { hostUser: 'me', directory: parsePersonDirectory('me = Me; them = Them') };
const sprint = (slug: string, owner: string, members: string[]) => ({
  slug, title: `Title ${slug}`, release: '', ownerHandle: owner, members: members.map((m) => ({ slug: m, tier: 'must' })),
});
// p1 and p2 are the reader's through the sprint Owner, p3 is somebody else's, p4 names no owner.
const mine = sprint('mine', 'me', ['p1', 'p2']);
const theirs = sprint('theirs', 'them', ['p3']);

const mergedSlice = (plan: string): Slice =>
  ({ plan, name: 'a', branches: [], verdict: 'complete', section: 'done', complete: true, planSliceCount: 1, merge: 'merged' }) as unknown as Slice;
const mergedRow = (plan: string, assignee = ''): AgentRow => ({
  branch: `feature/${plan}-a`, plan, wave: 'a', kind: 'branch', phase: 'Testing', planState: 'delivered', state: 'merged', group: 'done',
  pr: null, question: null, blockedBy: null, assignee, author: '', approver: '',
}) as unknown as AgentRow;

const PLANS = ['p1', 'p2', 'p3', 'p4'];
const place = (mode: MineMode, selected: string[] = [], assignees: Record<string, string> = {}, plans = PLANS, active = [mine, theirs]): DeliveryView => {
  const slices = plans.map(mergedSlice);
  const mapping = deliveryMapping({
    rows: slices.map((s) => mergedRow(s.plan, assignees[s.plan])), slices, agents: [], drafts: [], reader, mode,
    config: { autoReview: true, correctionBudget: 2 },
  });
  return placeMapping(mapping, slices, active as never[], deliveryScope(selected, reader, active) as never);
};
const shown = (v: DeliveryView): string[] => v.releaseBlocks.flatMap((b) => b.plans.map((p) => p.plan));
const hiddenOf = (v: DeliveryView) => sectionHiddenCounts({
  shown: [], whole: [], agents: { total: 0, kept: 0 }, tickets: { before: 0, after: 0 },
  releasePlans: { before: v.releasePlanTotal, after: v.releasePlanCount },
});

describe('Mine on the Release delivery plan rows, release scope', () => {
  it('hides another owner\'s plan and keeps an unowned one in mine-and-unknown', () => {
    expect(shown(place('mine-and-unknown'))).toEqual(['p1', 'p2', 'p4']);
  });

  it('hides another owner\'s plan and an unowned one in mine', () => {
    expect(shown(place('mine'))).toEqual(['p1', 'p2']);
  });

  it('keeps every plan in all', () => {
    expect(shown(place('all'))).toEqual(PLANS);
  });

  it('gives release-delivery the hidden plans in sectionHiddenCounts', () => {
    expect(hiddenOf(place('all'))['release-delivery']).toBe(0);
    expect(hiddenOf(place('mine-and-unknown'))['release-delivery']).toBe(1);
    expect(hiddenOf(place('mine'))['release-delivery']).toBe(2);
  });

  it('reads the shown plans in the header counts', () => {
    const v = place('mine-and-unknown');
    expect(v.releasePlanCount).toBe(3);
    expect(v.releaseBlocks[0]!.header).toMatch(/^3 plans · 3 of 3 slices delivered/);
    expect(v.releaseHeader.counts.find((c) => c.key === 'plans')?.count).toBe(3);
    expect(v.releaseHeader.counts.find((c) => c.key === 'delivered')?.count).toBe(3);
  });

  it('counts an unowned release plan in the strict control and another owner\'s in the Mine chip', () => {
    const v = place('mine-and-unknown');
    expect(v.releaseMine).toEqual({ theirs: 1, unknown: 1 });
    const row = chipRow({
      sprint: { sprints: [], selected: [], membership: new Map(), rows: [] },
      mine: { reader, mode: 'mine-and-unknown', visibleRows: [], visibleAgents: [], releasePlans: v.releaseMine },
      waitingOnMe: { on: false },
    });
    expect(row.mineStrict.unknownCount).toBe(1);
    expect(row.mine.hiddenCount).toBe(1);
  });

  it('shows the Mine-hidden frame where every plan is hidden', () => {
    const v = place('mine', [], {}, ['p3', 'p4']);
    expect(v.releaseBlocks).toEqual([]);
    expect(v.releasePlanCount).toBe(0);
    const empties = deliveryEmpties(v, {
      hidden: hiddenOf(v), scope: { kind: 'release', sprints: [] }, mine: 'strict', issueAnswer: 'answered', issueNote: null,
      supervisor: null, headroom: 'clear', health: { word: 'healthy', line: '', dot: 'green', rows: [] } as never,
    });
    expect(empties['release-delivery']?.hidden).toBe(2);
  });
});

describe('Mine on the Release delivery plan rows, My sprint scope', () => {
  it('hides another owner\'s plan in a sprint the reader owns, and reads the shown plans in the header', () => {
    const v = place('mine-and-unknown', ['mine'], { p2: 'them' });
    expect(shown(v)).toEqual(['p1']);
    expect(v.releaseBlocks[0]!.header).toMatch(/^1 plan · 1 of 1 slices? delivered/);
    expect(hiddenOf(v)['release-delivery']).toBe(1);
  });

  it('keeps a plan whose Assignee spelling the People directory does not declare, and counts it as unknown', () => {
    const v = place('mine-and-unknown', ['mine'], { p2: 'Jan' });
    expect(shown(v)).toEqual(['p1', 'p2']);
    expect(v.releaseMine).toEqual({ theirs: 0, unknown: 1 });
    expect(shown(place('mine', ['mine'], { p2: 'Jan' }))).toEqual(['p1']);
  });

  it('keeps both plans in all', () => {
    expect(shown(place('all', ['mine'], { p2: 'them' }))).toEqual(['p1', 'p2']);
  });

  it('drops a sprint group whose every plan is hidden and shows the Mine-hidden frame', () => {
    const v = place('mine', ['mine'], { p1: 'them', p2: 'them' });
    expect(v.releaseBlocks).toEqual([]);
    expect(hiddenOf(v)['release-delivery']).toBe(2);
  });
});
