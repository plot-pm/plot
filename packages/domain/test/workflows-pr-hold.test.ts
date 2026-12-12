import { describe, expect, it } from 'vitest';

import type { Pr, PrState } from '../src/entities/pr.ts';
import type { PrHoldPersonRecord, PrHoldReading } from '../src/entities/pr-hold-person.ts';
import { answered, failed, type PortResult } from '../src/port-result.ts';
import type { PrHoldPersonStore } from '../src/ports/pr-hold-person.ts';
import { prHoldAt, prHoldLiftAt, type PrHoldPorts } from '../src/workflows/pr-hold.ts';

const T0 = Date.parse('2026-12-06T21:53:42.000Z');
const T1 = Date.parse('2026-12-06T22:30:00.000Z');

const pr = (state: PrState): Pr => ({
  number: 12, repo: '', head: 'feature/x', base: 'main', state, mergedAt: null, mergeCommit: '',
  draft: false, mergeable: 'mergeable', review: '', checks: 'green', failingChecks: [], url: '', author: '',
  headSha: 'a'.repeat(40), checksSha: 'a'.repeat(40),
});

/** An in-memory store that counts its calls; `opts` makes its reads or writes fail. */
const memory = (initial: Record<number, PrHoldReading> = {}, opts: { readFails?: boolean; writeFails?: boolean } = {}) => {
  const files = new Map<number, PrHoldReading>(Object.entries(initial).map(([k, v]) => [Number(k), v]));
  const calls = { read: 0, write: 0 };
  const store: PrHoldPersonStore = {
    read: async (n) => {
      calls.read += 1;
      if (opts.readFails === true) return failed<PrHoldReading>();
      return answered(files.get(n) ?? { kind: 'absent' });
    },
    write: async (record: PrHoldPersonRecord) => {
      calls.write += 1;
      if (opts.writeFails === true) return failed<void>();
      files.set(record.pr, { kind: 'record', record });
      return answered(undefined);
    },
  };
  return { store, files, calls };
};

const portsOf = (
  store: PrHoldPersonStore,
  over: Partial<PrHoldPorts> = {},
  lookup: PortResult<Pr | null> = answered(pr('OPEN')),
) => {
  const hostCalls: unknown[] = [];
  const ports: PrHoldPorts = {
    caller: 'person',
    who: 'jwloka',
    store,
    host: { prState: async (ref) => { hostCalls.push(ref); return lookup; } },
    now: () => T0,
    ...over,
  };
  return { ports, hostCalls };
};

const HOLD: PrHoldPersonRecord = { v: 1, pr: 12, act: 'hold', at: new Date(T0).toISOString(), by: 'jwloka', reason: 'customer' };

describe('prHoldAt', () => {
  it('writes a hold on an open PR', async () => {
    const m = memory();
    const { ports, hostCalls } = portsOf(m.store);
    expect(await prHoldAt(ports, 12, 'customer')).toEqual({ ok: true, act: 'hold', pr: 12, at: HOLD.at, by: 'jwloka', reason: 'customer' });
    expect(m.files.get(12)).toEqual({ kind: 'record', record: HOLD });
    expect(hostCalls).toEqual([12]);
  });

  it('refuses a second hold as already-held and does not move at', async () => {
    const m = memory();
    await prHoldAt(portsOf(m.store).ports, 12, 'customer');
    const second = await prHoldAt(portsOf(m.store, { now: () => T1 }).ports, 12, 'other');
    expect(second).toMatchObject({ ok: false, reason: 'already-held' });
    expect(m.files.get(12)).toEqual({ kind: 'record', record: HOLD });
    expect(m.calls.write).toBe(1);
  });

  it.each(['MERGED', 'CLOSED'] as const)('refuses a %s PR as pr-not-open and writes nothing', async (state) => {
    const m = memory();
    expect(await prHoldAt(portsOf(m.store, {}, answered(pr(state))).ports, 12)).toMatchObject({ ok: false, reason: 'pr-not-open' });
    expect(m.calls.write).toBe(0);
  });

  it('refuses a PR the host does not know as pr-not-open and writes nothing', async () => {
    const m = memory();
    expect(await prHoldAt(portsOf(m.store, {}, answered(null)).ports, 12)).toMatchObject({ ok: false, reason: 'pr-not-open' });
    expect(m.calls.write).toBe(0);
  });

  it('refuses a failed host read as unaskable and writes nothing', async () => {
    const m = memory();
    expect(await prHoldAt(portsOf(m.store, {}, failed()).ports, 12)).toMatchObject({ ok: false, reason: 'unaskable' });
    expect(m.calls.write).toBe(0);
  });

  it('refuses a failed store read as unaskable and asks no host', async () => {
    const m = memory({}, { readFails: true });
    const { ports, hostCalls } = portsOf(m.store);
    expect(await prHoldAt(ports, 12)).toMatchObject({ ok: false, reason: 'unaskable' });
    expect(hostCalls).toEqual([]);
    expect(m.calls.write).toBe(0);
  });

  it('refuses a failed write as unaskable', async () => {
    const m = memory({}, { writeFails: true });
    expect(await prHoldAt(portsOf(m.store).ports, 12)).toMatchObject({ ok: false, reason: 'unaskable' });
  });

  it('holds again after a lift', async () => {
    const m = memory({ 12: { kind: 'record', record: { ...HOLD, act: 'lift', reason: '' } } });
    expect(await prHoldAt(portsOf(m.store, { now: () => T1 }).ports, 12, 'again')).toMatchObject({ ok: true, act: 'hold' });
    expect(m.files.get(12)).toMatchObject({ kind: 'record', record: { act: 'hold', reason: 'again', at: new Date(T1).toISOString() } });
  });

  it('replaces an unreadable file with the hold', async () => {
    const m = memory({ 12: { kind: 'unreadable' } });
    expect(await prHoldAt(portsOf(m.store).ports, 12)).toMatchObject({ ok: true, act: 'hold' });
    expect(m.files.get(12)).toMatchObject({ kind: 'record', record: { act: 'hold' } });
  });
});

