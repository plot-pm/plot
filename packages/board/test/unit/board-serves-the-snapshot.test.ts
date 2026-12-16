import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import cp, { type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { removeTree } from '../rm-tree.ts';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type http from 'node:http';
import { FLEETD_HEARTBEAT_VERSION, ISSUE_INDEX_VERSION, answered, type FleetdHeartbeat, type Scripts } from '@plot-pm/domain';
import type { DeskProcessReading, PlanEntry, RepoSnapshot } from '@plot-pm/domain/entities/snapshot';
import { emptySnapshot } from '@plot-pm/domain/entities/snapshot';
import type { HeldSnapshot } from '@plot-pm/domain/rules/snapshot-sync';
import type { SnapshotLink } from '@plot-pm/domain/rules/snapshot-link';
import { walkValueOf, type WalkHeader } from '@plot-pm/domain/workflows/board-view';
import { PlanMetaSchema } from '../../src/contract/schema.ts';
import type { BranchStageReadings } from '@plot-pm/domain/workflows/plan-walk-branches';
import type { Estate } from '@plot-pm/domain/workflows/plan-walk-estate';

// While fleetd's heartbeat is live and the channel holds a current snapshot,
// the board's refresh installs the view fleetd sent and starts no process. On
// `mismatch` under a live heartbeat it installs fleetd's bridge and starts no
// process. Under a stale heartbeat it reads for itself, as before.
//
// THE SPAWN SPY COUNTS EVERY CHILD PROCESS THIS TEST PROCESS STARTS. It wraps
// each `child_process` function before the board's modules load, so a module
// that binds `promisify(execFile)` at load binds the counted one.

const counted = { calls: [] as string[] };
const wrap = <F extends (...args: never[]) => unknown>(name: string, original: F): F => {
  const wrapped = ((...args: Parameters<F>) => {
    counted.calls.push(`${name} ${String(args[0])}`);
    return original(...args);
  }) as unknown as F;
  const custom = (original as unknown as Record<symbol, unknown>)[promisify.custom];
  if (typeof custom === 'function') {
    Object.defineProperty(wrapped, promisify.custom, {
      value: (...args: unknown[]) => {
        counted.calls.push(`${name} ${String(args[0])}`);
        return (custom as (...a: unknown[]) => unknown)(...args);
      },
    });
  }
  return wrapped;
};
const NAMES = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'] as const;
const originals = Object.fromEntries(NAMES.map((name) => [name, cp[name]])) as Record<(typeof NAMES)[number], unknown>;

type Fleet = typeof import('../../src/server/fleet.ts');
type Hub = typeof import('../../src/server/channel-events.ts');
type Adapters = typeof import('@plot-pm/domain/adapters');
type IssueIndex = typeof import('@plot-pm/domain/adapters/issue-index/issue-index-file');
type Channel = typeof import('@plot-pm/domain/adapters/channel/channel-socket');
let fleet: Fleet;
let hubModule: Hub;
let adapters: Adapters;
let issueIndex: IssueIndex;
let channelSocket: Channel;

beforeAll(async () => {
  for (const name of NAMES) (cp as unknown as Record<string, unknown>)[name] = wrap(name, originals[name] as never);
  syncBuiltinESMExports();
  fleet = await import('../../src/server/fleet.ts');
  hubModule = await import('../../src/server/channel-events.ts');
  adapters = await import('@plot-pm/domain/adapters');
  issueIndex = await import('@plot-pm/domain/adapters/issue-index/issue-index-file');
  channelSocket = await import('@plot-pm/domain/adapters/channel/channel-socket');
});

afterAll(() => {
  for (const name of NAMES) (cp as unknown as Record<string, unknown>)[name] = originals[name];
  syncBuiltinESMExports();
});

const temps: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  fleet.stopFleetRefresh();
  for (const dir of temps.splice(0)) removeTree(dir);
});

const MAIN = 'a'.repeat(40);
const TIP = 'b'.repeat(40);
const fileOf = (title: string): string => `docs/plans/2026-01-01-${title.toLowerCase()}.md`;

