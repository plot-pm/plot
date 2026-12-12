import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { prIndexFile, scriptsShell } from '@plot-pm/domain/adapters';
import { decodePrIndex, type PrIndex } from '@plot-pm/domain';
import type { FleetReading } from '@plot-pm/domain/entities/fleet';
import type { Host, PrListing, PrListingQuery, PrListingRow } from '@plot-pm/domain/ports/host';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { Scripts } from '@plot-pm/domain/ports/scripts';
import type { OpenListingMemo } from '@plot-pm/domain/rules/open-listing-memo';

import { freshPrState, refreshPrs, type PrState } from '../../src/shared/pr-refresh.ts';
import { freshScanState, scanOnce, type ScanState, type ScanWorld } from '../../src/shared/fleet-scan.ts';
import { emptyWalk, withWalkRefs } from './walk-fake.ts';
import { removeTree } from '../rm-tree.mjs';

const ok = <T>(value: T) => ({ ok: true as const, value });

const READING: FleetReading = {
  main: 'main',
  head: 'abc1234',
  plans: [],
  summary: { plans: 0, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0, waiting: 0, prereq_missing: 0, host: 'unknown' as const },
};

/** One open PR row as a `--rich` listing returns it. */
const openRow = (number: number, over: Record<string, unknown> = {}): PrListingRow => ({
  number,
  title: `pull request ${number}`,
  state: 'OPEN',
  head: `feature/n${number}`,
  headSha: `sha${number}`,
  base: 'main',
  draft: false,
  checks: 'pending',
  mergeable: 'mergeable',
  review: '',
  url: `https://example.invalid/${number}`,
  updatedAt: '2026-12-10T10:00:00Z',
  failing_checks: [],
  author: 'someone',
  ...over,
});

/** How the fake host answers one call: the rows, or a refusal word. */
type Said = readonly PrListingRow[] | 'failed' | 'partial';

/** A fake git host whose answers the test sets per call shape, recording every listing query. */
const fakeHost = () => {
  const queries: PrListingQuery[] = [];
  const said: { open: Said; all: Said; delta: Said } = { open: [], all: [], delta: [] };
  const answerOf = (state: string, reply: Said): PrListing => {
    if (reply === 'failed') return { answer: 'failed', rows: [], complete: { [state]: 'possibly-truncated' }, refusal: { kind: 'failed', said: 'refused' } };
    if (reply === 'partial') return { answer: 'partial', rows: [], complete: { [state]: 'possibly-truncated' }, refusal: { kind: 'failed', said: 'a state did not answer' } };
    return { answer: 'answered', rows: reply, complete: { [state]: 'whole' }, refusal: null };
  };
  const host: Host = {
    ...emptyWalk().host,
    prListing: async (query: PrListingQuery): Promise<PrListing> => {
      queries.push(query);
      if (query.state === 'open') return answerOf('open', said.open);
      return answerOf(query.state, query.since === undefined ? said.all : said.delta);
    },
  };
  const openCalls = (): number => queries.filter((q) => q.state === 'open' && q.rich === true).length;
  return { host, queries, said, openCalls };
};

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) removeTree(dir);
  delete process.env.PLOT_PR_INDEX_HOME;
  delete process.env.PLOT_BUDGET_HOME;
});

/** A store home and repository directory the suite owns. */
const homeOf = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-open-memo-'));
  dirs.push(dir);
  process.env.PLOT_PR_INDEX_HOME = dir;
  process.env.PLOT_BUDGET_HOME = dir;
  return dir;
};

/** The store as it sits on disk. */
const onDisk = (home: string): PrIndex | null => {
  const file = path.join(home, 'github.json');
  return fs.existsSync(file) ? decodePrIndex(fs.readFileSync(file, 'utf8')) : null;
};

/** One PR pass over `host`, reading `memo` as the scan's open memo where given. */
const prPass = async (home: string, host: Host, entry: PrState, memo?: () => OpenListingMemo | null): Promise<PrState> => {
  entry.backend = 'github';
  await refreshPrs({
    scripts: scriptsShell({ repoRoot: home, scriptDir: home }),
    spend: async () => null,
    host,
    hostClaimsSlot: true,
    store: prIndexFile({ cwd: home }),
    ...(memo === undefined ? {} : { openMemo: memo }),
  }, entry);
  return entry;
};

