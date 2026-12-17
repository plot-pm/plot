import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { releaseHoldPersonAt } from '../src/adapters/release-hold-person/release-hold-person-file.ts';
import type { DefaultBranchReading } from '../src/entities/default-branch.ts';
import type { Pr } from '../src/entities/pr.ts';
import type { PrIndexRow } from '../src/entities/pr-index.ts';
import { decodeReleaseHoldPerson, type ReleaseHoldPersonRecord } from '../src/entities/release-hold-person.ts';
import type { ReleaseHoldRecord } from '../src/entities/release-hold.ts';
import { answered, failed } from '../src/port-result.ts';
import type { ReleaseHoldPersonStore } from '../src/ports/release-hold-person.ts';
import {
  passkeyOriginReason,
  releaseHoldView,
  releaseHoldStatus,
  releaseWaitingOf,
  releaseHoldRowLine,
  releaseHoldWaitingLine,
  releaseLiftTarget,
  releasePersonHold,
  releaseRowOf,
  RELEASE_HOLD_ENDING_STAGES,
} from '../src/rules/release-hold-person.ts';
import { releaseHoldable, releaseStage, type ReleaseStage } from '../src/rules/release-prepare.ts';
import type { RepairMergeReading } from '../src/rules/repair-pr.ts';
import { advanceReleaseHold, autoReleaseHold, releaseWaiting, RELEASE_HOLD_PASS_MS } from '../src/rules/release-hold.ts';
import { mergeArm, type SlicePrNextReadings } from '../src/rules/slice-pr-next.ts';
import { merge, mergeAt, type MergePorts, type MergeReadings } from '../src/workflows/merge.ts';
import { releaseHoldAt, releaseHoldLiftAt, releaseHoldMessage, type ReleaseHoldPorts } from '../src/workflows/release-hold.ts';
import type { PrHoldPersonStore } from '../src/ports/pr-hold-person.ts';

/** A PR hold store with no file for any PR: it holds nothing. */
const NO_PR_HOLD: PrHoldPersonStore = { read: async () => ({ ok: true, value: { kind: 'absent' } }), write: async () => ({ ok: true, value: undefined }) };

const WAIT = 3_600_000;
const RELEASE_HEAD = 'e150fd7c1'.padEnd(40, '0');
const NEXT_HEAD = 'a232b0959'.padEnd(40, '0');
const SLICE_HEAD = 'a'.repeat(40);
const MAIN_TIP = 'c'.repeat(40);
const HOLD_AT = '2026-11-26T20:31:00.000Z';
const T = Date.parse(HOLD_AT);

const releaseRow = (over: Partial<PrIndexRow> = {}): PrIndexRow => ({
  number: 3719,
  head: 'changeset-release/main',
  base: 'main',
  state: 'OPEN',
  draft: false,
  checks: 'green',
  review: '',
  url: 'u',
  headSha: RELEASE_HEAD,
  checksSha: RELEASE_HEAD,
  ciChecks: 'green',
  ...over,
});

const hold = (over: Partial<ReleaseHoldPersonRecord> = {}): ReleaseHoldPersonRecord => ({
  v: 1,
  pr: 3719,
  act: 'hold',
  head: RELEASE_HEAD,
  at: HOLD_AT,
  by: 'jwloka',
  ...over,
});

describe('releaseHoldable', () => {
  it('answers holdable for a green, unreviewed head in waiting-scope', () => {
    const row = releaseRow();
    const stage = releaseStage({
      finish: 'none',
      pr: row,
      scope: { read: 'none', why: 'no-active-sprint' },
      phases: new Map(),
      checks: 'unaskable',
      headChanges: null,
      config: { requiredWorkflow: 'validate' },
    } as never);
    expect(stage).toBe('waiting-scope');
    expect(releaseHoldable(row, null, 'main')).toBe('holdable');
  });

  it('answers holdable for a pending and a passed review on the head, and for a review on another head', () => {
    expect(releaseHoldable(releaseRow({ plotReview: 'pending', plotReviewSha: RELEASE_HEAD }), null, 'main')).toBe('holdable');
    const passed = releaseRow({
      plotReview: 'success', plotReviewSha: RELEASE_HEAD,
      plotReviewJudged: 'success', plotReviewCheckedSha: RELEASE_HEAD,
    });
    expect(releaseHoldable(passed, null, 'main')).toBe('holdable');
    expect(releaseHoldable(releaseRow({ plotReview: 'failure', plotReviewSha: NEXT_HEAD }), null, 'main')).toBe('holdable');
  });

  it('names the first unmet criterion', () => {
    expect(releaseHoldable(releaseRow({ state: 'MERGED' }), null, 'main')).toBe('not-open');
    expect(releaseHoldable(releaseRow({ head: 'feature/x' }), null, 'main')).toBe('not-release-branch');
    expect(releaseHoldable(releaseRow({ base: 'sprint/x' }), null, 'main')).toBe('not-into-default-branch');
    expect(releaseHoldable(releaseRow(), null, 'unaskable')).toBe('not-into-default-branch');
    expect(releaseHoldable(releaseRow({ headSha: undefined }), null, 'main')).toBe('no-head');
    expect(releaseHoldable(releaseRow({ ciChecks: 'pending' }), null, 'main')).toBe('checks-not-counted');
    expect(releaseHoldable(releaseRow({ ciChecks: undefined }), null, 'main')).toBe('checks-not-counted');
    expect(releaseHoldable(releaseRow({ checksSha: NEXT_HEAD }), null, 'main')).toBe('checks-not-counted');
    const failedReview = releaseRow({
      plotReview: 'failure', plotReviewSha: RELEASE_HEAD,
      plotReviewJudged: 'failure', plotReviewCheckedSha: RELEASE_HEAD,
    });
    expect(releaseHoldable(failedReview, null, 'main')).toBe('review-failed');
    expect(releaseHoldable(releaseRow({ plotReview: 'success', plotReviewSha: RELEASE_HEAD }), null, 'main')).toBe('review-writer-unchecked');
    const foreign = [{ path: 'src/x.ts', added: ['x'], removed: [] }] as never;
    expect(releaseHoldable(releaseRow(), foreign, 'main')).toBe('release-head-foreign');
  });

  it('counts a failed or empty head read as unread', () => {
    expect(releaseHoldable(releaseRow(), 'unaskable', 'main')).toBe('holdable');
    expect(releaseHoldable(releaseRow(), [], 'main')).toBe('holdable');
  });
});

