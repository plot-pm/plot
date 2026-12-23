import { describe, expect, it } from 'vitest';

import { HOST_BRANCH_URL_SCHEMES } from '../src/adapters/host/host-branch-urls.ts';
import type { PlanEntry } from '../src/entities/plan-readings.ts';
import { WalkValueSchema, type WalkValue } from '../src/entities/view-readings.ts';
import { answered } from '../src/port-result.ts';
import { assemblePlanWalk, assembledPulse } from '../src/workflows/plan-walk-assembly.ts';
import { approvalDateOf, branchAgesOf, fleetViewFrom, type ViewReadings, registryViewFrom, snapshotViewNote, unreadViewFields, walkValueOf, type WalkHeader } from '../src/workflows/board-view.ts';
import type { BranchStageReadings } from '../src/workflows/plan-walk-branches.ts';
import type { DeskStageReadings } from '../src/workflows/plan-walk-desks.ts';
import type { Estate } from '../src/workflows/plan-walk-estate.ts';

const MAIN = 'a'.repeat(40);
const TIP = 'b'.repeat(40);
const WORKTREE = '/repo/.worktrees/x';
const FILE = 'docs/plans/2026-01-01-x.md';

const record = (over: Partial<PlanEntry> = {}): PlanEntry => ({
  file: FILE,
  format: 'v2',
  phase: 'approved',
  phaseRaw: 'Approved',
  type: 'feature',
  title: 'X',
  sprint: '',
  story: '',
  assignee: '',
  branches: ['feature/x'],
  prs: [],
  deferredPrs: [],
  slices: [{ name: 'One', branches: [{ branch: 'feature/x', deferred: false, deferredReason: '', claimed: '', waitsOn: [] }] }],
  review: 'pr',
  impl: 'own branches',
  approvedRaw: '2026-01-02, Jan Wloka',
  spikeApprovedRaw: '',
  deliveredRaw: '',
  releasedRaw: '',
  startedRaw: [],
  rejectedRaw: '',
  unreadBranchItems: [],
  issues: [],
  designRaw: '',
  verifiedRaw: '',
  ...over,
});

const header: WalkHeader = {
  main: 'main',
  readRef: 'aaaaaaa',
  localHead: 'aaaaaaa',
  fetchFailed: false,
  fetchError: '',
  planDir: 'docs/plans/',
  mergeDetect: 'unaskable',
  nowSeconds: 1_000_000,
};

const estate: Estate = {
  mainSha: MAIN,
  source: 'ref',
  plans: [{ blob: { sha: 'c'.repeat(40), path: FILE, source: 'main' }, record: record() }],
  indexes: [{ index: 'active', path: 'docs/plans/active/2026-01-01-x.md', target: '../2026-01-01-x.md' }],
  dangling: [],
};

const branchStage: BranchStageReadings = {
  mainSha: MAIN,
  backend: 'github',
  origin: 'git@github.com:o/r.git',
  hostReach: 'ok',
  merges: [{ sha: 'd'.repeat(40), subject: 'Merge pull request #1 from o/feature/y' }],
  added: new Map([[FILE, 'e'.repeat(40)]]),
  branches: [
    {
      plan: FILE,
      branch: 'feature/x',
      readings: {
        deferredByPlan: false,
        refTip: TIP,
        mainTip: MAIN,
        mergeSubjectFound: false,
        hostReach: 'ok',
        pr: 'OPEN',
        prListComplete: true,
        commitsAhead: 2,
        realCommitsAhead: 2,
        waits: [],
      },
      landed: [],
      changedPaths: ['src/a.ts'],
      localAhead: 0,
    },
  ],
  listing: { rows: [{ key: 'feature/x', state: 'OPEN', checks: 'green', draft: 'false' }], complete: true, tracked: 1 },
};

const deskStage: DeskStageReadings = {
  mainSha: MAIN,
  desks: [
    {
      branch: 'feature/x',
      worktree: WORKTREE,
      desk: { question: '', markers: [], pid: '42', exit: null },
      locked: false,
      unpushed: [],
      quietSeconds: 30,
      dirty: ['src/a.ts'],
    },
  ],
};

const conflicts = new Map([['feature/x', ['src/a.ts']]]);

/** The pulse the walk assembles from its stages directly. */
const walked = () => {
  const assembled = assemblePlanWalk(
    { estate: answered(estate), branches: answered(branchStage), desks: answered(deskStage) },
    { slug: '', offer: false },
  );
  if (!assembled.ok) throw new Error('the fixture does not assemble');
  return assembledPulse(assembled.value, header, conflicts);
};

const read = <T>(value: T, readAt = 5_000) => ({ state: 'read' as const, readAt, value });

type Snapshot = { readings: { -readonly [K in keyof ViewReadings['readings']]: ViewReadings['readings'][K] } };

