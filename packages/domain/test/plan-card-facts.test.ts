import { describe, expect, it } from 'vitest';
import { CardFactsSchema } from '../src/entities/card-facts.ts';
import { cardControls, type CardControlsReadings } from '../src/rules/card-controls.ts';
import {
  planCardFacts,
  supersedeAction,
  withActionAvailability,
  type PlanCardFactsReadings,
  type PlanShapeGateReading,
} from '../src/rules/plan-card-facts.ts';
import { shapeRefusal, type ApproveShape } from '../src/rules/shape-refusal.ts';
import type { ShapeReading } from '../src/rules/shape-reading.ts';
import { approve, refused, type ApproveReadings } from '../src/workflows/index.ts';

const controls = (over: Partial<CardControlsReadings> = {}) =>
  cardControls({ state: 'approved', status: 'approved', started: false, ...over });

const reading = (over: Partial<PlanCardFactsReadings> = {}): PlanCardFactsReadings => ({
  slug: 'x',
  title: 'X',
  path: 'docs/plans/2026-11-01-x.md',
  type: 'feature',
  assignee: '',
  state: 'approved',
  issues: [],
  records: { designRaw: '', approvedRaw: '', startedRaw: '', deliveredRaw: '', releasedRaw: '', supersededRaw: '' },
  status: 'approved',
  controls: controls(),
  deliverable: false,
  rounds: null,
  slices: { total: 2, complete: 0, eligible: 1, waitsOn: [] },
  spike: null,
  prs: { value: [] },
  verification: null,
  cost: null,
  story: null,
  sprint: null,
  notPushed: false,
  ...over,
});

const facts = (over: Partial<PlanCardFactsReadings> = {}, directory = {}) => {
  const out = planCardFacts(reading(over), directory);
  // Every projection parses against the schema, so the invariants the schema holds hold here.
  expect(CardFactsSchema.safeParse(out).success).toBe(true);
  return out;
};

describe('planCardFacts: identity', () => {
  it('reads the type lowercased', () => {
    expect(facts({ type: 'Bug' }).identity.type).toBe('bug');
  });

  it('gives no type where the plan stated none', () => {
    expect(facts({ type: '' }).identity.type).toBeNull();
  });

  it('carries the first issue as the key and the plan as what the title opens', () => {
    const f = facts({ issues: ['1089'] });
    expect(f.identity.key).toBe('1089');
    expect(f.identity.opens).toEqual({ kind: 'plan', slug: 'x', key: '1089', title: 'X', status: 'approved' });
  });

  it('alerts an unpushed plan, with its commits not counted', () => {
    expect(facts({ notPushed: true }).identity.alerts).toEqual([{ kind: 'not-pushed', commits: null }]);
    expect(facts().identity.alerts).toEqual([]);
  });
});