const record = (title: string): PlanEntry => ({
  file: fileOf(title),
  format: 'v2',
  phase: 'approved',
  phaseRaw: 'Approved',
  type: 'feature',
  title,
  sprint: '',
  story: '',
  assignee: '',
  branches: ['feature/x'],
  prs: [],
  deferredPrs: [],
  slices: [{ name: 'One', branches: [{ branch: 'feature/x', deferred: false, deferredReason: '', claimed: '', waitsOn: [] }] }],
  review: 'pr',
  impl: 'own branches',
  approvedRaw: '2026-01-02, Jan Wloka',
  spikeApprovedRaw: '',
  deliveredRaw: '',
  releasedRaw: '',
  startedRaw: [],
  rejectedRaw: '',
  unreadBranchItems: [],
  issues: [],
  designRaw: '',
  verifiedRaw: '',
});

const header: WalkHeader = {
  main: 'main',
  readRef: 'aaaaaaa',
  localHead: 'aaaaaaa',
  fetchFailed: false,
  fetchError: '',
  planDir: 'docs/plans/',
  mergeDetect: 'unaskable',
  nowSeconds: 1_000_000,
};

const branchStageOf = (title: string): BranchStageReadings => ({
  mainSha: MAIN,
  backend: 'github',
  origin: 'git@github.com:o/r.git',
  hostReach: 'ok',
  merges: [],
  added: new Map([[fileOf(title), 'e'.repeat(40)]]),
  branches: [
    {
      plan: fileOf(title),
      branch: 'feature/x',
      readings: {
        deferredByPlan: false,
        refTip: TIP,
        mainTip: MAIN,
        mergeSubjectFound: false,
        hostReach: 'ok',
        pr: 'OPEN',
        prListComplete: true,
        commitsAhead: 2,
        realCommitsAhead: 2,
        waits: [],
      },
      landed: [],
      changedPaths: ['src/a.ts'],
      localAhead: 0,
    },
  ],
});

const read = <T,>(value: T) => ({ state: 'read' as const, readAt: Date.now(), value });

/** A snapshot whose walk lists one plan titled `title`, with no desk. */
const snapshotTitled = (title: string, generation: number): RepoSnapshot => {
  const estate: Estate = {
    mainSha: MAIN,
    source: 'ref',
    plans: [{ blob: { sha: 'c'.repeat(40), path: fileOf(title), source: 'main' }, record: record(title) }],
    indexes: [],
    dangling: [],
  };
  const base = emptySnapshot();
  return {
    generation,
    readings: {
      ...base.readings,
      desks: read([{ path: '/repo', branch: 'main', detached: false, isMain: true, clean: false, agentSession: null, prunable: false }]),
      deskFiles: read({}),
      workers: read({}),
      plans: read({
        ref: 'origin/main',
        resolved: MAIN,
        records: [record(title)],
        authors: { state: 'read', value: {} },
        delivered: { state: 'read', value: {} },
      }),
      prs: read([{ number: 7, head: 'feature/x', state: 'OPEN', draft: false, checks: 'green', review: '', url: 'u7' }]),
      walk: read(walkValueOf(estate, branchStageOf(title), { mainSha: MAIN, desks: [] }, new Map(), header)),
      branchDates: read([{ branch: 'feature/x', committedAt: Math.floor(Date.now() / 1000) - 600 }]),
      ideaPlans: read({}),
      releaseVersions: read({}),
      unmerged: read({ branches: ['feature/x'], claimOnly: [] }),
      questions: read({}),
    },
  };
};

const heartbeat = (beatAt: number): FleetdHeartbeat => ({
  version: FLEETD_HEARTBEAT_VERSION,
  pid: process.pid,
  startedAt: beatAt - 600_000,
  beatAt,
  generation: 1,
  bridgeAt: null,
  supervised: 'launchd',
  watchesWanted: 0,
  watchesArmed: 0,
  lastEventAt: null,
  lastSafetyNetAt: null,
  loops: {},
});

/** Every config key answers its fallback, so no `plot-config.sh` runs. */
const quietConfig = (): Scripts =>
  ({
    config: async (_key: string, fallback: string) => answered(fallback),
    configSync: (_key: string, fallback: string) => answered(fallback),
  }) as unknown as Scripts;

const fixture = async (beatAt = Date.now()) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-serve-snapshot-'));
  temps.push(dir);
  (originals.execFileSync as typeof cp.execFileSync)('git', ['init', '--quiet'], { cwd: dir });
  // A served board runs with `PLOT_REPO_ROOT` set (`plot-boardctl.sh`), which
  // answers the git directories without a `git rev-parse`.
  vi.stubEnv('PLOT_REPO_ROOT', dir);
  await adapters.fleetdHeartbeatIn(adapters.stateHomeAtSync(dir)).write(heartbeat(beatAt));
  return { dir, opts: { repoRoot: dir, scriptsDir: dir, config: quietConfig() } };
};

