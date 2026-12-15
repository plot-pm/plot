import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { releaseHoldAt } from '../src/adapters/release-hold/release-hold-file.ts';
import type { DefaultBranchReading } from '../src/entities/default-branch.ts';
import type { Pr } from '../src/entities/pr.ts';
import type { PrIndexRow } from '../src/entities/pr-index.ts';
import { decodeReleaseHold, encodeReleaseHold, type ReleaseHoldRecord } from '../src/entities/release-hold.ts';
import type { ReleaseHoldPersonRecord } from '../src/entities/release-hold-person.ts';
import { answered } from '../src/port-result.ts';
import {
  advanceReleaseHold,
  autoReleaseHold,
  liftedOn,
  releaseHoldModeOf,
  releaseWaiting,
  RELEASE_HOLD_PASS_MS,
  type ReleaseHoldPassReading,
} from '../src/rules/release-hold.ts';
import { mergeArm, type SlicePrNextReadings } from '../src/rules/slice-pr-next.ts';
import { mergeAt, type MergePorts } from '../src/workflows/merge.ts';
import type { PrHoldPersonStore } from '../src/ports/pr-hold-person.ts';
import type { ReleaseHoldPersonStore } from '../src/ports/release-hold-person.ts';
import { releaseHoldLiftAt } from '../src/workflows/release-hold.ts';

/** A PR hold store with no file for any PR: it holds nothing. */
const NO_PR_HOLD: PrHoldPersonStore = { read: async () => ({ ok: true, value: { kind: 'absent' } }), write: async () => ({ ok: true, value: undefined }) };

const BOUND = 3_600_000;
const MIN = 60_000;
const HEAD_A = 'e150fd7c1'.padEnd(40, '0');
const HEAD_B = 'a232b0959'.padEnd(40, '0');
const HEAD_C = '8e1373e0f'.padEnd(40, '0');
const SLICE_HEAD = 'a'.repeat(40);
const MAIN_TIP = 'c'.repeat(40);
const T0 = Date.parse('2026-11-26T20:31:00.000Z');
const iso = (ms: number): string => new Date(ms).toISOString();

const releaseRow = (over: Partial<PrIndexRow> = {}): PrIndexRow => ({
  number: 3719,
  head: 'changeset-release/main',
  base: 'main',
  state: 'OPEN',
  draft: false,
  checks: 'green',
  review: '',
  url: 'u',
  headSha: HEAD_A,
  checksSha: HEAD_A,
  ciChecks: 'green',
  ...over,
});

const pass = (over: Partial<ReleaseHoldPassReading> = {}): ReleaseHoldPassReading => ({
  mode: 'auto',
  row: releaseRow(),
  holdable: 'holdable',
  autoReview: true,
  reviewStart: 'ok',
  person: null,
  passMs: RELEASE_HOLD_PASS_MS,
  ...over,
});

const held = (over: Partial<ReleaseHoldRecord> = {}): ReleaseHoldRecord => ({
  v: 1,
  pr: 3719,
  head: HEAD_A,
  since: iso(T0),
  spentMs: 0,
  at: iso(T0),
  ...over,
});

const person = (over: Partial<ReleaseHoldPersonRecord> = {}): ReleaseHoldPersonRecord => ({
  v: 1,
  pr: 3719,
  act: 'hold',
  head: HEAD_A,
  at: iso(T0),
  by: 'jwloka',
  ...over,
});

describe('the Release hold key', () => {
  it('reads auto for auto and off for every other value, an absent key and an unread config', () => {
    expect(releaseHoldModeOf('auto')).toBe('auto');
    expect(releaseHoldModeOf(' auto ')).toBe('auto');
    expect(releaseHoldModeOf('off')).toBe('off');
    expect(releaseHoldModeOf('on')).toBe('off');
    expect(releaseHoldModeOf('')).toBe('off');
    expect(releaseHoldModeOf(null)).toBe('off');
  });
});

