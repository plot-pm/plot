// Where every work item and every agent shows on the Delivery tab.
//
// EVERY CASE IS A PLAIN CALL over readings as values. The one test that earns
// its keep is the mixed estate: a per-case test passes while two cases
// double-place.
import { describe, it, expect } from 'vitest';
import {
  DELIVERY_LAYOUT,
  agentItemOf,
  itemAgentsRead,
  YOU_GROUP_MARKERS,
  isStuckReason,
  looseActions,
  placeDelivery,
  refusedDispatchAction,
  refusedSliceLine,
  youCaseOf,
  type ItemPlacement,
  type YouReason,
  type AgentPlacementReading,
  type DeliveryInput,
  type WorkItemReading,
} from '../src/rules/delivery-placement.js';
import { mineOwnership, type Ownership } from '../src/rules/ownership.js';

const input = (over: Partial<DeliveryInput> = {}): DeliveryInput => ({
  mine: 'off',
  autoReview: true,
  correctionBudget: 2,
  ...over,
});

const item = (over: Partial<WorkItemReading> & { id: string }): WorkItemReading => ({
  kind: 'slice',
  ownership: 'mine',
  ...over,
});

const agent = (over: Partial<AgentPlacementReading> & { id: string }): AgentPlacementReading => ({
  role: 'loop',
  process: 'running',
  actsOn: null,
  blockedOn: null,
  ...over,
});

const ticket = (over: Partial<WorkItemReading> & { id: string }): WorkItemReading =>
  item({ kind: 'ticket', ...over });

const failedCi = { ci: 'failed', review: 'unread' } as const;

/** A slice at the CI gate with a live fixer, the design's worked example. */
const ciSlice = (corrections: number) => item({ id: 'slice-a', stage: 'pr', pr: failedCi, corrections });
const fixer = agent({ id: 'fixer-f3a1', role: 'fixer', actsOn: 'slice-a' });

describe('the fixer case', () => {
  it('holds the slice at the CI gate under Work items while the fixer works under Fleet', () => {
    const p = placeDelivery({ items: [ciSlice(1)], agents: [fixer] }, input());

    expect(p.items).toEqual([
      { id: 'slice-a', kind: 'slice', section: 'work-items', group: 'at-a-gate', reason: null, agents: ['fixer-f3a1'] },
    ]);
    expect(p.agents[0]).toMatchObject({ section: 'fleet', group: 'working', actsOn: 'slice-a', linked: true });
    expect(p.items.filter((i) => i.section === 'you')).toEqual([]);
  });

  it('flips the same slice to You › Blocks delivery once the correction budget is spent', () => {
    const p = placeDelivery({ items: [ciSlice(2)], agents: [] }, input());

    expect(p.items[0]).toMatchObject({ section: 'you', group: 'blocks-delivery', marker: 'blocks-delivery', reason: 'fleet-stuck' });
  });

  it('moves a HIGH finding to Blocks delivery only when the budget is spent', () => {
    const high = (corrections: number) =>
      item({ id: 's', stage: 'pr', pr: { ci: 'passed', review: 'high' }, corrections });

    expect(placeDelivery({ items: [high(1)], agents: [] }, input()).items[0]).toMatchObject({ group: 'at-a-gate' });
    expect(placeDelivery({ items: [high(2)], agents: [] }, input()).items[0]).toMatchObject({ group: 'blocks-delivery' });
  });

  it('sends a gate the fleet cannot pass alone to Unblock', () => {
    const stuck = item({ id: 's', stage: 'pr', pr: failedCi, corrections: 0, gateUnpassable: true });

    expect(placeDelivery({ items: [stuck], agents: [] }, input()).items[0]).toMatchObject({ reason: 'fleet-stuck' });
  });
});

describe('auto-review', () => {
  const pr = item({ id: 'pr-1', kind: 'pr', stage: 'pr', pr: { ci: 'passed', review: 'pending' } });

  it('makes the PR a gate when on', () => {
    expect(placeDelivery({ items: [pr], agents: [] }, input({ autoReview: true })).items[0]).toMatchObject({
      section: 'work-items',
      group: 'at-a-gate',
    });
  });

  it('asks a person to review the same PR when off', () => {
    expect(placeDelivery({ items: [pr], agents: [] }, input({ autoReview: false })).items[0]).toMatchObject({
      section: 'you',
      group: 'blocks-delivery',
      reason: 'review-pr',
    });
  });

  it('asks a person to review a PR nobody has reviewed when off', () => {
    const unreviewed = item({ id: 'p', stage: 'pr', pr: { ci: 'passed', review: 'none' } });

    expect(placeDelivery({ items: [unreviewed], agents: [] }, input({ autoReview: false })).items[0]).toMatchObject({
      group: 'blocks-delivery',
    });
  });

  it('keeps a PR whose CI still runs at the gate even when off', () => {
    const running = item({ id: 'p', stage: 'pr', pr: { ci: 'running', review: 'none' } });

    expect(placeDelivery({ items: [running], agents: [] }, input({ autoReview: false })).items[0]).toMatchObject({
      group: 'at-a-gate',
    });
  });
});