describe('planCardFacts: ownership', () => {
  it('the assignee is the plan\'s Assignee:, resolved through People', () => {
    expect(facts({ assignee: 'Max Albrecht' }, { 'max albrecht': 'eins78' }).ownership.assignees).toEqual({ value: ['eins78'] });
  });

  it('an approved plan keeps its assignee, never the approver', () => {
    const f = facts(
      { assignee: 'jwloka', records: { ...reading().records, approvedRaw: '2026-10-15, Max Albrecht, plan-PR #1753 merged' } },
      { 'max albrecht': 'eins78' },
    );
    expect(f.ownership.assignees).toEqual({ value: ['jwloka'] });
  });

  it('a plan naming nobody is read and unassigned', () => {
    expect(facts().ownership.assignees).toEqual({ value: [] });
    expect(facts().ownership.assignedFrom).toBeNull();
  });

  it('an Assignee: line wins over a Started: record', () => {
    const f = facts({ assignee: 'eins78', records: { ...reading().records, startedRaw: '2026-11-06, jwloka, `feature/x`' } });
    expect(f.ownership.assignees).toEqual({ value: ['eins78'] });
    expect(f.ownership.assignedFrom).toEqual({ source: 'assigned' });
  });

  it('with no Assignee: line, the newest Started: record names the assignee, resolved through People', () => {
    const startedRaw = [
      'not a record',
      '2026-11-06, Jan Wloka, feature/app-keys-resolve-from-one-folder',
      '2026-10-01, eins78, `feature/older`',
      '2026-11-06, jwloka, feature/same-day-later-line',
    ].join('\n');
    const f = facts({ records: { ...reading().records, startedRaw } }, { 'jan wloka': 'jwloka', 'max albrecht': 'eins78' });
    expect(f.ownership.assignees).toEqual({ value: ['jwloka'] });
    expect(f.ownership.assignedFrom).toEqual({ source: 'started', at: '2026-11-06' });
    const resolved = facts({ records: { ...reading().records, startedRaw: '2026-11-06, Jan Wloka, feature/x' } }, { 'jan wloka': 'jwloka' });
    expect(resolved.ownership.assignees).toEqual({ value: ['jwloka'] });
  });

  it('an approved plan with no Assignee: and no Started: is unassigned, never its approver', () => {
    const f = facts(
      { state: 'approved', records: { ...reading().records, approvedRaw: '2026-10-15, Max Albrecht, plan-PR #1753 merged' } },
      { 'max albrecht': 'eins78' },
    );
    expect(f.ownership.assignees).toEqual({ value: [] });
    expect(f.ownership.assignedFrom).toBeNull();
  });

  it('several assignees, comma-separated, are each resolved; an undeclared spelling stays as written', () => {
    expect(facts({ assignee: 'jwloka, nobody-declared' }).ownership.assignees).toEqual({ value: ['jwloka', 'nobody-declared'] });
  });

  it('since is the newest dated record, else the file date', () => {
    const f = facts({ records: { ...reading().records, designRaw: '2026-11-02, a, cli', approvedRaw: '2026-11-04, a, pr' } });
    expect(f.ownership.since).toEqual({ at: '2026-11-04', event: 'transitioned' });
    expect(facts().ownership.since).toEqual({ at: '2026-11-01', event: 'opened' });
    expect(facts({ path: 'undated.md' }).ownership.since).toBeNull();
  });

  it('names the plan file as its source', () => {
    expect(facts().ownership.source).toEqual({ path: 'docs/plans/2026-11-01-x.md' });
  });
});

describe('planCardFacts: the declared author', () => {
  const people = { 'jan wloka': 'jwloka', 'max albrecht': 'eins78' };
  const authored = (over: Partial<PlanCardFactsReadings> = {}) =>
    facts({ state: 'draft', gitAuthor: { value: 'Max Albrecht' }, ...over }, people).ownership;

  it('a Draft plan with no Assignee: and no Started: names its declared git author', () => {
    expect(authored()).toMatchObject({ assignees: { value: ['eins78'] }, assignedFrom: { source: 'authored' } });
  });

  it('a failed author read makes the assignees unknown', () => {
    expect(authored({ gitAuthor: { unknown: 'failed' } })).toMatchObject({ assignees: { unknown: 'failed' }, assignedFrom: null });
  });

  it('an undeclared, empty or absent author names nobody', () => {
    for (const gitAuthor of [{ value: 'Claude' }, { value: '' }, undefined]) {
      expect(authored({ gitAuthor })).toMatchObject({ assignees: { value: [] }, assignedFrom: null });
    }
  });

  it('an Assignee: line wins over the author', () => {
    expect(authored({ assignee: 'jwloka' })).toMatchObject({ assignees: { value: ['jwloka'] }, assignedFrom: { source: 'assigned' } });
  });

  it('a Started: record wins over the author', () => {
    const records = { ...reading().records, startedRaw: '2026-12-10, Jan Wloka, bug/x' };
    expect(authored({ records })).toMatchObject({ assignees: { value: ['jwloka'] }, assignedFrom: { source: 'started', at: '2026-12-10' } });
  });

  it('a Design, Approved or Delivered plan takes the author', () => {
    for (const state of ['design', 'approved', 'delivered']) {
      expect(authored({ state })).toMatchObject({ assignees: { value: ['eins78'] }, assignedFrom: { source: 'authored' } });
    }
  });

  it('a Released, Rejected or Superseded plan, and an unread state, take no author, even where the read failed', () => {
    for (const state of ['released', 'rejected', 'superseded', '', 'planned']) {
      expect(authored({ state })).toMatchObject({ assignees: { value: [] }, assignedFrom: null });
      expect(authored({ state, gitAuthor: { unknown: 'failed' } })).toMatchObject({ assignees: { value: [] }, assignedFrom: null });
    }
  });
});

