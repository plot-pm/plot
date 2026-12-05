import { describe, expect, it } from 'vitest';

import type { PortResult } from '@plot-pm/domain';
import type { WorkflowShaRun } from '@plot-pm/domain/entities/build';
import { DEFAULT_BRANCH_VERSION, type DefaultBranchReading } from '@plot-pm/domain/entities/default-branch';
import type { Pr } from '@plot-pm/domain/entities/pr';
import { REPAIR_RECORD_VERSION, type RepairRecord } from '@plot-pm/domain/entities/repair-record';
import type { TicketRecord } from '@plot-pm/domain/entities/ticket-record';
import type { CandidateRuns } from '@plot-pm/domain/rules/default-branch';

import { repairRevertTick, type RevertWorld } from '../../src/shared/revert-start.js';

const T0 = Date.parse('2026-10-30T10:00:00.000Z');
const HOUR = 3_600_000;
const GREEN = 'g'.repeat(40);
const RED = 'r'.repeat(40);
const BREAKING = 'c'.repeat(40);
const SUBJECT = 'Merge pull request #41 from o/feature/the-thing';
const REVERT_BRANCH = 'bug/revert-41';
const REVERT_MERGE = 'm'.repeat(40);

const answered = <T>(value: T): PortResult<T> => ({ ok: true, value });

const reading = (over: Partial<DefaultBranchReading> = {}): DefaultBranchReading => ({
  v: DEFAULT_BRANCH_VERSION,
  branch: 'main',
  headSha: RED,
  head: 'red',
  settled: { sha: RED, state: 'red' },
  failingRuns: [],
  headSince: new Date(T0).toISOString(),
  askedAt: new Date(T0).toISOString(),
  at: new Date(T0).toISOString(),
  ...over,
});

const record = (over: Partial<RepairRecord> = {}): RepairRecord => ({
  v: REPAIR_RECORD_VERSION,
  branch: 'main',
  state: 'repairing',
  lastGreenSha: GREEN,
  firstRedSha: RED,
  redSince: new Date(T0).toISOString(),
  candidates: [{ sha: BREAKING, subject: SUBJECT }],
  rerun: 'asked',
  preRevertRerun: 'none',
  attempt: { branch: 'bug/main-repair-gggggggggggg' },
  repairPr: 5,
  at: new Date(T0).toISOString(),
  ...over,
});

const run = (sha: string, conclusion: string | null, startedAt = ''): WorkflowShaRun => ({
  sha,
  workflow: 'CI',
  status: conclusion === null ? 'in_progress' : 'completed',
  conclusion,
  url: '',
  startedAt,
});

/** The last green SHA's own runs, which concluded before the episode opened. */
const OLD_GREEN_START = new Date(T0 - HOUR).toISOString();

/** A PR as `prState` answers it: no `pr-state` path reports the head branch, so `head` is `''`. */
const pr = (over: Partial<Pr> = {}): Pr => ({
  number: 9,
  repo: '',
  head: '',
  base: 'main',
  state: 'OPEN',
  mergedAt: null,
  mergeCommit: '',
  draft: false,
  mergeable: 'unknown',
  review: '',
  checks: 'pending',
  failingChecks: [],
  url: '',
  author: '',
  headSha: 'd'.repeat(40),
  ...over,
});

const REVERTED_PLAN = 'docs/plans/2026-10-29-the-thing-is-planned.md';

interface Rigging {
  now: number;
  reading: DefaultBranchReading | null;
  runs: Map<string, readonly WorkflowShaRun[]>;
  prs: Map<string | number, Pr | null>;
  revert: 'reverted' | 'conflict';
  claim: 'won' | 'lost' | 'failed';
  desk: string | null;
  onMain: 'yes' | 'no' | 'unknown';
  reverted: boolean;
  reviewFailed: boolean;
  ticket: TicketRecord | 'none';
  descends: 'yes' | 'no' | 'unknown';
  settledHasRevert: 'yes' | 'no' | 'unknown';
  /** How the last green SHA's new attempt concludes once a full re-run is asked. */
  greenRerun: 'success' | 'failure';
  /** Where true, every candidate read fails. */
  candidateFails: boolean;
  /** A candidate's own folded runs by sha; red where absent. */
  candidateRuns: Map<string, CandidateRuns>;
  /** The candidates that change only Plot's data, by sha. */
  candidatePlotData: Set<string>;
  /** Where true, the next desk is not made. */
  deskFails: boolean;
  /** Where true, a review start is refused (another review holds the one slot). */
  reviewRefused: boolean;
  /** The checks a PR reads where they are not asked for: Bitbucket under Jenkins answers `unknown`. */
  checksWithout: 'as-set' | 'unknown';
  /** Where false, `rerunAll` is refused. */
  rerunAccepted: boolean;
  /** Whether the release controller gives up a claim it is asked about. */
  released: boolean;
}