describe('advanceReleaseHold', () => {
  it('with the key off, a holdable head holds nothing and writes nothing', () => {
    expect(advanceReleaseHold(null, pass({ mode: 'off' }), T0, BOUND)).toEqual({ record: null, holds: false });
  });

  it('with the key off, a record that held ends its hold', () => {
    const out = advanceReleaseHold(held(), pass({ mode: 'off' }), T0 + MIN, BOUND);
    expect(out.holds).toBe(false);
    expect(out.record).toMatchObject({ since: null, spentMs: MIN });
  });

  it('with no record, the first holdable pass starts the hold at that pass', () => {
    expect(advanceReleaseHold(null, pass(), T0, BOUND)).toEqual({ record: held(), holds: true });
  });

  it('with no record, a head that is not holdable writes nothing', () => {
    expect(advanceReleaseHold(null, pass({ holdable: 'checks-not-counted' }), T0, BOUND)).toEqual({ record: null, holds: false });
  });

  it('on the same head, two ticks leave since unchanged and add the time between them', () => {
    const first = advanceReleaseHold(null, pass(), T0, BOUND);
    const second = advanceReleaseHold(first.record, pass(), T0 + MIN, BOUND);
    const third = advanceReleaseHold(second.record, pass(), T0 + 2 * MIN, BOUND);
    expect(second.record).toMatchObject({ since: iso(T0), spentMs: MIN, at: iso(T0 + MIN) });
    expect(third).toEqual({ record: held({ spentMs: 2 * MIN, at: iso(T0 + 2 * MIN) }), holds: true });
  });

  it('on a new head, moves since to the pass and keeps the budget spent', () => {
    const row = releaseRow({ headSha: HEAD_B, checksSha: HEAD_B });
    const out = advanceReleaseHold(held({ spentMs: 10 * MIN, at: iso(T0) }), pass({ row }), T0 + MIN, BOUND);
    expect(out).toEqual({ record: held({ head: HEAD_B, since: iso(T0 + MIN), spentMs: 11 * MIN, at: iso(T0 + MIN) }), holds: true });
  });

  it('with the budget spent, holds nothing and starts no hold for that PR', () => {
    const spent = advanceReleaseHold(held({ spentMs: BOUND - MIN }), pass(), T0 + MIN, BOUND);
    expect(spent).toEqual({ record: held({ since: null, spentMs: BOUND, at: iso(T0 + MIN) }), holds: false });
    const row = releaseRow({ headSha: HEAD_B, checksSha: HEAD_B });
    expect(advanceReleaseHold(spent.record, pass({ row }), T0 + 2 * MIN, BOUND)).toMatchObject({ holds: false, record: { since: null, spentMs: BOUND } });
  });

  it('ends the hold for a merged PR and for a closed PR', () => {
    for (const state of ['MERGED', 'CLOSED'] as const) {
      const out = advanceReleaseHold(held(), pass({ row: releaseRow({ state }), holdable: 'not-open' }), T0 + MIN, BOUND);
      expect(out).toEqual({ record: held({ since: null, spentMs: MIN, at: iso(T0 + MIN) }), holds: false });
    }
  });

  it('starts a new PR number at 0', () => {
    const row = releaseRow({ number: 3800 });
    const out = advanceReleaseHold(held({ spentMs: BOUND }), pass({ row }), T0 + MIN, BOUND);
    expect(out).toEqual({ record: held({ pr: 3800, since: iso(T0 + MIN), spentMs: 0, at: iso(T0 + MIN) }), holds: true });
  });

  it('three heads held 25 min each hold until spentMs reaches 3600 s, and not one pass later', () => {
    let record: ReleaseHoldRecord | null = null;
    const holds: boolean[] = [];
    for (let minute = 0; minute <= 75; minute += 1) {
      const head = minute < 25 ? HEAD_A : minute < 50 ? HEAD_B : HEAD_C;
      const out = advanceReleaseHold(record, pass({ row: releaseRow({ headSha: head, checksSha: head }) }), T0 + minute * MIN, BOUND);
      record = out.record;
      holds.push(out.holds);
    }
    expect(holds.slice(0, 60).every(Boolean)).toBe(true);
    expect(holds[60]).toBe(false);
    expect(holds.slice(60).some(Boolean)).toBe(false);
    expect(record).toMatchObject({ head: HEAD_C, since: null, spentMs: BOUND });
  });

  it('a fleet stop during a hold spends no more than one pass', () => {
    const out = advanceReleaseHold(held({ spentMs: 10 * MIN }), pass(), T0 + 2 * 60 * MIN, BOUND);
    expect(out).toEqual({ record: held({ spentMs: 10 * MIN + RELEASE_HOLD_PASS_MS, at: iso(T0 + 2 * 60 * MIN) }), holds: true });
  });

  it('holds nothing where Auto-review is false or the review start is refused', () => {
    expect(advanceReleaseHold(null, pass({ autoReview: false }), T0, BOUND)).toEqual({ record: null, holds: false });
    expect(advanceReleaseHold(null, pass({ reviewStart: 'budget-spent' }), T0, BOUND)).toEqual({ record: null, holds: false });
    expect(advanceReleaseHold(held(), pass({ autoReview: false }), T0 + MIN, BOUND)).toMatchObject({ holds: false, record: { since: null } });
  });

  it('holds through a review start in backoff, which a running review leaves', () => {
    expect(advanceReleaseHold(null, pass({ reviewStart: 'backoff' }), T0, BOUND)).toEqual({ record: held(), holds: true });
  });

  it('a lift ends the hold for its head, and a new head starts it again within the budget', () => {
    const lift = person({ act: 'lift' });
    const lifted = advanceReleaseHold(held(), pass({ person: lift }), T0 + MIN, BOUND);
    expect(lifted).toEqual({ record: held({ since: null, liftedAt: iso(T0), spentMs: MIN, at: iso(T0 + MIN) }), holds: false });
    expect(advanceReleaseHold(lifted.record, pass({ person: lift }), T0 + 2 * MIN, BOUND)).toEqual({ record: lifted.record, holds: false });
    const row = releaseRow({ headSha: HEAD_B, checksSha: HEAD_B });
    expect(advanceReleaseHold(lifted.record, pass({ row, person: lift }), T0 + 3 * MIN, BOUND)).toEqual({
      record: held({ head: HEAD_B, since: iso(T0 + 3 * MIN), spentMs: MIN, at: iso(T0 + 3 * MIN) }),
      holds: true,
    });
  });

  it('leaves the record as it is where the row is absent or has no head', () => {
    expect(advanceReleaseHold(held(), pass({ row: null }), T0 + MIN, BOUND)).toEqual({ record: held(), holds: false });
    expect(advanceReleaseHold(held(), pass({ row: releaseRow({ headSha: undefined }) }), T0 + MIN, BOUND)).toEqual({ record: held(), holds: false });
  });
});

