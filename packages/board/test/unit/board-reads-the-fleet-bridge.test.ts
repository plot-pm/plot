import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rmTree } from '../helpers.ts';
import { fleetStateIn, bridgePath } from '@plot-pm/domain/adapters';
import { readerLockFixture } from '@plot-pm/domain/adapters/reader-lock/reader-lock-fixture';
import { stateHomeAtSync } from '@plot-pm/domain/adapters/main-checkout';
import type { BridgedPulse } from '@plot-pm/domain/ports/fleet-state';
import type { FleetReading } from '@plot-pm/domain/entities/fleet';
import { READER_STATE_VERSION } from '@plot-pm/domain';
import type { Detached } from '@plot-pm/domain';

/** The bridge file of the repository at `dir`, under its state home. */
const bridgeFileOf = (dir: string): string => {
  const answer = stateHomeAtSync(dir);
  if (!('home' in answer)) throw new Error(`no state home under ${dir}`);
  return bridgePath(answer.home);
};

const fold = vi.hoisted(() => ({ calls: 0 }));
const scans = vi.hoisted(() => ({ calls: 0 }));
vi.mock('@plot-pm/fleet/shared/fleet-scan', async (importOriginal) => {
  const real = await importOriginal<typeof import('@plot-pm/fleet/shared/fleet-scan')>();
  return {
    ...real,
    scanOnce: (...args: Parameters<typeof real.scanOnce>) => {
      scans.calls += 1;
      return real.scanOnce(...args);
    },
  };
});
vi.mock('@plot-pm/domain', async (importOriginal) => {
  const real = await importOriginal<typeof import('@plot-pm/domain')>();
  return {
    ...real,
    foldPrIndex: (...args: Parameters<typeof real.foldPrIndex>) => {
      fold.calls += 1;
      return real.foldPrIndex(...args);
    },
  };
});

import { freshCacheEntry, maybeRefreshPrs, prOverdueSecondsFor, pulseFor, refresh, stopFleetRefresh } from '../../src/server/fleet.ts';
import { prIndexFile } from '@plot-pm/domain/adapters';
import { writeFleetdHeartbeat } from './live-fleetd.ts';

// While a fleet runs it owns the scan: the board reads the pulse the fleet
// bridged, spawns no scan, writes no bridge, and acts on no pulse. Every spawn is a REAL script that appends to a log.

const PULSE: FleetReading = {
  main: 'main',
  head: 'abc1234',
  plans: [],
  summary: {
    plans: 0, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0,
    waiting: 0, prereq_missing: 0, host: 'unknown' as const,
  },
};

const bridged = (at: number, prError: string | null = null): BridgedPulse => ({
  at,
  pulse: PULSE,
  ages: new Map([['feature/a', 3]]),
  branchUrlBase: 'https://example.invalid/tree/',
  approvedAt: new Map(),
  ideaPlans: new Map(),
  prError,
});

const temps: string[] = [];

/** The marks an automatic write leaves under `.plot/state/`; a board that acts leaves one. */
const autoWrites = (dir: string): string[] => {
  const state = path.join(dir, '.plot', 'state');
  return fs.existsSync(state) ? fs.readdirSync(state).filter((f) => f.startsWith('auto-')) : [];
};