const rig = (initial: RepairRecord, now = T0 + 2 * HOUR) => {
  let file: RepairRecord | null = initial;
  let ticket: TicketRecord | 'none';
  const calls: string[] = [];
  const notes: string[] = [];
  const opened: { title: string; body: string; labels: readonly string[] }[] = [];
  const state: Rigging = {
    now,
    reading: reading(),
    runs: new Map([
      [RED, [run(RED, 'failure')]],
      [GREEN, [run(GREEN, 'success', OLD_GREEN_START)]],
      [BREAKING, [run(BREAKING, 'failure')]],
    ]),
    prs: new Map(),
    revert: 'reverted',
    claim: 'won',
    desk: null,
    onMain: 'yes',
    reverted: false,
    reviewFailed: false,
    ticket: 'none',
    descends: 'yes',
    settledHasRevert: 'no',
    greenRerun: 'success',
    candidateFails: false,
    candidateRuns: new Map(),
    candidatePlotData: new Set(),
    deskFails: false,
    reviewRefused: false,
    checksWithout: 'as-set',
    rerunAccepted: true,
    released: true,
  };
  const started: string[] = [];
  ticket = state.ticket;
  const world: RevertWorld = {
    reading: async () => state.reading,
    repair: {
      read: async () => answered(file),
      write: async (next) => {
        file = next;
        calls.push(`write:${next.state}`);
        return answered(undefined);
      },
    },
    refs: {
      contains: async (a) =>
        a === BREAKING ? answered(state.onMain) : a === REVERT_MERGE ? answered(state.settledHasRevert) : answered(state.descends),
      defaultBranch: async () => answered('main'),
    },
    build: {
      runsForSha: async (_branch, sha) => answered(state.runs.get(sha) ?? []),
      // A full re-run starts a new attempt of every run; a failed-only re-run of a green SHA would start none.
      rerunAll: async (_branch, sha) => {
        calls.push(`rerun:${sha === GREEN ? 'green' : 'red'}`);
        if (!state.rerunAccepted) return { ok: false, why: 'failed' };
        state.runs.set(sha, [run(sha, state.greenRerun, new Date(state.now).toISOString())]);
        return answered(null);
      },
    },
    host: {
      prState: async (key, opts) => {
        const found = state.prs.get(key) ?? null;
        if (found === null || opts?.withChecks === true || state.checksWithout === 'as-set') return answered(found);
        return answered({ ...found, checks: 'unknown' });
      },
      prCreate: async (input) => {
        calls.push(`pr-create:${input.head ?? ''}`);
        state.prs.set(input.head ?? '', pr());
        return answered('https://example/pull/9');
      },
      prClose: async (number) => {
        calls.push(`pr-close:${number}`);
        return answered(undefined);
      },
    },
    revert: {
      isReverted: async (_sha, ref) => answered(ref === 'main' || ref === 'origin/main' ? false : state.reverted),
      revertCommit: async () => {
        calls.push('revert-commit');
        if (state.revert === 'reverted') state.reverted = true;
        return answered(state.revert);
      },
    },
    revertedFacts: async () => ({ branch: 'feature/the-thing', plan: REVERTED_PLAN }),
    candidate: async (commit) =>
      state.candidateFails
        ? null
        : {
            ...commit,
            prMerged: true,
            hostMergeCommit: commit.sha,
            runs: state.candidateRuns.get(commit.sha) ?? ('red' as const),
            touchesState: false,
            plotDataOnly: state.candidatePlotData.has(commit.sha),
          },
    baseSha: async () => 'b'.repeat(40),
    claim: async () => {
      calls.push('claim');
      return state.claim;
    },
    release: async (branch, localEvidence) => {
      calls.push(`release:${branch}:${localEvidence === true ? 'claim-only' : 'unknown'}`);
      return { released: state.released, detail: state.released ? 'released' : 'a file-changing commit' };
    },
    deskOf: async () => state.desk,
    makeDesk: async () => {
      calls.push('desk');
      if (state.deskFails) return null;
      state.desk = '/desk/revert';
      return state.desk;
    },
    push: async () => {
      calls.push('push');
      return true;
    },
    reviewFailed: async () => state.reviewFailed,
    reviewStarted: async (n, head) => started.includes(`${n}@${head}`),
    startReview: async (n, head) => {
      calls.push(`review:${n}`);
      if (state.reviewRefused) return false;
      started.push(`${n}@${head}`);
      return true;
    },
    tickets: {
      read: async () => answered(ticket),
      write: async (_n, next) => {
        ticket = next;
        calls.push(`ticket:${next.ticket}`);
        return answered(undefined);
      },
      clear: async () => {
        ticket = 'none';
        return answered(undefined);
      },
    },
    tracker: {
      issueOpen: async (input) => {
        opened.push(input);
        return answered({ outcome: 'opened' as const, id: 'T-1' });
      },
      issueComment: async () => answered({ outcome: 'commented' as const }),
    },
    notify: async (message) => {
      notes.push(message);
    },
    slot: async (call) => call(),
    now: () => state.now,
    checksWaitMs: 100 * HOUR,
    mainRepairBoundMs: HOUR,
    checks: ['CI'],
  };
  return { world, stored: () => file, calls, notes, opened, set: (patch: Partial<Rigging>) => Object.assign(state, patch), state };
};

