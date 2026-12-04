import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { prIndexFile, readerLockFixture } from '@plot-pm/domain/adapters';
import { answered, failed } from '@plot-pm/domain';
import type { Pr } from '@plot-pm/domain/entities/pr';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { Host } from '@plot-pm/domain/ports/host';
import type { PrIndexStore } from '@plot-pm/domain/ports/pr-index';
import type { Scripts } from '@plot-pm/domain/ports/scripts';

import { fleetPrs } from '../../src/shared/fleet-clock.js';
import { freshPrState, writePrStore, type PrState, type PrWorld } from '../../src/shared/pr-refresh.js';
import {
  RECORDED_PR_ASK_CAP,
  RECORDED_PR_REASK_MS,
  recordedPrWorld,
  refreshRecordedPrs,
  type RecordedPrPass,
} from '../../src/shared/recorded-pr-refresh.js';
import { removeTree as rmTree } from '../rm-tree.mjs';

const HELD: PrIndexRow = {
  number: 7, head: 'feature/held', state: 'OPEN', draft: false, checks: 'green', review: '',
  url: 'https://example.test/pr/7', updatedAt: '2026-12-03T10:00:00Z',
};

const prOf = (number: number): Pr => ({
  number, repo: '', head: `feature/n${number}`, base: 'main', state: 'OPEN', mergedAt: null, mergeCommit: '',
  draft: false, mergeable: 'mergeable', review: '', checks: 'pending', failingChecks: [],
  url: `https://example.test/pr/${number}`, author: 'agent', headSha: 'c'.repeat(40), ciChecks: 'pending',
});

/** A host that answers each number in `missing` with null, fails every number in `failing`, and answers any other OPEN. */
const hostOf = (asked: number[], opts: { missing?: number[]; failing?: number[] } = {}): Host => ({
  backend: async () => answered('bitbucket'),
  prState: async (ref: string | number, o?: { withChecks?: boolean }) => {
    asked.push(Number(ref));
    if (o?.withChecks !== true) throw new Error('asked without checks');
    if (opts.failing?.includes(Number(ref))) return failed();
    if (opts.missing?.includes(Number(ref))) return answered(null);
    return answered(prOf(Number(ref)));
  },
}) as unknown as Host;

let home: string;
let store: PrIndexStore;
beforeEach(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-recorded-refresh-'));
  process.env.PLOT_PR_INDEX_HOME = home;
  store = prIndexFile({ cwd: home });
  await writePrStore('bitbucket', [HELD], 'whole', store);
});
afterEach(() => {
  delete process.env.PLOT_PR_INDEX_HOME;
  rmTree(home);
});

const direct = <T,>(call: () => Promise<T>): Promise<T> => call();
const T0 = Date.parse('2026-12-04T10:00:00Z');
const passOf = (host: Host, over: Partial<RecordedPrPass> = {}): RecordedPrPass =>
  ({ host, backend: 'bitbucket', store, ask: direct, issueGate: null, now: T0, ...over });
const rowsOf = async (): Promise<number[]> => {
  const held = await store.read('bitbucket');
  return held.ok && held.value !== null ? held.value.rows.map((r) => r.number) : [];
};