describe('the six You cases', () => {
  const only = (i: WorkItemReading, agents: AgentPlacementReading[] = []) =>
    placeDelivery({ items: [i], agents }, input()).items[0];

  it('a draft or design plan is input to the fleet', () => {
    expect(only(item({ id: 'p', kind: 'plan', phase: 'draft' }))).toMatchObject({ group: 'input-to-the-fleet', reason: 'draft-plan' });
    expect(only(item({ id: 'p', kind: 'plan', phase: 'design' }))).toMatchObject({ group: 'input-to-the-fleet' });
  });

  it('plan, spike and release approvals', () => {
    expect(only(item({ id: 'p', kind: 'plan', phase: 'draft', approvalOwed: 'plan' }))).toMatchObject({ reason: 'draft-plan' });
    expect(only(item({ id: 'p', kind: 'plan', phase: 'approved', approvalOwed: 'plan' }))).toMatchObject({ group: 'blocks-delivery', reason: 'plan-approval' });
    expect(only(item({ id: 'p', kind: 'plan', phase: 'design', approvalOwed: 'spike' }))).toMatchObject({ reason: 'draft-plan' });
    expect(only(item({ id: 'b', kind: 'branch', stage: 'building', approvalOwed: 'spike' }))).toMatchObject({ reason: 'spike-approval' });
  });

  it('a release item places under neither You nor Work items: the release cards hold it', () => {
    const items = [
      item({ id: 'r', kind: 'release', stage: 'pr', pr: { ci: 'passed', review: 'passed' } }),
      item({ id: 'r2', kind: 'release', stage: 'pr', approvalOwed: 'release' }),
      item({ id: 'x', kind: 'pr', stage: 'pr', approvalOwed: 'release' }),
    ];
    for (const mine of ['off', 'mine', 'strict'] as const) {
      const placed = placeDelivery({ items, agents: [] }, input({ mine }));
      expect(placed.items).toEqual([]);
      expect(placed.unplaced).toEqual([]);
      expect(placed.releases).toEqual(['r', 'r2', 'x']);
    }
  });

  it('a delivered plan to test is a result to review and stays out of Work items otherwise', () => {
    const plan = item({ id: 'p', kind: 'plan', phase: 'delivered', delivered: true, testOwed: true });

    expect(only(plan)).toMatchObject({ group: 'blocks-delivery', reason: 'test-delivered-plan' });
  });

  it('a PLOT-BLOCKED marker', () => {
    expect(only(item({ id: 's', stage: 'building', blockedMarker: true }))).toMatchObject({ group: 'blocks-delivery', reason: 'blocked-marker' });
  });

  it('a merge conflict that no agent is assigned to', () => {
    const conflicted = item({ id: 's', stage: 'pr', pr: { ci: 'passed', review: 'passed' }, mergeConflict: true });

    expect(only(conflicted)).toMatchObject({ group: 'blocks-delivery', reason: 'merge-conflict' });
    expect(only(conflicted, [agent({ id: 'a', actsOn: 's' })])).toMatchObject({ section: 'work-items', group: 'at-a-gate' });
  });

  it('a fired person comment places under Blocks delivery, and an unfired one stays under At a gate', () => {
    const pr = { ci: 'passed', review: 'passed' } as const;

    expect(only(item({ id: 's', stage: 'pr', pr, personComment: true }))).toMatchObject({ group: 'blocks-delivery', reason: 'person-comment' });
    expect(only(item({ id: 's', stage: 'pr', pr }))).toMatchObject({ section: 'work-items', group: 'at-a-gate' });
  });

  it('a held PR places under Blocks delivery as pr-held, ahead of every other PR case; a draft alone holds nothing', () => {
    const pr = { ci: 'passed', review: 'passed' } as const;

    expect(only(item({ id: 's', stage: 'pr', pr, held: true }))).toMatchObject({ section: 'you', group: 'blocks-delivery', reason: 'pr-held' });
    expect(only(item({ id: 's', stage: 'pr', pr: failedCi, corrections: 2, mergeConflict: true, personComment: true, held: true }))).toMatchObject({ reason: 'pr-held' });
    expect(only(item({ id: 's', stage: 'pr', pr }))).toMatchObject({ section: 'work-items', group: 'at-a-gate' });
  });

  it('a held plan PR places under Blocks delivery as pr-held in every phase and ahead of an owed approval', () => {
    const pr = { ci: 'passed', review: 'passed' } as const;
    const plan = (over: Partial<WorkItemReading>) => item({ id: 'p', kind: 'pr', stage: 'pr', pr, ...over });

    expect(only(plan({ phase: 'draft', held: true }))).toMatchObject({ section: 'you', group: 'blocks-delivery', reason: 'pr-held' });
    expect(only(plan({ phase: 'design', held: true }))).toMatchObject({ section: 'you', group: 'blocks-delivery', reason: 'pr-held' });
    expect(only(plan({ approvalOwed: 'plan', held: true }))).toMatchObject({ section: 'you', group: 'blocks-delivery', reason: 'pr-held' });
    expect(only(plan({ phase: 'draft' }))).toMatchObject({ section: 'you', group: 'input-to-the-fleet', reason: 'draft-plan' });
  });

  it('a ci-red-attempts-spent nobody reading places under Blocks delivery as no-actor', () => {
    const spent = item({ id: 's', stage: 'pr', pr: failedCi, corrections: 1, nobody: 'ci-red-attempts-spent' });

    expect(only(spent)).toMatchObject({ section: 'you', group: 'blocks-delivery', reason: 'no-actor' });
  });

  it('a conflict-attempts-spent nobody reading on a conflicting PR stays merge-conflict', () => {
    const conflicted = item({ id: 's', stage: 'pr', pr: { ci: 'passed', review: 'passed' }, mergeConflict: true, nobody: 'conflict-attempts-spent' });

    expect(only(conflicted)).toMatchObject({ group: 'blocks-delivery', reason: 'merge-conflict' });
  });

  it('a nobody reading leads person-comment, and a live agent on the item places no no-actor', () => {
    const refused = item({ id: 's', stage: 'pr', pr: { ci: 'passed', review: 'passed' }, nobody: 'role-files-failed', personComment: true });

    expect(only(refused)).toMatchObject({ reason: 'no-actor' });
    expect(only(refused, [agent({ id: 'a', actsOn: 's' })])).toMatchObject({ reason: 'person-comment' });
  });

  it('an item with no nobody reading places as before', () => {
    expect(only(item({ id: 's', stage: 'pr', pr: failedCi, corrections: 1 }))).toMatchObject({ section: 'work-items', group: 'at-a-gate' });
  });

  it('a PR that meets fleet-stuck and person-comment reads fleet-stuck; merge-conflict leads person-comment', () => {
    const stuck = item({ id: 's', stage: 'pr', pr: failedCi, corrections: 2, personComment: true });
    const conflicted = item({ id: 's', stage: 'pr', pr: { ci: 'passed', review: 'passed' }, mergeConflict: true, personComment: true });

    expect(only(stuck)).toMatchObject({ reason: 'fleet-stuck' });
    expect(only(conflicted)).toMatchObject({ reason: 'merge-conflict' });
  });

  it('a slice whose agent died, which Quiet used to hold', () => {
    const building = item({ id: 's', stage: 'building' });

    expect(only(building, [agent({ id: 'a', actsOn: 's', process: 'stopped' })])).toMatchObject({ group: 'blocks-delivery', reason: 'agent-died' });
    expect(only(building, [agent({ id: 'a', actsOn: 's' })])).toMatchObject({ section: 'work-items', group: 'being-built' });
  });
});