describe('planCardFacts: lineage', () => {
  it('a relation the plan names nothing for is read and empty', () => {
    const f = facts();
    expect(f.lineage.stories).toEqual({ value: [] });
    expect(f.lineage.sprints).toEqual({ value: [] });
    expect(f.lineage.tickets).toEqual({ value: [] });
  });

  it('a story and sprint the board read are refs with their phase', () => {
    const f = facts({
      story: { value: { slug: 's', title: 'S', status: 'active', archived: false } },
      sprint: { value: { slug: 'sp', title: 'Sp', state: 'Active', release: '2.32.0' } },
    });
    expect(f.lineage.stories).toEqual({ value: [{ kind: 'story', slug: 's', title: 'S', status: 'active', archived: false }] });
    expect(f.lineage.sprints).toEqual({ value: [{ kind: 'sprint', slug: 'sp', title: 'Sp', state: 'Active', release: '2.32.0' }] });
  });

  it('a story that could not be read is unknown, never empty', () => {
    expect(facts({ story: { unknown: 'failed' } }).lineage.stories).toEqual({ unknown: 'failed' });
  });

  it('every issue key the plan names is a ticket ref, read from the plan; the first is the key', () => {
    const f = facts({ issues: ['3101', 'PROJ-12'] });
    expect(f.identity.key).toBe('3101');
    expect(f.lineage.tickets).toEqual({
      value: [
        { kind: 'ticket', key: '3101', title: '3101', lane: null },
        { kind: 'ticket', key: 'PROJ-12', title: 'PROJ-12', lane: null },
      ],
    });
  });
});

describe('planCardFacts: progress', () => {
  it('opens with the plan\'s State:, and reads an unreadable one as unknown', () => {
    expect(facts({ state: 'Design' }).progress.state).toEqual({ value: { kind: 'plan', state: 'design' } });
    expect(facts({ state: '' }).progress.state).toEqual({ unknown: 'failed' });
  });


  it('counts complete slices, or says the pulse was not read', () => {
    expect(facts().progress.work).toEqual({ unit: 'slices', done: { value: 0 }, total: 2 });
    const cold = facts({ slices: { total: 2, complete: null, eligible: null, waitsOn: [] } });
    expect(cold.progress.work?.done).toEqual({ unknown: 'unasked' });
  });

  it('keeps each PR\'s own check reading, unknown included', () => {
    const prs = [
      { number: 1, branch: 'feature/a', checks: 'green' as const, mergeable: 'mergeable' as const, checksLookup: null },
      { number: 2, branch: 'feature/b', checks: 'unknown' as const, mergeable: 'unknown' as const, checksLookup: null },
    ];
    expect(facts({ prs: { value: prs } }).progress.prs).toEqual({ value: prs });
  });

  it('carries each slice\'s PR where the board read PR rows, and leaves the field off where it read none', () => {
    const slicePrs = [{ branch: 'bug/a', number: 7, url: 'https://h/7', recorded: false }];
    expect(facts({ slicePrs }).progress.slicePrs).toEqual([{ branch: 'bug/a', number: 7, recorded: false }]);
    expect('slicePrs' in facts({ slicePrs: null }).progress).toBe(false);
    expect('slicePrs' in facts().progress).toBe(false);
  });

  it('carries rounds only while the plan is under review', () => {
    const draft = facts({ status: 'draft', controls: controls({ state: 'draft', status: 'draft' }), rounds: 2 });
    expect(draft.progress.design).toEqual({ rounds: 2, spike: null, spikeUnlicensed: null });
    expect(facts({ rounds: 2 }).progress.design).toBeNull();
  });

  it('carries verification and cost as read', () => {
    const cost = { tokens: null, measured: 0, absent: 3, unreadable: 0, fromRuns: 0, slices: 3 };
    const f = facts({ verification: { state: 'refuted', refuted: 2 }, cost: { value: cost } });
    expect(f.progress.verification).toEqual({ state: 'refuted', refuted: 2, badge: 'counted' });
    expect(f.progress.cost).toEqual({ value: cost });
  });
});