describe('one lift ends every hold of the release (#4255)', () => {
  const S = T0 - 10 * MIN;
  const L = T0;
  const rowB = releaseRow({ headSha: HEAD_B, checksSha: HEAD_B });
  const rowC = releaseRow({ headSha: HEAD_C, checksSha: HEAD_C });
  const autoB = (over: Partial<ReleaseHoldRecord> = {}): ReleaseHoldRecord => held({ head: HEAD_B, since: iso(S), spentMs: 10 * MIN, at: iso(L - 30_000), ...over });
  const liftA = person({ act: 'lift', head: HEAD_A, at: iso(L) });
  const waiting = (auto: ReleaseHoldRecord | null, row: PrIndexRow, now: number) =>
    releaseWaiting({ rows: [row], record: liftA, auto }, 'main', now, BOUND);

  it('a lift for head A ends the automatic hold at head B that started before it, before the next pass', () => {
    expect(waiting(autoB(), rowB, L + 1_000)).toEqual({ holds: false });
  });

  it('stays ended over four consecutive passes on head B, and a new head C holds again', () => {
    const passes: ReleaseHoldRecord[] = [];
    let record: ReleaseHoldRecord | null = autoB();
    for (let i = 1; i <= 4; i += 1) {
      const now = L + i * 5_000;
      const out = advanceReleaseHold(record, pass({ row: rowB, person: liftA }), now, BOUND);
      expect(out.holds).toBe(false);
      if (i === 1) {
        expect(out.record).toEqual(autoB({ since: null, liftedAt: iso(L), spentMs: 10 * MIN + 35_000, at: iso(now) }));
      } else {
        expect(out.record).toBe(record);
      }
      record = out.record;
      passes.push(record as ReleaseHoldRecord);
      expect(waiting(record, rowB, now + 1)).toEqual({ holds: false });
    }
    const now = L + 30_000;
    const next = advanceReleaseHold(record, pass({ row: rowC, person: liftA }), now, BOUND);
    expect(next).toEqual({
      record: { v: 1, pr: 3719, head: HEAD_C, since: iso(now), spentMs: 10 * MIN + 35_000, at: iso(now) },
      holds: true,
    });
    expect(waiting(next.record, rowC, now + 1)).toMatchObject({ holds: true, by: 'auto' });
  });

  it('a hold on B that started after the lift still holds', () => {
    const later = autoB({ since: iso(L + 1_000), spentMs: 0, at: iso(L + 1_000) });
    expect(waiting(later, rowB, L + 2_000)).toMatchObject({ holds: true, by: 'auto' });
    expect(advanceReleaseHold(later, pass({ row: rowB, person: liftA }), L + 6_000, BOUND)).toMatchObject({ holds: true, record: { since: iso(L + 1_000) } });
  });

  it('a lift for another PR ends no hold of this PR', () => {
    const other = person({ act: 'lift', pr: 3700, head: HEAD_A, at: iso(L) });
    expect(releaseWaiting({ rows: [rowB], record: other, auto: autoB() }, 'main', L + 1_000, BOUND)).toMatchObject({ holds: true, by: 'auto' });
    expect(advanceReleaseHold(autoB(), pass({ row: rowB, person: other }), L + 5_000, BOUND)).toMatchObject({ holds: true });
  });

  it('a lift at the same instant as since ends the hold', () => {
    const tie = autoB({ since: iso(L) });
    expect(waiting(tie, rowB, L + 1_000)).toEqual({ holds: false });
    expect(advanceReleaseHold(tie, pass({ row: rowB, person: liftA }), L + 5_000, BOUND)).toMatchObject({ holds: false, record: { since: null, liftedAt: iso(L) } });
  });

  it('a lift that names the hold\'s head ends it, and it stays ended on the next pass', () => {
    const liftB = person({ act: 'lift', head: HEAD_B, at: iso(S - MIN) });
    const first = advanceReleaseHold(autoB(), pass({ row: rowB, person: liftB }), L + 5_000, BOUND);
    expect(first).toMatchObject({ holds: false, record: { since: null, liftedAt: iso(S - MIN) } });
    expect(advanceReleaseHold(first.record, pass({ row: rowB, person: liftB }), L + 10_000, BOUND)).toEqual({ record: first.record, holds: false });
  });

  it('an unparseable lift time ends nothing by time and falls back to the head', () => {
    const bad = person({ act: 'lift', head: HEAD_A, at: 'not a time' });
    expect(releaseWaiting({ rows: [rowB], record: bad, auto: autoB() }, 'main', L + 1_000, BOUND)).toMatchObject({ holds: true, by: 'auto' });
  });

  it('liftedOn reads liftedAt where since is null, and an unread start ends nothing by time', () => {
    expect(liftedOn(liftA, 3719, HEAD_B, null, iso(L))).toBe(true);
    expect(liftedOn(liftA, 3719, HEAD_B, null, iso(L + 1))).toBe(false);
    expect(liftedOn(liftA, 3719, HEAD_B, null)).toBe(false);
    expect(liftedOn(liftA, 3719, HEAD_B, 'not a time')).toBe(false);
    expect(liftedOn(liftA, 3719, HEAD_A, null)).toBe(true);
    expect(liftedOn(person({ head: HEAD_A, at: iso(L) }), 3719, HEAD_B, iso(S))).toBe(false);
    expect(liftedOn(null, 3719, HEAD_B, iso(S))).toBe(false);
  });

  it('decodeReleaseHold reads a record with and without liftedAt', () => {
    const plain = autoB();
    const ended = autoB({ since: null, liftedAt: iso(L) });
    expect(decodeReleaseHold(encodeReleaseHold(plain))).toEqual(plain);
    expect(decodeReleaseHold(encodeReleaseHold(ended))).toEqual(ended);
  });
});