const plansOf = (records: readonly PlanEntry[], ref = 'origin/main') => ({
  ref,
  resolved: 'a'.repeat(40),
  records,
  authors: { state: 'read' as const, value: {} },
  delivered: { state: 'read' as const, value: {} },
});

const snapshotOf = (walk: WalkValue = walkValueOf(estate, branchStage, deskStage, conflicts, header)): Snapshot => {
  return {
    readings: {
      desks: read([{ path: '/repo', branch: 'main', detached: false, isMain: true, clean: true, agentSession: null, prunable: false, head: 'a'.repeat(40) }]),
      plans: read(plansOf([record()])),
      deskFiles: read({ [WORKTREE]: { question: '', markers: [], pid: '42', exit: null } }),
      walk: read(walk),
      branchDates: read([{ branch: 'feature/x', committedAt: 1_000 }]),
      ideaPlans: read({ 'idea/y': '2026-01-03-y.md' }),
      releaseVersions: read({ 'changeset-release/main': '2.0.0' }),
      unmerged: read({ branches: ['feature/x', 'feature/claim'], claimOnly: ['feature/claim'] }),
      questions: read({ 'feature/x': { firstLine: 'which?', askedAt: '2026-01-04T00:00:00Z' } }),
      prs: read([
        { number: 7, head: 'feature/x', state: 'OPEN', draft: false, checks: 'green', review: '', url: 'u7' },
        { number: 6, head: 'feature/x', state: 'CLOSED', draft: false, checks: 'none', review: '', url: 'u6' },
      ]),
    },
  };
};

describe('fleetViewFrom', () => {
  it('assembles the pulse the walk assembles from the same readings', () => {
    expect(fleetViewFrom(snapshotOf(), 0, HOST_BRANCH_URL_SCHEMES).pulse).toEqual(walked());
  });

  it('survives the channel: a JSON round trip changes no field of the view', () => {
    const direct = fleetViewFrom(snapshotOf(), 2_000_000, HOST_BRANCH_URL_SCHEMES);
    const carried = fleetViewFrom(JSON.parse(JSON.stringify(snapshotOf())) as ViewReadings, 2_000_000, HOST_BRANCH_URL_SCHEMES);
    expect(carried).toEqual(direct);
  });

  it('dates the view by the walk reading and its fetch', () => {
    const view = fleetViewFrom(snapshotOf(), 0, HOST_BRANCH_URL_SCHEMES);
    expect(view.at).toBe(5_000);
    expect(view.fetchedAt).toBe(5_000);
    const failedFetch = snapshotOf({ ...walkValueOf(estate, branchStage, deskStage, conflicts, header), header: { ...header, fetchFailed: true } });
    expect(fleetViewFrom(failedFetch, 0, HOST_BRANCH_URL_SCHEMES).fetchedAt).toBeNull();
  });

  it('measures branch ages from now and keeps the tip time', () => {
    const view = fleetViewFrom(snapshotOf(), 1_600_000, HOST_BRANCH_URL_SCHEMES);
    expect(view.ages).toEqual(new Map([['feature/x', 10]]));
    expect(view.tipAt).toEqual(new Map([['feature/x', 1_000_000]]));
  });

  it('reads the branch-URL prefix from the walk origin', () => {
    expect(fleetViewFrom(snapshotOf(), 0, HOST_BRANCH_URL_SCHEMES).branchUrlBase).toBe('https://github.com/o/r/tree/');
  });

  it('dates the approval of each plan the pulse lists', () => {
    expect(fleetViewFrom(snapshotOf(), 0, HOST_BRANCH_URL_SCHEMES).approvedAt).toEqual(new Map([['2026-01-01-x.md', Date.parse('2026-01-02T00:00:00Z')]]));
  });

  it('leaves out a plan with no dated approval and a plan the pulse does not list', () => {
    const snapshot = snapshotOf();
    snapshot.readings.plans = read(plansOf([record({ approvedRaw: '' })]));
    expect(fleetViewFrom(snapshot, 0, HOST_BRANCH_URL_SCHEMES).approvedAt).toEqual(new Map());
  });

  it('carries the idea plans, versions, unmerged sets and questions', () => {
    const view = fleetViewFrom(snapshotOf(), 0, HOST_BRANCH_URL_SCHEMES);
    expect(view.ideaPlans).toEqual(new Map([['idea/y', '2026-01-03-y.md']]));
    expect(view.versions).toEqual(new Map([['changeset-release/main', '2.0.0']]));
    expect(view.unmerged).toEqual(new Set(['feature/x', 'feature/claim']));
    expect(view.claimOnly).toEqual(new Set(['feature/claim']));
    expect(view.questions).toEqual(new Map([['feature/x', { firstLine: 'which?', askedAt: '2026-01-04T00:00:00Z' }]]));
  });

  it('builds the three PR maps from the PR rows', () => {
    const view = fleetViewFrom(snapshotOf(), 0, HOST_BRANCH_URL_SCHEMES);
    expect([...(view.prs?.keys() ?? [])]).toEqual(['feature/x']);
    expect([...(view.prsByNumber?.keys() ?? [])]).toEqual([7, 6]);
    expect(view.prsByHead?.get('feature/x')?.number).toBe(7);
  });

  it('answers unknown, or null for the PR maps, for every reading that is not read', () => {
    const snapshot = snapshotOf();
    for (const key of ['walk', 'branchDates', 'ideaPlans', 'releaseVersions', 'unmerged', 'questions', 'prs'] as const) {
      snapshot.readings[key] = { state: 'failed', readAt: 1, reason: 'down' };
    }
    expect(fleetViewFrom(snapshot, 0, HOST_BRANCH_URL_SCHEMES)).toEqual({
      pulse: 'unknown',
      at: null,
      fetchedAt: null,
      ages: 'unknown',
      tipAt: 'unknown',
      branchUrlBase: 'unknown',
      approvedAt: 'unknown',
      ideaPlans: 'unknown',
      versions: 'unknown',
      unmerged: 'unknown',
      claimOnly: 'unknown',
      questions: 'unknown',
      prs: null,
      prsByNumber: null,
      prsByHead: null,
      backend: null,
    });
  });

  it.each(['plans', 'deskFiles'] as const)('answers an unknown pulse where %s is not read', (key) => {
    const snapshot = snapshotOf();
    snapshot.readings[key] = { state: 'unread' };
    expect(fleetViewFrom(snapshot, 0, HOST_BRANCH_URL_SCHEMES).pulse).toBe('unknown');
  });

  it('answers an unknown pulse where the plans reading holds another number of records than the walk read', () => {
    const snapshot = snapshotOf();
    snapshot.readings.plans = read(plansOf([]));
    expect(fleetViewFrom(snapshot, 0, HOST_BRANCH_URL_SCHEMES).pulse).toBe('unknown');
  });

  it('answers an unknown pulse where deskFiles holds no entry for a desk the walk read', () => {
    const snapshot = snapshotOf();
    snapshot.readings.deskFiles = read({});
    expect(fleetViewFrom(snapshot, 0, HOST_BRANCH_URL_SCHEMES).pulse).toBe('unknown');
  });

  it('answers an unknown pulse where a plan branch has no branch reading', () => {
    const walk = walkValueOf(estate, { ...branchStage, branches: [] }, deskStage, conflicts, header);
    expect(fleetViewFrom(snapshotOf(walk), 0, HOST_BRANCH_URL_SCHEMES).pulse).toBe('unknown');
  });

});