describe('repairRevertTick — the arc to an open revert PR', () => {
  it('re-runs the last green SHA once, then opens the revert PR after it reads green', async () => {
    const r = rig(record());
    expect(await repairRevertTick(r.world)).toBe('rerun-asked');
    expect(r.stored()).toMatchObject({ state: 'reverting', preRevertRerun: 'asked' });
    r.set({ now: r.state.now + 30 * 60_000 });
    expect(await repairRevertTick(r.world)).toBe('revert-opened');
    const order = ['claim', 'desk', 'revert-commit', 'push', `pr-create:${REVERT_BRANCH}`, 'review:9'];
    expect(order.map((step) => r.calls.indexOf(step))).toEqual([...order.map((step) => r.calls.indexOf(step))].sort((x, y) => x - y));
    expect(order.every((step) => r.calls.includes(step))).toBe(true);
    expect(r.calls.indexOf('claim')).toBeLessThan(r.calls.indexOf('revert-commit'));
    expect(r.calls).toContain('review:9');
    expect(r.stored()).toMatchObject({ revertPr: 9 });
  });
});

describe('repairRevertTick — the second look at the red', () => {
  const LATER = 'l'.repeat(40);
  const later = () => reading({ headSha: LATER, settled: { sha: LATER, state: 'red' } });

  it('opens no revert PR when the first red SHA re-runs green and the settled SHA reads red', async () => {
    const r = rig(record());
    r.set({ reading: later() });
    r.state.runs.set(LATER, [run(LATER, 'failure')]);
    expect(await repairRevertTick(r.world)).toBe('rerun-asked');
    r.state.runs.set(RED, [run(RED, 'success')]);
    r.set({ now: r.state.now + 30 * 60_000 });
    expect(await repairRevertTick(r.world)).toBe('held');
    expect(r.calls).not.toContain('claim');
    expect(r.stored()?.revertPr).toBeUndefined();
  });

  it('opens no revert PR when the settled SHA no longer reads red on a second look', async () => {
    const r = rig(record());
    r.set({ reading: later() });
    r.state.runs.set(LATER, [run(LATER, 'failure')]);
    expect(await repairRevertTick(r.world)).toBe('rerun-asked');
    r.state.runs.set(LATER, [run(LATER, 'success')]);
    r.set({ now: r.state.now + 30 * 60_000 });
    expect(await repairRevertTick(r.world)).toBe('held');
    expect(r.calls).not.toContain('claim');
  });

  it.each(['pending', 'unknown', 'success'] as const)('holds and starts no desk where the named candidate reads %s on the second look', async (outcome) => {
    const r = rig(record());
    expect(await repairRevertTick(r.world)).toBe('rerun-asked');
    r.state.runs.set(BREAKING, outcome === 'success' ? [run(BREAKING, 'success')] : outcome === 'pending' ? [run(BREAKING, null)] : []);
    r.set({ now: r.state.now + 30 * 60_000 });
    expect(await repairRevertTick(r.world)).toBe('held');
    expect(r.calls).not.toContain('claim');
    expect(r.stored()?.revertPr).toBeUndefined();
  });

  it('holds, and does not exhaust, where the first non-green candidate is pending', async () => {
    const r = rig(record());
    expect(await repairRevertTick(r.world)).toBe('rerun-asked');
    r.state.candidateRuns.set(BREAKING, 'pending');
    r.set({ now: r.state.now + 30 * 60_000 });
    expect(await repairRevertTick(r.world)).toBe('held');
    expect(r.stored()?.state).not.toBe('exhausted');
    expect(r.calls).not.toContain('claim');
  });

  it('stops reading candidates at the first that is not green', async () => {
    const OLDER = 'o'.repeat(40);
    const r = rig(record({ candidates: [{ sha: BREAKING, subject: SUBJECT }, { sha: OLDER, subject: 'Older (#4)' }] }));
    const asked: string[] = [];
    const inner = r.world.candidate;
    r.world.candidate = async (commit) => { asked.push(commit.sha); return inner(commit); };
    expect(await repairRevertTick(r.world)).toBe('rerun-asked');
    asked.length = 0;
    r.set({ now: r.state.now + 30 * 60_000 });
    await repairRevertTick(r.world);
    expect(asked).toEqual([OLDER]);
  });

  it('reads past a cancelled bookkeeping candidate and reverts the red one after it', async () => {
    const BOOKING = 'k'.repeat(40);
    const r = rig(record({ candidates: [{ sha: BREAKING, subject: SUBJECT }, { sha: BOOKING, subject: 'plot: book the brief and plan start for x' }] }));
    r.state.candidateRuns.set(BOOKING, 'cancelled');
    r.state.candidatePlotData.add(BOOKING);
    const asked: string[] = [];
    const inner = r.world.candidate;
    r.world.candidate = async (commit) => { asked.push(commit.sha); return inner(commit); };
    expect(await repairRevertTick(r.world)).toBe('rerun-asked');
    expect(asked).toEqual([BOOKING, BREAKING]);
    r.set({ now: r.state.now + 30 * 60_000 });
    expect(await repairRevertTick(r.world)).toBe('revert-opened');
    expect(r.stored()).toMatchObject({ revertedPr: 41, revertPr: 9 });
    expect(r.stored()?.cancelledSha).toBeUndefined();
  });

  it('reads past a run-less bookkeeping candidate and reverts the red PR merge after it', async () => {
    const RECORD = 'k'.repeat(40);
    const r = rig(record({ candidates: [{ sha: BREAKING, subject: SUBJECT }, { sha: RECORD, subject: 'plot: record the repair for x' }] }));
    r.state.candidateRuns.set(RECORD, 'none');
    r.state.candidatePlotData.add(RECORD);
    const asked: string[] = [];
    const inner = r.world.candidate;
    r.world.candidate = async (commit) => { asked.push(commit.sha); return inner(commit); };
    expect(await repairRevertTick(r.world)).toBe('rerun-asked');
    expect(asked).toEqual([RECORD, BREAKING]);
    r.set({ now: r.state.now + 30 * 60_000 });
    expect(await repairRevertTick(r.world)).toBe('revert-opened');
    expect(r.stored()).toMatchObject({ revertedPr: 41, revertPr: 9 });
  });

  it('holds on a run-less candidate that changes code, never reverting the red PR merge after it', async () => {
    const CODE = 'k'.repeat(40);
    const r = rig(record({ candidates: [{ sha: BREAKING, subject: SUBJECT }, { sha: CODE, subject: 'Direct code push' }] }));
    r.state.candidateRuns.set(CODE, 'none');
    const asked: string[] = [];
    const inner = r.world.candidate;
    r.world.candidate = async (commit) => { asked.push(commit.sha); return inner(commit); };
    const first = await repairRevertTick(r.world);
    expect(asked).toEqual([CODE]);
    r.set({ now: r.state.now + 30 * 60_000 });
    await repairRevertTick(r.world);
    expect(r.calls).not.toContain('revert-commit');
    expect(r.stored()?.revertPr).toBeUndefined();
    expect(first).not.toBe('revert-opened');
  });

  it('holds on a bookkeeping candidate whose runs fold to unknown, never reverting the red PR merge after it', async () => {
    const RECORD = 'k'.repeat(40);
    const r = rig(record({ candidates: [{ sha: BREAKING, subject: SUBJECT }, { sha: RECORD, subject: 'plot: record the repair for x' }] }));
    r.state.candidateRuns.set(RECORD, 'unknown');
    r.state.candidatePlotData.add(RECORD);
    const asked: string[] = [];
    const inner = r.world.candidate;
    r.world.candidate = async (commit) => { asked.push(commit.sha); return inner(commit); };
    await repairRevertTick(r.world);
    expect(asked).toEqual([RECORD]);
    r.set({ now: r.state.now + 30 * 60_000 });
    await repairRevertTick(r.world);
    expect(r.calls).not.toContain('revert-commit');
    expect(r.stored()?.revertPr).toBeUndefined();
  });

  it('opens the revert PR when both SHAs read red', async () => {
    const r = rig(record());
    r.set({ reading: later() });
    r.state.runs.set(LATER, [run(LATER, 'failure')]);
    expect(await repairRevertTick(r.world)).toBe('rerun-asked');
    r.set({ now: r.state.now + 30 * 60_000 });
    expect(await repairRevertTick(r.world)).toBe('revert-opened');
  });

  it('closes no PR while the settled reading is red', async () => {
    const r = rig(record({ state: 'idle', rerun: 'asked' }));
    r.set({ reading: later() });
    r.state.runs.set(RED, [run(RED, 'success')]);
    r.state.runs.set(LATER, [run(LATER, 'failure')]);
    expect(await repairRevertTick(r.world)).not.toBe('closed');
    expect(r.calls.filter((c) => c.startsWith('pr-close'))).toEqual([]);
    expect(r.stored()?.state).toBe('idle');
  });
});