describe('advanceReleaseHold over the lift the controller writes', () => {
  it('ends the automatic hold on the head a prefix lift named, past an expired person hold on another PR', async () => {
    let record: ReleaseHoldPersonRecord | null = person({ pr: 3700, head: HEAD_C, at: iso(T0 - 2 * BOUND) });
    const store: ReleaseHoldPersonStore = {
      read: async () => answered(record),
      write: async (next) => { record = next; return answered(undefined); },
    };
    const auto = held();
    expect(advanceReleaseHold(auto, pass({ person: record }), T0 + MIN, BOUND).holds).toBe(true);
    const lifted = await releaseHoldLiftAt({
      caller: 'person', who: 'jwloka', store,
      rows: async () => answered([releaseRow()]), defaultBranchName: async () => answered('main'),
      auto: async () => answered(auto), checksWaitMs: BOUND, now: () => T0 + MIN,
    }, HEAD_A.slice(0, 9));
    expect(lifted).toMatchObject({ ok: true, pr: 3719, head: HEAD_A });
    expect(advanceReleaseHold(auto, pass({ person: record }), T0 + MIN, BOUND).holds).toBe(false);
  });
});

describe('autoReleaseHold and releaseWaiting', () => {
  const rows = [releaseRow()];

  it('holds for a fresh record on the row’s head, until the budget the record has left', () => {
    expect(autoReleaseHold(rows, held({ spentMs: 10 * MIN }), null, 'main', T0 + MIN, BOUND)).toEqual({ pr: 3719, end: T0 + 50 * MIN });
  });

  it('holds nothing for a record that names no hold, another head, a spent budget, an old at or a lift', () => {
    expect(autoReleaseHold(rows, held({ since: null }), null, 'main', T0, BOUND)).toBeNull();
    expect(autoReleaseHold(rows, held({ head: HEAD_B }), null, 'main', T0, BOUND)).toBeNull();
    expect(autoReleaseHold(rows, held({ spentMs: BOUND }), null, 'main', T0, BOUND)).toBeNull();
    expect(autoReleaseHold(rows, held(), null, 'main', T0 + RELEASE_HOLD_PASS_MS + 1, BOUND)).toBeNull();
    expect(autoReleaseHold(rows, held(), person({ act: 'lift' }), 'main', T0, BOUND)).toBeNull();
  });

  it('holds nothing for an absent or non-OPEN row, another base or an unread default branch name', () => {
    expect(autoReleaseHold([], held(), null, 'main', T0, BOUND)).toBeNull();
    expect(autoReleaseHold([releaseRow({ state: 'MERGED' })], held(), null, 'main', T0, BOUND)).toBeNull();
    expect(autoReleaseHold([releaseRow({ base: 'sprint/x' })], held(), null, 'main', T0, BOUND)).toBeNull();
    expect(autoReleaseHold(rows, held(), null, 'unaskable', T0, BOUND)).toBeNull();
  });

  it('a person hold holds after spentMs is spent', () => {
    expect(releaseWaiting({ rows, record: person(), auto: held({ spentMs: BOUND }) }, 'main', T0 + MIN, BOUND)).toEqual({
      holds: true,
      pr: 3719,
      end: T0 + BOUND,
      by: 'person',
    });
  });

  it('answers the automatic hold where no person hold holds, and nothing where neither does', () => {
    expect(releaseWaiting({ rows, record: null, auto: held() }, 'main', T0, BOUND)).toEqual({ holds: true, pr: 3719, end: T0 + BOUND, by: 'auto' });
    expect(releaseWaiting({ rows, record: null, auto: null }, 'main', T0, BOUND)).toEqual({ holds: false });
    expect(releaseWaiting({ rows, record: null }, 'main', T0, BOUND)).toEqual({ holds: false });
  });
});