describe('walkValueOf', () => {
  it('records the estate source as ref where the estate names none', () => {
    const { source: _source, ...rest } = estate;
    expect(walkValueOf(rest, branchStage, deskStage, conflicts, header).estate.source).toBe('ref');
  });

  it('records no listing where the branch stage held none', () => {
    const { listing: _listing, ...rest } = branchStage;
    expect('listing' in walkValueOf(estate, rest, deskStage, conflicts, header).branches).toBe(false);
  });

  it('carries the cause of a throttled host into the walk', () => {
    const walk = walkValueOf(estate, { ...branchStage, hostReach: 'throttled', hostCause: 'paused' }, deskStage, conflicts, header);
    expect(walk.branches.hostCause).toBe('paused');
    expect(fleetViewFrom(snapshotOf(walk), 0, HOST_BRANCH_URL_SCHEMES).pulse).not.toBe('unknown');
  });

  it("carries the host's words into the walk, and the schema keeps them", () => {
    const walk = walkValueOf(estate, { ...branchStage, hostReach: 'failed', hostSaid: 'HTTP 502: Bad Gateway' }, deskStage, conflicts, header);
    expect(walk.branches.hostSaid).toBe('HTTP 502: Bad Gateway');
    expect(WalkValueSchema.parse(walk).branches.hostSaid).toBe('HTTP 502: Bad Gateway');
  });

  it('parses a walk with no host words, and drops malformed ones', () => {
    const { hostSaid: _hostSaid, ...rest } = branchStage;
    const walk = walkValueOf(estate, rest, deskStage, conflicts, header);
    expect('hostSaid' in walk.branches).toBe(false);
    expect(WalkValueSchema.parse(walk).branches.hostSaid).toBeUndefined();
    expect(WalkValueSchema.parse({ ...walk, branches: { ...walk.branches, hostSaid: 7 } }).branches.hostSaid).toBeUndefined();
  });

  it('leaves each desk file reading to its own key', () => {
    expect(walkValueOf(estate, branchStage, deskStage, conflicts, header).desks.desks[0]).toEqual({
      branch: 'feature/x',
      worktree: WORKTREE,
      locked: false,
      unpushed: [],
      quietSeconds: 30,
      dirty: ['src/a.ts'],
    });
  });
});