/** A scan world over `host` on GitHub, with no listing file. */
const scanWorldOf = (host: Host): ScanWorld => ({
  repoRoot: '/repo',
  scripts: {
    stream: async (_s: string, _a: readonly string[], onLine: (line: string) => void) => onLine(JSON.stringify({ kind: 'reading', reading: READING })),
    hostSaid: async () => ({ answer: 'failed', said: 'unused', kind: 'failed' }),
    config: async () => ok('docs/plans/'),
    planMeta: async () => ok(''),
  } as unknown as Scripts,
  refs: withWalkRefs({ branchDates: async () => ok([]), listBranches: async () => ok([]) } as unknown as Partial<Refs>),
  backend: async () => 'github',
  spend: async () => null as never,
  walk: { ...emptyWalk(), host },
});

/** Seeds the store with a full read of `rows`, so the next pass is a delta. */
const seed = async (home: string, rows: readonly PrListingRow[]): Promise<PrState> => {
  const fake = fakeHost();
  fake.said.all = rows;
  return prPass(home, fake.host, freshPrState());
};

describe('one open listing serves the scan and the re-ask in one fleetd pass', () => {
  it('makes one pr-list --state open --rich call where the store holds a pending OPEN row and a delta is due', async () => {
    const home = homeOf();
    const entry = await seed(home, [openRow(9)]);
    const fake = fakeHost();
    fake.said.open = [openRow(9, { checks: 'green' })];
    fake.said.all = [openRow(9, { checks: 'green' })];
    fake.said.delta = [];
    const scan: ScanState = freshScanState();
    await scanOnce(scanWorldOf(fake.host), scan, { record: true });
    await prPass(home, fake.host, entry, () => scan.openMemo ?? null);

    expect(fake.queries.some((q) => q.since !== undefined && q.state === 'all')).toBe(true);
    expect(fake.openCalls()).toBe(1);
    expect(onDisk(home)?.rows.find((row) => row.number === 9)?.checks).toBe('green');
    expect(entry.prsByNumber?.get(9)?.checks).toBe('green');
  });

  it('asks the host where the memo is older than the beat', async () => {
    const home = homeOf();
    const entry = await seed(home, [openRow(9)]);
    const fake = fakeHost();
    fake.said.open = [openRow(9, { checks: 'green' })];
    const stale: OpenListingMemo = { at: Date.now() - entry.prIntervalMs - 1_000, rows: [openRow(9, { checks: 'failing' })] };
    await prPass(home, fake.host, entry, () => stale);

    expect(fake.openCalls()).toBe(1);
    expect(entry.prsByNumber?.get(9)?.checks).toBe('green');
  });

  it('asks a number the memo does not hold, rather than reading it as closed', async () => {
    const home = homeOf();
    const entry = await seed(home, [openRow(9), openRow(10)]);
    const fake = fakeHost();
    fake.said.open = [openRow(9, { checks: 'failing' }), openRow(10, { checks: 'green' })];
    const memo: OpenListingMemo = { at: Date.now(), rows: [openRow(9, { checks: 'green' })] };
    await prPass(home, fake.host, entry, () => memo);

    expect(fake.openCalls()).toBe(1);
    expect(entry.prsByNumber?.get(9)?.checks).toBe('green');
    expect(entry.prsByNumber?.get(10)?.checks).toBe('green');
    expect(entry.prsByNumber?.get(10)?.state).toBe('OPEN');
  });

  it('asks a number whose memo row skipped its checks lookup', async () => {
    const home = homeOf();
    const entry = await seed(home, [openRow(9)]);
    const fake = fakeHost();
    fake.said.open = [openRow(9, { checks: 'green' })];
    const memo: OpenListingMemo = { at: Date.now(), rows: [openRow(9, { checks: 'unknown', checksLookup: 'skipped' })] };
    await prPass(home, fake.host, entry, () => memo);

    expect(fake.openCalls()).toBe(1);
    expect(entry.prsByNumber?.get(9)?.checks).toBe('green');
  });

  it.each(['failed', 'partial'] as const)('leaves the re-ask asking the host after a %s open listing', async (word) => {
    const home = homeOf();
    const entry = await seed(home, [openRow(9)]);
    const fake = fakeHost();
    fake.said.open = word;
    fake.said.all = [openRow(9)];
    const scan: ScanState = freshScanState();
    scan.openMemo = { at: Date.now(), rows: [openRow(9, { checks: 'failing' })] };
    await scanOnce(scanWorldOf(fake.host), scan, { record: true });
    expect(scan.openMemo).toBeNull();

    fake.said.open = [openRow(9, { checks: 'green' })];
    const before = fake.openCalls();
    await prPass(home, fake.host, entry, () => scan.openMemo ?? null);
    expect(fake.openCalls() - before).toBe(1);
    expect(entry.prsByNumber?.get(9)?.checks).toBe('green');
  });

  it('keeps no memo from a scan that does not record', async () => {
    const fake = fakeHost();
    fake.said.open = [openRow(9)];
    const scan: ScanState = freshScanState();
    await scanOnce(scanWorldOf(fake.host), scan, { record: false });
    expect(fake.openCalls()).toBe(1);
    expect(scan.openMemo).toBeNull();
  });

  it('answers the mergeability-owed numbers from the same memo, with no second listing', async () => {
    const home = homeOf();
    const entry = await seed(home, [openRow(9), openRow(5, { checks: 'green' }), openRow(7, { checks: 'green' })]);
    const fake = fakeHost();
    fake.said.delta = [openRow(7, { state: 'MERGED', checks: 'green', mergedAt: '2026-12-10T11:00:00Z' })];
    const memo: OpenListingMemo = {
      at: Date.now(),
      rows: [openRow(9, { checks: 'green' }), openRow(5, { checks: 'green', mergeable: 'conflicting' })],
    };
    await prPass(home, fake.host, entry, () => memo);

    expect(fake.openCalls()).toBe(0);
    expect(onDisk(home)?.rows.find((row) => row.number === 5)?.mergeable).toBe('conflicting');
  });

  it('keeps a delta MERGED row over an older memo OPEN row for the same number', async () => {
    const home = homeOf();
    const entry = await seed(home, [openRow(9)]);
    const fake = fakeHost();
    fake.said.delta = [openRow(9, { state: 'MERGED', checks: 'green', mergedAt: '2026-12-10T11:00:00Z', updatedAt: '2026-12-10T11:00:00Z' })];
    fake.said.open = [];
    const memo: OpenListingMemo = { at: Date.now(), rows: [openRow(9, { checks: 'green' })] };
    await prPass(home, fake.host, entry, () => memo);

    expect(onDisk(home)?.rows.find((row) => row.number === 9)?.state).toBe('MERGED');
    expect(entry.prsByNumber?.get(9)?.state).toBe('MERGED');
    expect(entry.prs?.get('feature/n9')).toBeUndefined();
  });

  it('keeps a delta row with a newer head over an older memo row for the same number', async () => {
    const home = homeOf();
    const entry = await seed(home, [openRow(9)]);
    const fake = fakeHost();
    fake.said.delta = [openRow(9, { headSha: 'pushed9', updatedAt: '2026-12-10T11:00:00Z' })];
    fake.said.open = [openRow(9, { headSha: 'pushed9', checks: 'green', updatedAt: '2026-12-10T11:00:00Z' })];
    const memo: OpenListingMemo = { at: Date.now(), rows: [openRow(9, { checks: 'green' })] };
    await prPass(home, fake.host, entry, () => memo);

    expect(onDisk(home)?.rows.find((row) => row.number === 9)?.headSha).toBe('pushed9');
    expect(entry.prsByNumber?.get(9)?.headSha).toBe('pushed9');
  });

  it('keeps a stored pushed head that no delta lists over an older memo row', async () => {
    const home = homeOf();
    const entry = await seed(home, [openRow(9, { headSha: 'pushed9', updatedAt: '2026-12-10T11:00:00Z' })]);
    const fake = fakeHost();
    fake.said.delta = [];
    fake.said.open = [openRow(9, { headSha: 'pushed9', checks: 'green', updatedAt: '2026-12-10T11:00:00Z' })];
    const memo: OpenListingMemo = { at: Date.now(), rows: [openRow(9, { checks: 'failing' })] };
    await prPass(home, fake.host, entry, () => memo);

    expect(fake.openCalls()).toBe(1);
    expect(onDisk(home)?.rows.find((row) => row.number === 9)?.headSha).toBe('pushed9');
    expect(entry.prsByNumber?.get(9)?.headSha).toBe('pushed9');
    expect(entry.prsByNumber?.get(9)?.checks).toBe('green');
  });

  it('asks the owed numbers the memo does not hold in the one re-ask call', async () => {
    const home = homeOf();
    const entry = await seed(home, [openRow(9), openRow(5, { checks: 'green' }), openRow(7, { checks: 'green' })]);
    const fake = fakeHost();
    fake.said.delta = [openRow(7, { state: 'MERGED', checks: 'green', mergedAt: '2026-12-10T11:00:00Z' })];
    fake.said.open = [openRow(9, { checks: 'failing' }), openRow(5, { checks: 'green', mergeable: 'conflicting' })];
    const memo: OpenListingMemo = { at: Date.now(), rows: [openRow(9, { checks: 'green' })] };
    await prPass(home, fake.host, entry, () => memo);

    expect(fake.openCalls()).toBe(1);
    expect(entry.prsByNumber?.get(9)?.checks).toBe('green');
    expect(onDisk(home)?.rows.find((row) => row.number === 5)?.mergeable).toBe('conflicting');
  });
});