describe('releasePersonHold', () => {
  const rows = [releaseRow()];

  it('holds at T + boundMs − 1 and not at T + boundMs', () => {
    expect(releasePersonHold(rows, hold(), 'main', T + WAIT - 1, WAIT)).toEqual({
      holds: true, pr: 3719, head: RELEASE_HEAD, since: T, end: T + WAIT,
    });
    expect(releasePersonHold(rows, hold(), 'main', T + WAIT, WAIT)).toEqual({ holds: false, reason: 'bound-passed' });
  });

  it('does not extend the hold for a new head at T + 10 min', () => {
    const moved = [releaseRow({ headSha: NEXT_HEAD, checksSha: NEXT_HEAD, updatedAt: '2026-11-26T20:41:00Z' })];
    expect(releasePersonHold(moved, hold(), 'main', T + 600_000, WAIT)).toMatchObject({ holds: true, end: T + WAIT });
    expect(releasePersonHold(moved, hold(), 'main', T + WAIT, WAIT)).toMatchObject({ holds: false });
  });

  it.each(RELEASE_HOLD_ENDING_STAGES.map((s) => [s]))('ends at stage %s', (stage) => {
    expect(releasePersonHold(rows, hold(), 'main', T + 1, WAIT, stage as ReleaseStage)).toEqual({ holds: false, reason: 'stage-ended' });
  });

  it('keeps holding at the stages before a merge', () => {
    for (const stage of ['waiting-scope', 'preparing', 'ready'] as const) {
      expect(releasePersonHold(rows, hold(), 'main', T + 1, WAIT, stage).holds).toBe(true);
    }
  });

  it('holds nothing for a lift, no record, an absent or non-OPEN row, another base and an unparseable at', () => {
    expect(releasePersonHold(rows, null, 'main', T + 1, WAIT)).toEqual({ holds: false, reason: 'no-record' });
    expect(releasePersonHold(rows, hold({ act: 'lift' }), 'main', T + 1, WAIT)).toEqual({ holds: false, reason: 'lifted' });
    expect(releasePersonHold([], hold(), 'main', T + 1, WAIT)).toEqual({ holds: false, reason: 'no-release-row' });
    expect(releasePersonHold([releaseRow({ state: 'MERGED' })], hold(), 'main', T + 1, WAIT)).toEqual({ holds: false, reason: 'not-open' });
    expect(releasePersonHold([releaseRow({ state: 'CLOSED' })], hold(), 'main', T + 1, WAIT)).toEqual({ holds: false, reason: 'not-open' });
    expect(releasePersonHold(rows, hold(), undefined, T + 1, WAIT)).toEqual({ holds: false, reason: 'not-into-default-branch' });
    expect(releasePersonHold(rows, hold({ at: 'never' }), 'main', T + 1, WAIT)).toEqual({ holds: false, reason: 'unparseable-at' });
  });

  it('reads the row the record names where two release rows exist', () => {
    const two = [releaseRow({ number: 3800, base: 'sprint/x', head: 'changeset-release/sprint/x' }), releaseRow()];
    expect(releaseRowOf(two, 'main')?.number).toBe(3719);
    expect(releasePersonHold(two, hold(), 'main', T + 1, WAIT)).toMatchObject({ holds: true, pr: 3719 });
  });

  it('picks the highest number of two release rows into the default branch, and none for an unread name', () => {
    const low = releaseRow({ number: 3700 });
    const high = releaseRow({ number: 3719 });
    expect(releaseRowOf([low, high], 'main')?.number).toBe(3719);
    expect(releaseRowOf([high, low], 'main')?.number).toBe(3719);
    expect(releaseRowOf([high], 'unaskable')).toBeNull();
    expect(releaseRowOf([high], '')).toBeNull();
    expect(releaseRowOf([high], undefined)).toBeNull();
  });

  it('decodes a record and refuses empty, unparseable and foreign text', () => {
    const record = hold();
    expect(decodeReleaseHoldPerson(JSON.stringify(record))).toEqual(record);
    expect(decodeReleaseHoldPerson('  ')).toBeNull();
    expect(decodeReleaseHoldPerson('{not json')).toBeNull();
    expect(decodeReleaseHoldPerson(JSON.stringify({ ...record, v: 99 }))).toBeNull();
  });
});

