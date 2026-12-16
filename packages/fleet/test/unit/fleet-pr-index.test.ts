import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { prIndexFile } from '@plot-pm/domain/adapters';
import { readerLockFixture } from '@plot-pm/domain/adapters/reader-lock/reader-lock-fixture';
import type { ReaderLock } from '@plot-pm/domain/ports/reader-lock';
import type { Host } from '@plot-pm/domain/ports/host';
import type { Scripts } from '@plot-pm/domain/ports/scripts';

import { fleetPrs, type PrLock } from '../../src/shared/fleet-clock.ts';
import { createSnapshotHolder } from '../../src/shared/snapshot-fill.ts';
import { freshPrState, memoryOverlay, type PrWorld } from '../../src/shared/pr-refresh.ts';
import { recordedPrWorld } from '../../src/shared/recorded-pr-refresh.ts';
import { removeTree as rmTree } from '../rm-tree.ts';
import { withSaidListing } from './listing-over-said.ts';

const freshLock = (lock: ReaderLock = readerLockFixture()): PrLock => ({ lock });

const ROW = {
  number: 7, head: 'feature/a', state: 'OPEN', draft: false, checks: 'pass',
  review: 'none', url: 'https://example.test/pr/7', updatedAt: '2026-10-09T10:00:00Z',
};

const hostFake = { backend: async () => ({ ok: true as const, value: 'github' }) } as unknown as Host;

const scriptsFake = (calls: string[][], answer: () => { answer: string; stdout: string; said?: string }): Scripts => ({
  hostSaid: async (args: readonly string[]) => {
    calls.push([...args]);
    return args[0] === 'pr-list' ? answer() : { answer: 'unaskable', stdout: '' };
  },
} as unknown as Scripts);

let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-fleet-pr-index-'));
  process.env.PLOT_PR_INDEX_HOME = home;
});
afterEach(() => {
  delete process.env.PLOT_PR_INDEX_HOME;
  rmTree(home);
});

const world = (calls: string[][], answer: () => { answer: string; stdout: string; said?: string }): PrWorld => {
  const scripts = scriptsFake(calls, answer);
  return { scripts, host: withSaidListing(hostFake, scripts.hostSaid), store: prIndexFile({ cwd: home }) };
};

describe('the fleet writes the PR index', () => {
  it('folds the host answer into the store', async () => {
    const calls: string[][] = [];
    const w = world(calls, () => ({ answer: 'answered', stdout: JSON.stringify(ROW) }));
    await fleetPrs(w, freshPrState(), freshLock(), () => undefined)();
    const held = await w.store.read('github');
    expect(held.ok && held.value?.rows.map((r) => r.number)).toEqual([7]);
  });

  it('leaves the store byte-identical when the host refuses', async () => {
    const calls: string[][] = [];
    const good = world(calls, () => ({ answer: 'answered', stdout: JSON.stringify(ROW) }));
    await fleetPrs(good, freshPrState(), freshLock(), () => undefined)();
    const file = (await good.store.location('github'));
    const path_ = file.ok ? file.value : '';
    const before = fs.readFileSync(path_);
    const bad = world(calls, () => ({ answer: 'failed', stdout: '', said: 'HTTP 502' }));
    await fleetPrs(bad, freshPrState(), freshLock(), () => undefined)();
    expect(fs.readFileSync(path_).equals(before)).toBe(true);
  });

  it('holds the cadence gate: a second pass before the interval asks the host nothing', async () => {
    const calls: string[][] = [];
    const state = freshPrState();
    const run = fleetPrs(
      world(calls, () => ({ answer: 'answered', stdout: JSON.stringify(ROW) })),
      state,
      freshLock(),
      () => undefined,
    );
    await run();
    const asked = calls.filter((c) => c[0] === 'pr-list').length;
    await run();
    expect(calls.filter((c) => c[0] === 'pr-list').length).toBe(asked);
  });
});

describe('a reader with no fleet writes nothing', () => {
  it('keeps its fold in memory and leaves the file alone', async () => {
    const calls: string[][] = [];
    const real = prIndexFile({ cwd: home });
    const w: PrWorld = { ...world(calls, () => ({ answer: 'answered', stdout: JSON.stringify(ROW) })), store: memoryOverlay(real) };
    await fleetPrs(w, freshPrState(), freshLock(), () => undefined)();
    const mine = await w.store.read('github');
    expect(mine.ok && mine.value?.rows.map((r) => r.number)).toEqual([7]);
    const onDisk = await real.read('github');
    expect(onDisk.ok && onDisk.value).toBeNull();
  });
});