/** A repository whose scripts directory counts scan spawns and answers `supervisor: up` or down. */
const fixture = async (supervisorUp: boolean) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-bridge-read-'));
  temps.push(dir);
  fs.writeFileSync(
    path.join(dir, 'plot-fleetctl.sh'),
    `#!/usr/bin/env bash\necho x >> ${JSON.stringify(path.join(dir, 'ctl.log'))}\necho 'summary: install=installed'\nexit ${supervisorUp ? 0 : 1}\n`,
  );
  const hosts = path.join(dir, 'hosts.log');
  const row = JSON.stringify({
    number: 7, head: 'feature/a', state: 'OPEN', draft: false, checks: 'pass', review: 'none', url: 'https://example.invalid/pr/7',
  });
  fs.writeFileSync(
    path.join(dir, 'plot-host.sh'),
    `#!/usr/bin/env bash\ncase "$1" in\n  backend) echo github ;;\n  pr-list) echo pr-list >> ${JSON.stringify(hosts)}; printf '%s\\n' ${JSON.stringify(row)} ;;\nesac\nexit 0\n`,
  );
  for (const helper of ['plot-plan-meta.sh', 'plot-config.sh']) {
    fs.writeFileSync(path.join(dir, helper), '#!/usr/bin/env bash\nexit 0\n');
  }
  for (const f of fs.readdirSync(dir)) fs.chmodSync(path.join(dir, f), 0o755);
  execFileSync('git', ['init', '--quiet'], { cwd: dir });
  fs.mkdirSync(path.join(dir, 'pr-index'));
  vi.stubEnv('PLOT_PR_INDEX_HOME', path.join(dir, 'pr-index'));
  // A fleet owning the PR lock holds a live `fleetd` claim and heartbeat, the
  // same pair `fleetPrs` itself publishes on every pass; a board whose fixture
  // simulates the fleet via the bridge alone would read `electBoardVerdict` as
  // `elect` and ask the host on its own, which no real fleet ever leaves room for.
  if (supervisorUp) await writeFleetdHeartbeat(dir);
  const readerLock = supervisorUp ? readerLockFixture() : undefined;
  if (readerLock !== undefined) {
    const now = Date.now();
    // The parent's pid: a live process that is not this one, so the board's
    // `kill(pid, 0)` reads the claim's holder as alive.
    void readerLock.elect('github', { generation: 0, pid: process.ppid, startedAt: now - 60_000, at: now });
    void readerLock.heartbeat('github', 'fleetd', now);
  }
  // Without a live reader-lock claim (supervisorUp: false), `maybeRefreshPrs`
  // reads `elect` and would start a real machine reader through the real
  // `Detached` adapter. A recording fake keeps that path in memory — the same
  // seam `needs-design.test.ts` uses for its own spawn — so a test exercising
  // `maybeRefreshPrs` alone never spawns a real `plot-pr-reader.mjs` process.
  const detachedCalls: { script: string; args: readonly string[] }[] = [];
  const detached: Detached = {
    node: (script, args) => {
      detachedCalls.push({ script, args });
      return { pid: 1, exitCode: () => null };
    },
  };
  const opts = { repoRoot: dir, scriptsDir: dir, readerLock, detached };
  const prListed = (): number => (fs.existsSync(hosts) ? fs.readFileSync(hosts, 'utf8').split('\n').filter(Boolean).length : 0);
  // The scan runs in process; its calls are counted at `scanOnce`.
  const spawned = (): string[] => Array.from({ length: scans.calls }, () => '0');
  const supervisorReads = (): number => (fs.existsSync(path.join(dir, 'ctl.log')) ? fs.readFileSync(path.join(dir, 'ctl.log'), 'utf8').split('\n').filter(Boolean).length : 0);
  return { dir, opts, spawned, prListed, supervisorReads, detachedCalls };
};

beforeEach(() => {
  fold.calls = 0;
  scans.calls = 0;
});
afterEach(() => {
  stopFleetRefresh();
  vi.unstubAllEnvs();
  for (const d of temps.splice(0)) rmTree(d);
});

describe('the board while a fleet runs', () => {
  it('spawns no scan, writes no bridge, and shows the bridged pulse', async () => {
    const { dir, opts, spawned } = await fixture(true);
    await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
    const before = fs.readFileSync(bridgeFileOf(dir));
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    expect(spawned()).toEqual([]);
    expect(fs.readFileSync(bridgeFileOf(dir)).equals(before)).toBe(true);
    expect(entry.pulse?.head).toBe('abc1234');
    expect(entry.ages.get('feature/a')).toBe(3);
    expect(entry.error).toBeNull();
  });

  it('shows the bridged pulse after a restart without scanning, and acts on nothing', async () => {
    const { dir, opts, spawned } = await fixture(true);
    await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
    // The first synchronous access seeds the cache from the bridge, as a
    // restarted process does, and starts its own first refresh.
    expect(pulseFor(opts)?.head).toBe('abc1234');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(spawned()).toEqual([]);
    expect(autoWrites(dir)).toEqual([]);
  });

  it('acts on no bridged pulse: the fleet daemon makes the automatic writes', async () => {
    const { dir, opts } = await fixture(true);
    const state = fleetStateIn(stateHomeAtSync(dir));
    const entry = freshCacheEntry();
    entry.at = 1; // a warm entry: the restart preload is not under test here
    await state.write(bridged(Date.now() - 3_000));
    await refresh(opts, entry);
    await refresh(opts, entry);
    await state.write(bridged(Date.now() - 1_000));
    await refresh(opts, entry);
    expect(autoWrites(dir)).toEqual([]);
  });
});