describe('planCardFacts: the successor', () => {
  const superseded = (supersededRaw: string) =>
    facts({
      state: 'superseded',
      status: 'withdrawn',
      records: { designRaw: '', approvedRaw: '', startedRaw: '', deliveredRaw: '', releasedRaw: '', supersededRaw },
    });

  it('names a successor in another repository, unverified', () => {
    expect(superseded('2026-11-27, by `owner/repo:new-plan` (unverified)').progress.successor)
      .toEqual({ id: 'owner/repo:new-plan', unverified: true });
  });

  it('names a successor in this repository with no unverified word', () => {
    expect(superseded('2026-11-27, by `new-plan`').progress.successor).toEqual({ id: 'new-plan', unverified: false });
  });

  it('is null for a plan with no Superseded: record', () => {
    expect(facts().progress.successor).toBeNull();
    expect(superseded('  ').progress.successor).toBeNull();
  });

  it('shows a record whose name does not parse verbatim', () => {
    expect(superseded('2026-11-27, see the new plan').progress.successor)
      .toEqual({ id: '2026-11-27, see the new plan', unverified: false });
  });

  it('dates the card from the Superseded: record', () => {
    expect(superseded('2026-11-27, by `new-plan`').ownership.since).toEqual({ at: '2026-11-27', event: 'transitioned' });
  });
});

/** The Supersede secondary an Approved plan shows. */
const SUPERSEDE = { action: 'supersede', enabled: true, reason: null } as const;