describe('Work items', () => {
  const only = (i: WorkItemReading) => placeDelivery({ items: [i], agents: [] }, input()).items[0];

  it('queued, building without an agent and a held slice', () => {
    expect(only(item({ id: 's', stage: 'queued', waitsOn: 'earlier' }))).toMatchObject({ group: 'queued' });
    expect(only(item({ id: 's', stage: 'building' }))).toMatchObject({ group: 'queued' });
    expect(only(item({ id: 's', stage: 'building', heldBy: 'rate-limit' }))).toMatchObject({ group: 'at-a-gate' });
  });

  it('a PR or branch no plan names sits in the group of its state, kind kept', () => {
    expect(only(item({ id: 'p', kind: 'pr', stage: 'pr', pr: { ci: 'running', review: 'none' } }))).toMatchObject({ kind: 'pr', group: 'at-a-gate' });
    expect(only(item({ id: 'b', kind: 'branch', stage: 'queued' }))).toMatchObject({ kind: 'branch', group: 'queued' });
  });

  it('a delivered item leaves', () => {
    const p = placeDelivery({ items: [item({ id: 's', delivered: true })], agents: [] }, input());

    expect(p.items).toEqual([]);
    expect(p.unplaced).toEqual([{ id: 's', subject: 'item', reason: 'delivered' }]);
  });
});

describe('the agent join', () => {
  it('joins a row with no branch to the agent whose desk its worker reading names', () => {
    const rows = [
      { item: 'slice:named', branch: 'feature/named' },
      { item: 'slice:konfiguration', branch: '', desk: '/repo/.worktrees/desk-230e49c7' },
    ];

    expect(agentItemOf({ branch: '', desk: '/repo/.worktrees/desk-230e49c7/' }, rows)).toBe('slice:konfiguration');
    expect(agentItemOf({ branch: 'feature/named', desk: '/repo/.worktrees/desk-1' }, rows)).toBe('slice:named');
    expect(agentItemOf({ branch: '', desk: '/repo/.worktrees/desk-other' }, rows)).toBeUndefined();
    expect(agentItemOf({ branch: '', desk: '' }, rows)).toBeUndefined();
    expect(agentItemOf({ branch: 'feature/unlisted', desk: '/repo/.worktrees/desk-230e49c7' }, rows)).toBe('slice:konfiguration');
    expect(agentItemOf({ branch: 'feature/unlisted', desk: '/repo/.worktrees/desk-other' }, rows)).toBeUndefined();
  });

  it('places a building item under Being built with the desk-joined running agent named', () => {
    const rows = [{ item: 'slice:konfiguration', branch: '', desk: '/repo/.worktrees/desk-230e49c7' }];
    const actsOn = agentItemOf({ branch: '', desk: '/repo/.worktrees/desk-230e49c7' }, rows) ?? null;
    const p = placeDelivery(
      { items: [item({ id: 'slice:konfiguration', stage: 'building', agentsRead: true })], agents: [agent({ id: 'agent-3344', actsOn })] },
      input(),
    );

    expect(p.items[0]).toMatchObject({ group: 'being-built', agents: ['agent-3344'] });
  });

  it('reads the agents only where the registry was read and every row can be joined', () => {
    expect(itemAgentsRead(true, [{ branch: 'feature/a' }])).toBe(true);
    expect(itemAgentsRead(true, [{ branch: '', desk: '/repo/.worktrees/desk-1' }])).toBe(true);
    expect(itemAgentsRead(true, [{ branch: '' }])).toBe(false);
    expect(itemAgentsRead(false, [{ branch: 'feature/a' }])).toBe(false);
  });
});

