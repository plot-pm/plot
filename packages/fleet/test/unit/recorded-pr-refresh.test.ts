import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { prIndexFile } from '@plot-pm/domain/adapters';
import { readerLockFixture } from '@plot-pm/domain/adapters/reader-lock/reader-lock-fixture';
import { answered, failed } from '@plot-pm/domain';
import { OPEN_SWEEP_MS } from '@plot-pm/domain/rules/open-sweep';
import type { Pr } from '@plot-pm/domain/entities/pr';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { Host, PrListing, PrListingQuery } from '@plot-pm/domain/ports/host';
import type { PrIndexStore } from '@plot-pm/domain/ports/pr-index';
import type { Scripts } from '@plot-pm/domain/ports/scripts';

import { fleetPrs } from '../../src/shared/fleet-clock.ts';
import { freshPrState, writePrStore, type PrState, type PrWorld } from '../../src/shared/pr-refresh.ts';
import {
  RECORDED_PR_ASK_CAP,
  RECORDED_PR_REASK_MS,
  recordedPrWorld,
  refreshRecordedPrs,
  type RecordedPrPass,
} from '../../src/shared/recorded-pr-refresh.ts';
import { removeTree as rmTree } from '../rm-tree.ts';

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

describe('the open sweep', () => {
  type Answer = 'MERGED' | 'CLOSED' | 'OPEN' | 'null' | 'failed' | 'thrown';
  /** A host whose open listing holds `open` and whose `prState` answers each number per `answers`, MERGED by default. */
  const sweepHost = (
    log: { listings: PrListingQuery[]; asked: Array<[number, boolean]> },
    open: number[],
    answers: Record<number, Answer> = {},
    listing: Partial<PrListing> | 'thrown' = {},
  ): Host => ({
    backend: async () => answered('bitbucket'),
    prListing: async (query: PrListingQuery): Promise<PrListing> => {
      log.listings.push(query);
      if (listing === 'thrown') throw new Error('listing threw');
      return { answer: 'answered', rows: open.map((number) => ({ number, state: 'OPEN' })), complete: { open: 'whole' }, refusal: null, ...listing };
    },
    prState: async (ref: string | number, o?: { withChecks?: boolean }) => {
      const number = Number(ref);
      log.asked.push([number, o?.withChecks === true]);
      const word = answers[number] ?? 'MERGED';
      if (word === 'thrown') throw new Error('prState threw');
      if (word === 'failed') return failed();
      if (word === 'null') return answered(null);
      const pr = prOf(number);
      return answered({
        ...pr, head: number === 7 ? 'feature/held' : pr.head, state: word,
        mergedAt: word === 'MERGED' ? '2026-12-04T09:00:00Z' : null,
      });
    },
  }) as unknown as Host;
  const logOf = () => ({ listings: [] as PrListingQuery[], asked: [] as Array<[number, boolean]> });
  const sweepWorld = (named: () => Promise<readonly number[] | null> = async () => []) => recordedPrWorld(named, { openSweep: true });
  const seed = async (rows: PrIndexRow[]): Promise<void> => { await writePrStore('bitbucket', rows, 'whole', store); };
  const openRow = (number: number): PrIndexRow => ({ ...HELD, number, head: `feature/n${number}`, url: `https://example.test/pr/${number}` });
  const bytesOf = async (): Promise<Buffer> => {
    const file = await store.location('bitbucket');
    return fs.readFileSync(file.ok ? file.value : '');
  };

  it('asks a stored OPEN row the open listing dropped by number, and a MERGED answer replaces it, keeping every other row and complete', async () => {
    await seed([HELD, openRow(8)]);
    const log = logOf();
    const state = freshPrState();
    expect(await refreshRecordedPrs(sweepWorld(), state, passOf(sweepHost(log, [8])))).toBe(2);
    expect(log.listings).toEqual([{ state: 'open', limit: 1000 }]);
    expect(log.asked).toEqual([[7, false]]);
    const held = await store.read('bitbucket');
    expect(held.ok && held.value?.complete).toBe(true);
    expect(held.ok && held.value?.rows.map((r) => [r.number, r.state])).toEqual([[7, 'MERGED'], [8, 'OPEN']]);
    expect(state.prsByNumber?.get(7)?.state).toBe('MERGED');
    expect(state.prs?.get('feature/held')).toBeUndefined();
    expect(state.prs?.get('feature/n8')?.number).toBe(8);
  });

  it('folds a CLOSED answer the same way', async () => {
    const log = logOf();
    const state = freshPrState();
    await refreshRecordedPrs(sweepWorld(), state, passOf(sweepHost(log, [], { 7: 'CLOSED' })));
    const held = await store.read('bitbucket');
    expect(held.ok && held.value?.rows.map((r) => [r.number, r.state])).toEqual([[7, 'CLOSED']]);
    expect(held.ok && held.value?.complete).toBe(true);
    expect(state.prsByNumber?.get(7)?.state).toBe('CLOSED');
  });

  it.each(['OPEN', 'null', 'failed', 'thrown'] as const)('writes nothing for an %s answer, and the row stays OPEN', async (word) => {
    const bytes = await bytesOf();
    const log = logOf();
    const state = freshPrState();
    await refreshRecordedPrs(sweepWorld(), state, passOf(sweepHost(log, [], { 7: word })));
    expect(log.asked).toEqual([[7, false]]);
    expect((await bytesOf()).equals(bytes)).toBe(true);
    expect(state.prsByNumber).toBeNull();
  });

  it('asks no open listing on a second pass within the hour, and asks again at the hour', async () => {
    const log = logOf();
    const world = sweepWorld();
    await refreshRecordedPrs(world, freshPrState(), passOf(sweepHost(log, [7])));
    await refreshRecordedPrs(world, freshPrState(), passOf(sweepHost(log, [7]), { now: T0 + OPEN_SWEEP_MS - 1 }));
    expect(log.listings).toHaveLength(1);
    await refreshRecordedPrs(world, freshPrState(), passOf(sweepHost(log, [7]), { now: T0 + OPEN_SWEEP_MS }));
    expect(log.listings).toHaveLength(2);
  });

  it.each([
    ['failed', { answer: 'failed', rows: [], refusal: { said: 'boom' } } as Partial<PrListing>],
    ['thrown', 'thrown' as const],
  ])('asks no number after a %s listing and waits the hour', async (_word, listing) => {
    const log = logOf();
    const world = sweepWorld();
    await refreshRecordedPrs(world, freshPrState(), passOf(sweepHost(log, [], {}, listing)));
    expect(log.asked).toEqual([]);
    await refreshRecordedPrs(world, freshPrState(), passOf(sweepHost(log, []), { now: T0 + OPEN_SWEEP_MS - 1 }));
    expect(log.listings).toHaveLength(1);
    expect(log.asked).toEqual([]);
  });

  it('sweeps where named() answers null', async () => {
    const log = logOf();
    await refreshRecordedPrs(sweepWorld(async () => null), freshPrState(), passOf(sweepHost(log, [])));
    expect(log.asked).toEqual([[7, false]]);
    const held = await store.read('bitbucket');
    expect(held.ok && held.value?.rows[0]?.state).toBe('MERGED');
  });

  it('asks dropped numbers before recorded numbers under the shared cap of 5', async () => {
    await seed([20, 21, 22, 23, 24, 25].map(openRow));
    const log = logOf();
    const world = sweepWorld(async () => [90, 91]);
    expect(await refreshRecordedPrs(world, freshPrState(), passOf(sweepHost(log, [20, 21, 22]), {}))).toBe(1 + RECORDED_PR_ASK_CAP);
    expect(log.asked).toEqual([[25, false], [24, false], [23, false], [91, true], [90, true]]);
    log.asked.length = 0;
    await seed([20, 21, 22, 23, 24, 25, 26, 27, 28, 29].map(openRow));
    const capped = sweepWorld(async () => [90]);
    await refreshRecordedPrs(capped, freshPrState(), passOf(sweepHost(log, [])));
    expect(log.asked).toEqual([[29, false], [28, false], [27, false], [26, false], [25, false]]);
  });

  it('holds an asked dropped number back for the sweep interval', async () => {
    const log = logOf();
    const world = sweepWorld();
    const host = sweepHost(log, [], { 7: 'OPEN' });
    await refreshRecordedPrs(world, freshPrState(), passOf(host));
    world.openSweptAt = null;
    await refreshRecordedPrs(world, freshPrState(), passOf(host, { now: T0 + OPEN_SWEEP_MS - 1 }));
    expect(log.asked).toEqual([[7, false]]);
  });

  it('asks nothing while a back-off holds this connector and account', async () => {
    const log = logOf();
    const backoff: PrState = { ...freshPrState(), prNextAt: T0 + 60_000, prNextIsBackoff: true };
    await refreshRecordedPrs(sweepWorld(), backoff, passOf(sweepHost(log, [])));
    const gated = { ...freshPrState(), prAccount: 'acme' };
    const issueGate = { connector: 'bitbucket', account: 'acme', requests: 1, nextAt: T0, backoffUntil: T0 + 60_000 };
    await refreshRecordedPrs(sweepWorld(), gated, passOf(sweepHost(log, []), { issueGate }));
    expect(log).toEqual({ listings: [], asked: [] });
  });

  it('writes nothing and changes no map where the fence answers false', async () => {
    const bytes = await bytesOf();
    const state = freshPrState();
    await refreshRecordedPrs(sweepWorld(), state, passOf(sweepHost(logOf(), []), { fenceFold: async () => false }));
    expect((await bytesOf()).equals(bytes)).toBe(true);
    expect(state.prsByNumber).toBeNull();
  });

  it('does not sweep a world built without the sweep', async () => {
    const log = logOf();
    await refreshRecordedPrs(recordedPrWorld(async () => []), freshPrState(), passOf(sweepHost(log, [])));
    expect(log).toEqual({ listings: [], asked: [] });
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