describe('planCardFacts: next', () => {
  it('a ready plan with an eligible slice offers Start work as its primary', () => {
    expect(facts().next).toEqual({ primary: { action: 'start-work', enabled: true, reason: null }, secondary: [SUPERSEDE] });
  });

  it('with no fleet scan yet, Start work is disabled with awaiting-fleet-scan', () => {
    const f = facts({ slices: { total: 2, complete: null, eligible: null, waitsOn: [] } });
    expect(f.next.primary).toEqual({ action: 'start-work', enabled: false, reason: { kind: 'awaiting-fleet-scan' } });
  });

  it('with nothing eligible, Start work is disabled naming the slices it waits on', () => {
    const f = facts({ slices: { total: 2, complete: 0, eligible: 0, waitsOn: [{ branch: 'feature/x', pr: 3105 }] } });
    expect(f.next.primary).toEqual({
      action: 'start-work',
      enabled: false,
      reason: { kind: 'nothing-eligible', waitsOn: [{ kind: 'slice', plan: 'x', branch: 'feature/x', pr: 3105 }] },
    });
  });

  it('an uncounted complete total leaves Start work to the eligible count', () => {
    const f = facts({ slices: { total: 2, complete: null, eligible: 1, waitsOn: [] } });
    expect(f.progress.work?.done).toEqual({ unknown: 'unasked' });
    expect(f.next.primary).toEqual({ action: 'start-work', enabled: true, reason: null });
  });

  it('a plan with no slices lets Start work through to the dispatcher', () => {
    expect(facts({ slices: null }).next.primary?.enabled).toBe(true);
  });

  it('an in-progress plan keeps Start work, as a secondary, while a slice is eligible', () => {
    const f = facts({ status: 'in-progress', controls: controls({ status: 'in-progress', started: true }) });
    expect(f.next).toEqual({ primary: null, secondary: [{ action: 'start-work', enabled: true, reason: null }, SUPERSEDE] });
  });

  it('an in-progress plan with nothing eligible omits the disabled secondary', () => {
    const f = facts({
      status: 'in-progress', controls: controls({ status: 'in-progress', started: true }),
      slices: { total: 2, complete: 0, eligible: 0, waitsOn: [] },
    });
    expect(f.next).toEqual({ primary: null, secondary: [SUPERSEDE] });
  });

  it('an in-progress plan with no fleet scan yet keeps Start work as a disabled secondary', () => {
    const f = facts({
      status: 'in-progress', controls: controls({ status: 'in-progress', started: true }),
      slices: { total: 2, complete: null, eligible: null, waitsOn: [] },
    });
    expect(f.next).toEqual({
      primary: null,
      secondary: [{ action: 'start-work', enabled: false, reason: { kind: 'awaiting-fleet-scan' } }, SUPERSEDE],
    });
  });

  it('a draft offers Approve with Interrogate as a secondary', () => {
    const f = facts({ status: 'draft', controls: controls({ state: 'draft', status: 'draft' }) });
    expect(f.next).toEqual({
      primary: { action: 'approve', enabled: true, reason: null },
      secondary: [{ action: 'interrogate', enabled: true, reason: null }, SUPERSEDE],
    });
  });

  const spikeSlices = [{ branches: [{ branch: 'feature/spike', spike: true }] }, { branches: [{ branch: 'feature/b', spike: false }] }];

  it('a Design plan with an unapproved spike offers Approve spike', () => {
    const c = controls({ state: 'design', status: 'draft', slices: spikeSlices });
    expect(facts({ controls: c, spike: { branch: 'feature/spike', pr: null } }).next.primary)
      .toEqual({ action: 'approve-spike', enabled: true, reason: null });
  });

  it('a Design plan waiting on its approved spike shows Approve disabled with awaits-spike', () => {
    const c = controls({ state: 'design', status: 'draft', slices: spikeSlices, spikeApproved: '2026-11-06, a, b, feature/spike' });
    const f = facts({ controls: c, spike: { branch: 'feature/spike', pr: 7 } });
    expect(f.next.primary).toEqual({
      action: 'approve',
      enabled: false,
      reason: { kind: 'awaits-spike', spike: { kind: 'slice', plan: 'x', branch: 'feature/spike', pr: 7 } },
    });
    expect(f.next.secondary).toEqual([{ action: 'interrogate', enabled: true, reason: null }, SUPERSEDE]);
  });

  it('a merged spike with no Spike approved: record offers Approve spike, and Confirm slices as a secondary', () => {
    const c = controls({ state: 'design', status: 'draft', slices: spikeSlices, spikeMerged: true });
    const f = facts({ controls: c, spike: { branch: 'feature/spike', pr: 7 } });
    expect(f.next.primary).toEqual({ action: 'approve-spike', enabled: true, reason: null });
    expect(f.next.secondary[0]).toEqual({ action: 'confirm-slices', enabled: true, reason: null });
  });

  it('a merged spike offers Confirm slices', () => {
    const c = controls({
      state: 'design', status: 'draft', slices: spikeSlices, spikeApproved: '2026-11-06, a, b, feature/spike', spikeMerged: true,
    });
    expect(facts({ controls: c }).next.primary).toEqual({ action: 'confirm-slices', enabled: true, reason: null });
  });

  it('a deliverable plan offers Deliver as its primary', () => {
    const f = facts({ status: 'deliverable', controls: controls({ status: 'deliverable' }), deliverable: true });
    expect(f.next).toEqual({ primary: { action: 'deliver', enabled: true, reason: null }, secondary: [SUPERSEDE] });
  });

  it('reason is non-null exactly when enabled is false, across every projection here', () => {
    for (const f of [
      facts(), facts({ slices: { total: 1, complete: null, eligible: null, waitsOn: [] } }),
      facts({ status: 'draft', controls: controls({ state: 'draft', status: 'draft' }) }),
    ]) {
      for (const a of [f.next.primary, ...f.next.secondary]) {
        if (a) expect(a.enabled).toBe(a.reason === null);
      }
    }
  });
});