describe('the board while a live fleet is mid-scan on a stale bridge', () => {
  it('spawns no scan and shows the bridge age and the fleet\'s last failure', async () => {
    const { dir, opts, spawned } = await fixture(true);
    const now = Date.now();
    await fleetStateIn(stateHomeAtSync(dir)).write({
      ...bridged(now - 200_000),
      attempt: { startedAt: now - 100_000, endedAt: now - 10_000, outcome: 'failed', error: 'scan exceeded 90 s' },
    });
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    expect(spawned()).toEqual([]);
    expect(entry.scanNote).toContain('200 s ago');
    expect(entry.scanNote).toContain('scan exceeded 90 s');
  });

  it('leaves the scan to a live fleet whose scan loop has run no pass for 200 s', async () => {
    const { dir, opts, spawned } = await fixture(true);
    const now = Date.now();
    await writeFleetdHeartbeat(dir, 0, { loops: { scan: { lastPassAt: now - 200_000 } } });
    await fleetStateIn(stateHomeAtSync(dir)).write({
      ...bridged(now - 200_000),
      attempt: { startedAt: now - 190_000, endedAt: now - 150_000, outcome: 'failed', error: 'scan exceeded 90 s' },
    });
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    expect(spawned()).toHaveLength(0);
    expect(entry.scanNote ?? '').not.toContain('scan loop has not completed a pass in time');
  });
});

describe('the board alone', () => {
  it('scans for display, records nothing, and leaves last-pulse.json unchanged', async () => {
    const { dir, opts, spawned } = await fixture(false);
    await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
    const before = fs.readFileSync(bridgeFileOf(dir));
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    expect(spawned()).toEqual(['0']);
    expect(fs.readFileSync(bridgeFileOf(dir)).equals(before)).toBe(true);
    expect(autoWrites(dir)).toEqual([]);
  });

  it('scans in place of a fleet whose heartbeat went stale', async () => {
    const { dir, opts, spawned } = await fixture(true);
    await writeFleetdHeartbeat(dir, 60_000);
    await fleetStateIn(stateHomeAtSync(dir), { now: () => Date.now() }).write(bridged(Date.now() - 400_000));
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    expect(spawned()).toEqual(['0']);
  });
});

const heldRow = {
  number: 9, head: 'feature/held', state: 'OPEN', draft: false, checks: 'pass', review: 'none', url: 'https://example.invalid/pr/9',
};

describe('the PR side of the board', () => {
  it('while a fleet runs, serves the index and makes no host read and no fold', async () => {
    const { dir, opts, prListed } = await fixture(true);
    const index = prIndexFile({ cwd: dir });
    const { foldPrIndex } = await vi.importActual<typeof import('@plot-pm/domain')>('@plot-pm/domain');
    await index.write('github', foldPrIndex(null, { connector: 'github', rows: [heldRow], kind: 'whole', at: new Date().toISOString() }));
    const file = await index.location('github');
    const path_ = file.ok ? file.value : '';
    const before = fs.readFileSync(path_);
    await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    fold.calls = 0;
    await maybeRefreshPrs(opts, entry);
    expect(prListed()).toBe(0);
    expect(fold.calls).toBe(0);
    expect(entry.prsByNumber?.get(9)?.head).toBe('feature/held');
    expect(fs.readFileSync(path_).equals(before)).toBe(true);
  });

  it('alone, asks the host and folds in memory without writing the index', async () => {
    const { dir, opts, prListed, detachedCalls } = await fixture(false);
    await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
    const entry = freshCacheEntry();
    // A page is attached: the board starts a reader only for a watched board.
    entry.clients = 1;
    await refresh(opts, entry);
    await maybeRefreshPrs(opts, entry);
    expect(prListed()).toBeGreaterThan(0);
    expect(entry.prsByNumber?.get(7)?.head).toBe('feature/a');
    const file = await prIndexFile({ cwd: dir }).location('github');
    expect(fs.existsSync(file.ok ? file.value : '')).toBe(false);
    // No live fleetd heartbeat under this lock: the board's own verdict reads
    // `elect`, and this proves it reached for the recording `Detached` fake
    // rather than a real process — a board test run starts no real reader.
    expect(detachedCalls).toHaveLength(1);
  });
});

