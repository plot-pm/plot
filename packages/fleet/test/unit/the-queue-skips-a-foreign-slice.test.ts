import { describe, expect, it } from 'vitest';

import type { PlanRecord } from '@plot-pm/domain';
import { matchQueue } from '@plot-pm/domain/rules/queue';

import { readQueue, type MergedListing, type QueueWorld } from '../../src/shared/queue-reading.ts';
import type { AgentEntry } from '../../src/shared/registry.ts';

/**
 * #3805: fleetd's hand-over queue offered a merged slice of another repository
 * (`→ owner/repo#N`) to a free agent, while the walk read it `merged` and
 * `plot-dispatch --branch` refused it as foreign.
 */

const THIS_REPO = 'ws/layer';
const MERGED_FOREIGN = 'feature/portal-merged';
const OPEN_FOREIGN = 'feature/portal-open';
const UNKNOWN_FOREIGN = 'feature/portal-unknown';
const PREFIXED_FOREIGN = 'infra/apps-prefixed';
const LOCAL_NEXT = 'feature/layer-next';

const line = (branch: string, rest: string): string => `- \`${branch}\` — ${rest}`;

const claim = (branch: string, text: string) => ({ branch, deferred: false, waitsOn: [], line: line(branch, text) });

/** Wave 1: one merged foreign slice. Wave 2: a local slice. Wave 3: three more foreign slices. */
const plan = (): PlanRecord =>
  ({
    file: 'docs/plans/2026-11-25-a-plan.md',
    phase: 'approved',
    slices: [
      { name: 'Portal adapter', branches: [claim(MERGED_FOREIGN, 'portal (Bitbucket): the adapter → ws/portal#55')] },
      { name: 'Layer', branches: [claim(LOCAL_NEXT, 'the layer reads the adapter')] },
      {
        name: 'Portal views',
        branches: [
          claim(OPEN_FOREIGN, 'portal (Bitbucket): the views → ws/portal#59'),
          claim(UNKNOWN_FOREIGN, 'portal (Bitbucket): the answer → ws/portal#60'),
          claim(PREFIXED_FOREIGN, 'ws/apps-infra: the test instance'),
        ],
      },
    ],
  }) as unknown as PlanRecord;

const wholeListing = (heads: string[]): MergedListing => ({ merged: new Set(heads), whole: true, kind: null, failed: false });

const world = (over: Partial<QueueWorld> = {}): QueueWorld => ({
  plans: async () => [plan()],
  claimedBranches: async () => new Set<string>(),
  mergedBranches: async () => wholeListing([]),
  prIndexRows: async () => [],
  viewLanded: async () => 'unknown',
  briefPresent: async () => true,
  sliceHasMerged: async () => false,
  subjectProven: async () => null,
  queuedHasLanded: async () => 'not-landed',
  workerAlive: async () => true,
  blocked: async () => false,
  refused: async () => false,
  remoteHead: async () => 'absent',
  commitSubjects: async () => ({ ok: true, value: [] }),
  now: () => 0,
  defaultBranch: async () => 'main',
  thisRepo: async () => THIS_REPO,
  foreignMerged: async () => new Set(['ws/portal#55']),
  alive: () => false,
  ...over,
});

const freeAgent = (session: string): AgentEntry =>
  ({
    session,
    resumeId: session,
    identity: 'manifest',
    branch: '',
    worktree: `/estate/.worktrees/${session}`,
    command: 'plot-worker-loop.sh',
    startedAt: '2026-12-01T08:00:00Z',
    pid: '4242',
    previousPid: '',
    relaunches: 0,
    attempts: 0,
    state: 'none',
  }) as AgentEntry;

describe('the hand-over queue never offers a slice of another repository', () => {
  it('queues no foreign slice, merged, open or unread', async () => {
    const readings = await readQueue([], world());

    const queued = readings.slices.map((s) => s.branch);
    expect(queued).not.toContain(MERGED_FOREIGN);
    expect(queued).not.toContain(OPEN_FOREIGN);
    expect(queued).not.toContain(UNKNOWN_FOREIGN);
    expect(queued).not.toContain(PREFIXED_FOREIGN);
  });

  it('counts a merged foreign slice merged for its wave, so the next local slice is claimable', async () => {
    const readings = await readQueue([], world());

    expect(readings.slices.find((s) => s.branch === LOCAL_NEXT)?.claimable).toBe(true);
  });

  it('keeps the next local slice held while the foreign slice has no merge on record', async () => {
    const readings = await readQueue([], world({ foreignMerged: async () => new Set<string>() }));

    expect(readings.slices.find((s) => s.branch === LOCAL_NEXT)?.claimable).toBe(false);
  });

  it('hands free agents only the local slice', async () => {
    const readings = await readQueue([], world());
    const match = matchQueue({
      ...readings,
      agents: ['a1', 'a2', 'a3'].map((session) => ({
        session,
        worktree: freeAgent(session).worktree,
        reading: { state: 'running' as const, branch: '', sliceHasMerged: false },
      })),
    });

    expect(match.assignments.map((a) => a.branch)).toEqual([LOCAL_NEXT]);
    expect(match.held.map((h) => h.branch)).toEqual([]);
  });

  it('asks no brief of a foreign slice, so a booked brief cannot move it into the queue', async () => {
    const asked: string[] = [];
    await readQueue([], world({
      briefPresent: async (branch) => {
        asked.push(branch);
        return true;
      },
    }));

    expect(asked).toEqual([LOCAL_NEXT]);
  });

  it('reads an arrow to another repository as foreign where this repository is unread', async () => {
    const readings = await readQueue([], world({ thisRepo: undefined }));

    expect(readings.slices.map((s) => s.branch)).toEqual([LOCAL_NEXT]);
  });
});