const current = (held: HeldSnapshot): { link: SnapshotLink; held: HeldSnapshot } => ({
  link: { state: 'current', epoch: held.epoch, generation: held.snapshot.generation },
  held,
});

describe('the board serves from fleetd snapshot', () => {
  it('spawns 0 processes in 12 beats with a live heartbeat and a current channel', async () => {
    const { opts } = await fixture();
    const held = { epoch: 'e1', snapshot: snapshotTitled('X', 1) };
    const entry = fleet.freshCacheEntry();
    entry.clients = 1;
    const served = { ...opts, channelSnapshot: () => current(held) };
    // The fixture's heartbeat write already resolved the heartbeat path, whose
    // one `git rev-parse --git-common-dir` is cached per root for the process.
    counted.calls.length = 0;
    for (let i = 0; i < 12; i += 1) {
      await fleet.refresh(served, entry);
      await fleet.maybeRefreshPrs(served, entry);
    }
    expect(counted.calls).toEqual([]);
    expect(entry.viewSource).toBe('snapshot');
    expect(entry.pulse?.plans.map((plan) => plan.file)).toEqual(['2026-01-01-x.md']);
    expect(entry.prs?.get('feature/x')?.number).toBe(7);
    expect(entry.supervisor?.supervisor).toBe('up');
    expect(entry.prReader).toBe('fleet');
    expect(entry.scanNote).toBeNull();
  });

  // #3528: a board on protocol 8 beside a fleetd on protocol 7 read for itself
  // beside fleetd's own reads and saturated macOS's `syspolicyd` twice.
  it('spawns 0 processes in 12 beats with a live heartbeat and the channel in mismatch', async () => {
    const { dir, opts } = await fixture();
    const written = await adapters.fleetStateIn(adapters.stateHomeAtSync(dir)).write({
      at: Date.now() - 2_000,
      pulse: {
        main: 'main',
        head: 'abc1234',
        plans: [],
        summary: { plans: 0, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0, waiting: 0, prereq_missing: 0, host: 'unknown' as const },
      },
      ages: new Map(),
      branchUrlBase: '',
      approvedAt: new Map(),
      ideaPlans: new Map(),
      prError: null,
    });
    expect(written.ok).toBe(true);
    const entry = fleet.freshCacheEntry();
    entry.clients = 1;
    entry.backend = 'github';
    const link: SnapshotLink = { state: 'mismatch', reason: 'protocol 7', ours: 8, theirs: 7 };
    const served = { ...opts, channelSnapshot: () => ({ link, held: undefined }) };
    counted.calls.length = 0;
    for (let i = 0; i < 12; i += 1) {
      await fleet.refresh(served, entry);
      await fleet.maybeRefreshPrs(served, entry);
    }
    expect(counted.calls).toEqual([]);
    expect(entry.viewSource).toBe('held');
    expect(entry.pulse?.head).toBe('abc1234');
    expect(entry.supervisor?.supervisor).toBe('up');
    expect(entry.prReader).toBe('fleet');
  });

  it('runs its own scan with the channel in mismatch once the heartbeat turns stale', async () => {
    const { opts } = await fixture(Date.now() - 600_000);
    const entry = fleet.freshCacheEntry();
    entry.clients = 1;
    const link: SnapshotLink = { state: 'mismatch', reason: 'protocol 7', ours: 8, theirs: 7 };
    counted.calls.length = 0;
    await fleet.refresh({ ...opts, channelSnapshot: () => ({ link, held: undefined }) }, entry);
    expect(entry.viewSource).toBe('own');
    expect(counted.calls.length).toBeGreaterThan(0);
  });

  it('runs its own scan on the next beat once the heartbeat turns stale', async () => {
    const { dir, opts } = await fixture();
    const held = { epoch: 'e1', snapshot: snapshotTitled('X', 1) };
    const entry = fleet.freshCacheEntry();
    entry.clients = 1;
    const served = { ...opts, channelSnapshot: () => current(held) };
    await fleet.refresh(served, entry);
    expect(entry.viewSource).toBe('snapshot');
    await adapters.fleetdHeartbeatIn(adapters.stateHomeAtSync(dir)).write(heartbeat(Date.now() - 600_000));
    await fleet.refresh(served, entry);
    expect(entry.viewSource).toBe('own');
    // The own scan reads the fixture's refs from files, so it may start no process.
  });

  it('reads for itself with no tab attached, whatever the channel holds', async () => {
    const { opts } = await fixture();
    const held = { epoch: 'e1', snapshot: snapshotTitled('X', 1) };
    const entry = fleet.freshCacheEntry();
    await fleet.refresh({ ...opts, channelSnapshot: () => current(held) }, entry);
    expect(entry.viewSource).toBe('own');
  });

  it('names the fields the snapshot holds no reading for and keeps their last value', async () => {
    const { opts } = await fixture();
    const snapshot = snapshotTitled('X', 4);
    snapshot.readings.releaseVersions = { state: 'unread' };
    const entry = fleet.freshCacheEntry();
    entry.clients = 1;
    entry.versions = new Map([['changeset-release/main', '1.0.0']]);
    await fleet.refresh({ ...opts, channelSnapshot: () => current({ epoch: 'e', snapshot }) }, entry);
    expect(entry.versions).toEqual(new Map([['changeset-release/main', '1.0.0']]));
    expect(entry.scanNote).toContain('holds no reading for versions');
  });
});