describe('Mine', () => {
  const draft = (ownership: 'mine' | 'theirs' | 'unknown') => item({ id: 'p', kind: 'plan', phase: 'draft', ownership });
  const sectionOf = (ownership: 'mine' | 'theirs' | 'unknown', mine: 'off' | 'mine' | 'strict') =>
    placeDelivery({ items: [draft(ownership)], agents: [] }, input({ mine })).items[0]?.section;

  it('shows You the same rows in every Mine mode, whoever the item belongs to but them', () => {
    for (const mine of ['off', 'mine', 'strict'] as const) {
      expect(sectionOf('mine', mine)).toBe('you');
      expect(sectionOf('unknown', mine)).toBe('you');
    }
  });

  it('places a theirs draft plan under Work items › Queued whatever the Mine mode, and not under You', () => {
    for (const mine of ['off', 'mine', 'strict'] as const) {
      const p = placeDelivery({ items: [draft('theirs')], agents: [] }, input({ mine }));
      expect(p.items).toEqual([expect.objectContaining({ section: 'work-items', group: 'queued', reason: null })]);
    }
  });

  it('places a theirs PR that waits for review under Work items › Queued', () => {
    const pr = item({ id: 'p', stage: 'pr', pr: { ci: 'passed', review: 'pending' }, ownership: 'theirs' });
    expect(placeDelivery({ items: [pr], agents: [] }, input({ autoReview: false })).items[0])
      .toMatchObject({ section: 'work-items', group: 'queued', reason: null });
  });

  it('places a loose branch of unknown ownership under Unblock in every mode, and a theirs one under Queued', () => {
    const loose = (ownership: 'unknown' | 'theirs') =>
      item({ id: 'branch:feature/x', kind: 'branch', stage: 'queued', ownership, loose: { named: false, held: false } });
    for (const mine of ['off', 'mine', 'strict'] as const) {
      expect(placeDelivery({ items: [loose('unknown')], agents: [] }, input({ mine })).items[0])
        .toMatchObject({ section: 'you', group: 'unblock', reason: 'loose' });
      expect(placeDelivery({ items: [loose('theirs')], agents: [] }, input({ mine })).items[0])
        .toMatchObject({ section: 'work-items', group: 'queued' });
    }
  });

  it('exports one case for every reader of a blocked slice', () => {
    const blocked = (ownership: 'mine' | 'unknown') => item({ id: 's', stage: 'building', blockedMarker: true, ownership });
    const place = (o: 'mine' | 'unknown') => placeDelivery({ items: [blocked(o)], agents: [] }, input()).items[0]!;
    const { group, reason, marker } = place('mine') as Extract<ItemPlacement, { section: 'you' }>;
    expect(place('unknown')).toMatchObject({ group, reason, marker });
    expect({ group, reason, marker }).toEqual(youCaseOf('blocked-marker'));
  });

  it('queues a theirs item that owes an approval under Work items', () => {
    const owed = item({ id: 'p', kind: 'plan', phase: 'approved', approvalOwed: 'plan', ownership: 'theirs' });

    expect(placeDelivery({ items: [owed], agents: [] }, input({ mine: 'mine' })).items[0]).toMatchObject({
      section: 'work-items',
      group: 'queued',
    });
  });

  it('places a delivered theirs plan to test under Work items › Queued with Mine off', () => {
    const plan = item({ id: 'p', kind: 'plan', phase: 'delivered', delivered: true, testOwed: true, ownership: 'theirs' });

    const p = placeDelivery({ items: [plan], agents: [] }, input({ mine: 'off' }));
    expect(p.items).toEqual([expect.objectContaining({ id: 'p', section: 'work-items', group: 'queued' })]);
    expect(p.unplaced).toEqual([]);
  });
});

describe('Fleet', () => {
  const group = (a: AgentPlacementReading) => placeDelivery({ items: [], agents: [a] }, input()).agents[0]?.group;

  it('working, free, and blocked', () => {
    expect(group(agent({ id: 'a', actsOn: 's' }))).toBe('working');
    expect(group(agent({ id: 'a' }))).toBe('free');
    expect(group(agent({ id: 'a', process: 'stopped', actsOn: 's' }))).toBe('blocked');
    expect(group(agent({ id: 'a', process: 'stopped', blockedOn: 'person' }))).toBe('blocked');
  });

  it('places a stopped agent that holds no item under Not placed, never under Free', () => {
    const p = placeDelivery({
      items: [],
      agents: [agent({ id: 'live' }), agent({ id: 'd1', process: 'stopped' }), agent({ id: 'd2', process: 'stopped' }), agent({ id: 'd3', process: 'stopped' })],
    }, input());

    expect(p.agents.filter((a) => a.group === 'free').map((a) => a.id)).toEqual(['live']);
    expect(p.unplaced).toEqual([
      { id: 'd1', subject: 'agent', reason: 'stopped' },
      { id: 'd2', subject: 'agent', reason: 'stopped' },
      { id: 'd3', subject: 'agent', reason: 'stopped' },
    ]);
  });

  it.each(['ci', 'review', 'machine', 'rate-limit', 'person'] as const)('blocked on %s is Blocked, not only on a person', (gate) => {
    const p = placeDelivery({ items: [], agents: [agent({ id: 'a', actsOn: 's', blockedOn: gate })] }, input());

    expect(p.agents[0]).toMatchObject({ group: 'blocked', blockedOn: gate });
  });

  it('marks a link to an item the readings do not hold', () => {
    expect(placeDelivery({ items: [], agents: [agent({ id: 'a', actsOn: 'gone' })] }, input()).agents[0]).toMatchObject({ linked: false });
  });
});

describe('absent is not false', () => {
  it('places an item with no stage nowhere and says so', () => {
    const p = placeDelivery({ items: [item({ id: 's' })], agents: [] }, input());

    expect(p.items).toEqual([]);
    expect(p.unplaced).toEqual([{ id: 's', subject: 'item', reason: 'unread' }]);
  });

  it('places a PR whose CI was never read nowhere', () => {
    const p = placeDelivery({ items: [item({ id: 's', stage: 'pr', pr: { ci: 'unread', review: 'unread' } })], agents: [] }, input());

    expect(p.unplaced).toEqual([{ id: 's', subject: 'item', reason: 'unread' }]);
  });

  it('places an agent with no process reading nowhere', () => {
    const p = placeDelivery({ items: [], agents: [agent({ id: 'a', process: undefined })] }, input());

    expect(p.agents).toEqual([]);
    expect(p.unplaced).toEqual([{ id: 'a', subject: 'agent', reason: 'unread' }]);
  });
});