describe('repairRevertTick — the last green re-run', () => {
  it('asks a full re-run and exhausts when the new attempt of the last green SHA reads red', async () => {
    const r = rig(record());
    r.set({ greenRerun: 'failure' });
    expect(await repairRevertTick(r.world)).toBe('rerun-asked');
    expect(r.calls).toContain('rerun:green');
    r.set({ now: r.state.now + 30 * 60_000 });
    expect(await repairRevertTick(r.world)).toBe('exhausted');
    expect(r.notes[0]).toContain('the last green SHA reads red on a re-run');
    expect(r.calls).not.toContain('claim');
  });

  it('never reverts on the old green attempt where the re-run started no new one', async () => {
    const r = rig(record());
    // A failed-only re-run of a green SHA re-runs nothing: the old runs stay.
    r.world.build.rerunAll = async () => answered(null);
    expect(await repairRevertTick(r.world)).toBe('rerun-asked');
    r.set({ now: r.state.now + 30 * 60_000 });
    expect(await repairRevertTick(r.world)).toBe('awaiting-rerun');
    expect(r.calls).not.toContain('claim');
    expect(r.stored()?.revertPr).toBeUndefined();
  });
});

describe('repairRevertTick — a failed read holds', () => {
  it('holds, and does not exhaust, where a candidate commit could not be read', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked' }));
    r.state.runs.set(GREEN, [run(GREEN, 'success', new Date(T0 + 2 * HOUR).toISOString())]);
    r.set({ candidateFails: true, now: T0 + 3 * HOUR });
    expect(await repairRevertTick(r.world)).toBe('held');
    expect(r.stored()?.state).toBe('reverting');
    expect(r.notes).toHaveLength(0);
    r.set({ candidateFails: false });
    expect(await repairRevertTick(r.world)).toBe('revert-opened');
  });

  it('makes the desk on a later pass after a won claim, without a second claim', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked' }));
    r.state.runs.set(GREEN, [run(GREEN, 'success', new Date(T0 + 2 * HOUR).toISOString())]);
    r.set({ deskFails: true, now: T0 + 3 * HOUR });
    expect(await repairRevertTick(r.world)).toBe('held');
    expect(r.stored()).toMatchObject({ state: 'reverting', revertClaim: 'won' });
    // The claim branch now exists on origin: a second claim would lose.
    r.set({ deskFails: false, claim: 'lost', now: r.state.now + 2 * 60_000 });
    expect(await repairRevertTick(r.world)).toBe('revert-opened');
    expect(r.calls.filter((c) => c === 'claim')).toHaveLength(1);
    expect(r.stored()).toMatchObject({ revertPr: 9, revertClaim: 'won' });
  });
});