describe('the PR beat on snapshot, with an issue index to serve', () => {
  // THE CENSUS S3 RESIDUE (2026-11-09): with fleetd's issue index present, each
  // PR beat read the plans an issue names through `git for-each-ref`, and the
  // Waiting-on-you rows asked `plot-host.sh account` and `git config` once their
  // 60 s identity reading lapsed.
  it('serves the inbox at fleetd\'s refs and spawns 0 processes in 12 PR beats', async () => {
    const { dir, opts } = await fixture();
    const git = (...args: string[]): string =>
      String((originals.execFileSync as typeof cp.execFileSync)('git', args, { cwd: dir, encoding: 'utf8' })).trim();
    fs.mkdirSync(path.join(dir, 'docs/plans'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'docs/plans/2026-01-01-x.md'),
      '# X\n\n## Status\n\n- **State:** Approved\n- **Type:** feature\n- **Issue:** #3\n\n## Slices\n\n### One\n\n- `feature/x` - x\n',
    );
    git('-c', 'user.name=t', '-c', 'user.email=t@t.invalid', 'add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t.invalid', 'commit', '--quiet', '-m', 'plan');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const refState = await adapters.refsGit({ repoRoot: dir, scriptDir: dir }).refState('both');
    if (!refState.ok) throw new Error('the fixture refs could not be listed');
    const row = (n: number) => ({ number: String(n), title: `issue ${n}`, url: `u${n}`, createdAt: new Date().toISOString() });
    await issueIndex.issueIndexFile({ cwd: dir }).write({
      v: ISSUE_INDEX_VERSION,
      source: 'git-host',
      connector: 'github',
      requests: 1,
      nextAt: Date.now() + 120_000,
      backoffUntil: null,
      at: new Date().toISOString(),
      answer: 'answered',
      rows: [row(3), row(4)],
      complete: true,
    });
    const snapshot = snapshotTitled('X', 1);
    snapshot.readings.refs = read({ entries: refState.value, digest: 'd1' });
    const held = { epoch: 'e1', snapshot };
    const scriptsDir = path.resolve(__dirname, '../../../../skills/plot/scripts');
    const served = {
      ...opts,
      scriptsDir,
      // The plan parser runs for real on the warm beat; config answers its fallbacks.
      config: { ...adapters.scriptsShell({ repoRoot: dir, scriptDir: scriptsDir }), ...quietConfig() } as Scripts,
      hostAdapter: adapters.hostFixture({ account: 'jwloka' }),
      trees: adapters.treesFixture({ emails: { [dir]: 't@t.invalid' } }),
      channelSnapshot: () => current(held),
    };
    const entry = fleet.freshCacheEntry();
    entry.clients = 1;
    entry.backend = 'github';
    // THE WARM BEAT parses the plan once and reads the identity once.
    await fleet.refresh(served, entry);
    await fleet.maybeRefreshPrs(served, entry);
    counted.calls.length = 0;
    const start = Date.now();
    const now = vi.spyOn(Date, 'now');
    try {
      for (let i = 1; i <= 12; i += 1) {
        // A minute per beat: past the identity reading's 60 s TTL, with the
        // heartbeat and the snapshot still live.
        now.mockReturnValue(start + i * 61_000);
        await adapters.fleetdHeartbeatIn(adapters.stateHomeAtSync(dir)).write(heartbeat(start + i * 61_000));
        await fleet.maybeRefreshPrs(served, entry);
      }
    } finally {
      now.mockRestore();
    }
    expect(counted.calls).toEqual([]);
    expect(entry.issueError).toBeNull();
    expect(entry.issueAnswer).toBe('answered');
    expect(entry.issues?.map((issue) => issue.number)).toEqual(['4']);
    expect(entry.waiting).not.toBeNull();
  });
});