describe('the hold texts', () => {
  const held = releasePersonHold([releaseRow()], hold(), 'main', T + 1, WAIT);
  const none = releasePersonHold([releaseRow()], null, 'main', T + 1, WAIT);
  const LOCAL = 'http://localhost:4173';

  it('shows the Waiting on you line and the release row line', () => {
    expect(releaseHoldWaitingLine(held)).toBe('release #3719 holds merges until 21:31 UTC');
    expect(releaseHoldRowLine(held)).toBe('holds merges since 20:31 UTC · ends 21:31 UTC');
    expect(releaseHoldWaitingLine(none)).toBeNull();
    expect(releaseHoldRowLine(none)).toBeNull();
  });

  it('names the local board and the tunnel at the payload port', () => {
    const TAILNET = 'https://zio.taile33394.ts.net';
    const reason = passkeyOriginReason(TAILNET, 4173);
    expect(reason).toContain('http://localhost:4173');
    expect(reason).toContain('ssh -L 4173:localhost:4173');
    expect(reason).not.toContain('<port>');
    expect(passkeyOriginReason('http://127.0.0.1:4173', 4173)).toBe(reason);
    expect(passkeyOriginReason('http://localhost:5000', 4173)).toBe(reason);
  });

  it('keeps today\'s answer on http://localhost:<port>', () => {
    expect(passkeyOriginReason(LOCAL, 4173)).toBeNull();
  });

  it('reads an unread port or origin as not local', () => {
    expect(passkeyOriginReason(LOCAL, undefined)).toContain('has not answered its port');
    expect(passkeyOriginReason(undefined, 4173)).toContain('ssh -L 4173:localhost:4173');
  });

  it('names the release PR for a held PR, and shows the hold as an amber board status', () => {
    const rows = [releaseRow(), releaseRow({ number: 12, head: 'feature/a' }), releaseRow({ number: 13, head: 'feature/c', base: 'sprint/x' })];
    const view = releaseHoldView(rows, hold(), 'main', T + 1, WAIT, null);
    expect(releaseWaitingOf(view, 12)).toBe(3719);
    expect(releaseWaitingOf(view, 13)).toBeUndefined();
    expect(releaseWaitingOf(view, 3719)).toBeUndefined();
    expect(releaseWaitingOf(null, 12)).toBeUndefined();
    expect(releaseHoldStatus(view)).toEqual({ key: 'release-hold', severity: 22, tone: 'amber', text: 'release #3719 holds merges until 21:31 UTC.' });
    expect(releaseHoldStatus(releaseHoldView(rows, null, 'main', T + 1, WAIT, null))).toBeNull();
    expect(releaseHoldStatus(undefined)).toBeNull();
  });

  it('names the open PRs into the default branch the hold holds, the release PR excluded', () => {
    const rows = [
      releaseRow(),
      releaseRow({ number: 12, head: 'feature/a' }),
      releaseRow({ number: 11, head: 'bug/b' }),
      releaseRow({ number: 13, head: 'feature/c', base: 'sprint/x' }),
      releaseRow({ number: 14, head: 'feature/d', state: 'MERGED' }),
    ];
    const view = releaseHoldView(rows, hold(), 'main', T + 1, WAIT, null);
    expect(view).toMatchObject({ pr: 3719, holdable: 'holdable', held: [11, 12] });
    expect(view.hold.holds).toBe(true);
    expect(releaseHoldView(rows, null, 'main', T + 1, WAIT, null).held).toEqual([]);
  });
});

