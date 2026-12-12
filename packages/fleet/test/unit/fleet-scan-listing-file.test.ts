import { describe, expect, it } from 'vitest';

import type { FleetReading } from '@plot-pm/domain/entities/fleet';
import type { PrListing, PrListingQuery } from '@plot-pm/domain/ports/host';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { Scripts } from '@plot-pm/domain/ports/scripts';
import type { ScanListingIndexStore } from '@plot-pm/domain/ports/scan-listing-index';
import { SCAN_LISTING_BOUND_MS, SCAN_LISTING_INDEX_VERSION, type ScanListingIndex } from '@plot-pm/domain/entities/scan-listing-index';

import { emptyWalk, withWalkRefs } from './walk-fake.ts';
import { LISTING_REFRESH_MS, freshScanState, scanOnce, type ScanWorld } from '../../src/shared/fleet-scan.ts';

const ok = <T>(value: T) => ({ ok: true as const, value });

const READING: FleetReading = {
  main: 'main',
  head: 'abc1234',
  plans: [],
  summary: { plans: 0, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0, waiting: 0, prereq_missing: 0, host: 'unknown' as const },
};

/** An in-memory listing file that records every write. */
const memoryFile = (held: ScanListingIndex | null = null) => {
  const writes: ScanListingIndex[] = [];
  let current = held;
  const store: ScanListingIndexStore = {
    read: async () => ok(current),
    write: async (index) => {
      writes.push(index);
      current = index;
      return ok(undefined);
    },
  };
  return { store, writes };
};

const ROWS = [
  { head: 'feature/a', state: 'OPEN', updatedAt: '2026-12-10T10:00:00Z', checks: 'SUCCESS', draft: false },
  { head: 'feature/b', state: 'MERGED', updatedAt: '2026-12-10T09:00:00Z' },
];

const worldOf = (backend: string, answer: 'answered' | 'failed', listingFile: ScanListingIndexStore | undefined, queries: PrListingQuery[]): ScanWorld => {
  const walk = emptyWalk();
  return {
    repoRoot: '/repo',
    scripts: {
      stream: async (_s: string, _a: readonly string[], onLine: (line: string) => void) => onLine(JSON.stringify({ kind: 'reading', reading: READING })),
      hostSaid: async () => ({ answer: 'failed', said: 'unused', kind: 'failed' }),
      config: async () => ok('docs/plans/'),
      planMeta: async () => ok(''),
    } as unknown as Scripts,
    refs: withWalkRefs({ branchDates: async () => ok([]), listBranches: async () => ok(['feature/a', 'feature/b']) } as unknown as Partial<Refs>),
    backend: async () => backend,
    spend: async () => null as never,
    ...(listingFile === undefined ? {} : { listingFile }),
    walk: {
      ...walk,
      host: {
        ...walk.host,
        prListing: async (query: PrListingQuery): Promise<PrListing> => {
          queries.push(query);
          return answer === 'answered'
            ? { answer: 'answered', rows: (query.state === 'open' ? ROWS.slice(0, 1) : ROWS) as never, complete: { [query.state]: 'whole' }, refusal: null }
            : { answer: 'failed', rows: [], complete: {}, refusal: { kind: 'failed', said: 'refused' } } as never;
        },
      },
    },
  };
};

const fileOf = (over: Partial<ScanListingIndex> = {}): ScanListingIndex => ({
  v: SCAN_LISTING_INDEX_VERSION,
  backend: 'github',
  at: Date.now() - 1_000,
  fullReadAt: Date.now() - 1_000,
  complete: true,
  tracked: null,
  rows: ROWS,
  ...over,
});

describe('scanOnce writes the carried listing file', () => {
  it('bounds the file at two listing intervals', () => {
    expect(SCAN_LISTING_BOUND_MS).toBe(2 * LISTING_REFRESH_MS);
  });

  it('writes the file after a host read where the caller records', async () => {
    const { store, writes } = memoryFile();
    const state = freshScanState();
    await scanOnce(worldOf('github', 'answered', store, []), state, { record: true });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ v: SCAN_LISTING_INDEX_VERSION, backend: 'github', at: state.listingAt, complete: true, tracked: null });
    expect(writes[0]?.rows.map((row) => row.head).sort()).toEqual(['feature/a', 'feature/b']);
  });

  it('writes nothing after a refused read', async () => {
    const { store, writes } = memoryFile();
    await scanOnce(worldOf('github', 'failed', store, []), freshScanState(), { record: true });
    expect(writes).toEqual([]);
  });

  it('writes nothing where the caller does not record', async () => {
    const { store, writes } = memoryFile();
    const queries: PrListingQuery[] = [];
    await scanOnce(worldOf('github', 'answered', store, queries), freshScanState(), { record: false });
    expect(queries.length).toBeGreaterThan(0);
    expect(writes).toEqual([]);
  });

  it('sets listingHeld on the Bitbucket arm and writes the tracked branches', async () => {
    const { store, writes } = memoryFile();
    const state = freshScanState();
    await scanOnce(worldOf('bitbucket', 'answered', store, []), state, { record: true });
    expect(state.listingHeld).not.toBeNull();
    expect(state.listingHeld?.complete).toBe(true);
    expect(writes[0]).toMatchObject({ backend: 'bitbucket', tracked: ['feature/a', 'feature/b'] });
  });
});

describe('scanOnce reads the carried listing file before the host', () => {
  it('seeds a cold state from a fresh file and asks no listing', async () => {
    const file = fileOf();
    const { store, writes } = memoryFile(file);
    const queries: PrListingQuery[] = [];
    const state = freshScanState();
    await scanOnce(worldOf('github', 'answered', store, queries), state, { record: true });
    expect(queries).toEqual([]);
    expect(writes).toEqual([]);
    expect(state.listingAt).toBe(file.at);
    expect(state.listingHeld).toEqual({ rows: file.rows, complete: true, fullReadAt: file.fullReadAt });
    expect(state.listing).toContain('.list-complete');
  });

  it('asks the host as if no file existed where the file is not newer than the listing it holds', async () => {
    const run = async (listingFile: ScanListingIndexStore | undefined): Promise<number> => {
      const queries: PrListingQuery[] = [];
      const state = freshScanState();
      state.listing = '.branches\t0\t-\t-\n.list-arrived\t1\t-\t-\n';
      state.listingAt = Date.now() - 90_000;
      await scanOnce(worldOf('github', 'answered', listingFile, queries), state, { record: false });
      return queries.length;
    };
    const absent = await run(undefined);
    const stale = await run(memoryFile(fileOf({ at: Date.now() - 100_000 })).store);
    expect(stale).toBe(absent);
  });

  it('adopts a newer file where its own listing is due, and asks no listing', async () => {
    const file = fileOf({ at: Date.now() - 5_000 });
    const { store } = memoryFile(file);
    const queries: PrListingQuery[] = [];
    const state = freshScanState();
    state.listing = '.branches\t0\t-\t-\n.list-arrived\t1\t-\t-\n';
    state.listingAt = Date.now() - 90_000;
    await scanOnce(worldOf('github', 'answered', store, queries), state, { record: false });
    expect(queries).toEqual([]);
    expect(state.listingAt).toBe(file.at);
  });
});