// #3551: on `held` the PR beat read no issues, and the Tickets section said
// "the tracker has not been read yet" while fleetd kept `issues.json` current.
describe('the PR beat on held, with an issue index to serve', () => {
  const heldFixture = async () => {
    const { dir, opts } = await fixture();
    vi.stubEnv('PLOT_ISSUE_INDEX_HOME', path.join(dir, 'issue-index'));
    const row = (n: number) => ({ number: String(n), title: `issue ${n}`, url: `u${n}`, createdAt: new Date().toISOString(), assignees: ['jwloka'] });
    const index = await issueIndex.issueIndexFile({ cwd: dir }).write({
      v: ISSUE_INDEX_VERSION,
      source: 'git-host',
      connector: 'github',
      requests: 1,
      nextAt: Date.now() + 120_000,
      backoffUntil: null,
      at: new Date().toISOString(),
      answer: 'answered',
      rows: [row(3), row(4)],
      complete: true,
    });
    expect(index.ok).toBe(true);
    const entry = fleet.freshCacheEntry();
    entry.clients = 1;
    entry.backend = 'github';
    const link: SnapshotLink = { state: 'mismatch', reason: 'protocol 7', ours: 8, theirs: 7 };
    return { entry, served: { ...opts, channelSnapshot: () => ({ link, held: undefined }) } };
  };

  it('serves the index rows a held plan read leaves unplanned and spawns 0 processes in 12 PR beats', async () => {
    const { entry, served } = await heldFixture();
    entry.planMetas = [PlanMetaSchema.parse({ file: 'docs/plans/2026-01-01-x.md', format: 'v2', phase: 'approved', issues: [3] })];
    counted.calls.length = 0;
    for (let i = 0; i < 12; i += 1) {
      await fleet.refresh(served, entry);
      await fleet.maybeRefreshPrs(served, entry);
    }
    expect(counted.calls).toEqual([]);
    expect(entry.viewSource).toBe('held');
    expect(entry.issueError).toBeNull();
    expect(entry.issueAbsence).toBeNull();
    expect(entry.issueAnswer).toBe('answered');
    expect(entry.issues.map((issue) => issue.number)).toEqual(['4']);
    expect(entry.waiting?.source).toEqual({ service: 'github', match: 'host-login' });
    expect(entry.waiting?.tickets.map((ticket) => [ticket.number, ticket.planned === true]).sort()).toEqual([['3', true], ['4', false]]);
  });

  // #3551's order: the first render fills `planMetas`, the held PR beat reads
  // the index over it, and the second render serves the result. No test sets
  // `planMetas` by hand here, since a hand-set value passes with the bug present.
  // The render starts processes (`git`, `plot-plan-meta.sh`), so no spawn count
  // is asserted on this path.
  it('serves the unplanned index row on the render after the first render and a held PR beat', async () => {
    const { served: heldServed } = await heldFixture();
    const dir = heldServed.repoRoot;
    // The fixture's repo has no `origin/main`, so `planMetasAtDefault` takes the
    // working-tree fallback (`planMetasFromWorkingTree`) and reads this file.
    fs.mkdirSync(path.join(dir, 'docs/plans'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'docs/plans/2026-01-01-x.md'),
      '# X\n\n## Status\n\n- **State:** Approved\n- **Type:** feature\n- **Issue:** #3\n\n## Slices\n\n### One\n\n- `feature/x` - x\n',
    );
    const scriptsDir = path.resolve(__dirname, '../../../../skills/plot/scripts');
    const served = {
      ...heldServed,
      scriptsDir,
      config: { ...adapters.scriptsShell({ repoRoot: dir, scriptDir: scriptsDir }), ...quietConfig() } as Scripts,
    };
    const entry = fleet.ensureCache(served);
    entry.clients = 1;
    entry.backend = 'github';
    expect(entry.planMetas).toBeNull();
    await fleet.buildFleet(served);
    expect(entry.planMetas).not.toBeNull();
    await fleet.maybeRefreshPrs(served, entry);
    const view = await fleet.buildFleet(served);
    expect(entry.viewSource).toBe('held');
    expect(view.issueAnswer).toBe('answered');
    expect(view.issueError).toBeNull();
    expect(view.issues.map((issue) => issue.number)).toEqual(['4']);
  });

  it('answers failed and calls no row unplanned where no plan read has answered, and spawns 0 processes', async () => {
    const { entry, served } = await heldFixture();
    counted.calls.length = 0;
    await fleet.refresh(served, entry);
    await fleet.maybeRefreshPrs(served, entry);
    expect(counted.calls).toEqual([]);
    expect(entry.issueAnswer).toBe('failed');
    expect(entry.issueError).toBe('no plan read has answered while fleetd speaks another snapshot protocol, so no issue can be called unplanned');
    expect(entry.issues).toEqual([]);
    expect(entry.waiting).toBeNull();
  });
});