describe('the merge arm and the person hold', () => {
  const reading = (over: Partial<DefaultBranchReading> = {}): DefaultBranchReading => ({
    v: 1,
    branch: 'main',
    headSha: MAIN_TIP,
    head: 'green',
    settled: { sha: MAIN_TIP, state: 'green' },
    failingRuns: [],
    headSince: '2026-11-26T20:00:00Z',
    askedAt: '2026-11-26T20:33:00Z',
    at: '2026-11-26T20:33:00Z',
    ...over,
  });
  const slice = (over: Partial<PrIndexRow> = {}): PrIndexRow => ({
    number: 3738,
    head: 'feature/x',
    base: 'main',
    state: 'OPEN',
    draft: false,
    checks: 'green',
    review: '',
    url: 'u',
    headSha: SLICE_HEAD,
    checksSha: SLICE_HEAD,
    ciChecks: 'green',
    plotReview: 'success',
    plotReviewSha: SLICE_HEAD,
    plotReviewJudged: 'success',
    plotReviewCheckedSha: SLICE_HEAD,
    ...over,
  });
  const NOW = Date.parse('2026-11-26T20:33:37Z');
  const arm = (over: Partial<SlicePrNextReadings> = {}) =>
    mergeArm({
      row: slice(),
      newestMerged: null,
      scope: { read: 'none', why: 'no-active-sprint' },
      reviewRun: null,
      reviewStarts: null,
      verdict: { read: 'absent' },
      defaultBranch: reading(),
      defaultBranchName: 'main',
      desk: { dead: false, why: 'live' },
      backend: 'github',
      mergerApp: { read: 'usable' },
      config: { autoReview: true, reviewBoundMs: WAIT, startBudget: 3, checksWaitMs: WAIT },
      now: NOW,
      release: { rows: [releaseRow()], record: hold() },
      ...over,
    });

  it('replays 2026-11-26: #3738 reads release-waiting at 20:33:37 under a hold taken at 20:31', () => {
    expect(arm()).toEqual({ step: 'hold', reason: 'release-waiting' });
    expect(arm({ release: undefined })).toEqual({ step: 'merge', head: SLICE_HEAD });
  });

  it('holds nothing for a missing record, a lift, an absent or non-OPEN row', () => {
    expect(arm({ release: { rows: [releaseRow()], record: null } })).toMatchObject({ step: 'merge' });
    expect(arm({ release: { rows: [releaseRow()], record: hold({ act: 'lift' }) } })).toMatchObject({ step: 'merge' });
    expect(arm({ release: { rows: [], record: hold() } })).toMatchObject({ step: 'merge' });
    expect(arm({ release: { rows: [releaseRow({ state: 'MERGED' })], record: hold() } })).toMatchObject({ step: 'merge' });
  });

  it('does not hold a sprint PR or the release PR itself', () => {
    expect(arm({ row: slice({ base: 'sprint/x' }) })).toEqual({ step: 'merge', head: SLICE_HEAD });
    expect(arm({ row: slice({ number: 3719, head: 'changeset-release/main' }) })).toMatchObject({ step: 'merge' });
  });

  it('lets the repair PR and the revert PR merge on a red main while the hold holds', () => {
    const LAST_GREEN = 'e'.repeat(40);
    const red = reading({ settled: { sha: MAIN_TIP, state: 'red' }, head: 'red' });
    const record = {
      v: 1, branch: 'main', state: 'repairing', lastGreenSha: LAST_GREEN, firstRedSha: 'f'.repeat(40),
      redSince: '2026-11-26T20:00:00Z', candidates: [], rerun: 'asked', preRevertRerun: 'none',
      repairPr: 3738, revertPr: 3739, revertedPr: 3700, at: '2026-11-26T20:00:00Z',
    } as RepairMergeReading['record'];
    const repairMerge: RepairMergeReading = { record, episode: 'open', redRuns: 'red' };
    const repair = slice({ head: `bug/main-repair-${LAST_GREEN.slice(0, 12)}` });
    expect(arm({ defaultBranch: red, repairMerge, row: repair })).toEqual({ step: 'merge', head: SLICE_HEAD });
    const revert = slice({ number: 3739, head: 'bug/revert-3700' });
    expect(arm({ defaultBranch: red, repairMerge, row: revert })).toEqual({ step: 'merge', head: SLICE_HEAD });
    expect(arm({ defaultBranch: red, repairMerge, row: slice({ number: 3740 }) })).toEqual({ step: 'hold', reason: 'default-branch-red' });
  });

  it('answers each default-branch hold and merge-in-flight before release-waiting', () => {
    expect(arm({ defaultBranch: null })).toEqual({ step: 'hold', reason: 'default-branch-unread' });
    expect(arm({ defaultBranch: reading({ settled: { sha: MAIN_TIP, state: 'red' }, head: 'red' }) })).toEqual({ step: 'hold', reason: 'default-branch-red' });
    expect(arm({ defaultBranch: reading({ askedAt: '2026-11-26T18:00:00Z' }) })).toEqual({ step: 'hold', reason: 'default-branch-stale' });
    expect(arm({ defaultBranch: reading({ settled: { sha: MAIN_TIP, state: 'pending' } }) })).toEqual({ step: 'hold', reason: 'default-branch-unsettled' });
    expect(arm({ defaultBranch: reading({ headSha: 'd'.repeat(40) }) })).toEqual({ step: 'hold', reason: 'merge-in-flight' });
  });

  it('answers release-waiting before conflicting and the merger-app holds', () => {
    expect(arm({ row: slice({ mergeable: 'conflicting' }) })).toEqual({ step: 'hold', reason: 'release-waiting' });
    expect(arm({ row: slice({ mergeable: 'conflicting' }), release: undefined })).toEqual({ step: 'hold', reason: 'conflicting' });
    expect(arm({ mergerApp: { read: 'missing' } as never })).toEqual({ step: 'hold', reason: 'release-waiting' });
  });

  it('ends at the bound', () => {
    expect(arm({ now: T + WAIT - 1, defaultBranch: reading({ askedAt: '2026-11-26T21:30:00Z' }) })).toEqual({ step: 'hold', reason: 'release-waiting' });
    expect(arm({ now: T + WAIT, defaultBranch: reading({ askedAt: '2026-11-26T21:30:00Z' }) })).toMatchObject({ step: 'merge' });
  });
});