describe('withActionAvailability', () => {
  it('disables a primary the board will not run, naming the action', () => {
    const f = withActionAvailability(facts(), { 'start-work': false });
    expect(f.next.primary).toEqual({
      action: 'start-work', enabled: false, reason: { kind: 'action-unavailable', action: 'start-work' },
    });
  });

  it('keeps a secondary the board\'s configuration refuses, disabled with action-unavailable', () => {
    const draft = facts({ status: 'draft', controls: controls({ state: 'draft', status: 'draft' }) });
    expect(withActionAvailability(draft, { interrogate: false }).next.secondary).toEqual([
      { action: 'interrogate', enabled: false, reason: { kind: 'action-unavailable', action: 'interrogate' } },
      SUPERSEDE,
    ]);
  });

  it('still omits a secondary the plan\'s own state disables, whatever the board runs', () => {
    const blocked = facts({
      status: 'in-progress', controls: controls({ status: 'in-progress', started: true }),
      slices: { total: 2, complete: 0, eligible: 0, waitsOn: [] },
    });
    expect(blocked.next.secondary).toEqual([SUPERSEDE]);
    expect(withActionAvailability(blocked, { 'start-work': false }).next.secondary).toEqual([SUPERSEDE]);
    expect(withActionAvailability(blocked, { 'start-work': true }).next.secondary).toEqual([SUPERSEDE]);
  });

  it('keeps an already-disabled primary\'s own reason', () => {
    const cold = facts({ slices: { total: 2, complete: null, eligible: null, waitsOn: [] } });
    expect(withActionAvailability(cold, { 'start-work': false }).next.primary?.reason).toEqual({ kind: 'awaiting-fleet-scan' });
  });
});

describe('planCardFacts: the remaining arms', () => {
  it('a merged spike on a plan that confirms no slices offers Approve as the secondary', () => {
    const f = facts({ controls: { ...controls(), approveSpike: true, approve: true, confirmSlices: false } });
    expect(f.next.primary?.action).toBe('approve-spike');
    expect(f.next.secondary.map((a) => a.action)).toContain('approve');
  });

  it('a deliverable plan with another primary offers Deliver as a secondary', () => {
    const f = facts({ controls: { ...controls(), approve: true }, deliverable: true });
    expect(f.next.primary?.action).toBe('approve');
    expect(f.next.secondary.map((a) => a.action)).toContain('deliver');
  });

  it('PRs that could not be read stay unknown', () => {
    expect(facts({ prs: { unknown: 'failed' } }).progress.prs).toEqual({ unknown: 'failed' });
  });

  it('a spike line on a plan not under review carries no rounds', () => {
    const f = facts({ rounds: 3, controls: { ...controls(), roundsBadge: false, spikeState: 'spike-merged' } });
    expect(f.progress.design).toEqual({ rounds: null, spike: 'spike-merged', spikeUnlicensed: null });
  });

  it('a spike record that names a branch no slice names reaches design.spikeUnlicensed', () => {
    const spikeSlices = [{ branches: [{ branch: 'feature/spike', spike: true }] }, { branches: [{ branch: 'feature/b', spike: false }] }];
    const c = controls({ state: 'design', status: 'draft', slices: spikeSlices, spikeApproved: '2026-11-06, a, b, feature/gone' });
    expect(facts({ controls: c, spike: { branch: 'feature/spike', pr: null } }).progress.design)
      .toMatchObject({ spike: 'spike-not-approved', spikeUnlicensed: 'spike-branch-renamed' });
  });
});

describe('supersedeAction', () => {
  it('is enabled for a Draft, Design or Approved plan', () => {
    for (const state of ['draft', 'Design', 'approved']) expect(supersedeAction(state)).toEqual(SUPERSEDE);
  });

  it('is disabled with the plan-state reason for every other state, naming it', () => {
    for (const state of ['delivered', 'released', 'rejected', 'superseded'] as const) {
      expect(supersedeAction(state)).toEqual({ action: 'supersede', enabled: false, reason: { kind: 'plan-state', state } });
    }
  });

  it('is disabled with a null state where the state is unreadable', () => {
    expect(supersedeAction('')).toEqual({ action: 'supersede', enabled: false, reason: { kind: 'plan-state', state: null } });
  });

  it('stays on a Delivered plan card, disabled', () => {
    const f = facts({ state: 'delivered', status: 'delivered', controls: controls({ state: 'delivered', status: 'delivered' }) });
    expect(f.next.secondary).toContainEqual({ action: 'supersede', enabled: false, reason: { kind: 'plan-state', state: 'delivered' } });
  });

  it('is marked action-unavailable where the board will not run it', () => {
    expect(withActionAvailability(facts(), { supersede: false }).next.secondary).toContainEqual({
      action: 'supersede', enabled: false, reason: { kind: 'action-unavailable', action: 'supersede' },
    });
  });
});