describe('prHoldLiftAt', () => {
  it('lifts a hold and asks no host', async () => {
    const m = memory({ 12: { kind: 'record', record: HOLD } });
    const { ports, hostCalls } = portsOf(m.store, { who: 'eins78', now: () => T1 });
    expect(await prHoldLiftAt(ports, 12)).toEqual({ ok: true, act: 'lift', pr: 12, at: new Date(T1).toISOString(), by: 'eins78', reason: '' });
    expect(m.files.get(12)).toEqual({ kind: 'record', record: { v: 1, pr: 12, act: 'lift', at: new Date(T1).toISOString(), by: 'eins78', reason: '' } });
    expect(hostCalls).toEqual([]);
  });

  it('refuses not-held for a PR with no record and writes nothing', async () => {
    const m = memory();
    expect(await prHoldLiftAt(portsOf(m.store).ports, 12)).toMatchObject({ ok: false, reason: 'not-held' });
    expect(m.calls.write).toBe(0);
  });

  it('refuses not-held for a lifted PR and writes nothing', async () => {
    const m = memory({ 12: { kind: 'record', record: { ...HOLD, act: 'lift', reason: '' } } });
    expect(await prHoldLiftAt(portsOf(m.store).ports, 12)).toMatchObject({ ok: false, reason: 'not-held' });
    expect(m.calls.write).toBe(0);
  });

  it('lifts an unreadable file, so a person can always end a hold', async () => {
    const m = memory({ 12: { kind: 'unreadable' } });
    expect(await prHoldLiftAt(portsOf(m.store).ports, 12)).toMatchObject({ ok: true, act: 'lift' });
    expect(m.files.get(12)).toMatchObject({ kind: 'record', record: { act: 'lift' } });
  });

  it('refuses a failed write as unaskable, and the hold stays', async () => {
    const m = memory({ 12: { kind: 'record', record: HOLD } }, { writeFails: true });
    expect(await prHoldLiftAt(portsOf(m.store).ports, 12)).toMatchObject({ ok: false, reason: 'unaskable' });
    expect(m.files.get(12)).toEqual({ kind: 'record', record: HOLD });
  });

  it('refuses a failed store read as unaskable', async () => {
    const m = memory({}, { readFails: true });
    expect(await prHoldLiftAt(portsOf(m.store).ports, 12)).toMatchObject({ ok: false, reason: 'unaskable' });
    expect(m.calls.write).toBe(0);
  });
});

describe('an unattended caller', () => {
  it.each([
    ['prHoldAt', (p: PrHoldPorts) => prHoldAt(p, 12, 'x')],
    ['prHoldLiftAt', (p: PrHoldPorts) => prHoldLiftAt(p, 12)],
  ])('%s refuses unattended with no read of the store or the host', async (_name, act) => {
    const m = memory({ 12: { kind: 'record', record: HOLD } });
    const { ports, hostCalls } = portsOf(m.store, { caller: 'unattended' });
    expect(await act(ports)).toMatchObject({ ok: false, reason: 'unattended' });
    expect(m.calls).toEqual({ read: 0, write: 0 });
    expect(hostCalls).toEqual([]);
  });
});
