// fleetd's automatic release hold: the one writer of release-hold.json, behind `Release hold: auto`.
import { describe, expect, it } from 'vitest';
import type { PrIndexRow } from '@plot-pm/domain/entities/pr-index';
import type { ReleaseHoldRecord } from '@plot-pm/domain/entities/release-hold';
import { answered, failed, type PortResult } from '@plot-pm/domain';
import type { ReleaseHoldStore } from '@plot-pm/domain/ports/release-hold';
import { RELEASE_HOLD_PASS_MS } from '@plot-pm/domain/rules/release-hold';
import { FLEET_SCAN_BUDGET_MS, REFRESH_MS } from '../../src/shared/fleet-scan.js';
import { releaseHoldPass, type ReleaseHoldPassInputs } from '../../src/shared/auto-merge.js';

const HEAD = 'e150fd7c1'.padEnd(40, '0');
const NOW = Date.parse('2026-11-26T20:31:00.000Z');
const BOUND = 3_600_000;

const releaseRow = (over: Partial<PrIndexRow> = {}): PrIndexRow => ({
  number: 3719,
  head: 'changeset-release/main',
  base: 'main',
  state: 'OPEN',
  draft: false,
  checks: 'green',
  review: '',
  url: 'u',
  headSha: HEAD,
  checksSha: HEAD,
  ciChecks: 'green',
  ...over,
});

const memory = (initial: ReleaseHoldRecord | null, write: 'ok' | 'fail' = 'ok', read: 'ok' | 'fail' = 'ok') => {
  const writes: ReleaseHoldRecord[] = [];
  const store: ReleaseHoldStore = {
    read: async (): Promise<PortResult<ReleaseHoldRecord | null>> => (read === 'ok' ? answered(writes.at(-1) ?? initial) : failed()),
    write: async (record) => {
      if (write === 'fail') return failed<void>();
      writes.push(record);
      return answered(undefined);
    },
  };
  return { store, writes };
};

const inputs = (over: Partial<ReleaseHoldPassInputs> = {}): ReleaseHoldPassInputs => ({
  mode: 'auto',
  rows: [releaseRow()],
  defaultBranchName: 'main',
  autoReview: true,
  starts: null,
  person: null,
  now: NOW,
  boundMs: BOUND,
  ...over,
});

describe('releaseHoldPass', () => {
  it('with the key off, a holdable head holds nothing and writes nothing', async () => {
    const { store, writes } = memory(null);
    expect(await releaseHoldPass(store, inputs({ mode: 'off' }))).toBeNull();
    expect(writes).toEqual([]);
  });

  it('with auto, the first holdable pass writes the hold starting at that pass', async () => {
    const { store, writes } = memory(null);
    const record = { v: 1, pr: 3719, head: HEAD, since: '2026-11-26T20:31:00.000Z', spentMs: 0, at: '2026-11-26T20:31:00.000Z' };
    expect(await releaseHoldPass(store, inputs())).toEqual(record);
    expect(writes).toEqual([record]);
  });

  it('two passes on the same head leave since unchanged', async () => {
    const { store, writes } = memory(null);
    await releaseHoldPass(store, inputs());
    await releaseHoldPass(store, inputs({ now: NOW + 60_000 }));
    expect(writes.map((w) => w.since)).toEqual(['2026-11-26T20:31:00.000Z', '2026-11-26T20:31:00.000Z']);
    expect(writes[1]?.spentMs).toBe(60_000);
  });

  it('holds nothing where Auto-review is false or the review start budget is spent', async () => {
    expect(await releaseHoldPass(memory(null).store, inputs({ autoReview: false }))).toBeNull();
    const starts = [{ pr: 3719, head: HEAD, count: 3, lastAt: NOW - 1000 }];
    expect(await releaseHoldPass(memory(null).store, inputs({ starts }))).toBeNull();
  });

  it('a failed write or a failed read holds nothing', async () => {
    expect(await releaseHoldPass(memory(null, 'fail').store, inputs())).toBeNull();
    expect(await releaseHoldPass(memory(null, 'ok', 'fail').store, inputs())).toBeNull();
  });

  it('ends the hold on the merged PR the record names', async () => {
    const start = memory(null);
    const record = await releaseHoldPass(start.store, inputs());
    const { store, writes } = memory(record);
    const out = await releaseHoldPass(store, inputs({ rows: [releaseRow({ state: 'MERGED' })], now: NOW + 60_000 }));
    expect(out).toMatchObject({ pr: 3719, since: null, spentMs: 60_000 });
    expect(writes).toHaveLength(1);
  });

  it('caps one pass at the scan budget plus its beat', () => {
    expect(RELEASE_HOLD_PASS_MS).toBe(FLEET_SCAN_BUDGET_MS + REFRESH_MS);
  });
});