describe('a mixed estate', () => {
  const items: WorkItemReading[] = [
    ciSlice(1),
    item({ id: 'draft', kind: 'plan', phase: 'draft' }),
    item({ id: 'dead', stage: 'building' }),
    item({ id: 'orphan-pr', kind: 'pr', stage: 'pr', pr: { ci: 'passed', review: 'pending' } }),
    item({ id: 'queued', stage: 'queued' }),
    item({ id: 'built', stage: 'building' }),
    item({ id: 'done', delivered: true }),
    item({ id: 'unread' }),
    ticket({ id: 'ticket:own' }),
    ticket({ id: 'ticket:planned', planned: true }),
    ticket({ id: 'ticket:other', ownership: 'theirs' }),
    ticket({ id: 'ticket:closed', delivered: true }),
  ];
  const agents: AgentPlacementReading[] = [
    fixer,
    agent({ id: 'loop-dead', actsOn: 'dead', process: 'stopped' }),
    agent({ id: 'loop-built', actsOn: 'built' }),
    agent({ id: 'idle-desk' }),
    agent({ id: 'reviewer', role: 'reviewer', actsOn: 'orphan-pr', blockedOn: 'review' }),
  ];

  it('shows every subject exactly once across all sections', () => {
    const p = placeDelivery({ items, agents }, input());
    const shown = [...p.items.map((i) => i.id), ...p.tickets.map((t) => t.id), ...p.agents.map((a) => a.id), ...p.unplaced.map((u) => u.id)];

    expect(shown.sort()).toEqual([...items.map((i) => i.id), ...agents.map((a) => a.id)].sort());
    expect(new Set(shown).size).toBe(shown.length);
  });

  it('links both ways on every acting pair', () => {
    const p = placeDelivery({ items, agents }, input());

    for (const a of p.agents.filter((x) => x.linked)) {
      const target = p.items.find((i) => i.id === a.actsOn);
      expect(target?.agents, `${a.id} → ${a.actsOn}`).toContain(a.id);
    }
    for (const i of p.items) {
      for (const name of i.agents) expect(p.agents.find((a) => a.id === name)?.actsOn).toBe(i.id);
    }
  });
});

describe('tickets', () => {
  const place = (items: WorkItemReading[], over: Partial<DeliveryInput> = {}) =>
    placeDelivery({ items, agents: [] }, input(over));

  it('holds a ticket in the Tickets section and in no You or Work items row', () => {
    const p = place([ticket({ id: 'ticket:1' }), ticket({ id: 'ticket:2', ownership: 'theirs' })]);

    expect(p.items).toEqual([]);
    expect(p.tickets).toEqual([
      { id: 'ticket:1', ownership: 'mine' },
      { id: 'ticket:2', ownership: 'theirs' },
    ]);
  });

  it('leaves a planned ticket out of the section, beside an unplanned one', () => {
    const p = place([ticket({ id: 'ticket:planned', planned: true }), ticket({ id: 'ticket:free' })]);

    expect(p.tickets.map((t) => t.id)).toEqual(['ticket:free']);
    expect(p.unplaced).toEqual([{ id: 'ticket:planned', subject: 'item', reason: 'planned' }]);
  });

  it('hides a ticket of someone else under the Mine mode, and an unknown one under strict only', () => {
    const items = [
      ticket({ id: 'ticket:theirs', ownership: 'theirs' }),
      ticket({ id: 'ticket:unknown', ownership: 'unknown' }),
    ];

    expect(place(items, { mine: 'mine' }).tickets.map((t) => t.id)).toEqual(['ticket:unknown']);
    expect(place(items, { mine: 'strict' }).tickets).toEqual([]);
    expect(place(items, { mine: 'strict' }).unplaced.map((u) => u.reason)).toEqual(['filtered', 'filtered']);
  });

  // The board maps a ticket's reading under `mine` to the combined answer of
  // its assignees and its plans, and under `strict` to its assignees alone.
  const ticketCases: ReadonlyArray<{ name: string; own: Ownership; plan: Ownership; shown: Record<'off' | 'mine' | 'strict', boolean> }> = [
    { name: 'a ticket of another person on a plan of the reader', own: 'theirs', plan: 'mine', shown: { off: true, mine: true, strict: false } },
    { name: 'a ticket of the reader on a plan of another person', own: 'mine', plan: 'theirs', shown: { off: true, mine: true, strict: true } },
    { name: 'a ticket of unknown owner on a plan of unknown owner', own: 'unknown', plan: 'unknown', shown: { off: true, mine: true, strict: false } },
  ];
  for (const c of ticketCases) {
    for (const mine of ['off', 'mine', 'strict'] as const) {
      it(`${c.shown[mine] ? 'shows' : 'filters'} ${c.name} in the Mine mode ${mine}`, () => {
        const ownership = mine === 'mine' ? mineOwnership([c.own, c.plan]) : c.own;
        const p = place([ticket({ id: 'ticket:t', ownership })], { mine });

        expect(p.tickets.map((t) => t.id)).toEqual(c.shown[mine] ? ['ticket:t'] : []);
        expect(p.unplaced).toEqual(c.shown[mine] ? [] : [{ id: 'ticket:t', subject: 'item', reason: 'filtered' }]);
      });
    }
  }

  it('does not place a closed ticket', () => {
    const p = place([ticket({ id: 'ticket:closed', delivered: true })]);

    expect(p.tickets).toEqual([]);
    expect(p.unplaced).toEqual([{ id: 'ticket:closed', subject: 'item', reason: 'delivered' }]);
  });

  it('gives the same tickets with the Sprint filter on and off', () => {
    const items = [
      ticket({ id: 'ticket:new', releases: ['2.32.0'] }),
      ticket({ id: 'ticket:old', releases: ['2.31.0'] }),
      ticket({ id: 'ticket:unread' }),
    ];
    const off = place(items).tickets;

    expect(off.map((t) => t.id)).toEqual(['ticket:new', 'ticket:old', 'ticket:unread']);
    expect(place(items, { releases: ['2.32.0'] }).tickets).toEqual(off);
    expect(place(items, { releases: [] }).tickets).toEqual(off);
  });
});

describe('the layout constant', () => {
  it('orders the five sections and the groups of the three that hold rows', () => {
    expect(DELIVERY_LAYOUT.map((s) => s.section)).toEqual(['release-delivery', 'you', 'work-items', 'fleet', 'machine']);
    expect(DELIVERY_LAYOUT.map((s) => [...s.groups])).toEqual([
      [],
      ['blocks-delivery', 'input-to-the-fleet', 'unblock'],
      ['at-a-gate', 'being-built', 'queued'],
      ['working', 'blocked', 'free'],
      [],
    ]);
  });

  it('is the vocabulary every placement uses', () => {
    const groups = new Map(DELIVERY_LAYOUT.map((s) => [s.section, s.groups as readonly string[]]));
    const p = placeDelivery(
      { items: [ciSlice(0), item({ id: 'd', kind: 'plan', phase: 'draft' })], agents: [fixer] },
      input(),
    );

    for (const placed of [...p.items, ...p.agents]) expect(groups.get(placed.section)).toContain(placed.group);
  });
});

