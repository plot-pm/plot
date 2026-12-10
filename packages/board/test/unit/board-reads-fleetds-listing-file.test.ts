import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { FleetReading } from '@plot-pm/domain/entities/fleet';
import type { PrListing, PrListingQuery } from '@plot-pm/domain/ports/host';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { Scripts } from '@plot-pm/domain/ports/scripts';
import {
  SCAN_LISTING_BOUND_MS,
  SCAN_LISTING_INDEX_VERSION,
  encodeScanListingIndex,
  type ScanListingIndex,
} from '@plot-pm/domain/entities/scan-listing-index';
import { scanListingFile, SCAN_LISTING_FILENAME } from '@plot-pm/domain/adapters/scan-listing-index/scan-listing-file';
import { freshScanState, scanOnce, type ScanWorld } from '@plot-pm/fleet/shared/fleet-scan';

import { emptyWalk, withWalkRefs } from '../../../fleet/test/unit/walk-fake.js';

const ok = <T>(value: T) => ({ ok: true as const, value });

const READING: FleetReading = {
  main: 'main',
  head: 'abc1234',
  plans: [],
  summary: { plans: 0, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0, waiting: 0, prereq_missing: 0, host: 'unknown' as const },
};

const TRACKED = ['feature/a', 'feature/b'];

const ROWS = [
  { head: 'feature/a', state: 'OPEN', updatedAt: '2026-12-10T10:00:00Z', checks: 'SUCCESS', draft: false },
  { head: 'feature/b', state: 'MERGED', updatedAt: '2026-12-10T09:00:00Z' },
];

const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

/** A listing file home holding `index`, or holding nothing where it is undefined. */
const homeWith = (index: ScanListingIndex | string | undefined): string => {
  const home = mkdtempSync(path.join(tmpdir(), 'plot-scan-listing-board-'));
  homes.push(home);
  if (index !== undefined) {
    writeFileSync(path.join(home, SCAN_LISTING_FILENAME), typeof index === 'string' ? index : encodeScanListingIndex(index));
  }
  return home;
};

const fileOf = (over: Partial<ScanListingIndex> = {}): ScanListingIndex => ({
  v: SCAN_LISTING_INDEX_VERSION,
  backend: 'bitbucket',
  at: Date.now() - 1_000,
  fullReadAt: Date.now() - 1_000,
  complete: true,
  tracked: TRACKED,
  rows: ROWS,
  ...over,
});

/**
 * One cold board-shaped scan over a fake Bitbucket host: `record: false` and a
 * listing file read from `home`.
 *
 * @returns the number of `prListing` calls the scan made.
 */
const boardScan = async (home: string, tracked: readonly string[] = TRACKED): Promise<number> => {
  const queries: PrListingQuery[] = [];
  const walk = emptyWalk();
  const world: ScanWorld = {
    repoRoot: '/repo',
    scripts: {
      stream: async (_s: string, _a: readonly string[], onLine: (line: string) => void) => onLine(JSON.stringify({ kind: 'reading', reading: READING })),
      hostSaid: async () => ({ answer: 'failed', said: 'unused', kind: 'failed' }),
      config: async () => ok('docs/plans/'),
      planMeta: async () => ok(''),
    } as unknown as Scripts,
    refs: withWalkRefs({ branchDates: async () => ok([]), listBranches: async () => ok([...tracked]) } as unknown as Partial<Refs>),
    backend: async () => 'bitbucket',
    spend: async () => null as never,
    listingFile: scanListingFile({ home }),
    walk: {
      ...walk,
      host: {
        ...walk.host,
        prListing: async (query: PrListingQuery): Promise<PrListing> => {
          queries.push(query);
          return { answer: 'answered', rows: (query.state === 'open' ? ROWS.slice(0, 1) : ROWS) as never, complete: { [query.state]: 'whole' }, refusal: null };
        },
      },
    },
  };
  await scanOnce(world, freshScanState(), { record: false });
  return queries.length;
};

describe("the board reads fleetd's carried listing file before the host", () => {
  it('asks no listing where the file is fresh and names its tracked branches', async () => {
    const absent = await boardScan(homeWith(undefined));
    expect(absent).toBeGreaterThan(0);
    expect(await boardScan(homeWith(fileOf()))).toBe(0);
  });

  it.each([
    ['older than the bound', fileOf({ at: Date.now() - SCAN_LISTING_BOUND_MS - 1_000 })],
    ['for another backend', fileOf({ backend: 'github' })],
    ['at another version', JSON.stringify({ ...fileOf(), v: SCAN_LISTING_INDEX_VERSION + 1 })],
    ['not complete', fileOf({ complete: false })],
    ['for a tracked set that lacks a branch the board tracks', fileOf({ tracked: ['feature/a'] })],
    ['torn', '{"v":1,"backend":"bitb'],
  ])('asks the host as with no file where the file is %s', async (_name, index) => {
    const absent = await boardScan(homeWith(undefined));
    expect(await boardScan(homeWith(index))).toBe(absent);
  });

  it('writes no file where the board scans with record: false', async () => {
    const home = homeWith(undefined);
    await boardScan(home);
    const read = await scanListingFile({ home }).read();
    expect(read).toEqual({ ok: true, value: null });
  });
});