describe('the PR schedule on snapshot', () => {
  // The snapshot carries fleetd's PR rows and when they were read, not when the
  // next read is due. That schedule is the reader's published state, so the
  // board measures `prOverdueSeconds` against it rather than against the
  // `prNextAt` of its own first beat.
  const state = (prNextAt: number) => ({
    v: 1 as const,
    prError: null,
    prNextAt,
    prNextIsBackoff: false,
    prFullReadFailedAt: null,
    at: prNextAt - 300_000,
  });

  it('takes the reader\'s published prNextAt on every PR beat', async () => {
    const { dir, opts } = await fixture();
    // OWN INDEX HOME: a suite run under `owned-run.sh` shares one
    // `PLOT_PR_INDEX_HOME`, where another test's reader state would answer.
    vi.stubEnv('PLOT_PR_INDEX_HOME', path.join(dir, 'pr-index'));
    const held = { epoch: 'e1', snapshot: snapshotTitled('X', 1) };
    const served = { ...opts, channelSnapshot: () => current(held) };
    const lock = adapters.readerLockFile({ cwd: dir });
    const entry = fleet.freshCacheEntry();
    entry.clients = 1;
    entry.backend = 'github';
    // The board's own first beat, hours ago.
    entry.prNextAt = Date.now() - 5 * 3_600_000;
    entry.prNextScheduled = true;
    const next = Date.now() + 240_000;
    expect((await lock.writeReaderState('github', state(next))).ok).toBe(true);
    await fleet.maybeRefreshPrs(served, entry);
    expect(entry.prNextAt).toBe(next);
    expect(entry.prNextScheduled).toBe(true);
    expect(fleet.prOverdueSecondsFor(entry, Date.now())).toBe(0);
    // The next publish moves it again.
    const later = next + 480_000;
    await lock.writeReaderState('github', state(later));
    await fleet.maybeRefreshPrs(served, entry);
    expect(entry.prNextAt).toBe(later);
  });

  it('reads the schedule as unknown where the reader published none', async () => {
    const { dir, opts } = await fixture();
    vi.stubEnv('PLOT_PR_INDEX_HOME', path.join(dir, 'pr-index'));
    const held = { epoch: 'e1', snapshot: snapshotTitled('X', 1) };
    const served = { ...opts, channelSnapshot: () => current(held) };
    const entry = fleet.freshCacheEntry();
    entry.clients = 1;
    entry.backend = 'github';
    entry.prNextAt = Date.now() - 5 * 3_600_000;
    entry.prNextScheduled = true;
    await fleet.maybeRefreshPrs(served, entry);
    expect(entry.prNextScheduled).toBe(false);
    expect(fleet.prOverdueSecondsFor(entry, Date.now())).toBeNull();
  });

  // MEASURED 2026-11-25: the snapshot's PR reading kept a `readAt` of 10:00
  // because no row changed after it, while fleetd's reader answered at 13:57;
  // the board showed "PR data 239 min old".
  const withPrs = (prs: RepoSnapshot['readings']['prs']): HeldSnapshot => {
    const snapshot = snapshotTitled('X', 1);
    return { epoch: 'e1', snapshot: { ...snapshot, readings: { ...snapshot.readings, prs } } };
  };
  const ROWS = [{ number: 7, head: 'feature/x', state: 'OPEN' as const, draft: false, checks: 'green', review: '', url: 'u7' }];

  it('counts the PR age from the reader\'s last answer where the rows did not change', async () => {
    const { dir, opts } = await fixture();
    vi.stubEnv('PLOT_PR_INDEX_HOME', path.join(dir, 'pr-index'));
    const now = Date.now();
    const rowsChanged = now - 4 * 3_600_000;
    const lastAnswer = now - 180_000;
    const held = withPrs({ state: 'read', readAt: rowsChanged, value: ROWS });
    const served = { ...opts, channelSnapshot: () => current(held) };
    const lock = adapters.readerLockFile({ cwd: dir });
    expect((await lock.writeReaderState('github', { ...state(now + 300_000), prAt: lastAnswer })).ok).toBe(true);
    const entry = fleet.freshCacheEntry();
    entry.clients = 1;
    entry.backend = 'github';
    fleet.installSnapshotView(entry, held, now);
    expect(entry.prAt).toBe(rowsChanged);
    await fleet.maybeRefreshPrs(served, entry);
    expect(entry.prAt).toBe(lastAnswer);
    // A later install of the same snapshot keeps the age of the last answer.
    fleet.installSnapshotView(entry, held, now);
    expect(entry.prAt).toBe(lastAnswer);
  });

  it('keeps the age growing while the snapshot\'s PR reading is failed', async () => {
    const { dir, opts } = await fixture();
    vi.stubEnv('PLOT_PR_INDEX_HOME', path.join(dir, 'pr-index'));
    const now = Date.now();
    const lastAnswer = now - 3_600_000;
    const lock = adapters.readerLockFile({ cwd: dir });
    expect((await lock.writeReaderState('github', { ...state(now + 300_000), prError: 'HTTP 502', prAt: lastAnswer })).ok).toBe(true);
    const entry = fleet.freshCacheEntry();
    entry.clients = 1;
    entry.backend = 'github';
    fleet.installSnapshotView(entry, withPrs({ state: 'read', readAt: lastAnswer, value: ROWS }), now);
    const failed = withPrs({ state: 'failed', readAt: now - 60_000, reason: 'HTTP 502' });
    await fleet.maybeRefreshPrs({ ...opts, channelSnapshot: () => current(failed) }, entry);
    fleet.installSnapshotView(entry, failed, now);
    expect(entry.prAt).toBe(lastAnswer);
    expect(entry.prError).toBe('HTTP 502');
  });
});