describe('merge and the person hold', () => {
  const NOW = Date.parse('2026-11-26T20:33:37Z');
  const pr = (over: Partial<Pr> = {}): Pr => ({
    number: 3738, repo: '', head: 'feature/x', base: 'main', state: 'OPEN', mergedAt: null, mergeCommit: '',
    draft: false, mergeable: 'mergeable', review: '', checks: 'green', failingChecks: [], url: '', author: '',
    headSha: SLICE_HEAD, checksSha: SLICE_HEAD, ...over,
  });
  const green: DefaultBranchReading = {
    v: 1, branch: 'main', headSha: MAIN_TIP, head: 'green', settled: { sha: MAIN_TIP, state: 'green' }, failingRuns: [],
    headSince: '2026-11-26T20:00:00Z', askedAt: '2026-11-26T20:33:00Z', at: '2026-11-26T20:33:00Z',
  };
  const readings = (over: Partial<MergeReadings> = {}): MergeReadings => ({
    caller: 'person',
    pr: pr(),
    defaultBranch: green,
    defaultBranchTip: MAIN_TIP,
    defaultBranchName: 'main',
    review: { sha: SLICE_HEAD, state: 'success', description: '', time: '', bypass: false },
    conversation: { prAuthor: 'author', rows: [] },
    releaseHold: { rows: [releaseRow()], record: hold() },
    prHold: { kind: 'absent' },
    ...over,
  });
  const reason = (r: MergeReadings, n = 3738) => {
    const out = merge(r, { pr: n, sha: SLICE_HEAD, now: NOW, checksWaitMs: WAIT, minHexLen: 7 });
    return out.outcome === 'refused' ? out.reason : out.outcome;
  };

  it('refuses release-waiting for a PR into main while the hold holds', () => {
    expect(reason(readings())).toBe('release-waiting');
    expect(reason(readings({ releaseHold: undefined }))).toBe('decided');
  });

  it('merges a PR into main where the record is a lift', () => {
    expect(reason(readings({ releaseHold: { rows: [releaseRow()], record: hold({ act: 'lift' }) } }))).toBe('decided');
  });

  it('merges a PR into sprint/x while the hold holds', () => {
    expect(reason(readings({ pr: pr({ base: 'sprint/x' }) }))).toBe('decided');
  });

  it('merges the release PR itself through release-approve', () => {
    const release = pr({ number: 3719, head: 'changeset-release/main' });
    const out = merge(readings({ pr: release }), { pr: 3719, sha: SLICE_HEAD, now: NOW, checksWaitMs: WAIT, minHexLen: 7, viaReleaseApprove: true });
    expect(out.outcome).toBe('decided');
  });

  describe('mergeAt', () => {
    const ports = (base: string, record: ReleaseHoldPersonRecord | null) => {
      const calls: string[][] = [];
      const p = {
        host: {
          backend: async () => answered('github'),
          prState: async () => answered(pr({ base })),
          prReview: async () => answered({ sha: SLICE_HEAD, state: 'success', description: '', time: '', bypass: false }),
          reviewWriter: async () => answered(''),
          prConversation: async () => answered({ prAuthor: 'author', rows: [] }),
        },
        scripts: { hostSaid: async (args: string[]) => { calls.push(args); return { answer: 'answered', said: '' }; } },
        defaultBranch: { read: async () => answered(green) },
        refs: {
          remoteSha: async () => answered({ sha: MAIN_TIP }),
          defaultBranch: async () => answered('main'),
        },
        checksWaitMs: WAIT,
        now: () => NOW,
        caller: 'person',
        releaseHold: {
          record: { read: async () => answered(record), write: async () => answered(undefined) },
          rows: async () => answered([releaseRow()]),
        },
        prHold: NO_PR_HOLD,
      } as unknown as MergePorts;
      return { p, calls };
    };

    it('refuses release-waiting for a PR into main and merges nothing', async () => {
      const { p, calls } = ports('main', hold());
      expect(await mergeAt(p, 3738, SLICE_HEAD)).toMatchObject({ merged: false, reason: 'release-waiting' });
      expect(calls).toEqual([]);
    });

    it('merges a PR into sprint/x', async () => {
      const { p, calls } = ports('sprint/x', hold());
      expect(await mergeAt(p, 3738, SLICE_HEAD)).toMatchObject({ merged: true });
      expect(calls).toHaveLength(1);
    });

    it('merges where the hold file or the index rows cannot be read', async () => {
      const { p } = ports('main', hold());
      const brokenRecord = { ...p, releaseHold: { ...p.releaseHold!, record: { read: async () => failed(), write: async () => answered(undefined) } } } as MergePorts;
      expect(await mergeAt(brokenRecord, 3738, SLICE_HEAD)).toMatchObject({ merged: true });
      const brokenRows = { ...p, releaseHold: { ...p.releaseHold!, rows: async () => failed() } } as MergePorts;
      expect(await mergeAt(brokenRows, 3738, SLICE_HEAD)).toMatchObject({ merged: true });
    });

    it('merges where the file holds no record', async () => {
      const { p } = ports('main', null);
      expect(await mergeAt(p, 3738, SLICE_HEAD)).toMatchObject({ merged: true });
    });
  });
});