describe('repairRevertTick — the revert PR', () => {
  it('asks for the checks, so a red revert PR on Bitbucket under Jenkins exhausts', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked', revertPr: 9 }));
    r.set({ checksWithout: 'unknown' });
    r.state.prs.set(9, pr({ checks: 'failing' }));
    expect(await repairRevertTick(r.world)).toBe('exhausted');
  });

  it('reads the revert PR red from its CI checks, so plot/main alone does not exhaust', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked', revertPr: 9 }));
    r.state.prs.set(9, pr({ checks: 'failing', ciChecks: 'green' }));
    expect(await repairRevertTick(r.world)).not.toBe('exhausted');
    r.state.prs.set(9, pr({ checks: 'failing', ciChecks: 'failing' }));
    expect(await repairRevertTick(r.world)).toBe('exhausted');
  });

  it('creates the revert PR inside a host slot', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked' }));
    r.state.runs.set(GREEN, [run(GREEN, 'success', new Date(T0 + 2 * HOUR).toISOString())]);
    r.set({ now: T0 + 3 * HOUR });
    let inSlot = false;
    const create = r.world.host.prCreate;
    r.world.slot = async (call) => {
      inSlot = true;
      try {
        return await call();
      } finally {
        inSlot = false;
      }
    };
    r.world.host.prCreate = async (input) => {
      r.calls.push(`pr-create-in-slot:${inSlot}`);
      return create(input);
    };
    expect(await repairRevertTick(r.world)).toBe('revert-opened');
    expect(r.calls).toContain('pr-create-in-slot:true');
  });

  it('starts the review again on a later pass where the first start was refused', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked' }));
    r.state.runs.set(GREEN, [run(GREEN, 'success', new Date(T0 + 2 * HOUR).toISOString())]);
    r.set({ reviewRefused: true, now: T0 + 3 * HOUR });
    expect(await repairRevertTick(r.world)).toBe('revert-opened');
    expect(r.calls.filter((c) => c === 'review:9')).toHaveLength(1);
    r.state.prs.set(9, pr());
    r.set({ reviewRefused: false });
    expect(await repairRevertTick(r.world)).toBe('awaiting-revert');
    expect(r.calls.filter((c) => c === 'review:9')).toHaveLength(2);
    expect(await repairRevertTick(r.world)).toBe('awaiting-revert');
    expect(r.calls.filter((c) => c === 'review:9')).toHaveLength(2);
  });
});