describe('loose ends', () => {
  const branch = (loose: WorkItemReading['loose'], over: Partial<WorkItemReading> = {}) =>
    item({ id: 'branch:feature/x', kind: 'branch', stage: 'queued', loose, ...over });
  const openPr = (loose: WorkItemReading['loose'], over: Partial<WorkItemReading> = {}) =>
    item({ id: 'branch:fix/y', kind: 'pr', stage: 'pr', pr: { ci: 'passed', review: 'passed' }, loose, ...over });
  const placed = (i: WorkItemReading, over: Partial<DeliveryInput> = {}, agents: AgentPlacementReading[] = []) =>
    placeDelivery({ items: [i], agents }, input(over));
  const nobody = { named: false, held: false };

  it('places a branch no plan names, no desk holds and no PR covers under You › Unblock', () => {
    expect(placed(branch(nobody)).items).toEqual([
      { id: 'branch:feature/x', kind: 'branch', section: 'you', group: 'unblock', marker: 'clean-up', reason: 'loose', agents: [] },
    ]);
  });

  it('does not call the same branch loose while a desk holds it', () => {
    const p = placed(branch({ ...nobody, held: true }));
    expect(p.items[0]).toMatchObject({ section: 'work-items' });
  });

  it('does not call it loose while a registry manifest holds it, though no desk was read', () => {
    const p = placed(branch({ named: false, held: true }));
    expect(p.items.map((i) => i.reason)).not.toContain('loose');
  });

  it('places an open PR nobody works on as a loose PR', () => {
    const p = placed(openPr({ ...nobody, fixing: false }));
    expect(p.items[0]).toMatchObject({ kind: 'pr', section: 'you', group: 'unblock', reason: 'loose' });
  });

  it('does not call an open PR loose while a fixer runs on it', () => {
    const p = placed(openPr({ ...nobody, fixing: true }));
    expect(p.items[0]).toMatchObject({ section: 'work-items', group: 'at-a-gate' });
  });

  it('does not call an item loose when a plan names it, whatever its state', () => {
    for (const stage of ['queued', 'building', 'pr'] as const) {
      const named = branch({ named: true, held: false, fixing: false }, { stage, pr: { ci: 'passed', review: 'passed' } });
      expect(placed(named).items.map((i) => i.reason)).not.toContain('loose');
    }
  });

  it('lists an item whose loose reading lacks a fact as unread, never loose', () => {
    for (const loose of [{}, { named: false }, { held: false }, { named: false, held: false }]) {
      const p = placed(openPr(loose));
      expect(p.items).toEqual([]);
      expect(p.unplaced).toEqual([{ id: 'branch:fix/y', subject: 'item', reason: 'unread' }]);
    }
    expect(placed(branch({ named: false })).unplaced).toHaveLength(1);
  });

  it('asks nothing of an item with no loose reading', () => {
    expect(placed(openPr(undefined)).items[0]).toMatchObject({ section: 'work-items', group: 'at-a-gate' });
  });

  it('leaves a merged item to the delivered rule', () => {
    const p = placed(openPr({ ...nobody, fixing: false }, { delivered: true }));
    expect(p.unplaced).toEqual([{ id: 'branch:fix/y', subject: 'item', reason: 'delivered' }]);
  });

  it('keeps a PR that waits for review under Blocks delivery, ahead of loose', () => {
    const p = placed(openPr({ ...nobody, fixing: false }, { pr: { ci: 'passed', review: 'pending' } }), { autoReview: false });
    expect(p.items[0]).toMatchObject({ group: 'blocks-delivery', reason: 'review-pr' });
  });

  it('keeps another You case for an item whose loose reading lacks a fact', () => {
    const p = placed(openPr({ named: false }, { pr: { ci: 'passed', review: 'pending' } }), { autoReview: false });
    expect(p.items[0]).toMatchObject({ group: 'blocks-delivery', reason: 'review-pr' });
    expect(p.unplaced).toEqual([]);
  });

  it('never calls a release item loose', () => {
    const release = item({ id: 'branch:changeset-release/main', kind: 'release', stage: 'pr', pr: { ci: 'passed', review: 'passed' }, loose: { ...nobody, fixing: false } });
    expect(placed(release).items.map((i) => i.reason)).not.toContain('loose');
  });

  it('places a closed PR nobody names or holds under Unblock, with no fixer reading asked', () => {
    expect(placed(openPr({ ...nobody, closed: true })).items[0]).toMatchObject({ section: 'you', group: 'unblock', reason: 'loose' });
  });

  it('keeps an open PR with no fixer reading unplaced, never loose', () => {
    const p = placed(openPr(nobody));
    expect(p.items.map((i) => i.reason)).not.toContain('loose');
    expect(p.unplaced).toContainEqual({ id: 'branch:fix/y', subject: 'item', reason: 'unread' });
  });

  it('keeps a closed PR out of Unblock where a plan names it or a desk holds it', () => {
    for (const facts of [{ named: true, held: false }, { named: false, held: true }]) {
      expect(placed(openPr({ ...facts, closed: true })).items.map((i) => i.reason)).not.toContain('loose');
    }
  });

  it('lists a closed PR whose desk was not read as unplaced, never loose', () => {
    const p = placed(openPr({ named: false, closed: true }));
    expect(p.items.map((i) => i.reason)).not.toContain('loose');
    expect(p.unplaced).toContainEqual({ id: 'branch:fix/y', subject: 'item', reason: 'unread' });
  });

  it('never calls a delivered closed PR loose', () => {
    expect(placed(openPr({ ...nobody, closed: true }, { delivered: true })).items.map((i) => i.reason)).not.toContain('loose');
  });

  const on = { enabled: true, reason: null };
  const off = (reason: string) => ({ enabled: false, reason });

  it('enables Release and disables Delete as claimed for a branch that holds only its claim, since loose-delete refuses a claim marker', () => {
    expect(looseActions({ kind: 'branch', loose: { ...nobody, claimOnly: true } }))
      .toEqual({ delete: off('claimed, release it first'), release: { ...on, where: 'here' } });
  });

  it('names a claim made from another machine on its Release', () => {
    expect(looseActions({ kind: 'branch', loose: { ...nobody, claimOnly: true, claimElsewhere: true } }).release)
      .toEqual({ ...on, where: 'elsewhere' });
  });

  it('enables Delete and disables Release as carrying work for a branch with work, since release-claim refuses a branch that carries commits', () => {
    expect(looseActions({ kind: 'branch', loose: { ...nobody, claimOnly: false } }))
      .toEqual({ delete: on, release: { ...off('carries work'), where: null } });
  });

  it('disables both as an unread claim for a branch whose claim nobody read', () => {
    expect(looseActions({ kind: 'branch', loose: nobody }))
      .toEqual({ delete: off('unread claim'), release: { ...off('unread claim'), where: null } });
  });

  it('enables Delete only for a closed PR, names an open PR, and names an unread claim where no loose reading exists', () => {
    expect(looseActions({ kind: 'pr', loose: { ...nobody, closed: true } }))
      .toEqual({ delete: on, release: { ...off('carries work'), where: null } });
    expect(looseActions({ kind: 'pr', loose: { ...nobody, closed: true, claimOnly: true } }).delete).toEqual(on);
    expect(looseActions({ kind: 'pr', loose: { ...nobody, fixing: false } }))
      .toEqual({ delete: off('open PR'), release: { ...off('open PR'), where: null } });
    expect(looseActions({ kind: 'pr', loose: nobody }).delete).toEqual(off('open PR'));
    expect(looseActions({ kind: 'branch' }).delete).toEqual(off('unread claim'));
    expect(looseActions({ kind: 'release', loose: nobody }).delete).toEqual(off('unread claim'));
  });

  it('applies the Mine filter to a loose item as it does to any Unblock item', () => {
    const stuck = (ownership: 'mine' | 'theirs' | 'unknown') =>
      item({ id: 's', stage: 'pr', pr: failedCi, corrections: 2, ownership });
    for (const ownership of ['mine', 'theirs', 'unknown'] as const) {
      for (const mine of ['off', 'mine', 'strict'] as const) {
        const a = placed(branch(nobody, { ownership }), { mine }).items[0]!;
        const b = placed(stuck(ownership), { mine }).items[0]!;
        expect(a.section).toBe(b.section);
      }
    }
    expect(placed(branch(nobody, { ownership: 'theirs' }), { mine: 'mine' }).items[0]!.section).toBe('work-items');
    expect(placed(branch(nobody, { ownership: 'mine' }), { mine: 'strict' }).items[0]!.section).toBe('you');
  });
});