// A FREE DESK HAS NO BRANCH, SO FLEETD READS NO WORKER FOR IT. `plot-dispatch.sh
// --start N` leaves each desk detached with `"branch": ""` in its manifest, and
// fleetd's desk stage reads only desks a plan's branch names. The snapshot's
// `workers` reading therefore never names it, and the board rendered every free
// agent `unknown` ("! 3 not read") while fleetd counted it idle.
describe('a free desk the snapshot reads no worker for', () => {
  it('reads that desk live and keeps the snapshot answer for every desk it reads', async () => {
    const { dir, opts } = await fixture();
    const free = path.join(dir, 'free-desk');
    const busy = path.join(dir, 'busy-desk');
    fs.mkdirSync(free);
    fs.mkdirSync(busy);
    const manifests = path.join(dir, '.plot', 'agents');
    fs.mkdirSync(manifests, { recursive: true });
    fs.writeFileSync(path.join(manifests, 'free.json'), JSON.stringify({ session: 'free-1', branch: '', worktree: free }));
    fs.writeFileSync(path.join(manifests, 'busy.json'), JSON.stringify({ session: 'busy-1', branch: 'feature/x', worktree: busy }));
    const snapshot = snapshotTitled('X', 1);
    snapshot.readings.desks = read([
      { path: dir, branch: 'main', detached: false, isMain: true, clean: false, agentSession: null, prunable: false },
      { path: free, branch: '', detached: true, isMain: false, clean: true, agentSession: 'free-1', prunable: false },
      { path: busy, branch: 'feature/x', detached: false, isMain: false, clean: false, agentSession: 'busy-1', prunable: false },
    ]);
    // Only the branch desk carries a worker reading, as fleetd writes it.
    const busyWorker: DeskProcessReading = { state: 'running', pid: '4242', exitCode: '', activity: 'working' };
    snapshot.readings.workers = read({ [busy]: busyWorker });
    const entry = fleet.freshCacheEntry();
    entry.clients = 1;
    await fleet.refresh({ ...opts, channelSnapshot: () => current({ epoch: 'e', snapshot }) }, entry);
    expect(entry.viewSource).toBe('snapshot');
    const stateOf = (session: string) => entry.agents?.find((agent) => agent.session === session)?.state;
    expect(stateOf('busy-1')).toBe('running');
    expect(stateOf('free-1')).toBeDefined();
    expect(stateOf('free-1')).not.toBe('unknown');
  });

  it('spawns 0 processes in 12 beats where the snapshot reads a worker for every desk', async () => {
    const { dir, opts } = await fixture();
    const busy = path.join(dir, 'busy-desk');
    fs.mkdirSync(busy);
    const manifests = path.join(dir, '.plot', 'agents');
    fs.mkdirSync(manifests, { recursive: true });
    fs.writeFileSync(path.join(manifests, 'busy.json'), JSON.stringify({ session: 'busy-1', branch: 'feature/x', worktree: busy }));
    const snapshot = snapshotTitled('X', 1);
    snapshot.readings.desks = read([
      { path: dir, branch: 'main', detached: false, isMain: true, clean: false, agentSession: null, prunable: false },
      { path: busy, branch: 'feature/x', detached: false, isMain: false, clean: false, agentSession: 'busy-1', prunable: false },
    ]);
    const busyWorker: DeskProcessReading = { state: 'running', pid: '4242', exitCode: '', activity: 'working' };
    snapshot.readings.workers = read({ [busy]: busyWorker });
    const entry = fleet.freshCacheEntry();
    entry.clients = 1;
    const served = { ...opts, channelSnapshot: () => current({ epoch: 'e', snapshot }) };
    counted.calls.length = 0;
    for (let i = 0; i < 12; i += 1) await fleet.refresh(served, entry);
    expect(counted.calls).toEqual([]);
    expect(entry.viewSource).toBe('snapshot');
    expect(entry.agents?.find((agent) => agent.session === 'busy-1')?.state).toBe('running');
  });
});