describe('repairRevertTick — the bounds and the claim', () => {
  const PAST = T0 + HOUR + 100 * HOUR;

  it('measures the repair bound from the attempt’s startedAt, not from redSince', async () => {
    const startedAt = T0 + 90 * 60_000;
    const r = rig(record({ attempt: { branch: 'bug/main-repair-gggggggggggg', startedAt: new Date(startedAt).toISOString() } }));
    r.set({ reading: reading({ askedAt: new Date(r.state.now).toISOString() }) });
    expect(await repairRevertTick(r.world)).not.toBe('rerun-asked');
    expect(r.stored()).toMatchObject({ state: 'repairing', preRevertRerun: 'none' });
    r.set({ now: startedAt + HOUR, reading: reading({ askedAt: new Date(startedAt + HOUR).toISOString() }) });
    expect(await repairRevertTick(r.world)).toBe('rerun-asked');
  });

  it('exhausts once, with one notification, where the last green re-run never shows a new attempt within Checks wait', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked' }));
    r.set({ now: PAST - 60_000, reading: reading({ askedAt: new Date(PAST - 60_000).toISOString() }) });
    expect(await repairRevertTick(r.world)).toBe('awaiting-rerun');
    r.set({ now: PAST, reading: reading({ askedAt: new Date(PAST).toISOString() }) });
    expect(await repairRevertTick(r.world)).toBe('exhausted');
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toContain('did not settle within Checks wait');
    expect(await repairRevertTick(r.world)).toBe('none');
    expect(r.notes).toHaveLength(1);
  });

  it('exhausts where the re-run of the last green SHA is still refused at the bound', async () => {
    const r = rig(record());
    r.set({ rerunAccepted: false });
    expect(await repairRevertTick(r.world)).toBe('held');
    r.set({ now: PAST, reading: reading({ askedAt: new Date(PAST).toISOString() }) });
    expect(await repairRevertTick(r.world)).toBe('exhausted');
    expect(r.notes).toHaveLength(1);
  });

  it('records a lost claim once and never pushes another claim this episode', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked' }));
    r.state.runs.set(GREEN, [run(GREEN, 'success', new Date(T0 + 2 * HOUR).toISOString())]);
    r.set({ claim: 'lost', now: T0 + 3 * HOUR });
    expect(await repairRevertTick(r.world)).toBe('claim-lost');
    expect(r.stored()).toMatchObject({ state: 'reverting', revertClaim: 'lost' });
    r.set({ now: T0 + 3 * HOUR + 12 * 60_000 });
    expect(await repairRevertTick(r.world)).toBe('claim-lost');
    expect(r.calls.filter((c) => c === 'claim')).toHaveLength(1);
  });

  it('reports a hold on a stale reading as held, not as a re-run wait', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked' }));
    r.world.checksWaitMs = HOUR;
    r.set({ now: T0 + 2 * HOUR, reading: reading({ askedAt: new Date(T0).toISOString() }) });
    expect(await repairRevertTick(r.world)).toBe('held');
  });
});

describe('repairRevertTick — exhausted', () => {
  it('ends a conflicting revert at exhausted with one notification and no second attempt', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked' }));
    r.state.runs.set(GREEN, [run(GREEN, 'success', new Date(T0 + 2 * HOUR).toISOString())]);
    r.set({ revert: 'conflict', now: T0 + 3 * HOUR });
    expect(await repairRevertTick(r.world)).toBe('exhausted');
    expect(r.stored()?.state).toBe('exhausted');
    expect(await repairRevertTick(r.world)).toBe('none');
    expect(r.notes).toHaveLength(1);
    expect(r.calls.filter((c) => c === 'revert-commit')).toHaveLength(1);
  });

  it('ends at exhausted where the picker answers unknown', async () => {
    const r = rig(record({ candidates: [] }));
    expect(await repairRevertTick(r.world)).toBe('exhausted');
    expect(r.notes).toHaveLength(1);
    expect(r.calls).not.toContain('claim');
  });

  it('ends at exhausted past the bound where a code candidate has a cancelled run, and names it', async () => {
    const r = rig(record());
    r.state.candidateRuns.set(BREAKING, 'cancelled');
    expect(await repairRevertTick(r.world)).toBe('exhausted');
    expect(r.stored()).toMatchObject({ state: 'exhausted', cancelledSha: BREAKING });
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toContain(`${BREAKING.slice(0, 12)} has a cancelled CI run`);
    expect(r.calls).not.toContain('claim');
  });

  it('writes no cancelledSha where the picker answers unknown', async () => {
    const r = rig(record({ candidates: [] }));
    expect(await repairRevertTick(r.world)).toBe('exhausted');
    expect(r.stored()?.cancelledSha).toBeUndefined();
  });

  it('keeps the episode open while the revert PR is open, and exhausts on a red one or a HIGH', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked', revertPr: 9 }));
    r.state.prs.set(9, pr());
    expect(await repairRevertTick(r.world)).toBe('awaiting-revert');
    r.state.prs.set(9, pr({ checks: 'failing' }));
    expect(await repairRevertTick(r.world)).toBe('exhausted');
    expect(r.notes).toHaveLength(1);

    const high = rig(record({ state: 'reverting', preRevertRerun: 'asked', revertPr: 9 }));
    high.state.prs.set(9, pr());
    high.set({ reviewFailed: true });
    expect(await repairRevertTick(high.world)).toBe('exhausted');
  });

  it('awaits a merged revert until the settled commit contains it, then exhausts if main still reads red', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked', revertPr: 9 }));
    r.state.prs.set(9, pr({ state: 'MERGED', mergeCommit: REVERT_MERGE }));
    r.set({ reading: reading({ headSha: REVERT_MERGE, head: 'pending' }), settledHasRevert: 'no' });
    expect(await repairRevertTick(r.world)).toBe('awaiting-revert');
    expect(r.stored()?.state).toBe('reverting');
    expect(r.notes).toHaveLength(0);

    const after = 'n'.repeat(40);
    r.set({ reading: reading({ headSha: after, settled: { sha: after, state: 'red' } }), settledHasRevert: 'yes' });
    expect(await repairRevertTick(r.world)).toBe('exhausted');
    expect(r.stored()?.state).toBe('exhausted');
    expect(r.notes).toHaveLength(1);
  });

  it('holds a merged revert whose merge commit cannot be read against the settled commit', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked', revertPr: 9 }));
    r.state.prs.set(9, pr({ state: 'MERGED', mergeCommit: REVERT_MERGE }));
    r.set({ settledHasRevert: 'unknown' });
    expect(await repairRevertTick(r.world)).toBe('held');
    expect(r.stored()?.state).toBe('reverting');
  });
});