describe('the You cases and their markers', () => {
  const cases: [YouReason, string, string][] = [
    ['draft-plan', 'input-to-the-fleet', 'input'],
    ['plan-approval', 'blocks-delivery', 'blocks-delivery'],
    ['spike-approval', 'blocks-delivery', 'blocks-delivery'],
    ['release-approval', 'blocks-delivery', 'blocks-delivery'],
    ['test-delivered-plan', 'blocks-delivery', 'blocks-delivery'],
    ['review-pr', 'blocks-delivery', 'blocks-delivery'],
    ['blocked-marker', 'blocks-delivery', 'blocks-delivery'],
    ['fleet-stuck', 'blocks-delivery', 'blocks-delivery'],
    ['merge-conflict', 'blocks-delivery', 'blocks-delivery'],
    ['person-comment', 'blocks-delivery', 'blocks-delivery'],
    ['pr-held', 'blocks-delivery', 'blocks-delivery'],
    ['agent-died', 'blocks-delivery', 'blocks-delivery'],
    ['no-actor', 'blocks-delivery', 'blocks-delivery'],
    ['loose', 'unblock', 'clean-up'],
  ];

  it.each(cases)('%s sits in %s with the %s marker', (reason, group, marker) => {
    expect(youCaseOf(reason)).toEqual({ group, reason, marker });
  });

  it('draws the group markers: Blocks delivery red, Input blue, Unblock grey and "clean up"', () => {
    expect(YOU_GROUP_MARKERS).toEqual({
      'blocks-delivery': { marker: 'blocks-delivery', words: null },
      'input-to-the-fleet': { marker: 'input', words: null },
      unblock: { marker: 'clean-up', words: null },
    });
  });

  it.each(cases)('%s carries the marker its group draws', (reason) => {
    const c = youCaseOf(reason);
    expect(c.marker).toBe(YOU_GROUP_MARKERS[c.group].marker);
  });

  it('counts the former Unblock reasons as stuck, and an approval as not', () => {
    for (const r of ['blocked-marker', 'fleet-stuck', 'merge-conflict', 'no-actor', 'agent-died', 'loose'] as const) expect(isStuckReason(r)).toBe(true);
    for (const r of ['plan-approval', 'spike-approval', 'release-approval', 'test-delivered-plan', 'review-pr', 'draft-plan'] as const) expect(isStuckReason(r)).toBe(false);
  });

  it('places a PR with CI running and Auto-review off under Work items › At a gate', () => {
    const running = item({ id: 'p', stage: 'pr', pr: { ci: 'running', review: 'pending' } });
    expect(placeDelivery({ items: [running], agents: [] }, input({ autoReview: false })).items[0])
      .toMatchObject({ section: 'work-items', group: 'at-a-gate' });
  });

  it('places a PR with CI failed under budget and Auto-review off under Work items', () => {
    const failed = item({ id: 'p', stage: 'pr', pr: failedCi, corrections: 0 });
    expect(placeDelivery({ items: [failed], agents: [] }, input({ autoReview: false })).items[0])
      .toMatchObject({ section: 'work-items', group: 'at-a-gate' });
  });

  it('places a passed, pending PR under Blocks delivery with Auto-review off and under Work items with it on', () => {
    const pending = item({ id: 'p', stage: 'pr', pr: { ci: 'passed', review: 'pending' } });
    expect(placeDelivery({ items: [pending], agents: [] }, input({ autoReview: false })).items[0])
      .toMatchObject({ section: 'you', group: 'blocks-delivery', reason: 'review-pr' });
    expect(placeDelivery({ items: [pending], agents: [] }, input({ autoReview: true })).items[0])
      .toMatchObject({ section: 'work-items' });
  });
});