describe('the PR pass elects a reader', () => {
  it('a beat that loses the election asks the host nothing and touches no store', async () => {
    const calls: string[][] = [];
    const lock = readerLockFixture({ isAlive: () => true });
    // A live other pid takes the lock first; this pass's own election then reads `held`.
    await lock.elect('github', { generation: 0, pid: process.pid + 1, startedAt: null, at: Date.now() });
    const w = world(calls, () => ({ answer: 'answered', stdout: JSON.stringify(ROW) }));
    await fleetPrs(w, freshPrState(), { lock }, () => undefined)();
    expect(calls.filter((c) => c[0] === 'pr-list').length).toBe(0);
    const held = await w.store.read('github');
    expect(held.ok && held.value).toBeNull();
  });

  it('a newly electing process adopts the holder-published cadence once, at cold start', async () => {
    const lock = readerLockFixture();
    const future = Date.now() + 999_000;
    await lock.writeReaderState('github', {
      v: 1, prError: 'HTTP 502', prNextAt: future, prNextIsBackoff: true, prFullReadFailedAt: 123, at: Date.now(),
    });
    const calls: string[][] = [];
    const w = world(calls, () => ({ answer: 'answered', stdout: JSON.stringify(ROW) }));
    await fleetPrs(w, freshPrState(), { lock }, () => undefined)();
    // The adopted backoff held the gate shut, so the host was never asked this pass.
    expect(calls.filter((c) => c[0] === 'pr-list').length).toBe(0);
  });

  it('a lock that cannot be written skips the pass and warns once per cause, not once per beat', async () => {
    const lock = readerLockFixture({ broken: true });
    const calls: string[][] = [];
    const warnings: string[] = [];
    const run = fleetPrs(world(calls, () => ({ answer: 'answered', stdout: JSON.stringify(ROW) })), freshPrState(), { lock }, (line) => warnings.push(line));
    await run();
    await run();
    await run();
    expect(calls.filter((c) => c[0] === 'pr-list').length).toBe(0);
    expect(warnings.length).toBe(1);
  });

  it('fences the fold: a takeover mid-pass skips only the write, and still serves this pass own answer', async () => {
    // This process's own pid reads as dead, so a same-moment `elect` by another
    // pid takes the lock over rather than reading `held` against a live claim.
    const lock = readerLockFixture({ isAlive: (pid) => pid !== process.pid });
    const state = freshPrState();
    const calls: string[][] = [];
    const scripts: Scripts = {
      hostSaid: async (args: readonly string[]) => {
        calls.push([...args]);
        if (args[0] !== 'pr-list') return { answer: 'unaskable', stdout: '' };
        // The host call is awaited before the fold's fence check; a takeover
        // landing here simulates another process electing between this
        // pass's host read and the write that fence guards.
        await lock.elect('github', { generation: 0, pid: process.pid + 1, startedAt: null, at: Date.now() });
        return { answer: 'answered', stdout: JSON.stringify(ROW) };
      },
    } as unknown as Scripts;
    const w: PrWorld = { scripts, host: withSaidListing(hostFake, scripts.hostSaid), store: prIndexFile({ cwd: home }) };
    await fleetPrs(w, state, { lock }, () => undefined)();
    expect(state.prs?.get('feature/a')?.number).toBe(7);
    const onDisk = await prIndexFile({ cwd: home }).read('github');
    expect(onDisk.ok && onDisk.value).toBeNull();
  });

  describe('fences the publish', () => {
    const THEIRS = { v: 1 as const, prError: 'theirs', prNextAt: 42, prNextIsBackoff: false, prFullReadFailedAt: null, prAt: 41, at: 40 };
    // This process's own pid reads as dead, so `elect` by another pid takes the lock over.
    const takeoverLock = (): ReaderLock => readerLockFixture({ isAlive: (pid) => pid !== process.pid });
    const takeOver = async (lock: ReaderLock): Promise<void> => {
      await lock.elect('github', { generation: 0, pid: process.pid + 1, startedAt: null, at: Date.now() });
      await lock.writeReaderState('github', THEIRS);
    };
    const takeoverWorld = (lock: ReaderLock, during: 'list' | 'throw' | 'none', extra: Partial<PrWorld> = {}, host: Host = hostFake): PrWorld => {
      const scripts = {
        hostSaid: async (args: readonly string[]) => {
          if (args[0] !== 'pr-list') return { answer: 'unaskable', stdout: '' };
          if (during !== 'none') await takeOver(lock);
          if (during === 'throw') throw new Error('host gone');
          return { answer: 'answered', stdout: JSON.stringify(ROW) };
        },
      } as unknown as Scripts;
      return { scripts, host: withSaidListing(host, scripts.hostSaid), store: prIndexFile({ cwd: home }), ...extra };
    };

    it('a takeover before the fence leaves the new holder published state', async () => {
      const lock = takeoverLock();
      await fleetPrs(takeoverWorld(lock, 'list'), freshPrState(), { lock }, () => undefined)();
      const published = await lock.readerState('github');
      expect(published.ok && published.value).toEqual(THEIRS);
    });

    it('a takeover after the fold fence passed, during afterAnswer, leaves the new holder published state', async () => {
      const lock = takeoverLock();
      let answered = 0;
      const w = takeoverWorld(lock, 'none', { afterAnswer: async () => { answered += 1; await takeOver(lock); } });
      await fleetPrs(w, freshPrState(), { lock }, () => undefined)();
      // The fold ran under the lock, so the takeover came after its fence.
      const onDisk = await prIndexFile({ cwd: home }).read('github');
      expect(onDisk.ok && onDisk.value?.rows.map((r) => r.number)).toEqual([7]);
      expect(answered).toBe(1);
      const published = await lock.readerState('github');
      expect(published.ok && published.value).toEqual(THEIRS);
    });

    it('a takeover on a pass whose host call throws leaves the new holder published state', async () => {
      const lock = takeoverLock();
      await fleetPrs(takeoverWorld(lock, 'throw'), freshPrState(), { lock }, () => undefined)();
      const published = await lock.readerState('github');
      expect(published.ok && published.value).toEqual(THEIRS);
    });

    it('a beat that lost the lock asks no recorded PR', async () => {
      // A first pass under a lock this process holds leaves a store for the recorded pass to read.
      await fleetPrs(world([], () => ({ answer: 'answered', stdout: JSON.stringify(ROW) })), freshPrState(), freshLock(), () => undefined)();
      const asked: number[] = [];
      const host = {
        ...hostFake,
        prState: async (n: number) => { asked.push(n); return { ok: true as const, value: null }; },
      } as unknown as Host;
      const lock = takeoverLock();
      const recorded = recordedPrWorld(async () => [9]);
      await fleetPrs(takeoverWorld(lock, 'list', { recorded }, host), freshPrState(), { lock }, () => undefined)();
      expect(asked).toEqual([]);
    });

    it('a gate-closed beat that lost the lock asks no recorded PR', async () => {
      await fleetPrs(world([], () => ({ answer: 'answered', stdout: JSON.stringify(ROW) })), freshPrState(), freshLock(), () => undefined)();
      const asked: number[] = [];
      const host = {
        ...hostFake,
        prState: async (n: number) => { asked.push(n); return { ok: true as const, value: null }; },
      } as unknown as Host;
      const lock = takeoverLock();
      const state = freshPrState();
      state.prNextAt = Date.now() + 999_000;
      // The holder read is the one check a gate-closed beat makes; a takeover landing on it is the lost lock.
      const fenced: ReaderLock = { ...lock, holder: async (key) => { await takeOver(lock); return lock.holder(key); } };
      await fleetPrs(takeoverWorld(lock, 'none', { recorded: recordedPrWorld(async () => [9]) }, host), state, { lock: fenced }, () => undefined)();
      expect(asked).toEqual([]);
    });

    it('a pass that holds the lock still publishes and asks its recorded PR', async () => {
      await fleetPrs(world([], () => ({ answer: 'answered', stdout: JSON.stringify(ROW) })), freshPrState(), freshLock(), () => undefined)();
      const asked: number[] = [];
      const host = {
        ...hostFake,
        prState: async (n: number) => { asked.push(n); return { ok: true as const, value: null }; },
      } as unknown as Host;
      const lock = readerLockFixture();
      await fleetPrs(takeoverWorld(lock, 'none', { recorded: recordedPrWorld(async () => [9]) }, host), freshPrState(), { lock }, () => undefined)();
      const published = await lock.readerState('github');
      expect(published.ok && published.value?.prError).toBeNull();
      expect(asked).toEqual([9]);
    });

    it('a held beat still writes the heartbeat', async () => {
      const lock = readerLockFixture({ isAlive: () => true });
      await lock.elect('github', { generation: 0, pid: process.pid + 1, startedAt: null, at: Date.now() });
      await fleetPrs(takeoverWorld(lock, 'none'), freshPrState(), { lock }, () => undefined)();
      const beats = await lock.heartbeats('github');
      expect(beats.ok && beats.value.map((b) => b.name)).toContain('fleetd');
    });
  });

  it('publishes this reader cadence and a fleetd heartbeat at the end of a pass that held the lock', async () => {
    const lock = readerLockFixture();
    const calls: string[][] = [];
    const w = world(calls, () => ({ answer: 'answered', stdout: JSON.stringify(ROW) }));
    await fleetPrs(w, freshPrState(), { lock }, () => undefined)();
    const published = await lock.readerState('github');
    expect(published.ok && published.value?.prError).toBeNull();
    const beats = await lock.heartbeats('github');
    expect(beats.ok && beats.value.map((b) => b.name)).toContain('fleetd');
  });

  it('publishes when the last read answered, also where no row changed, and keeps it through a failed read', async () => {
    const lock = readerLockFixture();
    const holder = createSnapshotHolder();
    const state = freshPrState();
    let at = Date.parse('2026-11-25T10:00:00Z');
    let answer = (): { answer: string; stdout: string; said?: string } => ({ answer: 'answered', stdout: JSON.stringify(ROW) });
    const w: PrWorld = { ...world([], () => answer()), now: () => at, record: holder.record };
    const pass = async (): Promise<void> => {
      state.prNextAt = 0;
      state.prNextIsBackoff = false;
      await fleetPrs(w, state, { lock }, () => undefined)();
    };
    await pass();
    const first = at;
    at = Date.parse('2026-11-25T13:57:30Z');
    await pass();
    const prs = holder.current().readings.prs;
    // The snapshot moves only on content: an unchanged answer keeps the first reading and its time.
    expect(prs.state === 'read' && prs.readAt).toBe(first);
    const answered = await lock.readerState('github');
    expect(answered.ok && answered.value?.prAt).toBe(at);
    const lastAnswer = at;
    at = Date.parse('2026-11-25T14:05:00Z');
    answer = () => ({ answer: 'failed', stdout: '', said: 'HTTP 502' });
    await pass();
    const failed = holder.current().readings.prs;
    expect(failed.state === 'failed' && failed.readAt).toBe(at);
    const after = await lock.readerState('github');
    expect(after.ok && after.value?.prAt).toBe(lastAnswer);
    expect(after.ok && after.value?.prError).not.toBeNull();
  });

  it('keeps the published answer time where a delta changed rows its fold could not write', async () => {
    const lock = readerLockFixture();
    const holder = createSnapshotHolder();
    const state = freshPrState();
    const real = prIndexFile({ cwd: home });
    let writable = true;
    const store = { ...real, write: async (...args: Parameters<typeof real.write>) => {
      if (!writable) throw new Error('EROFS');
      return real.write(...args);
    } };
    let at = Date.parse('2026-11-25T10:00:00Z');
    let row = ROW;
    const w: PrWorld = { ...world([], () => ({ answer: 'answered', stdout: JSON.stringify(row) })), store, now: () => at, record: holder.record };
    const pass = async (): Promise<void> => {
      state.prNextAt = 0;
      state.prNextIsBackoff = false;
      await fleetPrs(w, state, { lock }, () => undefined)();
    };
    await pass();
    const first = at;
    writable = false;
    at = Date.parse('2026-11-25T13:57:30Z');
    row = { ...ROW, checks: 'fail', updatedAt: '2026-11-25T13:50:00Z' };
    await pass();
    // The delta's fold is absent, so the snapshot keeps the first pass's rows.
    const prs = holder.current().readings.prs;
    expect(prs.state === 'read' && prs.readAt).toBe(first);
    expect(prs.state === 'read' && prs.value.map((r) => r.checks)).toEqual(['pass']);
    // The answer time the board counts the age from names those rows, not the delta.
    const published = await lock.readerState('github');
    expect(published.ok && published.value?.prAt).toBe(first);
  });
});