describe('the merge arm, mergeAt and the automatic hold', () => {
  const NOW = T0 + MIN;
  const green: DefaultBranchReading = {
    v: 1, branch: 'main', headSha: MAIN_TIP, head: 'green', settled: { sha: MAIN_TIP, state: 'green' }, failingRuns: [],
    headSince: '2026-11-26T20:00:00Z', askedAt: iso(NOW), at: iso(NOW),
  };
  const slice: PrIndexRow = {
    number: 3738, head: 'feature/x', base: 'main', state: 'OPEN', draft: false, checks: 'green', review: '', url: 'u',
    headSha: SLICE_HEAD, checksSha: SLICE_HEAD, ciChecks: 'green', plotReview: 'success', plotReviewSha: SLICE_HEAD,
    plotReviewJudged: 'success', plotReviewCheckedSha: SLICE_HEAD,
  };
  const arm = (over: Partial<SlicePrNextReadings> = {}) =>
    mergeArm({
      row: slice,
      newestMerged: null,
      scope: { read: 'none', why: 'no-active-sprint' },
      reviewRun: null,
      reviewStarts: null,
      verdict: { read: 'absent' },
      defaultBranch: green,
      defaultBranchName: 'main',
      desk: { dead: false, why: 'live' },
      backend: 'github',
      mergerApp: { read: 'usable' },
      config: { autoReview: true, reviewBoundMs: BOUND, startBudget: 3, checksWaitMs: BOUND },
      now: NOW,
      release: { rows: [releaseRow()], record: null, auto: held() },
      ...over,
    });

  it('the merge arm holds release-waiting for the automatic hold and merges once it holds nothing', () => {
    expect(arm()).toEqual({ step: 'hold', reason: 'release-waiting' });
    expect(arm({ release: { rows: [releaseRow()], record: null, auto: held({ since: null }) } })).toEqual({ step: 'merge', head: SLICE_HEAD });
    expect(arm({ release: { rows: [releaseRow()], record: null, auto: null } })).toEqual({ step: 'merge', head: SLICE_HEAD });
  });

  const ports = (auto: ReleaseHoldRecord | null): { p: MergePorts; calls: string[][] } => {
    const calls: string[][] = [];
    const pr: Pr = {
      number: 3738, repo: '', head: 'feature/x', base: 'main', state: 'OPEN', mergedAt: null, mergeCommit: '',
      draft: false, mergeable: 'mergeable', review: '', checks: 'green', failingChecks: [], url: '', author: '',
      headSha: SLICE_HEAD, checksSha: SLICE_HEAD,
    };
    const p = {
      host: {
        backend: async () => answered('github'),
        prState: async () => answered(pr),
        prReview: async () => answered({ sha: SLICE_HEAD, state: 'success', description: '', time: '', bypass: false }),
        reviewWriter: async () => answered(''),
        prConversation: async () => answered({ prAuthor: 'author', rows: [] }),
      },
      scripts: { hostSaid: async (args: string[]) => { calls.push(args); return { answer: 'answered', said: '' }; } },
      defaultBranch: { read: async () => answered(green) },
      refs: { remoteSha: async () => answered({ sha: MAIN_TIP }), defaultBranch: async () => answered('main') },
      checksWaitMs: BOUND,
      now: () => NOW,
      caller: 'person',
      releaseHold: {
        record: { read: async () => answered(null), write: async () => answered(undefined) },
        auto: { read: async () => answered(auto), write: async () => answered(undefined) },
        rows: async () => answered([releaseRow()]),
      },
      prHold: NO_PR_HOLD,
    } as unknown as MergePorts;
    return { p, calls };
  };

  it('mergeAt refuses release-waiting for the automatic hold and merges nothing', async () => {
    const { p, calls } = ports(held());
    expect(await mergeAt(p, 3738, SLICE_HEAD)).toMatchObject({ merged: false, reason: 'release-waiting' });
    expect(calls).toEqual([]);
  });

  it('mergeAt merges where the automatic record holds nothing', async () => {
    const { p, calls } = ports(held({ at: iso(NOW - RELEASE_HOLD_PASS_MS - 1) }));
    expect(await mergeAt(p, 3738, SLICE_HEAD)).toMatchObject({ merged: true });
    expect(calls).toHaveLength(1);
  });
});

describe('the automatic hold file', () => {
  let dir = '';
  afterEach(() => {
    if (dir !== '') rmSync(dir, { recursive: true, force: true });
    dir = '';
  });

  it('reads null for no file, an unparseable file and another version, and round-trips a record', async () => {
    dir = mkdtempSync(join(tmpdir(), 'release-hold-'));
    const path = join(dir, 'state', 'release-hold.json');
    const store = releaseHoldAt(path);
    expect(await store.read()).toEqual(answered(null));
    expect(await store.write(held())).toEqual(answered(undefined));
    expect(await store.read()).toEqual(answered(held()));
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(held());
    writeFileSync(path, '{ not json');
    expect(await store.read()).toEqual(answered(null));
    writeFileSync(path, JSON.stringify({ ...held(), v: 2 }));
    expect(await store.read()).toEqual(answered(null));
    writeFileSync(path, JSON.stringify({ ...held(), holds: true }));
    expect(await store.read()).toEqual(answered(null));
    writeFileSync(path, '  \n');
    expect(await store.read()).toEqual(answered(null));
  });
});