describe('an unbooked release', () => {
  const owed = { version: 'v2.36.0', plans: ['alpha', 'beta'], sprintOpen: '2026-w46', sprintHeld: null };
  const place = (items: WorkItemReading[]) => placeDelivery({ items, agents: [] }, input());

  it('places under You › Unblock with reason unbooked, and not on the release cards', () => {
    const placed = place([item({ id: 'release-unbooked:v2.36.0', kind: 'release', ownership: 'unknown', unbooked: owed })]);
    expect(placed.releases).toEqual([]);
    expect(placed.items).toEqual([
      { id: 'release-unbooked:v2.36.0', kind: 'release', section: 'you', group: 'unblock', marker: YOU_GROUP_MARKERS.unblock.marker, reason: 'unbooked', agents: [] },
    ]);
    expect(isStuckReason('unbooked')).toBe(true);
    expect(youCaseOf('unbooked').group).toBe('unblock');
  });

  it('places a release whose plans are all Released but whose sprint is open', () => {
    const placed = place([item({ id: 'u', kind: 'release', ownership: 'unknown', unbooked: { version: 'v2.36.0', plans: [], sprintOpen: '2026-w46', sprintHeld: null } })]);
    expect(placed.items.map((p) => [p.id, p.section, p.reason])).toEqual([['u', 'you', 'unbooked']]);
  });

  it('keeps a release item with no unbooked reading on the release cards', () => {
    const placed = place([
      item({ id: 'r', kind: 'release', stage: 'pr', approvalOwed: 'release' }),
      item({ id: 'u', kind: 'release', ownership: 'unknown', unbooked: owed }),
    ]);
    expect(placed.releases).toEqual(['r']);
    expect(placed.items.map((p) => p.id)).toEqual(['u']);
  });

  it('does not read an unbooked reading on an item that is not a release', () => {
    const placed = place([item({ id: 's', kind: 'slice', stage: 'queued', unbooked: owed })]);
    expect(placed.items.map((p) => [p.id, p.reason])).toEqual([['s', null]]);
  });
});

describe('the run main waits behind', () => {
  const reading = (blocking: boolean) => ({
    run: { id: '48626337709', sha: '31bb0ab', workflow: 'CI', status: 'in_progress', startedAt: '2026-12-10T10:00:00Z', url: 'https://ci/48626337709' },
    ageMs: blocking ? 83 * 60_000 : 60_000,
    headSha: 'ab7149c',
    blocking,
    count: 1,
  });

  it('a blocking reading places main-run-blocked under unblock', () => {
    const placed = placeDelivery({ items: [item({ id: 'main-run-blocked:48626337709', kind: 'branch', ownership: 'unknown', mainRunBlocked: reading(true) })], agents: [] }, input());
    expect(placed.items).toEqual([
      { id: 'main-run-blocked:48626337709', kind: 'branch', section: 'you', group: 'unblock', marker: 'clean-up', reason: 'main-run-blocked', agents: [] },
    ]);
    expect(isStuckReason('main-run-blocked')).toBe(true);
  });

  it('a non-blocking one places nothing', () => {
    const placed = placeDelivery({ items: [item({ id: 'main-run-blocked:48626337709', kind: 'branch', ownership: 'unknown', mainRunBlocked: reading(false) })], agents: [] }, input());
    expect(placed).toMatchObject({ items: [], unplaced: [] });
  });
});

describe('a spent refused slice is a person\'s item', () => {
  const reason = 'the desk reset at take-up was refused: fatal: invalid reference: origin/main, claim: fleetd';
  const refusedItem = (over: Partial<WorkItemReading> = {}) =>
    item({ id: 'slice:bug/x', stage: 'queued', refusedSpent: reason, ...over });

  it('places under You › Unblock with the reason `slice-refused`', () => {
    expect(placeDelivery({ items: [refusedItem()], agents: [] }, input()).items[0])
      .toMatchObject({ section: 'you', group: 'unblock', reason: 'slice-refused' });
    expect(isStuckReason('slice-refused')).toBe(true);
  });

  it('does not place a refusal whose retry is not spent', () => {
    expect(placeDelivery({ items: [item({ id: 'slice:bug/x', stage: 'queued' })], agents: [] }, input()).items[0])
      .toMatchObject({ section: 'work-items', group: 'queued' });
  });

  it('shows the dispatch action disabled with `no brief` where the slice has none', () => {
    expect(refusedDispatchAction({ needsBrief: true, claimable: true, agentLive: false }))
      .toEqual({ enabled: false, reason: 'no brief' });
  });

  it('names each missing criterion and enables a startable slice', () => {
    expect(refusedDispatchAction({ needsBrief: false, claimable: false, agentLive: false }))
      .toEqual({ enabled: false, reason: 'slice not claimable' });
    expect(refusedDispatchAction({ needsBrief: false, claimable: true, agentLive: true }))
      .toEqual({ enabled: false, reason: 'agent live' });
    expect(refusedDispatchAction({ claimable: true, agentLive: false }))
      .toEqual({ enabled: false, reason: 'unread' });
    expect(refusedDispatchAction({ needsBrief: false, claimable: true, agentLive: false }))
      .toEqual({ enabled: true, reason: null });
  });

  it('names the slice, the cause and the dispatch command in the row line', () => {
    expect(refusedSliceLine('p', 'bug/x', reason)).toBe(
      'bug/x: the desk reset at take-up was refused: fatal: invalid reference: origin/main, claim: fleetd — ' +
      'run node skills/plot/scripts/board/plot-dispatch-command.mjs p --branch bug/x',
    );
  });
});