describe('the PR reader while a fleet runs', () => {
  const seedStore = async (dir: string) => {
    const index = prIndexFile({ cwd: dir });
    const { foldPrIndex } = await vi.importActual<typeof import('@plot-pm/domain')>('@plot-pm/domain');
    await index.write('github', foldPrIndex(null, { connector: 'github', rows: [heldRow], kind: 'whole', at: new Date().toISOString() }));
  };

  it('shows the reader\'s last PR error beside the maps it served', async () => {
    const { dir, opts } = await fixture(true);
    await seedStore(dir);
    await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
    const now = Date.now();
    await opts.readerLock?.writeReaderState('github', {
      v: READER_STATE_VERSION, prError: 'gh: HTTP 502', prNextAt: now + 60_000, prNextIsBackoff: false, prFullReadFailedAt: now, at: now,
    });
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    await maybeRefreshPrs(opts, entry);
    expect(entry.prError).toBe('gh: HTTP 502');
  });

  it('clears the error once the reader publishes none', async () => {
    const { dir, opts } = await fixture(true);
    await seedStore(dir);
    const entry = freshCacheEntry();
    entry.prError = 'old';
    await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
    const now = Date.now();
    await opts.readerLock?.writeReaderState('github', {
      v: READER_STATE_VERSION, prError: null, prNextAt: now + 60_000, prNextIsBackoff: false, prFullReadFailedAt: null, at: now,
    });
    await refresh(opts, entry);
    await maybeRefreshPrs(opts, entry);
    expect(entry.prError).toBeNull();
  });

  // Issue #2843: the reader stretched its next read 7 min out, and the board
  // judged the data stale against the ordinary 60 s.
  it('reports the reader\'s own schedule as not overdue while the stretched read is ahead', async () => {
    const { dir, opts } = await fixture(true);
    await seedStore(dir);
    await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
    const now = Date.now();
    await opts.readerLock?.writeReaderState('github', {
      v: READER_STATE_VERSION, prError: null, prNextAt: now + 420_000, prNextIsBackoff: false, prFullReadFailedAt: null, at: now,
    });
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    await maybeRefreshPrs(opts, entry);
    expect(entry.prNextScheduled).toBe(true);
    expect(prOverdueSecondsFor(entry, now)).toBe(0);
    expect(prOverdueSecondsFor(entry, now + 600_000)).toBe(180);
  });

  it('reports no schedule where the reader published none', async () => {
    const { dir, opts } = await fixture(true);
    await seedStore(dir);
    await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    await maybeRefreshPrs(opts, entry);
    expect(entry.prNextScheduled).toBe(false);
    expect(prOverdueSecondsFor(entry, Date.now())).toBeNull();
  });

  it('names an unreadable index instead of leaving the reader looking healthy', async () => {
    const { dir, opts } = await fixture(true);
    await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    expect(entry.prError).toBeNull();
    await maybeRefreshPrs(opts, entry);
    expect(entry.prError).not.toBeNull();
  });

  // Issue #1565: a failed read after a success left `prError` null while the
  // board served the old maps.
  for (const damage of ['corrupt', 'other-version'] as const) {
    it(`names a ${damage} index after a served read and keeps the last maps`, async () => {
      const { dir, opts } = await fixture(true);
      await seedStore(dir);
      await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
      // A due schedule keeps the PR gate open for the second read.
      const due = async () => {
        const now = Date.now();
        await opts.readerLock?.writeReaderState('github', {
          v: READER_STATE_VERSION, prError: null, prNextAt: now - 1_000, prNextIsBackoff: false, prFullReadFailedAt: null, at: now,
        });
      };
      await due();
      const entry = freshCacheEntry();
      await refresh(opts, entry);
      await maybeRefreshPrs(opts, entry);
      expect(entry.prError).toBeNull();
      expect(entry.prsByNumber?.get(9)?.head).toBe('feature/held');
      const file = await prIndexFile({ cwd: dir }).location('github');
      const path_ = file.ok ? file.value : '';
      if (damage === 'corrupt') fs.writeFileSync(path_, '{ not json');
      else fs.writeFileSync(path_, JSON.stringify({ ...JSON.parse(fs.readFileSync(path_, 'utf8')), v: -1 }));
      await due();
      await maybeRefreshPrs(opts, entry);
      expect(entry.prError).toBe('the PR index is missing or unreadable; showing the last read');
      expect(entry.prsByNumber?.get(9)?.head).toBe('feature/held');
    });
  }

  it('shows the reader\'s published error over the generic text on a cold board', async () => {
    const { dir, opts } = await fixture(true);
    await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
    const now = Date.now();
    await opts.readerLock?.writeReaderState('github', {
      v: READER_STATE_VERSION, prError: 'gh: HTTP 502', prNextAt: now + 60_000, prNextIsBackoff: false, prFullReadFailedAt: now, at: now,
    });
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    await maybeRefreshPrs(opts, entry);
    expect(entry.prError).toBe('gh: HTTP 502');
  });
});