describe('repairRevertTick — close-prs', () => {
  it('closes the open fix PR and the open revert PR the record names', async () => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked', revertPr: 9 }));
    r.set({ reading: reading({ headSha: 'n'.repeat(40), head: 'green', settled: { sha: 'n'.repeat(40), state: 'green' } }) });
    r.state.prs.set(5, pr({ number: 5, head: 'bug/main-repair-gggggggggggg' }));
    r.state.prs.set(9, pr());
    expect(await repairRevertTick(r.world)).toBe('closed');
    expect(r.calls).toContain('pr-close:5');
    expect(r.calls).toContain('pr-close:9');
    expect(r.stored()?.state).toBe('done');
  });

  it('writes a ticket from the recorded reverted PR, branch and plan after a merged revert, and notifies once', async () => {
    const r = rig(
      record({
        state: 'reverting',
        preRevertRerun: 'asked',
        revertPr: 9,
        revertedPr: 41,
        revertedBranch: 'feature/the-thing',
        revertedPlan: REVERTED_PLAN,
      }),
    );
    r.set({ reading: reading({ headSha: 'n'.repeat(40), head: 'green', settled: { sha: 'n'.repeat(40), state: 'green' } }) });
    // As every real `pr-state` path answers: no head branch on the merged revert PR.
    r.state.prs.set(9, pr({ state: 'MERGED' }));
    expect(await repairRevertTick(r.world)).toBe('closed');
    expect(r.calls).toContain('ticket:pending');
    expect(r.calls).toContain('ticket:opened');
    expect(r.opened).toHaveLength(1);
    expect(r.opened[0]?.labels).toContain('ai-generated');
    expect(r.opened[0]?.body).toContain('Reverted PR: #41');
    expect(r.opened[0]?.body).toContain('Branch: feature/the-thing');
    expect(r.opened[0]?.body).toContain(`Plan: ${REVERTED_PLAN}`);
    expect(r.calls).not.toContain('pr-close:9');
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toContain('PR #41 is reverted');
    expect(r.notes[0]).toContain(REVERTED_PLAN);
  });
});