describe('planCardFacts: planning repository', () => {
  it('names the planning repository on a plan read from the Plan source clone', () => {
    expect(facts({ planningRepo: 'acme/plans' }).ownership.planningRepo).toBe('acme/plans');
  });

  it('carries no field for a plan of this repository', () => {
    const out = facts();
    expect('planningRepo' in out.ownership).toBe(false);
  });

  it('carries no field for an empty repository name', () => {
    expect('planningRepo' in facts({ planningRepo: '' }).ownership).toBe(false);
  });
});

describe('planCardFacts: the shape stops Approve', () => {
  const JUROR = 'shape-r1-shape-and-slices.md';
  const letters = (author: string, juror: string | null, slices: ShapeReading['slices'] = []): ShapeReading => ({
    author: author as 'V',
    juror: juror === null ? { juror: 'absent' } : { juror: 'letter', letter: juror as 'V', round: 1, file: JUROR },
    slices,
  });
  const at = (gates: 'on' | 'disagree' | 'all', reading: ShapeReading): ApproveShape => ({ gates, reading });
  const TWO = ['feature/one', 'feature/two'];
  const THREE = ['feature/s1', 'feature/s2', 'feature/s3'];
  const draft = (shape: ApproveShape, over: Partial<PlanShapeGateReading> = {}, state = 'draft') => facts({
    state,
    status: state === 'approved' ? 'approved' : 'draft',
    controls: controls({ state, status: state === 'approved' ? 'approved' : 'draft' }),
    slices: null,
    shapeGate: { shape, review: 'pr', branches: TWO, ...over },
  });
  const approveAction = (f: ReturnType<typeof facts>) => f.next.primary;

  it('a Draft plan with Shape H under on disables Approve with shape-refused shape-h', () => {
    const primary = approveAction(draft(at('on', letters('H', null))));
    expect(primary?.action).toBe('approve');
    expect(primary?.enabled).toBe(false);
    expect(primary?.reason).toMatchObject({ kind: 'shape-refused', refusal: 'shape-h' });
  });

  it('a disputed plan under disagree gives shape-person naming both letters and the slug', () => {
    expect(approveAction(draft(at('disagree', letters('V', 'O'))))).toEqual({
      action: 'approve',
      enabled: false,
      reason: { kind: 'shape-person', cause: 'shape-disagree', author: 'V', juror: 'O', slug: 'x' },
    });
  });

  it('the same disputed plan under on keeps Approve enabled', () => {
    expect(approveAction(draft(at('on', letters('V', 'O'))))).toEqual({ action: 'approve', enabled: true, reason: null });
  });

  it('a plan with the gates off keeps Approve enabled', () => {
    expect(approveAction(draft({ gates: 'off' }))).toEqual({ action: 'approve', enabled: true, reason: null });
  });

  it('a plan with no shape reading keeps Approve enabled', () => {
    expect(approveAction(facts({
      state: 'draft', status: 'draft', controls: controls({ state: 'draft', status: 'draft' }), slices: null, shapeGate: null,
    }))).toEqual({ action: 'approve', enabled: true, reason: null });
  });

  it('a plan that reads H and is disputed gives shape-refused, not shape-person', () => {
    expect(approveAction(draft(at('disagree', letters('V', 'H'))))?.reason).toMatchObject({ kind: 'shape-refused', refusal: 'shape-h' });
  });

  it('a disputed in-session plan gives shape-person; an agreeing one stays enabled', () => {
    expect(approveAction(draft(at('disagree', letters('V', 'O')), { review: 'in-session' }))?.reason)
      .toMatchObject({ kind: 'shape-person', cause: 'shape-disagree' });
    expect(approveAction(draft(at('disagree', letters('V', 'V')), { review: 'in-session' })))
      .toEqual({ action: 'approve', enabled: true, reason: null });
  });

  it('an agreeing Design plan stays enabled', () => {
    expect(approveAction(draft(at('all', letters('V', 'V')), {}, 'design'))).toEqual({ action: 'approve', enabled: true, reason: null });
  });

  it('an O plan under all gives shape-person with cause shape-o', () => {
    expect(approveAction(draft(at('all', letters('O', 'O'))))?.reason)
      .toEqual({ kind: 'shape-person', cause: 'shape-o', author: 'O', juror: 'O', slug: 'x' });
  });

  it('an O plan with no juror file gives shape-person with no juror letter', () => {
    expect(approveAction(draft(at('all', letters('O', null))))?.reason)
      .toEqual({ kind: 'shape-person', cause: 'shape-o', author: 'O', juror: null, slug: 'x' });
  });

  it('an O juror on a plan with no Shape line gives shape-person with no author letter', () => {
    expect(approveAction(draft(at('all', letters('NONE', 'O'))))?.reason)
      .toEqual({ kind: 'shape-person', cause: 'shape-o', author: null, juror: 'O', slug: 'x' });
  });

  it('an I plan with three branches gives shape-refused shape-i-slices with the slug', () => {
    const slices = THREE.map((branch) => ({ branch }));
    const reason = approveAction(draft(at('on', letters('I', 'I', slices)), { branches: THREE }))?.reason;
    expect(reason).toEqual({ kind: 'shape-refused', refusal: 'shape-i-slices', slug: 'x', value: null });
  });

  it('an unrecognised Shape gates word gives shape-refused naming the word', () => {
    const reason = approveAction(draft({ gates: 'unrecognised', word: 'yes' }))?.reason;
    expect(reason).toEqual({ kind: 'shape-refused', refusal: 'shape-gates-unrecognised', slug: 'x', value: 'yes' });
  });

  it('an approved plan with Shape H gives no shape reason', () => {
    const f = draft(at('on', letters('H', 'H')), {}, 'approved');
    expect([f.next.primary, ...f.next.secondary].some((a) => a?.reason?.kind === 'shape-refused')).toBe(false);
  });

  describe('the card answers what approve answers', () => {
    const table: readonly [string, ApproveShape, readonly string[]][] = [
      ['unrecognised', { gates: 'unrecognised', word: 'maybe' }, TWO],
      ['ambiguous', { gates: 'on', reading: { author: 'V', juror: { juror: 'ambiguous', round: 2, files: ['shape-r2-a.md', 'shape-r2-b.md'] }, slices: [] } }, TWO],
      ['unreadable', { gates: 'on', reading: { author: 'V', juror: { juror: 'unreadable', round: 2, file: 'shape-r2-a.md', why: 'no Shape line' }, slices: [] } }, TWO],
      ['author H', at('on', letters('H', null)), TWO],
      ['juror H', at('disagree', letters('V', 'H')), TWO],
      ['I with three', at('on', letters('I', 'I', THREE.map((branch) => ({ branch })))), THREE],
      ['slice letter on I', at('on', letters('I', 'I', [{ branch: 'feature/one', shape: 'A' }, { branch: 'feature/two' }])), TWO],
      ['slice letter invalid', at('on', letters('V', 'V', [{ branch: 'feature/one', shape: 'V' }, { branch: 'feature/two' }])), TWO],
      ['exception not first', at('on', letters('V', 'V', [{ branch: 'feature/one' }, { branch: 'feature/two', shape: 'A' }])), TWO],
      ['agreeing V', at('on', letters('V', 'V')), TWO],
    ];
    const readings = (shape: ApproveShape, branches: readonly string[]): ApproveReadings => ({
      slug: 'x', file: 'docs/plans/2026-11-01-x.md', parsed: true, phase: 'draft', review: 'pr', impl: 'own-branches',
      branches, sprint: '', sprintFile: '', approvedRecord: '',
      pr: { number: 42, state: 'OPEN', draft: false, hold: { kind: 'absent' as const }, branch: 'idea/x' }, shape,
    });
    for (const [name, shape, branches] of table) {
      it(name, () => {
        const out = approve(readings(shape, branches), { on: '2026-12-09', who: 'jwloka', channel: 'in-session', people: ['jwloka'] });
        const reason = approveAction(draft(shape, { branches }))?.reason ?? null;
        const shared = shapeRefusal('x', shape, branches);
        if (shared === undefined) {
          expect(reason?.kind).not.toBe('shape-refused');
          expect(refused(out) && out.reason.startsWith('shape-')).toBe(false);
        } else {
          expect(reason).toMatchObject({ kind: 'shape-refused', refusal: shared.reason, slug: 'x' });
          expect(refused(out) && [out.reason, out.detail]).toEqual([shared.reason, shared.detail]);
        }
      });
    }
  });
});