describe('the hold and lift controllers', () => {
  const memory = (initial: ReleaseHoldPersonRecord | null = null) => {
    let held = initial;
    const writes: ReleaseHoldPersonRecord[] = [];
    const store: ReleaseHoldPersonStore = {
      read: async () => answered(held),
      write: async (record) => { held = record; writes.push(record); return answered(undefined); },
    };
    return { store, writes, current: () => held };
  };
  const ports = (store: ReleaseHoldPersonStore, over: Partial<ReleaseHoldPorts> = {}): ReleaseHoldPorts => ({
    caller: 'person',
    who: 'jwloka',
    store,
    rows: async () => answered([releaseRow()]),
    defaultBranchName: async () => answered('main'),
    checksWaitMs: WAIT,
    now: () => T,
    ...over,
  });

  it('writes a hold naming the PR, head, time and person', async () => {
    const m = memory();
    expect(await releaseHoldAt(ports(m.store), RELEASE_HEAD.slice(0, 9))).toEqual({
      ok: true, act: 'hold', pr: 3719, head: RELEASE_HEAD, at: HOLD_AT, end: '2026-11-26T21:31:00.000Z',
    });
    expect(m.writes).toEqual([hold()]);
  });

  it('refuses a second hold while one holds, so the bound does not move', async () => {
    const m = memory(hold());
    expect(await releaseHoldAt(ports(m.store, { now: () => T + 600_000 }), RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'already-held' });
    expect(m.writes).toEqual([]);
  });

  it('refuses a head that is not the release head, and an unholdable head', async () => {
    const m = memory();
    expect(await releaseHoldAt(ports(m.store), NEXT_HEAD)).toMatchObject({ ok: false, reason: 'head-moved' });
    const red = ports(m.store, { rows: async () => answered([releaseRow({ ciChecks: 'failing' })]) });
    expect(await releaseHoldAt(red, RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'checks-not-counted' });
    const none = ports(m.store, { rows: async () => answered(null) });
    expect(await releaseHoldAt(none, RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'no-release-pr' });
    expect(m.writes).toEqual([]);
  });

  it('lifts the hold on the head it names', async () => {
    const m = memory(hold());
    expect(await releaseHoldLiftAt(ports(m.store, { now: () => T + 60_000 }), RELEASE_HEAD)).toMatchObject({ ok: true, act: 'lift', head: RELEASE_HEAD });
    expect(m.current()).toMatchObject({ act: 'lift', head: RELEASE_HEAD, pr: 3719 });
    expect(releasePersonHold([releaseRow()], m.current(), 'main', T + 60_001, WAIT).holds).toBe(false);
  });

  it('refuses a lift for a head no source names, naming every source\'s head, and the hold still holds', async () => {
    const m = memory(hold());
    const answer = await releaseHoldLiftAt(ports(m.store), NEXT_HEAD);
    expect(answer).toMatchObject({ ok: false, reason: 'head-not-held' });
    expect(answer.ok ? '' : answer.detail).toContain(`person #3719 at ${RELEASE_HEAD.slice(0, 12)}`);
    expect(answer.ok ? '' : answer.detail).toContain(`row #3719 at ${RELEASE_HEAD.slice(0, 12)}`);
    expect(m.writes).toEqual([]);
    expect(releasePersonHold([releaseRow()], m.current(), 'main', T + 1, WAIT).holds).toBe(true);
  });

  it('refuses nothing-held where no person hold holds, fleetd holds nothing and no release row is open', async () => {
    const none = { rows: async () => answered([]) };
    expect(await releaseHoldLiftAt(ports(memory().store, none), RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'nothing-held' });
    expect(await releaseHoldLiftAt(ports(memory(hold({ act: 'lift' })).store, none), RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'nothing-held' });
  });

  it('writes the lift for the release row\'s head where nothing holds, so fleetd starts no hold on it', async () => {
    const m = memory(hold({ act: 'lift', head: NEXT_HEAD }));
    expect(await releaseHoldLiftAt(ports(m.store), RELEASE_HEAD)).toMatchObject({ ok: true, act: 'lift', pr: 3719, head: RELEASE_HEAD });
  });

  it('refuses an unattended caller before any read', async () => {
    const throwing: ReleaseHoldPersonStore = {
      read: async () => { throw new Error('read'); },
      write: async () => { throw new Error('write'); },
    };
    const unattended = ports(throwing, { caller: 'unattended', rows: async () => { throw new Error('rows'); } });
    expect(await releaseHoldAt(unattended, RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'unattended' });
    expect(await releaseHoldLiftAt(unattended, RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'unattended' });
  });

  it('refuses unaskable where the file cannot be read', async () => {
    const broken: ReleaseHoldPersonStore = { read: async () => failed(), write: async () => answered(undefined) };
    expect(await releaseHoldAt(ports(broken), RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'unaskable' });
  });

  it('refuses unaskable where the index, the branch name or a write fails, and writes nothing', async () => {
    const m = memory();
    expect(await releaseHoldAt(ports(m.store, { rows: async () => failed() }), RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'unaskable' });
    expect(await releaseHoldAt(ports(m.store, { defaultBranchName: async () => failed() }), RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'unaskable' });
    expect(m.writes).toEqual([]);
    const unwritable: ReleaseHoldPersonStore = { read: async () => answered(null), write: async () => failed() };
    expect(await releaseHoldAt(ports(unwritable), RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'unaskable' });
    const heldUnwritable: ReleaseHoldPersonStore = { read: async () => answered(hold()), write: async () => failed() };
    expect(await releaseHoldLiftAt(ports(heldUnwritable), RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'unaskable' });
    const unreadable: ReleaseHoldPersonStore = { read: async () => failed(), write: async () => answered(undefined) };
    expect(await releaseHoldLiftAt(ports(unreadable), RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'unaskable' });
  });

  it('refuses head-moved where the release row carries no head', async () => {
    const m = memory();
    const headless = ports(m.store, { rows: async () => answered([releaseRow({ headSha: undefined })]) });
    expect(await releaseHoldAt(headless, RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'head-moved' });
    expect(m.writes).toEqual([]);
  });

  it('reads the head\'s changes and refuses a head that changes more than the version step writes', async () => {
    const m = memory();
    const asked: string[] = [];
    const foreign = ports(m.store, {
      headChanges: async (sha) => { asked.push(sha); return [{ path: 'src/x.ts', added: ['x'], removed: [] }] as never; },
    });
    expect(await releaseHoldAt(foreign, RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'release-head-foreign' });
    expect(asked).toEqual([RELEASE_HEAD]);
    expect(m.writes).toEqual([]);
  });
});