describe('no tab, no pulse, with a snapshot held', () => {
  it('starts no pulse with no stream, runs one while a stream is attached, and stops it when the last leaves', async () => {
    const { opts } = await fixture();
    const held = { epoch: 'e1', snapshot: snapshotTitled('X', 1) };
    const served = { ...opts, channelSnapshot: () => current(held) };
    fleet.watchFleet(served, 0);
    expect(fleet.ensureCache(served).pulseClock).toBeNull();
    fleet.watchFleet(served, 1);
    expect(fleet.ensureCache(served).pulseClock).not.toBeNull();
    fleet.watchFleet(served, 0);
    expect(fleet.ensureCache(served).pulseClock).toBeNull();
  });
});

/** A response the hub can hold as an event stream, recording what it was sent. */
const stream = () => {
  const req = new EventEmitter() as unknown as http.IncomingMessage;
  const sent: string[] = [];
  const res = Object.assign(new EventEmitter(), {
    destroyed: false,
    writableEnded: false,
    writeHead: () => res,
    write: (chunk: string) => {
      sent.push(chunk);
      return true;
    },
    end: () => {
      res.writableEnded = true;
    },
  });
  return { req, res: res as unknown as http.ServerResponse, sent };
};

const until = async (holds: () => boolean, ms = 4000): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!holds()) {
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

describe('a delta on the channel', () => {
  it('re-derives the view and sends one event; the next /api/fleet shows the changed row', async () => {
    const { dir, opts } = await fixture();
    const address = path.join(dir, 'c.sock');
    let held = snapshotTitled('Before', 1);
    const channel = await channelSocket.startChannel({ address, snapshot: () => held });
    const served: Parameters<Fleet['watchFleet']>[0] = { ...opts };
    const hub = hubModule.startEventHub({
      address,
      windowMs: 0,
      reconnectStartMs: 20,
      reconnectCapMs: 40,
      onSnapshot: () => fleet.fleetSnapshotArrived(served),
    });
    served.channelSnapshot = () => ({ link: hub.snapshotLink(), held: hub.snapshot() });
    try {
      const { req, res, sent } = stream();
      hub.attach(req, res);
      await until(() => hub.snapshotLink().state === 'current');
      fleet.watchFleet(served, 1);
      await until(() => fleet.ensureCache(served).viewSource === 'snapshot');
      const snapshotEvents = (): number => sent.filter((chunk) => chunk.includes('"type":"snapshot"')).length;
      const before = snapshotEvents();
      const next = snapshotTitled('After', 2);
      channel.snapshotChanged(held, next, ['walk', 'plans']);
      held = next;
      await until(() => snapshotEvents() === before + 1);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(snapshotEvents()).toBe(before + 1);
      const view = await fleet.buildFleet(served);
      expect(view.rows.map((row) => row.planFile)).toEqual(['2026-01-01-after.md']);
      expect(view.viewSource).toBe('snapshot');
    } finally {
      hub.close();
      await channel.stop();
    }
  });
});