describe('branchAgesOf', () => {
  it('never answers a negative age for a tip in the future', () => {
    expect(branchAgesOf([{ branch: 'b', committedAt: 2_000 }], 1_000_000).ages.get('b')).toBe(0);
  });
});

describe('approvalDateOf', () => {
  it('reads the leading date as midnight UTC', () => {
    expect(approvalDateOf(' 2026-11-08, Jan Wloka ')).toBe(Date.parse('2026-11-08T00:00:00Z'));
  });

  it('answers null for a record with no leading date', () => {
    expect(approvalDateOf('approved yesterday')).toBeNull();
  });

  it('answers null for a date that does not exist', () => {
    expect(approvalDateOf('2026-13-45')).toBeNull();
  });
});

describe('registryViewFrom', () => {
  it('lists every desk the desks reading holds, with a detached desk on no branch', () => {
    const snapshot = snapshotOf();
    snapshot.readings.desks = read([
      { path: '/repo', branch: 'main', detached: false, isMain: true, clean: false, agentSession: null, prunable: false },
      { path: WORKTREE, branch: 'feature/x', detached: false, isMain: false, clean: false, agentSession: null, prunable: false },
      { path: '/repo/.worktrees/d', branch: 'HEAD', detached: true, isMain: false, clean: false, agentSession: null, prunable: false },
    ]);
    expect(registryViewFrom(snapshot).trees).toEqual([
      { path: '/repo', branch: 'main', isMain: true },
      { path: WORKTREE, branch: 'feature/x', isMain: false },
      { path: '/repo/.worktrees/d', branch: '', isMain: false },
    ]);
  });

  it('reads a desk with a dirty path unclean and an empty one clean', () => {
    const dirty = registryViewFrom(snapshotOf()).clean;
    expect(dirty).toEqual(new Map([[WORKTREE, false]]));
    const tidy = walkValueOf(estate, branchStage, { ...deskStage, desks: [{ ...deskStage.desks[0]!, dirty: [] }] }, conflicts, header);
    expect(registryViewFrom(snapshotOf(tidy)).clean).toEqual(new Map([[WORKTREE, true]]));
  });

  it.each([
    ['dirty', { dirty: 'unknown' as const, unpushed: [] }],
    ['unpushed', { dirty: [], unpushed: 'unknown' as const }],
    ['unpushed commits', { dirty: [], unpushed: ['abc'] }],
  ])('reads a desk whose %s reading is not empty unclean', (_name, over) => {
    const walk = walkValueOf(estate, branchStage, { ...deskStage, desks: [{ ...deskStage.desks[0]!, ...over }] }, conflicts, header);
    expect(registryViewFrom(snapshotOf(walk)).clean).toEqual(new Map([[WORKTREE, false]]));
  });

  it('carries the walk\'s backend into the view, and null with no walk', () => {
    expect(fleetViewFrom(snapshotOf(), 0, HOST_BRANCH_URL_SCHEMES).backend).toBe('github');
    const snapshot = snapshotOf();
    snapshot.readings.walk = { state: 'unread' };
    expect(fleetViewFrom(snapshot, 0, HOST_BRANCH_URL_SCHEMES).backend).toBeNull();
  });

  it('carries the PR rows', () => {
    expect(registryViewFrom(snapshotOf()).prRows).toHaveLength(2);
  });

  it('answers unknown for every reading that is not read', () => {
    const snapshot = snapshotOf();
    snapshot.readings.desks = { state: 'unread' };
    snapshot.readings.walk = { state: 'unread' };
    snapshot.readings.prs = { state: 'unread' };
    expect(registryViewFrom(snapshot)).toEqual({ trees: 'unknown', clean: 'unknown', prRows: 'unknown' });
  });
});

describe('unreadViewFields and snapshotViewNote', () => {
  it('names no field and gives no note for a snapshot with every reading', () => {
    const view = fleetViewFrom(snapshotOf(), 0, HOST_BRANCH_URL_SCHEMES);
    expect(unreadViewFields(view)).toEqual([]);
    expect(snapshotViewNote(view, 3)).toBeNull();
  });

  it('names each field with no reading, and the PR maps once', () => {
    const snapshot = snapshotOf();
    snapshot.readings.releaseVersions = { state: 'unread' };
    snapshot.readings.prs = { state: 'failed', readAt: 1, reason: 'host' };
    const view = fleetViewFrom(snapshot, 0, HOST_BRANCH_URL_SCHEMES);
    expect(unreadViewFields(view)).toEqual(['versions', 'prs']);
    expect(snapshotViewNote(view, 9)).toBe(
      "fleetd's snapshot (generation 9) holds no reading for versions, prs; the board keeps the last value it had for each",
    );
  });
});