describe('repairRevertTick — releasing the ended attempt', () => {
  const GREEN_NOW = { headSha: 'n'.repeat(40), head: 'green' as const, settled: { sha: 'n'.repeat(40), state: 'green' as const } };
  const BRANCH = 'bug/main-repair-gggggggggggg';
  const releases = (r: ReturnType<typeof rig>) => r.calls.filter((call) => call.startsWith('release:'));
  const closing = (over: Partial<RepairRecord>) => {
    const r = rig(record({ state: 'reverting', preRevertRerun: 'asked', revertPr: 9, ...over }));
    r.set({ reading: reading(GREEN_NOW) });
    r.state.prs.set(9, pr());
    return r;
  };

  it('releases the ended attempt branch once, with claim-only evidence, and writes done first', async () => {
    const r = closing({ attempt: { branch: BRANCH, outcome: 'ended' } });
    expect(await repairRevertTick(r.world)).toBe('closed');
    expect(releases(r)).toEqual([`release:${BRANCH}:claim-only`]);
    expect(r.calls.indexOf('write:done')).toBeLessThan(r.calls.indexOf(`release:${BRANCH}:claim-only`));
  });

  it.each([
    ['lost', { branch: BRANCH, outcome: 'lost' as const }],
    ['start-failed', { branch: BRANCH, outcome: 'start-failed' as const }],
    ['no outcome', { branch: BRANCH }],
  ])('releases nothing for an attempt with outcome: %s', async (_name, attempt) => {
    const r = closing({ attempt });
    expect(await repairRevertTick(r.world)).toBe('closed');
    expect(releases(r)).toEqual([]);
  });

  it('releases nothing where the attempt branch is not the last green SHA\'s repair branch', async () => {
    const r = closing({ attempt: { branch: 'bug/main-repair-aaaaaaaaaaaa', outcome: 'ended' } });
    expect(await repairRevertTick(r.world)).toBe('closed');
    expect(releases(r)).toEqual([]);
  });

  it('keeps the record done and returns closed when the release is refused', async () => {
    const r = closing({ attempt: { branch: BRANCH, outcome: 'ended' } });
    r.set({ released: false });
    const lines: string[] = [];
    expect(await repairRevertTick(r.world, (line) => lines.push(line))).toBe('closed');
    expect(r.stored()?.state).toBe('done');
    expect(lines.join('\n')).toContain('a file-changing commit');
  });

  it('keeps the record done and returns closed when the release throws', async () => {
    const r = closing({ attempt: { branch: BRANCH, outcome: 'ended' } });
    r.world.release = async () => {
      throw new Error('boom');
    };
    const lines: string[] = [];
    expect(await repairRevertTick(r.world, (line) => lines.push(line))).toBe('closed');
    expect(r.stored()?.state).toBe('done');
    expect(lines.join('\n')).toContain('boom');
  });

  it('releases nothing on the pass after done', async () => {
    const r = closing({ attempt: { branch: BRANCH, outcome: 'ended' } });
    await repairRevertTick(r.world);
    expect(releases(r)).toHaveLength(1);
    expect(await repairRevertTick(r.world)).toBe('none');
    expect(releases(r)).toHaveLength(1);
  });
});

describe('repairRevertTick — the anti-goal', () => {
  it('completes inside Main repair bound plus one re-run, one review and one merge round while the head moves every 12 minutes', async () => {
    const r = rig(record({ state: 'repairing' }), T0);
    const MIN = 60_000;
    const outcomes: string[] = [];
    let merged = false;
    let tick = 0;
    for (let minute = 0; minute <= 400 && r.stored()?.state !== 'done' && r.stored()?.state !== 'exhausted'; minute += 12) {
      tick += 1;
      const now = T0 + minute * MIN;
      // The head moves every tick. A bundle-bot push lands on every other tick, so the head is ahead of the settled SHA
      // on those and level with it on the rest; the settled SHA is a new red commit of the same episode each time.
      const settledSha = String(tick).padStart(40, 'e');
      const botAhead = tick % 2 === 1;
      r.state.runs.set(settledSha, [run(settledSha, 'failure')]);
      r.state.prs.set(41, pr({ number: 41, head: 'feature/the-thing', state: 'MERGED' }));
      const revertPr = r.stored()?.revertPr;
      // The revert merges one tick before its merge commit settles: on that tick the settled SHA is still red.
      const settledGreen = merged;
      if (revertPr !== undefined && minute >= 60 + 20 + 30 + 20) {
        merged = true;
        r.state.prs.set(revertPr, pr({ number: revertPr, state: 'MERGED', mergeCommit: REVERT_MERGE }));
      }
      r.set({
        now,
        reading: settledGreen
          ? reading({ headSha: 'n'.repeat(40), head: 'green', settled: { sha: 'n'.repeat(40), state: 'green' }, askedAt: new Date(now).toISOString() })
          : reading({
              headSha: botAhead ? 'f'.repeat(40) : settledSha,
              settled: { sha: settledSha, state: 'red' },
              askedAt: new Date(now).toISOString(),
            }),
      });
      outcomes.push(await repairRevertTick(r.world));
    }
    expect(r.stored()?.state).toBe('done');
    expect(r.stored()).toMatchObject({ revertedPr: 41, revertedBranch: 'feature/the-thing', revertedPlan: REVERTED_PLAN });
    expect(r.opened).toHaveLength(1);
    expect(r.opened[0]?.body).toContain(`Plan: ${REVERTED_PLAN}`);
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toContain('PR #41 is reverted');
    expect(r.calls.filter((c) => c === 'revert-commit')).toHaveLength(1);
    expect(r.calls.filter((c) => c === 'rerun:green')).toHaveLength(1);
    expect(outcomes).toContain('revert-opened');
    expect(outcomes).toContain('awaiting-revert');
    expect(tick * 12 * MIN).toBeLessThanOrEqual(HOUR + 20 * MIN + 30 * MIN + 30 * MIN + 12 * MIN * 3);
  });
});