describe('the lift names the head it ends (#4020)', () => {
  const A = 'cab93ab9a'.padEnd(40, '1');
  const B = '79f32c2e0'.padEnd(40, '2');
  const C = 'ffecac1c0'.padEnd(40, '3');
  const D = 'ceaa11ab0'.padEnd(40, '4');
  const row4019 = (head: string) => releaseRow({ number: 4019, headSha: head, checksSha: head });
  const autoAt = (head: string, over: Partial<ReleaseHoldRecord> = {}): ReleaseHoldRecord => ({
    v: 1, pr: 4019, head, since: new Date(T - 30_000).toISOString(), spentMs: 30_000, at: new Date(T - 5_000).toISOString(), ...over,
  });
  const memory = (initial: ReleaseHoldPersonRecord | null) => {
    let held = initial;
    const writes: ReleaseHoldPersonRecord[] = [];
    const store: ReleaseHoldPersonStore = {
      read: async () => answered(held),
      write: async (record) => { held = record; writes.push(record); return answered(undefined); },
    };
    return { store, writes, current: () => held };
  };
  const portsOver = (
    store: ReleaseHoldPersonStore,
    rows: readonly PrIndexRow[],
    over: Partial<ReleaseHoldPorts> = {},
  ): ReleaseHoldPorts => ({
    caller: 'person', who: 'jwloka', store,
    rows: async () => answered(rows), defaultBranchName: async () => answered('main'),
    checksWaitMs: WAIT, now: () => T, ...over,
  });

  it('lifts fleetd\'s hold for a 9-character prefix past an expired hold on an older PR, writing the full head', async () => {
    const rows = [row4019(A)];
    const auto = autoAt(A);
    const m = memory(hold({ pr: 3977, head: B, at: new Date(T - 2 * WAIT).toISOString() }));
    expect(autoReleaseHold(rows, auto, m.current(), 'main', T, WAIT)).not.toBeNull();
    const answer = await releaseHoldLiftAt(portsOver(m.store, rows, { auto: async () => answered(auto) }), A.slice(0, 9));
    expect(answer).toMatchObject({ ok: true, act: 'lift', pr: 4019, head: A });
    expect(m.writes).toEqual([{ v: 1, pr: 4019, act: 'lift', head: A, at: HOLD_AT, by: 'jwloka' }]);
    expect(autoReleaseHold(rows, auto, m.current(), 'main', T, WAIT)).toBeNull();
  });

  it('lifts fleetd\'s hold on a new head where the person record holds an earlier lift', async () => {
    const rows = [row4019(C)];
    const m = memory(hold({ pr: 4019, act: 'lift', head: B }));
    const answer = await releaseHoldLiftAt(portsOver(m.store, rows, { auto: async () => answered(autoAt(C)) }), C);
    expect(answer).toMatchObject({ ok: true, act: 'lift', pr: 4019, head: C });
    expect(autoReleaseHold(rows, autoAt(C), m.current(), 'main', T, WAIT)).toBeNull();
  });

  it('ends a live person hold taken on an earlier head when the lift names the row\'s head', async () => {
    const rows = [row4019(D)];
    const m = memory(hold({ pr: 4019, head: A, at: new Date(T - 60_000).toISOString() }));
    expect(releasePersonHold(rows, m.current(), 'main', T, WAIT).holds).toBe(true);
    expect(await releaseHoldLiftAt(portsOver(m.store, rows), D)).toMatchObject({ ok: true, act: 'lift', pr: 4019, head: D });
    expect(releasePersonHold(rows, m.current(), 'main', T, WAIT).holds).toBe(false);
  });

  it('names every source\'s head where none names the caller\'s', async () => {
    const rows = [row4019(D)];
    const m = memory(hold({ pr: 4019, head: A, at: new Date(T - 60_000).toISOString() }));
    const answer = await releaseHoldLiftAt(portsOver(m.store, rows, { auto: async () => answered(autoAt(C)) }), B);
    expect(answer).toMatchObject({ ok: false, reason: 'head-not-held' });
    const detail = answer.ok ? '' : answer.detail;
    for (const head of [A, C, D]) expect(detail).toContain(head.slice(0, 12));
    expect(m.writes).toEqual([]);
  });

  it('refuses unaskable where fleetd\'s record cannot be read and no read source names the head', async () => {
    const m = memory(null);
    const answer = await releaseHoldLiftAt(portsOver(m.store, [row4019(A)], { auto: async () => failed() }), C);
    expect(answer).toMatchObject({ ok: false, reason: 'unaskable' });
    expect(m.writes).toEqual([]);
    expect(await releaseHoldLiftAt(portsOver(m.store, [row4019(A)], { auto: async () => failed() }), A)).toMatchObject({ ok: true, head: A });
  });

  it('refuses unaskable and reads no tip where the index or the default branch\'s name cannot be read', async () => {
    const m = memory(null);
    let asked = 0;
    const remoteSha = async () => { asked += 1; return answered({ sha: A }); };
    const noRows = await releaseHoldLiftAt(portsOver(m.store, [], { rows: async () => failed(), remoteSha }), A);
    expect(noRows).toMatchObject({ ok: false, reason: 'unaskable' });
    expect(noRows.ok ? '' : noRows.detail).toContain('no source names a head');
    const noName = await releaseHoldLiftAt(portsOver(m.store, [row4019(A)], { defaultBranchName: async () => failed(), remoteSha }), A);
    expect(noName).toMatchObject({ ok: false, reason: 'unaskable' });
    expect(asked).toBe(0);
    expect(m.writes).toEqual([]);
  });

  it('refuses nothing-held where the PR index holds no store yet', async () => {
    const m = memory(null);
    expect(await releaseHoldLiftAt(portsOver(m.store, [], { rows: async () => answered(null) }), A)).toMatchObject({ ok: false, reason: 'nothing-held' });
    expect(m.writes).toEqual([]);
  });

  it('refuses unaskable where the index cannot be read and the record names a hold', () => {
    expect(releaseLiftTarget({ sha: A, rows: 'unread', defaultBranchName: 'main', person: hold({ head: A }), auto: null, now: T, boundMs: WAIT }))
      .toMatchObject({ kind: 'unaskable' });
    expect(releaseLiftTarget({ sha: A, rows: 'unread', defaultBranchName: 'main', person: null, auto: null, now: T, boundMs: WAIT }))
      .toMatchObject({ kind: 'unaskable', unread: ['row'] });
  });

  it('refuses index-behind for the hold and the lift where origin\'s tip is the caller\'s head and the row names another, and writes nothing', async () => {
    const m = memory(null);
    const asked: string[] = [];
    const ports = portsOver(m.store, [row4019(D)], {
      remoteSha: async (branch) => { asked.push(branch); return answered({ sha: C }); },
    });
    const held = await releaseHoldAt(ports, C);
    expect(held).toMatchObject({ ok: false, reason: 'index-behind' });
    expect(held.ok ? '' : held.detail).toContain(D.slice(0, 12));
    expect(held.ok ? '' : held.detail).toContain(C.slice(0, 12));
    expect(await releaseHoldLiftAt(ports, C)).toMatchObject({ ok: false, reason: 'index-behind' });
    expect(asked).toEqual(['changeset-release/main', 'changeset-release/main']);
    expect(m.writes).toEqual([]);
  });

  it('keeps head-moved and head-not-held where origin\'s tip is unread or another head, and reads no tip on a match', async () => {
    const m = memory(null);
    for (const remoteSha of [async () => ({ ok: false, why: 'unaskable' }) as const, async () => answered('unknown' as const), async () => answered({ sha: B })]) {
      const ports = portsOver(m.store, [row4019(D)], { remoteSha });
      expect(await releaseHoldAt(ports, C)).toMatchObject({ ok: false, reason: 'head-moved' });
      expect(await releaseHoldLiftAt(ports, C)).toMatchObject({ ok: false, reason: 'head-not-held' });
    }
    expect(m.writes).toEqual([]);
    const asked: string[] = [];
    const matching = portsOver(m.store, [row4019(D)], { remoteSha: async (b) => { asked.push(b); return answered({ sha: C }); } });
    expect(await releaseHoldLiftAt(matching, D)).toMatchObject({ ok: true, head: D });
    expect(asked).toEqual([]);
  });
});