describe('refreshRecordedPrs', () => {
  it('asks a recorded number the index lacks once, and folds its OPEN row into the index and the maps', async () => {
    const asked: number[] = [];
    const state = freshPrState();
    const world = recordedPrWorld(async () => [77, 7]);
    expect(await refreshRecordedPrs(world, state, passOf(hostOf(asked)))).toBe(1);
    expect(asked).toEqual([77]);
    const held = await store.read('bitbucket');
    expect(held.ok && held.value?.rows.find((r) => r.number === 77)).toMatchObject({ state: 'OPEN', head: 'feature/n77', checks: 'pending', ciChecks: 'pending', base: 'main' });
    expect(state.prsByNumber?.get(77)?.head).toBe('feature/n77');
    expect(state.prs?.get('feature/n77')?.number).toBe(77);
    expect(state.prs?.get('feature/held')?.number).toBe(7);
    asked.length = 0;
    await refreshRecordedPrs(world, state, passOf(hostOf(asked), { now: T0 + RECORDED_PR_REASK_MS + 1 }));
    expect(asked).toEqual([]);
  });

  it('keeps every held row and the store\'s complete flag', async () => {
    const before = await store.read('bitbucket');
    await refreshRecordedPrs(recordedPrWorld(async () => [77]), freshPrState(), passOf(hostOf([])));
    const after = await store.read('bitbucket');
    expect(before.ok && before.value?.complete).toBe(true);
    expect(after.ok && after.value?.complete).toBe(true);
    expect(after.ok && after.value?.watermark).toBe(before.ok ? before.value?.watermark : null);
    expect(after.ok && after.value?.wholeAt).toBe(before.ok ? before.value?.wholeAt : null);
    expect(await rowsOf()).toEqual([7, 77]);
  });

  it('asks nothing for a number the index holds', async () => {
    const asked: number[] = [];
    expect(await refreshRecordedPrs(recordedPrWorld(async () => [7]), freshPrState(), passOf(hostOf(asked)))).toBe(0);
    expect(asked).toEqual([]);
  });

  it('writes no row for a not-found or failed answer, and asks neither again within 10 minutes', async () => {
    const asked: number[] = [];
    const file = await store.location('bitbucket');
    const bytes = fs.readFileSync(file.ok ? file.value : '');
    const world = recordedPrWorld(async () => [80, 81]);
    const host = hostOf(asked, { missing: [80], failing: [81] });
    await refreshRecordedPrs(world, freshPrState(), passOf(host));
    expect(asked).toEqual([81, 80]);
    expect(fs.readFileSync(file.ok ? file.value : '').equals(bytes)).toBe(true);
    await refreshRecordedPrs(world, freshPrState(), passOf(host, { now: T0 + RECORDED_PR_REASK_MS - 1 }));
    expect(asked).toEqual([81, 80]);
    await refreshRecordedPrs(world, freshPrState(), passOf(host, { now: T0 + RECORDED_PR_REASK_MS }));
    expect(asked).toEqual([81, 80, 81, 80]);
  });

  it('asks nothing while a back-off holds this connector and account', async () => {
    const asked: number[] = [];
    const backoff: PrState = { ...freshPrState(), prNextAt: T0 + 60_000, prNextIsBackoff: true };
    await refreshRecordedPrs(recordedPrWorld(async () => [77]), backoff, passOf(hostOf(asked)));
    const gated = { ...freshPrState(), prAccount: 'acme' };
    const issueGate = { connector: 'bitbucket', account: 'acme', requests: 1, nextAt: T0, backoffUntil: T0 + 60_000 };
    await refreshRecordedPrs(recordedPrWorld(async () => [77]), gated, passOf(hostOf(asked), { issueGate }));
    expect(asked).toEqual([]);
    await refreshRecordedPrs(recordedPrWorld(async () => [77]), gated, passOf(hostOf(asked), { issueGate: { ...issueGate, account: 'other' } }));
    expect(asked).toEqual([77]);
  });

  it('asks at most the cap per pass, highest first', async () => {
    const asked: number[] = [];
    const world = recordedPrWorld(async () => [90, 95, 91, 99, 92, 98, 93]);
    expect(await refreshRecordedPrs(world, freshPrState(), passOf(hostOf(asked, { missing: [90, 91, 92, 93, 95, 98, 99] })))).toBe(RECORDED_PR_ASK_CAP);
    expect(asked).toEqual([99, 98, 95, 93, 92]);
    await refreshRecordedPrs(world, freshPrState(), passOf(hostOf(asked, { missing: [90, 91] }), { now: T0 + 60_000 }));
    expect(asked.slice(5)).toEqual([91, 90]);
  });

  it('writes nothing and serves no new row where the fence refuses the fold', async () => {
    const file = await store.location('bitbucket');
    const bytes = fs.readFileSync(file.ok ? file.value : '');
    const state = freshPrState();
    await refreshRecordedPrs(recordedPrWorld(async () => [77]), state, passOf(hostOf([]), { fenceFold: async () => false }));
    expect(fs.readFileSync(file.ok ? file.value : '').equals(bytes)).toBe(true);
    expect(state.prsByNumber).toBeNull();
  });

  it('asks nothing where the index holds no store, the plans are unread, or the backend is unread', async () => {
    const asked: number[] = [];
    const empty = prIndexFile({ cwd: home });
    await refreshRecordedPrs(recordedPrWorld(async () => [77]), freshPrState(), passOf(hostOf(asked), { store: { ...empty, read: async () => answered(null) } as PrIndexStore }));
    await refreshRecordedPrs(recordedPrWorld(async () => null), freshPrState(), passOf(hostOf(asked)));
    await refreshRecordedPrs(recordedPrWorld(async () => [77]), freshPrState(), passOf(hostOf(asked), { backend: '' }));
    expect(asked).toEqual([]);
  });
});

describe('the PR beat runs the recorded ask', () => {
  const noListing = { hostSaid: async () => { throw new Error('the listing was asked'); } } as unknown as Scripts;
  const worldOf = (asked: number[], at: () => number): PrWorld => ({
    scripts: noListing,
    host: hostOf(asked),
    hostClaimsSlot: true,
    store,
    now: at,
    recorded: recordedPrWorld(async () => [77]),
  });

  it('asks on a beat where the listing is not due', async () => {
    const asked: number[] = [];
    const state: PrState = { ...freshPrState(), prAt: Date.now(), prNextAt: Date.now() + 10 * 60_000 };
    await fleetPrs(worldOf(asked, () => T0), state, { lock: readerLockFixture() }, () => undefined)();
    expect(asked).toEqual([77]);
    expect(await rowsOf()).toEqual([7, 77]);
    expect(state.calls).toBe(1);
  });

  it('asks nothing on a beat this process does not hold the reader lock', async () => {
    const asked: number[] = [];
    const lock = readerLockFixture({ isAlive: () => true });
    await lock.elect('bitbucket', { generation: 0, pid: process.pid + 1, startedAt: null, at: Date.now() });
    const state: PrState = { ...freshPrState(), prAt: Date.now(), prNextAt: Date.now() + 10 * 60_000 };
    await fleetPrs(worldOf(asked, () => T0), state, { lock }, () => undefined)();
    expect(asked).toEqual([]);
    expect(await rowsOf()).toEqual([7]);
  });
});