describe('an owned refresh', () => {
  it('skips the display reads while the bridge `at` is unchanged, and redoes them when it advances', async () => {
    const { dir, opts, supervisorReads } = await fixture(true);
    const state = fleetStateIn(stateHomeAtSync(dir));
    const at = Date.now() - 2_000;
    await state.write(bridged(at));
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    const first = supervisorReads();
    expect(first).toBe(1);
    entry.versions = new Map([['sentinel', '1']]);
    entry.unmerged = new Set(['sentinel']);
    entry.questions = new Map([['sentinel', { firstLine: 'x', askedAt: 'y' }]]);
    await refresh(opts, entry);
    expect(supervisorReads()).toBe(first + 1);
    expect(entry.versions.has('sentinel')).toBe(true);
    expect(entry.unmerged.has('sentinel')).toBe(true);
    expect(entry.questions.has('sentinel')).toBe(true);
    await state.write(bridged(at + 1_000));
    await refresh(opts, entry);
    expect(supervisorReads()).toBe(first + 2);
    expect(entry.versions.has('sentinel')).toBe(false);
    expect(entry.unmerged.has('sentinel')).toBe(false);
    expect(entry.questions.has('sentinel')).toBe(false);
  });

  it('never skips when the board scans for itself', async () => {
    const { dir, opts, supervisorReads } = await fixture(false);
    await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    await refresh(opts, entry);
    expect(supervisorReads()).toBe(2);
  });
});

describe('an idle repository whose fleetd keeps beating', () => {
  it('keeps the scan with the fleet while the bridge is 20 minutes old and the heartbeat names it', async () => {
    const { dir, opts, spawned } = await fixture(true);
    const at = Date.now() - 20 * 60_000;
    await fleetStateIn(stateHomeAtSync(dir), { now: () => at }).write(bridged(at));
    await writeFleetdHeartbeat(dir, 0, { bridgeAt: at });
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    expect(spawned()).toEqual([]);
  });

  it('scans in its place once the heartbeat is stale, though it names that bridge', async () => {
    const { dir, opts, spawned } = await fixture(true);
    const at = Date.now() - 20 * 60_000;
    await fleetStateIn(stateHomeAtSync(dir), { now: () => at }).write(bridged(at));
    await writeFleetdHeartbeat(dir, 60_000, { bridgeAt: at });
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    expect(spawned()).toEqual(['0']);
  });
});

describe('a fleet that stops between two bridge writes', () => {
  it('reads the supervisor again and takes the scan over on the next tick', async () => {
    const { dir, opts, spawned, supervisorReads } = await fixture(true);
    await fleetStateIn(stateHomeAtSync(dir)).write(bridged(Date.now() - 2_000));
    const entry = freshCacheEntry();
    await refresh(opts, entry);
    expect(spawned()).toEqual([]);
    // The operator stops the fleet: its heartbeat stops moving, and the bridge
    // keeps the `at` the last owned tick applied.
    await writeFleetdHeartbeat(dir, 60_000);
    fs.writeFileSync(
      path.join(dir, 'plot-fleetctl.sh'),
      `#!/usr/bin/env bash\necho x >> ${JSON.stringify(path.join(dir, 'ctl.log'))}\necho 'summary: install=installed'\nexit 1\n`,
    );
    await refresh(opts, entry);
    expect(supervisorReads()).toBe(2);
    expect(spawned()).toEqual(['0']);
  });
});