describe('a lift of the person hold ends fleetd\'s hold on a later head (#4255)', () => {
  const B = NEXT_HEAD;
  const rows = [releaseRow({ headSha: B, checksSha: B })];
  const autoB: ReleaseHoldRecord = {
    v: 1, pr: 3719, head: B, since: new Date(T - 120_000).toISOString(), spentMs: 120_000, at: new Date(T - 5_000).toISOString(),
  };
  const memory = (initial: ReleaseHoldPersonRecord | null) => {
    let held = initial;
    const writes: ReleaseHoldPersonRecord[] = [];
    const store: ReleaseHoldPersonStore = {
      read: async () => answered(held),
      write: async (record) => { held = record; writes.push(record); return answered(undefined); },
    };
    return { store, writes, current: () => held };
  };
  const portsOver = (store: ReleaseHoldPersonStore, over: Partial<ReleaseHoldPorts> = {}): ReleaseHoldPorts => ({
    caller: 'person', who: 'jwloka', store,
    rows: async () => answered(rows), defaultBranchName: async () => answered('main'),
    auto: async () => answered(autoB), checksWaitMs: WAIT, now: () => T, ...over,
  });

  it('writes the lift for A, and releaseWaiting holds nothing before and after two passes on B', async () => {
    const m = memory(hold({ head: RELEASE_HEAD, at: new Date(T - 60_000).toISOString() }));
    expect(releaseWaiting({ rows, record: m.current(), auto: autoB }, 'main', T, WAIT)).toMatchObject({ holds: true, by: 'person' });
    expect(await releaseHoldLiftAt(portsOver(m.store), RELEASE_HEAD)).toMatchObject({ ok: true, act: 'lift', pr: 3719, head: RELEASE_HEAD });
    expect(m.writes).toEqual([{ v: 1, pr: 3719, act: 'lift', head: RELEASE_HEAD, at: HOLD_AT, by: 'jwloka' }]);
    expect(releaseWaiting({ rows, record: m.current(), auto: autoB }, 'main', T + 1_000, WAIT)).toEqual({ holds: false });
    let auto: ReleaseHoldRecord | null = autoB;
    for (const now of [T + 5_000, T + 10_000]) {
      const reading = {
        mode: 'auto' as const, row: rows[0] ?? null, holdable: 'holdable' as const, autoReview: true,
        reviewStart: 'ok' as const, person: m.current(), passMs: RELEASE_HOLD_PASS_MS,
      };
      const out = advanceReleaseHold(auto, reading, now, WAIT);
      expect(out.holds).toBe(false);
      auto = out.record;
      expect(releaseWaiting({ rows, record: m.current(), auto }, 'main', now + 1, WAIT)).toEqual({ holds: false });
    }
    expect(auto).toMatchObject({ head: B, since: null, liftedAt: HOLD_AT });
  });

  it('refuses an unattended caller and writes nothing', async () => {
    const m = memory(hold({ head: RELEASE_HEAD, at: new Date(T - 60_000).toISOString() }));
    expect(await releaseHoldLiftAt(portsOver(m.store, { caller: 'unattended' }), RELEASE_HEAD)).toMatchObject({ ok: false, reason: 'unattended' });
    expect(m.writes).toEqual([]);
  });
});

describe('the person hold file', () => {
  let dir = '';
  afterEach(() => {
    if (dir !== '') rmSync(dir, { recursive: true, force: true });
    dir = '';
  });

  it('reads null for no file, an unparseable file and another version, and round-trips a record', async () => {
    dir = mkdtempSync(join(tmpdir(), 'release-hold-person-'));
    const path = join(dir, 'state', 'release-hold-person.json');
    const store = releaseHoldPersonAt(path);
    expect(await store.read()).toEqual(answered(null));
    expect(await store.write(hold())).toEqual(answered(undefined));
    expect(await store.read()).toEqual(answered(hold()));
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(hold());
    writeFileSync(path, '{ not json');
    expect(await store.read()).toEqual(answered(null));
    writeFileSync(path, JSON.stringify({ ...hold(), v: 2 }));
    expect(await store.read()).toEqual(answered(null));
  });
});

describe('the hold buttons\' click text', () => {
  it('names the end of a hold, a lift, and a refusal with its reason', () => {
    expect(releaseHoldMessage({ ok: true, act: 'hold', pr: 3719, head: 'a'.repeat(40), at: '2026-11-27T20:31:00.000Z', end: '2026-11-27T21:31:00.000Z' }))
      .toBe('merges held until 21:31 UTC');
    expect(releaseHoldMessage({ ok: true, act: 'lift', pr: 3719, head: 'a'.repeat(40), at: '2026-11-27T20:40:00.000Z' })).toBe('hold lifted');
    expect(releaseHoldMessage({ ok: false, reason: 'already-held', detail: 'release #3719 already holds merges' }))
      .toBe('refused: already-held: release #3719 already holds merges');
    expect(releaseHoldMessage(null)).toBe('refused: the board sent no answer this reads');
    expect(releaseHoldMessage({ ok: true, act: 'hold', pr: 3719, head: 'a'.repeat(40), at: '2026-11-27T20:31:00.000Z' })).toBe('merges held');
  });
});
