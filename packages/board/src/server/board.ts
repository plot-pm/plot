import type { Finding, Landed, StateHomeAnswer } from '@plot-pm/domain';
import type { SnapshotLink } from '@plot-pm/domain/rules/snapshot-link';
import type { HeldSnapshot } from '@plot-pm/domain/rules/snapshot-sync';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FleetState } from '@plot-pm/domain/ports/fleet-state';
import { marked } from 'marked';
import {
  PlanMetaSchema,
  StoryCardSchema,
  STORY_LIFECYCLE,
  type Board,
  type Card,
  type Column,
  type CardPr,
  type PlanStatus,
  type DraftPlan,
  type SprintCard,
  type StoryCard,
  type StoryCardInput,
  type FleetReading,
  type PlanMeta,
  type SliceSummary,
  type StoryStatus,
  type StoryStanding } from '../contract/schema.ts';
import { cachedPlanMetas, cachedRefs, freshWalkCache, readRefSnapshot, snapshotOf, type PlanMetaFile, type WalkCache } from '@plot-pm/domain/workflows/plan-walk-cache';
import type { RefState } from '@plot-pm/domain/ports/refs';
import { listRecordBlobs, readRecordFindings, resolveRecordRef, type RecordSource } from '@plot-pm/domain/workflows/record-listing';
import { licensedSpike, spikeOf } from '@plot-pm/domain/rules/spike';
import { unrecordedSlicePrs } from '@plot-pm/domain/rules/unrecorded-slice-prs';
import { sliceRecordedPrs } from '@plot-pm/domain/rules/recorded-slice-prs';
import { withClaimLines } from '@plot-pm/domain/rules/cross-repo-reference';
import { repoOfRemote } from '@plot-pm/domain/rules/slice-foreign-repo';
import { newestChecklist } from '@plot-pm/domain/rules/release-checklist';
import { branchPlanSet, type BranchPlanTree } from '@plot-pm/domain/rules/branch-plans';
import { panelDir } from '@plot-pm/domain/rules/panel';
import { shapeGatesOf, type ShapeGates } from '@plot-pm/domain/rules/shape-gates';
import { shapeReadingAt } from '@plot-pm/domain/rules/shape-reading';
import type { ApproveShape } from '@plot-pm/domain/rules/shape-refusal';
import type { PanelFile } from '@plot-pm/domain/rules/shape-tally';
import { STORY_LEGACY_ISSUE_KEY } from '@plot-pm/domain/adapters/story-front-matter';
import { sprintRecordOf, UNADMITTED_STATE as DOMAIN_UNADMITTED_STATE } from '@plot-pm/domain/rules/sprint-record';
import { storyRecordOf, unquoteScalar as domainUnquoteScalar } from '@plot-pm/domain/rules/story-record';
import { isArchivedStoryPath, isLiveStoryPath } from '@plot-pm/domain/rules/story-path';
import { refutedBadge, refutedClaims, verificationOf, verificationText } from '@plot-pm/domain/rules/verification-record';
import type { BoardInputs } from '@plot-pm/domain/workflows/board-inputs';
import { readPlanningClonePlans } from '@plot-pm/domain/workflows/planning-clone-plans';
import { activeSprintFiles } from '@plot-pm/domain/workflows/active-sprints';
import { planningCloneGit, type PlanningCloneAnswer, type PlanningCloneReader } from '@plot-pm/domain/adapters/plan-store/planning-clone-git';
import type { PlanEntry as SnapshotPlanEntry } from '@plot-pm/domain/entities/snapshot';
import type { StoryRecord } from '@plot-pm/domain/entities/board-readings';
import {
  allSlicesMerged,
  deliveryPulse as chooseDeliveryPulse,
  derivedStanding,
  laneStanding,
  storyPlanTableSlugs,
  repoIssuePrefixOf,
  jiraProjectsOf,
  type StoryIssueContext,
  cardControls,
  timeboxLabel,
  timeboxStanding,
  planStatus as decidePlanStatus,
  type BuildPort,
  type ChannelLink,
  ChecksSchema,
  MergeabilitySchema,
  type Checks,
  type Mergeability,
  type Host,
  type PlanStore,
  type Refs,
  type Scripts,
  type SliceSpendRecord,
  type Trees,
  planSpend,
  type PlanSlicesReading,
  FINISHED_PHASES,
  DEFAULT_PHASE_MAP,
  parsePhaseMap,
  phaseColumns,
  phaseOfPlan,
  type PhaseMap,
  approverOf,
  type Detached,
  planRouteOfDocLink,
  answered,
  planOpenQuestions,
  type OpenQuestions,
  lastRelease,
} from '@plot-pm/domain';
import type { DefaultBranchStore, MainRunBlockingStore } from '@plot-pm/domain/ports/default-branch';
import { mainRunBlockedFromFile } from '@plot-pm/domain/rules/main-run-blocked';
import { checksWaitMsOf } from '@plot-pm/domain/rules/default-branch';
import type { GateContractReader } from '@plot-pm/domain/ports/gate-contract';
import { SPAWN_CONTRACT } from '@plot-pm/domain/rules/spawn-contract';
import { writeTarget } from '@plot-pm/domain/rules/write-target';
import { isSyncHead } from '@plot-pm/domain/rules/state-sync';
import { standingConflictAt } from '@plot-pm/domain/workflows/state-sync';
import type { ReaderLock } from '@plot-pm/domain/ports/reader-lock';
import type { ProcessProbe } from '@plot-pm/domain/ports/process-probe';
import { people } from './server-info.ts';
import {
  buildShell,
  hostShell,
  planStoreShell,
  planParserPath,
  refsGit,
  fleetStateVouched,
  scriptsShell,
  scriptsConfigCached,
  sliceSpendFile,
  treesGit,
  gateContractFile,
  readerLockFile,
  TRACKER_PROJECT_KEY_SCHEMES,
} from '@plot-pm/domain/adapters';
import { stateSyncFile } from '@plot-pm/domain/adapters/state-sync-record/state-sync-file';
import type { StateSyncRecord } from '@plot-pm/domain/ports/state-sync-record';
import { detachedNode } from '@plot-pm/domain/adapters/detached/detached-node';
import { processProbeSystem } from '@plot-pm/domain/adapters/process-probe/process-probe-system';
import { planFactsOf, type CardFields, type PlanFactsExtras } from './plan-facts.ts';
import { storyFactsOf, ticketStoriesOf, type StoryFactsContext } from './story-facts.ts';
import { deliveryReadings, pulseRegistered } from './delivery-readings.ts';
import { storyTopicInput, type TopicStory } from '@plot-pm/domain';
import { recordCommitMemo, type RecordCommitMemo } from './record-commit-memo.ts';
import { defaultBranchIn, mainRunBlockingIn, stateHomeFor } from './state-home.ts';
import { prHoldsViewFor } from './pr-hold-view.ts';
import { makeStageDir, removeStageDir } from '@plot-pm/domain/adapters/stage-dirs';
import { statusField } from '@plot-pm/domain/adapters/plan-store/plan-store-shell';

/**
 * Where to look. `repoRoot` is the adopting project (source of plans / sprints
 * / stories — the CWD in normal use). `scriptsDir` is where Plot's helper
 * scripts live (next to the shipped artifact); it is NOT assumed equal to
 * `repoRoot`, because the board artifact ships inside the plot plugin and reads
 * a different repo's plans.
 */
export interface BuildBoardOptions {
  repoRoot: string;
  scriptsDir: string;
  /** The state home this process resolved at start. Absent means resolved from `repoRoot` on first use. */
  stateHome?: StateHomeAnswer;
  /**
   * Where ref questions are answered from. Absent means this repository.
   *
   * The seam the plan named the second prize: a board handed a fixture `Refs`
   * takes no repository, no subprocess and no estate. Nothing above this
   * option is told which it holds — the substitution is the whole point of a
   * port — so a caller supplying one and a caller supplying none run the same
   * code.
   */
  refs?: Refs;
  /**
   * Where the declared `Plan source` clone is read from. Absent means
   * `planningCloneGit` over this repository, read offline.
   */
  planningClone?: PlanningCloneReader;
  /**
   * Where worktree questions are answered from. Absent means this machine.
   *
   * A SECOND port rather than more of `refs`, because a desk is not a ref: the
   * two branch readings the board makes — the main checkout's, in `fleet.ts`,
   * and this server's own, in `server-info.ts` — are questions about
   * CHECKOUTS, and `refs-git.ts` is pinned as the place that never asks one
   * (`no-network.test.ts`).
   */
  trees?: Trees;
  /**
   * Where `## Plot Config` keys are read from. Absent means this repository.
   *
   * `plan-store.config(key, fallback)` is the async twin of the `readConfig`
   * that spawned `bash plot-config.sh`, which is why the plan calls the mtime
   * cache around that spawn dead code pretending to be an optimisation:
   * caching a synchronous function keeps it synchronous.
   */
  planStore?: PlanStore;
  /**
   * Where `## Plot Config` reads are cached from. Absent means a `Scripts`
   * backed by `plot-config.sh`, held per `(repoRoot, scriptsDir)` so every
   * request-path reader — {@link scriptsFor}, {@link planStoreFor}'s `config`,
   * and the `readConfig`/`readConfigAsync` helpers below — shares one set of
   * held answers instead of each spawning its own.
   *
   * A board test injects a counting fake here to prove a request that reads
   * the same key twice spawns once.
   */
  config?: Scripts;
  /**
   * Where host questions are answered from. Absent means this repository's
   * configured git host.
   *
   * The seam the PR poller asks through. `Scripts.host` hands an argv to
   * `plot-host.sh` and gets a string back, which is a controller reaching a
   * script — the layering rule's `controller → domain → port ← adapter →
   * script` with the middle two missing. This is the port that was already
   * there, and repointing at it is what makes the poller substitutable: a
   * board handed a fixture `Host` asks no CLI and spends no budget.
   */
  /**
   * NOT `host`, AND THE COLLISION IS THE REASON. `host` already means the bound
   * network interface — a STRING — in `ApproveOptions` and 13 sibling option
   * types that extend this one; naming the port `host` made every one of them
   * fail to extend, 47 errors across 13 files. `hostPort` was the other
   * candidate and reads as a TCP port two lines from `port: number`, which is
   * the same confusion in a new place.
   */
  hostAdapter?: Host;
  /**
   * What answers the build questions — the CI connector, or a fixture.
   *
   * SEPARATE FROM `hostAdapter` BECAUSE THE SERVICES ARE SEPARATE. `CI` is a
   * `## Plot Config` key declared independently of `Git host`, so a board
   * handed a fixture host and a real CI connector is a valid, testable
   * configuration — and a single field could not express it.
   */
  buildAdapter?: BuildPort;
  /**
   * Where per-slice spend records are read from. Absent means this repository.
   *
   * A port rather than a path so the read is substitutable, and specifically so
   * the HOIST is testable: the gate on this reading is that `lines()` is called
   * ONCE PER BOARD BUILD, and a returned value is identical whether the record
   * was read once or 290 times. Only a counting stub can tell those apart, and
   * a stub needs a seam.
   */
  spendRecord?: SliceSpendRecord;
  /**
   * Where the default branch's CI reading is read from. Absent means this
   * repository's `.plot/state/default-branch.json`.
   *
   * A port for the same reason as {@link spendRecord}: a board handed a
   * fixture store takes no filesystem, and fleetd stays the only writer.
   */
  defaultBranchStore?: DefaultBranchStore;
  /**
   * Where the runs the default branch's head waits behind are read from.
   * Absent means this repository's `.plot/state/main-run-blocking.json`.
   */
  mainRunBlockingStore?: MainRunBlockingStore;
  /**
   * Where the gate's own `--spawn-contract` answer is read from. Absent means
   * the three-tier plugin-registry lookup against this repository.
   *
   * A port for the same reason as {@link defaultBranchStore}: a board handed a
   * fixture reader spawns no `node` process and reads no plugin registry.
   */
  gateContract?: GateContractReader;
  /**
   * The board's own running bundle — its absolute path and its content hash,
   * held once at process start — never recomputed per build, unlike every
   * other field on this options object. `undefined` where the process has none
   * to offer (a test build with no real process-start hook);
   * `spawnContractReadingFor` then reads {@link BOARD_BUNDLE_RELATIVE_PATH} and
   * treats the missing hash the same as a hash it could not read itself: no
   * drift to report. A `hash` of `null` means the bundle could not be hashed
   * at start.
   *
   * This is the one field on `BuildBoardOptions` that is NOT a port. A port
   * substitutes WHERE an answer comes from; this is the answer itself,
   * carried in because it can only be true once, at the moment this process
   * started — the same role `deps.runningBundle` plays for
   * `worker-loop.ts`'s own drift check. Computing it fresh inside
   * `buildBoard` would make bundle drift unobservable: a rebuilt file on
   * disk and "now" would always read as the same hash.
   */
  startBundle?: { path: string; hash: string | null };
  /**
   * The PR reader election lock. Absent means this repository's
   * `.plot/state/index/` directory, through `readerLockFile`.
   *
   * A port for the same reason as {@link spendRecord}: a board handed a
   * fixture lock elects nothing real, starts no process, and a test can
   * drive `elect`/`follow`/`unknown` without a second board instance.
   */
  readerLock?: ReaderLock;
  /**
   * The board's channel link, for `/api/fleet`'s liveness facts. Absent means
   * no hub: the link reads `unknown`.
   */
  channelLink?: () => ChannelLink;
  /**
   * The hub's copy of fleetd's snapshot and its link. Absent means no hub: the
   * board never serves from a snapshot.
   */
  channelSnapshot?: () => { link: SnapshotLink; held: HeldSnapshot | undefined };
  /**
   * The findings the hub holds, or `null` while its subscription is not up.
   * Absent means no hub: the board reads the release debt itself.
   */
  channelFindings?: () => readonly Finding[] | null;
  /**
   * Starts the machine's PR reader. Absent means a real detached `node`
   * process, the same seam `handleNeedsDesign` uses for its own bundle.
   *
   * A board test exercising the PR refresh path injects a recording fake
   * here rather than ever starting a real reader — two board instances in
   * one test process must never race a real `Detached.node` call.
   */
  detached?: Detached;
  /**
   * Reads whether the reader lock's holder pid is alive. Absent means the
   * real process table, through `kill(pid, 0)`.
   */
  processProbe?: ProcessProbe;
}

/** The board's bundle in a checkout of this repository, relative to its root — the path a build with no {@link BuildBoardOptions.startBundle} reads. */
export const BOARD_BUNDLE_RELATIVE_PATH = path.join('skills', 'plot', 'scripts', 'board', 'board-server.mjs');

/**
 * The absolute path of the artifact this board runs: `board-server.mjs` in the
 * directory the entry point resolved as its own. A plugin-installed repository
 * holds no `skills/plot/`, so {@link BOARD_BUNDLE_RELATIVE_PATH} names no file
 * there.
 *
 * @param here - the directory of the running artifact.
 * @returns the artifact's absolute path.
 */
export const boardBundlePath = (here: string): string => path.join(here, 'board-server.mjs');

/**
 * The bundle the board records at its own start: the running artifact's
 * absolute path and its content hash, or a `null` hash where `git hash-object`
 * fails on it.
 *
 * @param opts - where `git` runs.
 * @param here - the directory of the running artifact.
 * @returns the value {@link BuildBoardOptions.startBundle} carries.
 */
export const startBundleFor = (opts: BuildBoardOptions, here: string): { path: string; hash: string | null } => {
  const bundlePath = boardBundlePath(here);
  const hashed = refsFor(opts).hashFilesSync([bundlePath]);
  return { path: bundlePath, hash: hashed.ok ? hashed.value.get(bundlePath) ?? null : null };
};

/**
 * The ref reader for these options — the caller's, or this repository's.
 *
 * Built per call rather than cached. `refsGit` allocates nothing but a closure
 * over two paths; the expense was never in constructing the adapter, it was in
 * the synchronous spawns the adapter no longer makes.
 *
 * EVERY REF QUESTION BELOW READS THE LOCAL MIRROR. `git ls-remote` is
 * deliberately absent from this file: it costs ~459 ms against ~8 ms for
 * `for-each-ref` (measured on this repo), and `/api/board` is polled every few
 * seconds — the network call would make a poll loop depend on the git host
 * being reachable. The mirror is also already correct, because the fleet scan
 * fetches on its own timer, so `refs/remotes/origin/*` is as fresh as the pulse
 * the Delivery tab renders from.
 *
 * @param opts - where to read, and optionally what to read through.
 * @returns the injected reader, or one backed by git in `opts.repoRoot`.
 */
export const refsFor = (opts: BuildBoardOptions): Refs =>
  opts.refs ?? refsGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });

/** One state-sync record per repository, so its common git directory resolves once per process. */
const stateSyncRecords = new Map<string, StateSyncRecord>();

/**
 * The forward-sync record for a repository, built once per process.
 *
 * @param repoRoot - the repository's root.
 * @returns the same record for every call with this root.
 */
export const stateSyncRecordFor = (repoRoot: string): StateSyncRecord => {
  const existing = stateSyncRecords.get(repoRoot);
  if (existing) return existing;
  const built = stateSyncFile({ cwd: repoRoot });
  stateSyncRecords.set(repoRoot, built);
  return built;
};

/** One walk cache per repository and scripts directory, so two board configurations never share an answer. */
const walkCaches = new Map<string, WalkCache>();

/**
 * The ref reader for these options, answering from the process's walk cache.
 *
 * Reads the ref snapshot once and wraps {@link refsFor}'s reader with
 * `cachedRefs`, so a read keyed by an object id git has already answered starts
 * no process. A reader the caller injected, and one that cannot list its refs,
 * is returned unwrapped and answers every read itself. The caller marks the start and the end of a build
 * on the returned cache.
 *
 * @param opts - where to read, and optionally what to read through.
 * @param entries - the refs fleetd's snapshot read, where the board serves from
 *   it; the reader then keys its reads by those oids and lists no refs itself.
 * @returns the reader, and the cache it answers from or `null` where it is unwrapped.
 */
export const heldRefsFor = async (
  opts: BuildBoardOptions,
  entries?: readonly RefState[],
): Promise<{ refs: Refs; cache: WalkCache | null }> => {
  const inner = refsFor(opts);
  // A reader handed in by the caller answers by ref name and not by object id,
  // so a key built from the snapshot's oids would miss what it holds.
  if (opts.refs !== undefined) return { refs: inner, cache: null };
  const snapshot = entries !== undefined ? { ok: true as const, value: snapshotOf(entries) } : await readRefSnapshot(inner);
  if (!snapshot.ok) return { refs: inner, cache: null };
  const cache = walkCacheFor(opts);
  return { refs: cachedRefs(inner, snapshot.value, cache), cache };
};

/**
 * The process's walk cache for these options, created on first use.
 *
 * @param opts - where to read.
 * @returns the cache shared by every read of this repository and scripts directory.
 */
const walkCacheFor = (opts: BuildBoardOptions): WalkCache => {
  const key = `${opts.repoRoot}\0${opts.scriptsDir}`;
  let cache = walkCaches.get(key);
  if (cache === undefined) {
    cache = freshWalkCache();
    walkCaches.set(key, cache);
  }
  return cache;
};

/** The bundle hashes held per file, each with the stat stamp it was read at. */
const bundleHashes = new Map<string, { stamp: string; hash: string | null }>();

/**
 * Hashes a bundle, reading its content again only when its stat stamp moved.
 *
 * The stamp is the file's `(mtimeMs, size, ino)`. A bundle rebuilt in place
 * changes the mtime, so the drift check still sees a new hash. A reader injected
 * through `opts.refs` and a file that cannot be stat'ed are hashed on every call.
 *
 * @param opts - where to read.
 * @param bundlePath - the bundle, absolute or relative to the repository root.
 * @returns the bundle's hash, or `null` where it cannot be hashed.
 */
const bundleHashOf = (opts: BuildBoardOptions, bundlePath: string): string | null => {
  const read = (): string | null => {
    const hashed = refsFor(opts).hashFilesSync([bundlePath]);
    return hashed.ok ? hashed.value.get(bundlePath) ?? null : null;
  };
  if (opts.refs !== undefined) return read();
  const absolute = path.resolve(opts.repoRoot, bundlePath);
  let stamp: string;
  try {
    const stat = fs.statSync(absolute);
    stamp = `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
  } catch {
    return read();
  }
  const key = `${opts.repoRoot}\0${opts.scriptsDir}\0${absolute}`;
  const held = bundleHashes.get(key);
  if (held !== undefined && held.stamp === stamp) return held.hash;
  const hash = read();
  if (hash !== null) bundleHashes.set(key, { stamp, hash });
  return hash;
};

/**
 * The worktree reader for these options — the caller's, or this machine's.
 *
 * Built per call for the same reason as {@link refsFor}: the adapter is a
 * closure over two paths, and the expense was never in constructing it.
 *
 * @param opts - where to read, and optionally what to read through.
 * @returns the injected reader, or one backed by git in `opts.repoRoot`.
 */
export const treesFor = (opts: BuildBoardOptions): Trees =>
  opts.trees ?? treesGit({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });

/**
 * The config reader for these options — the caller's, or this repository's.
 *
 * An injected {@link BuildBoardOptions.planStore} keeps its OWN `config` —
 * a fixture that stubs `planStore` to control config reads must still be
 * heard, so only the real `planStoreShell` has its `config` replaced by the
 * shared cached reader.
 *
 * @param opts - where to read, and optionally what to read through.
 * @returns the injected store, or one backed by `plot-config.sh`.
 */
export const planStoreFor = (opts: BuildBoardOptions): PlanStore => {
  if (opts.planStore) return opts.planStore;
  const store = planStoreShell({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });
  return {
    ...store,
    config: (key, fallback) => configFor(opts).config(key, fallback),
  };
};

/**
 * Where this board reads per-slice spend records from.
 *
 * Built per call for the same reason as {@link refsFor}: the adapter is a
 * value, not a singleton, and a board handed a fixture takes no filesystem.
 */
export const spendRecordFor = (opts: BuildBoardOptions): SliceSpendRecord =>
  opts.spendRecord ?? sliceSpendFile({ cwd: opts.repoRoot });

/**
 * Where this board reads the default branch's CI reading from.
 *
 * Built per call for the same reason as {@link refsFor}: the adapter is a
 * value, not a singleton, and a board handed a fixture store takes no
 * filesystem.
 */
export const defaultBranchStoreFor = (opts: BuildBoardOptions): DefaultBranchStore =>
  opts.defaultBranchStore ?? defaultBranchIn(stateHomeFor(opts));

/** Where this board reads the runs the default branch's head waits behind, as {@link defaultBranchStoreFor} does. */
export const mainRunBlockingStoreFor = (opts: BuildBoardOptions): MainRunBlockingStore =>
  opts.mainRunBlockingStore ?? mainRunBlockingIn(stateHomeFor(opts));

/**
 * Where this board reads the gate's own `--spawn-contract` answer from.
 *
 * Built per call for the same reason as {@link refsFor}: the adapter closes
 * over the plugin registry's path and the expense is in the spawn it makes,
 * which it caches by the gate file's own size and mtime.
 */
export const gateContractFor = (opts: BuildBoardOptions): GateContractReader =>
  opts.gateContract ?? (processGateContract ??= gateContractFile());

/** The process's one gate reader, so its stat-keyed `spawnContract` answer outlives a board build. */
let processGateContract: GateContractReader | undefined;

/**
 * This board's own spawn contract against the gate's — {@link SPAWN_CONTRACT}
 * compiled in, and a fresh hash of the bundle {@link BuildBoardOptions.startBundle} names, the same
 * cost class as `checkoutClean`'s `isClean` call: one local git operation, read
 * once per board build rather than cached across builds, because a rebuilt
 * bundle on disk is exactly what the bundle-drift evidence line exists to
 * show.
 *
 * REPORT ONLY: this reads the gate's number and this bundle's hash, and
 * decides nothing — `spawnerStatus` and `bundleDriftDetected` in
 * `@plot-pm/domain` do that, from the raw fields this returns.
 *
 * @param opts - where to read the gate's answer and this bundle's hash from.
 * @returns the raw wire shape {@link BoardSchema.spawnContract} carries.
 */
export const spawnContractReadingFor = async (
  opts: BuildBoardOptions,
): Promise<Board['spawnContract']> => {
  const bundlePath = opts.startBundle?.path ?? BOARD_BUNDLE_RELATIVE_PATH;
  const bundleHash = opts.startBundle?.hash ?? null;
  // Read fresh on every call, unlike `bundleHash` above — the "now" value
  // `bundleDriftDetected` compares the process-start value against.
  const runningBundleHash = bundleHashOf(opts, bundlePath);
  // `resolve` always answers at least the repo-script fallback tier — it has
  // no `unaskable` path — so `gatePath` is always populated here.
  const resolved = await gateContractFor(opts).resolve(opts.repoRoot);
  const gatePath = resolved.ok ? resolved.value.path : BOARD_BUNDLE_RELATIVE_PATH;
  const answer = resolved.ok ? await gateContractFor(opts).spawnContract(resolved.value.path) : null;
  return {
    spawnContract: SPAWN_CONTRACT,
    bundlePath,
    bundleHash,
    runningBundleHash,
    gateNumber: answer?.ok ? answer.value : null,
    gatePath,
  };
};

/**
 * The PR reader election lock for these options — the caller's, or this
 * repository's `.plot/state/index/` directory.
 *
 * Built per call for the same reason as {@link refsFor}: the adapter is a
 * value, not a singleton, and a board handed a fixture lock elects nothing
 * real. A fresh `readerLockFile` reads the common git dir from the process's
 * held answers, so a call after the first starts no `git rev-parse`.
 */
export const readerLockFor = (opts: BuildBoardOptions): ReaderLock => opts.readerLock ?? readerLockFile({ cwd: opts.repoRoot });

/**
 * What starts the machine's PR reader for these options — the caller's, or a
 * real detached `node` process.
 *
 * Built per call for the same reason as {@link refsFor}. The same seam
 * `handleNeedsDesign` already uses for its own bundle, repointed here so a
 * board test never starts a real reader process.
 */
export const detachedFor = (opts: BuildBoardOptions): Detached => opts.detached ?? detachedNode();

/**
 * The process table for these options — the caller's probe, or the real one.
 *
 * Built per call for the same reason as {@link refsFor}.
 */
export const processProbeFor = (opts: BuildBoardOptions): ProcessProbe => opts.processProbe ?? processProbeSystem();

/**
 * The bridge the fleet writes, as the board reads it.
 *
 * @param opts - where the repository is.
 * @returns a {@link FleetState} over `opts.repoRoot`.
 */
export const fleetStateFor = (opts: BuildBoardOptions): FleetState =>
  fleetStateVouched(opts.repoRoot);

/**
 * One cached `Scripts` per `(repoRoot, scriptsDir)`, built the first time a
 * request asks and reused by every request after — so a board with no
 * injected {@link BuildBoardOptions.config} still shares one held-answers
 * cache across `scriptsFor`, `planStoreFor`'s `config`, and the
 * `readConfig`/`readConfigAsync` helpers below, rather than each reconstructing
 * a cache of its own per call.
 */
const configByRoot = new Map<string, Scripts>();

/**
 * The cached config reader for these options — the caller's, or one held per
 * `(repoRoot, scriptsDir)` over `plot-config.sh`.
 *
 * @param opts - where to read, and optionally what to read through.
 * @returns the injected `Scripts`, or a cached one over `opts.scriptsDir`.
 */
export const configFor = (opts: BuildBoardOptions): Scripts => {
  if (opts.config) return opts.config;
  const mapKey = `${opts.repoRoot} ${opts.scriptsDir}`;
  const existing = configByRoot.get(mapKey);
  if (existing) return existing;
  const built = scriptsConfigCached(
    scriptsShell({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
    opts.repoRoot,
  );
  configByRoot.set(mapKey, built);
  return built;
};

/**
 * The script runner for these options — the ONE way this package invokes a
 * `plot-*.sh`.
 *
 * Same instance as {@link configFor}, so a route calling `scriptsFor(opts).config(...)`
 * shares its held answers with `planStoreFor(opts).config` and the
 * `readConfig`/`readConfigAsync` helpers below.
 *
 * @param opts - where the repository and the scripts are.
 * @returns a runner over `opts.scriptsDir`.
 */
export const scriptsFor = (opts: BuildBoardOptions): Scripts => configFor(opts);

/**
 * Resolves the settings file every agent this process starts will receive, and
 * assigns it to the environment those agents inherit.
 *
 * Every agent-runner command is a `claude -p` session and inherits every
 * `SessionStart` hook the operator's plugins declare. Measured 2026-09-30, one
 * plugin's lockless sync ran three times at once at ~300% CPU each, the
 * 1-minute load reached 195, and the supervisor did not tick for 12 minutes. The
 * `Agent settings` key is how a project names what its agents start without.
 *
 * **NO SPAWN SITE IS EDITED.** This sets `PLOT_AGENT_SETTINGS` once and the ten
 * agent-runner spawns inherit it: eight spread `process.env` into their `env`,
 * and two pass no `env` at all. Teaching each site to append `--settings` would
 * need a rule recognising `claude` inside `PLOT_UNATTENDED=1 claude -p …`,
 * `env …`, an absolute path, a wrapper and `npx`. A variable needs no
 * recognition, and each configured command interpolates
 * `${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"}` itself.
 *
 * **ONE FUNCTION, TWO PROCESSES.** The board assigns it at startup and
 * `entry/main.ts` assigns it again, because `plot-ask.mjs fleet` runs
 * `maybeAutoDispatch` in its OWN node process which the board's `process.env`
 * never reaches. A second copy of this reading is what would drift.
 *
 * **It never throws.** A failed resolve is not fatal: the agents start without
 * the flag, exactly as they did before this existed.
 *
 * @param scripts - the Scripts port; its `agentSettings` operation names the resolver.
 * @param env - the environment to assign into; defaults to this process's.
 * @param log - where a resolved path is announced.
 * @param warn - where a refusal or a failure is named.
 * @returns the resolved absolute path, or undefined when none travels.
 */
export async function primeAgentSettings(
  scripts: Scripts,
  env: Record<string, string | undefined> = process.env,
  log: (s: string) => void = (s) => console.log(s),
  warn: (s: string) => void = (s) => console.warn(s),
): Promise<string | undefined> {
  try {
    const { stdout, stderr, code } = await scripts.agentSettings();
    const resolved = stdout.trim();
    // EXIT 3 IS A REFUSAL; EXIT 0 WITH NO PATH IS AN ABSENT KEY. Reading stdout's
    // emptiness alone cannot tell them apart, and only the first belongs in a log.
    if (code === 0 && resolved !== '') {
      env.PLOT_AGENT_SETTINGS = resolved;
      log(`[board] agents start with settings: ${resolved}`);
      return resolved;
    }
    if (code !== 0) {
      warn(`[board] agents start without a settings file: ${stderr.trim()}`);
    }
    return undefined;
  } catch (err: unknown) {
    warn(`[board] could not resolve the agent settings file: ${String(err)}`);
    return undefined;
  }
}

/**
 * The host reader for these options — the caller's, or this repository's.
 *
 * Built per call for the same reason as {@link refsFor}: the adapter is a
 * closure over two paths and a session's worth of corrections, and the expense
 * was never in constructing it.
 *
 * ONE CAVEAT THIS SHARES WITH NOTHING ELSE HERE. `hostShell` holds session
 * state — the limit corrections `observe` records, and the refusal
 * `lastRefusal` reports — so a caller that must read a refusal reads it from
 * the SAME instance that made the call. `refreshPrs` builds one and uses it
 * throughout, which is what makes that safe.
 *
 * @param opts - where to read, and optionally what to read through.
 * @returns the injected host, or one backed by `plot-host.sh`.
 */
export const hostFor = (opts: BuildBoardOptions): Host =>
  opts.hostAdapter ?? hostShell({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });

/**
 * The CI reader for these options — the caller's, or this repository's.
 *
 * A SECOND CONNECTOR, resolved from the `CI` config key rather than from the
 * git host. A team's builds and its pull requests are two remote services, and
 * this repository's being GitHub for both is an accident of this repository.
 *
 * ASYNC WHERE {@link hostFor} IS NOT, because the connector cannot be chosen
 * without reading which system the repository declared — and reading that is a
 * `plot-config.sh` call. A repository that declared none gets `buildNone`,
 * which answers `unaskable` rather than an empty list.
 *
 * @param opts - where to read, and optionally what to read through.
 * @returns the injected CI reader, or the connector the config names.
 */
export const buildPortFor = async (opts: BuildBoardOptions): Promise<BuildPort> =>
  opts.buildAdapter ?? buildShell({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });

export {
  agentRunFor,
  useSdkConnector,
  type AgentRunChoice,
  type SdkConnector,
} from '@plot-pm/fleet/shared/agent-run-for';

/**
 * Resolve `repoRoot` through symlinks. Plan files are reported as real paths, so
 * the root must be resolved the same way for `path.relative` to come out
 * repo-relative (and for the /plan allowlist basenames to match card.path).
 */
/**
 * Narrows the PR cache's `checks` string to one of the five states.
 *
 * THE UNRECOGNISED VALUE BECOMES `unknown`, NEVER AN ANSWER. `PrRecord.checks`
 * is typed `string` because it comes off `plot-host.sh`'s wire, and a word this
 * board does not recognise is a word it could not interpret — which is what
 * `unknown` means. Reading it as `none` would claim the host reported an empty
 * rollup, and reading it as `green` would claim a build passed.
 *
 * `undefined` lands here the same way and for the same reason: no PR map yet,
 * a number the host does not know, or a record predating the field.
 */
const asChecks = (value: string | undefined): Checks => {
  const parsed = ChecksSchema.safeParse(value);
  return parsed.success ? parsed.data : 'unknown';
};

/**
 * Narrows the PR cache's `mergeable` string the same way, for the same reason.
 *
 * The reading DISAMBIGUATES `checks` — an empty rollup on a conflicting branch
 * is a symptom rather than a fact — so a wrong answer here silently mislabels
 * the other field. `unknown` is the only safe default: absent is not clean.
 */
const asMergeability = (value: string | undefined): Mergeability => {
  const parsed = MergeabilitySchema.safeParse(value);
  return parsed.success ? parsed.data : 'unknown';
};

function resolvedRepoRoot(opts: BuildBoardOptions): string {
  try {
    return fs.realpathSync(opts.repoRoot);
  } catch {
    return opts.repoRoot;
  }
}

/**
 * Count a release checklist: `- [x]` over `- [ ]`.
 *
 * This is a SECOND contract surface — a markdown shape no other script reads,
 * the class of dependency that let a broken board call sit unnoticed for five
 * months. It earns its place only because the Testing column asks *what is left
 * before signoff*, which "Delivered" does not answer, and because the parse is
 * small enough to pin completely with tests.
 *
 * Deliberately strict: only list items at the start of a line, only `x` (any
 * case) as done. Anything else is not counted rather than guessed at — a wrong
 * `15/27` looks exactly as authoritative as a right one.
 */
export function countChecklist(text: string): { done: number; total: number } | null {
  let done = 0;
  let total = 0;
  for (const line of text.split('\n')) {
    const m = /^\s*[-*]\s+\[([ xX])\]\s/.exec(line);
    if (!m) continue;
    total += 1;
    if (m[1] !== ' ') done += 1;
  }
  return total > 0 ? { done, total } : null;
}

/**
 * The newest release checklist, or null. A missing, empty or unparseable file
 * produces no badge — never a guessed number.
 */
function readChecklist(repoRoot: string, releaseDir: string): { done: number; total: number } | null {
  try {
    const dir = path.join(repoRoot, releaseDir);
    const newest = newestChecklist(fs.readdirSync(dir));
    if (!newest) return null;
    return countChecklist(fs.readFileSync(path.join(dir, newest), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Read one `## Plot Config` key via the shared helper (with a default).
 *
 * Exported for `approve.ts`, which needs `Approve command`. Config lookup goes
 * through this one function so `plot-config.sh` stays the only thing that knows
 * where Plot configuration lives.
 *
 * ## Still synchronous, and that is a SCOPE statement rather than a defence
 *
 * Fourteen files outside this one call it — every write route, plus `fleet.ts`
 * and `agent-panel.ts`. Making it async would propagate through all of them,
 * which is the migration
 * `production-calls-the-domain-one-rule-at-a-time` owns. So the READ PATH in
 * this file uses {@link readConfigAsync} and this stays for the callers that
 * have not moved yet.
 *
 * Its mtime cache is GONE. It bought ~318 ms per `/api/board`, and the read
 * path no longer calls it — so what remains is a cache in front of a spawn
 * that only write routes make, where one operator waits for their own click.
 * A cache nothing on the hot path reads is a second thing to invalidate and
 * nothing else.
 *
 * THE ONE BLOCKING READ THIS FILE MAKES, and its presence here is the
 * measurement rather than an oversight: a synchronous spawn on a WRITE route
 * blocks the loop for the operator who clicked, while one on `/api/board`
 * blocked it for every viewer on a 5 s poll. Same defect, different blast
 * radius, and only the second one made a static file time out at 15 s.
 */
export function readConfig(opts: BuildBoardOptions, key: string, fallback: string): string {
  const answer = configFor(opts).configSync(key, fallback);
  return answer.ok ? answer.value.trim() || fallback : fallback;
}

/**
 * The same lookup, awaited — what the read path calls.
 *
 * `Scripts.config` runs off the event loop, so the loop keeps serving while
 * the script does. That is the whole difference and it is the whole point: a
 * synchronous spawn cannot yield, and a static file timed out at 15 s beside
 * one on 2026-08-31.
 *
 * An unreadable config answers the fallback, matching the script: it returns
 * the fallback for an absent key, so "absent" is an answer here rather than a
 * failure to report.
 */
export async function readConfigAsync(
  opts: BuildBoardOptions,
  key: string,
  fallback: string,
): Promise<string> {
  const answer = await configFor(opts).config(key, fallback);
  return answer.ok ? answer.value.trim() || fallback : fallback;
}

/**
 * The `State branch` key as configured, empty where absent.
 *
 * Read per request and never stored: which ref holds the records is derived
 * from the refs each time, and a cached answer would go stale when either ref moves.
 */
const stateBranchOf = (opts: BuildBoardOptions): Promise<string> => readConfigAsync(opts, 'State branch', '');

/**
 * A plan the board will parse, and WHERE ITS BYTES CAME FROM.
 *
 * `path` is the plan's IDENTITY — repo-relative, the string a card renders and
 * the one a slug is cut from. It is the same whichever source supplied the
 * plan, which is what lets the two be merged at all.
 *
 * `content` is set only for a plan read out of a git ref: those bytes exist in
 * no file, so they are staged to a scratch path for the parser and the
 * canonical `path` is restored afterwards. A working-tree plan leaves it
 * undefined and is parsed where it lies — staging a file that already is one
 * would be 151 pointless writes.
 *
 * `local` marks a plan the REF DID NOT HAVE. It rides here rather than being
 * recomputed later because this is the only layer that can still see both
 * sources; by the time cards exist, the distinction is gone.
 */
interface PlanSource {
  path: string;
  content?: string;
  local: boolean;
  /**
   * The real file, for a working-tree plan only — the path the parser is
   * pointed at.
   *
   * CARRIED rather than rebuilt from `repoRoot` + `path`. A plan reached
   * through an `active/` symlink is resolved with `realpathSync`, and that
   * answer is the one that opens; re-joining the relative form would hand the
   * parser a path that need not exist. Rebuilding a path already in hand is
   * where the mistakes live — the same rule `StoryCard.path` follows.
   */
  file?: string;
}

/**
 * Every plan blob in a tree, read in ONE `git cat-file --batch`.
 *
 * THE PROCESS COUNT IS THE DESIGN, not an optimisation of it. Each `git` spawn
 * costs ~55 ms regardless of how little work it does — the constraint
 * `collectBranchPlans` caches on tip SHAs to avoid — so the shape that reads
 * one blob per spawn costs that 151 times on a path the client polls every few
 * seconds. Measured on this repo's estate 2026-08-27: ~1.5 s for a per-file
 * loop against 0.011 s for one batch, 136× apart. A per-file implementation
 * would satisfy every other rule this file follows and leave the board slower
 * than the defect it was written to fix.
 *
 * PARSED AS BYTES, NEVER AS A STRING. `--batch` frames each entry as
 * `<sha> blob <size>\n<size bytes>\n`, and `size` counts BYTES while a JS
 * string index counts UTF-16 units. This repo's plans are full of `—` and `→`;
 * one such character makes the two disagree (measured: 67 on a single plan) and
 * every subsequent entry in the stream would be sliced at the wrong offset. So
 * the buffer is walked by the declared length and decoded per entry.
 *
 * Returns an empty map where the ref cannot be resolved — a repo with no
 * remote, a fresh clone. The caller distinguishes that from "no plans"; this
 * only reports what it found.
 */
const readPlansFromRef = async (
  refs: Refs,
  ref: string,
  planDir: string,
  source?: RecordSource,
): Promise<Map<string, string>> => (await readRefFiles(refs, ref, planDir, source)) ?? new Map<string, string>();

/**
 * The markdown files under `dir` on `ref`, by repository-relative path, or
 * `null` where the ref's listing or its blobs could not be read. A directory
 * the ref does not hold reads as an empty map.
 */
const readRefFiles = async (
  refs: Refs,
  ref: string,
  dir: string,
  source?: RecordSource,
): Promise<Map<string, string> | null> => {
  const found = new Map<string, string>();
  // One listing, mode-filtered: `planPathsInTree` already drops the 120000
  // symlink entries, so each plan is named ONCE by its real path. That is why
  // the de-duplication the filesystem walk needed is gone rather than ported —
  // it existed because a plan indexed under active/ appears twice on disk, and
  // it appears once in a tree.
  //
  // An unreadable ref answers `null`, which `readPlansFromRef` reads as an
  // EMPTY MAP, the same answer it made before the port: a repo with no remote
  // and a plan directory with nothing in it are both "no plans here". Which of
  // the two it was is `collectPlanSources`'s question, and it asks it
  // separately — see `resolved` there.
  // Where a `State branch` is declared, the listing is the union of the state
  // ref and `ref` (the default branch), the state ref's blob winning per path.
  const listing = source ? await listRecordBlobs(refs, source, ref, dir) : await refs.listBlobs(ref, dir);
  if (!listing.ok) return null;
  const files = listing.value.filter(
    (blob) =>
      (blob.mode === '100644' || blob.mode === '100755') && blob.path.endsWith('.md'),
  );
  if (files.length === 0) return found;
  // ONE batch read for every blob, which is the port's contract rather than an
  // optimisation of it — see `Refs.readBlobs`. A sha the repository does not
  // hold is simply absent from the map, so a plan whose object went missing
  // costs a card and never a blank one.
  const blobs = await refs.readBlobs(files.map((blob) => blob.sha));
  if (!blobs.ok) return null;
  for (const file of files) {
    const content = blobs.value.get(file.sha);
    if (content !== undefined) found.set(file.path, content);
  }
  return found;
};

/**
 * Plan files in the working tree, by repo-relative path.
 *
 * The walk that used to be the board's ONLY source, now its lesser one: it may
 * ADD a plan the ref does not carry, never override one it does. Symlinks are
 * still resolved here because a filesystem genuinely has them — `active/` holds
 * 129 pointing at the 151 real files — and the `seen` set is still needed for
 * exactly that reason. Its removal belongs to the tree listing, which never
 * sees a second copy in the first place.
 */
interface PlanEntry {
  /** Absolute path to the resolved file (symlinks followed). */
  absPath: string;
  /** All entry names that point to this file (symlink names + real basename). */
  entryNames: Set<string>;
}

function workingTreePlans(repoRoot: string, planDir: string): Map<string, PlanEntry> {
  const byRelPath = new Map<string, PlanEntry>();
  const seen = new Map<string, string>(); // resolved path → relPath key
  const root = path.join(repoRoot, planDir);
  const dirs = [path.join(root, 'active'), path.join(root, 'delivered'), root];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    let entries: string[];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.endsWith('.md')) continue;
      let resolved: string;
      try {
        resolved = fs.realpathSync(path.join(dir, entry));
        // A directory named "foo.md" passes the extension check; skip it so
        // plot-plan-meta.sh is never handed a directory (awk: "Is a directory").
        if (!fs.statSync(resolved).isFile()) continue;
      } catch {
        continue; // broken symlink or unreadable
      }
      const existingKey = seen.get(resolved);
      if (existingKey) {
        // Same file seen via different name (symlink); add the entry name
        byRelPath.get(existingKey)!.entryNames.add(entry);
      } else {
        const relPath = path.relative(repoRoot, resolved);
        seen.set(resolved, relPath);
        byRelPath.set(relPath, {
          absPath: resolved,
          entryNames: new Set([entry, path.basename(resolved)]),
        });
      }
    }
  }
  return byRelPath;
}

/**
 * What the board reports about WHERE THE PLAN ESTATE CAME FROM.
 *
 * `ref` is the ref that was read (`origin/main`), `resolved` whether it could
 * be. The pair is not collapsible to one nullable field: a reader meeting an
 * unresolved estate needs to know WHICH ref failed, and that is the sentence
 * the board is expected to say rather than silently rendering a checkout.
 */
interface PlanSourceReport {
  ref: string;
  resolved: boolean;
  /** Plans the ref did not carry — the ones a card marks `not pushed`. */
  localOnly: number;
  /** Commits the checkout is behind `ref`, or null where nothing can be said. */
  behind: number | null;
}

/**
 * HOW FAR THE CHECKOUT SITS BEHIND THE REF, or null where that is unanswerable.
 *
 * A diagnostic. Since the estate is read from `ref`, a stale checkout no longer
 * makes the board WRONG — it makes it unexplainable, which is what cost an hour
 * on 2026-08-27 when the worktree drifted 16 commits and nothing said so.
 *
 * THE ORDER OF THE TWO QUESTIONS IS THE WHOLE CORRECTNESS ARGUMENT, because the
 * count alone cannot tell a measurement from its absence:
 *
 * ```
 * $ git checkout --detach origin/main   # no upstream; nothing to be behind
 * $ git rev-list --count HEAD..origin/main
 * 0                                     # ← reads as "up to date"
 * ```
 *
 * Measured, not reasoned: a detached HEAD parked at the ref's tip returns 0,
 * indistinguishable from a genuinely current branch. So this asks FIRST whether
 * HEAD is a branch at all — `symbolic-full-name` fails when detached — and only
 * measures once the question is known to have an answer. Establish that the
 * question is answerable, then answer it.
 *
 * NO NETWORK. `rev-list` reads the local mirror the fleet scan already fetched
 * on its own timer, so this is a local walk on the request path, not a host
 * round trip. The number is therefore a LOWER BOUND on the true drift, which is
 * the right trade: a lower bound above zero is the entire signal, and the cost
 * of the exact answer would be host latency on a 5 s cadence.
 */
const measureBehind = async (
  refs: Refs,
  ref: string,
  resolved: boolean,
): Promise<number | null> => {
  // Nothing to be behind. An unresolved ref is already reported by `resolved`,
  // and inventing a distance from it would be the substitution this file's
  // every other branch refuses.
  if (!resolved) return null;
  // BOTH NON-ANSWERS COLLAPSE TO NULL, and here that loses nothing: the field
  // this feeds is already `number | null` and its null means *nothing can be
  // said about the drift*. A detached HEAD (an ANSWERED null) and a git that
  // could not be run are different facts, and neither is a distance — the one
  // reading this must never be told apart from them is a confident 0, which
  // `countBehind` is what keeps from happening.
  const behind = await refs.countBehind(ref);
  return behind.ok ? behind.value : null;
};

/**
 * THE MERGE, and it runs in ONE DIRECTION.
 *
 * | the ref says | the working tree says | the answer |
 * |---|---|---|
 * | a plan | anything | the REF's, unmarked |
 * | nothing | a plan | the tree's, marked `local` |
 * | unreadable | anything | nothing, and `resolved: false` |
 *
 * Row 1 is the safety property and the whole reason this function exists: the
 * defect being fixed is a board reporting a checkout as if it were shared
 * truth, and letting the tree win here would reintroduce it with extra steps —
 * an uncommitted edit would silently become what the board tells everyone.
 *
 * Row 2 is why local plans are SHOWN rather than hidden. A plan is invisible
 * for the minutes between writing and pushing (five were, in one session on
 * 2026-08-27), and an EDITED-but-unpushed plan would otherwise render its older
 * ref content with nothing to say the tree disagreed. A card that says `not
 * pushed` claims nothing about what everyone can see; it states exactly what it
 * is.
 *
 * Row 3 refuses to substitute. `plot-dispatch.sh`'s phase gate states the rule
 * this file is the third instance of: there is deliberately no fallback to the
 * working tree, because that "would reintroduce the bug exactly where nothing
 * can catch it". A repo with no remote gets a stated answer, not a promoted one.
 */
const collectPlanSources = async (
  refs: Refs,
  repoRoot: string,
  planDir: string,
  ref: string,
  source?: RecordSource,
): Promise<{ sources: PlanSource[]; report: PlanSourceReport; tip: string | null }> => {
  const fromRef = await readPlansFromRef(refs, ref, planDir, source);
  // An empty listing is ambiguous on its own — an unreadable ref and a repo
  // with no plans yet look identical — so the ref is resolved SEPARATELY. Only
  // `rev-parse` can tell "there is no such ref" from "there is, and it is
  // empty", and the two owe the reader different sentences.
  //
  // `^{commit}` is carried into the ref rather than being a separate flag: it
  // is what makes an existing-but-not-a-commit ref answer no, and the port
  // takes any revision git accepts.
  const read = await refs.resolve(`${ref}^{commit}`);
  const resolved = read.ok;
  const tip = read.ok && read.value.trim() !== '' ? read.value.trim() : null;
  const sources: PlanSource[] = [];
  for (const [relPath, content] of fromRef) {
    sources.push({ path: relPath, content, local: false });
  }
  let localOnly = 0;
  for (const [relPath, entry] of workingTreePlans(repoRoot, planDir)) {
    // The ref wins. Row 1: present in both means the ref's bytes, unmarked.
    if (fromRef.has(relPath)) continue;
    localOnly++;
    // No `content`: the file is already on disk, so the parser is pointed at it
    // where it lies, by the path `realpathSync` actually resolved.
    sources.push({ path: relPath, local: true, file: entry.absPath });
  }
  return {
    sources,
    report: { ref, resolved, localOnly, behind: await measureBehind(refs, ref, resolved) },
    tip,
  };
};

/**
 * A plan file that lives on a branch rather than in the working tree.
 *
 * `path` is the plan's IDENTITY — its repo-relative path, the same string a
 * working-tree plan carries, and the one a card must show. `content` is the
 * blob as git holds it; it is written to a scratch file only for as long as the
 * parser needs one, because `plot-plan-meta.sh` takes paths rather than stdin.
 */
interface BranchPlan {
  path: string;
  content: string;
  /**
   * The git author of the commit on the branch that added the plan; `''` where
   * the read answered and no commit added it, `undefined` where the read failed.
   */
  author: string | undefined;
  /**
   * The files directly in the plan's panel directory at the branch tip the plan
   * was read from; `null` where the listing or a file could not be read.
   */
  panel: readonly PanelFile[] | null;
}

/**
 * The files directly in a plan's panel directory, `.plot/panels/<plan basename>/`,
 * at one revision.
 *
 * @param refs - the refs port.
 * @param ref - the revision the plan was read from.
 * @param planPath - the plan's path relative to the repository root.
 * @returns each regular file's name and text; `[]` for a missing or empty
 *   directory; `null` where the listing or a file could not be read.
 */
export const panelFilesAt = async (refs: Refs, ref: string, planPath: string): Promise<PanelFile[] | null> => {
  const dir = panelDir(path.posix.basename(planPath, '.md'));
  const listed = await refs.listBlobs(ref, dir);
  if (!listed.ok) return null;
  const files: PanelFile[] = [];
  for (const blob of listed.value) {
    if (blob.mode === '120000' || path.posix.dirname(blob.path) !== dir) continue;
    const shown = await refs.showFile(ref, blob.path);
    if (!shown.ok) return null;
    files.push({ name: path.posix.basename(blob.path), text: shown.value });
  }
  return files;
};

/**
 * The files directly in a plan's panel directory in the working tree.
 *
 * @param repoRoot - the checkout's root.
 * @param planPath - the plan's path relative to the repository root.
 * @returns each regular file's name and text; `[]` for a missing directory;
 *   `null` where the directory or a file could not be read.
 */
const panelFilesOnDisk = (repoRoot: string, planPath: string): PanelFile[] | null => {
  try {
    const dir = path.join(repoRoot, panelDir(path.basename(planPath, '.md')));
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => ({ name: entry.name, text: fs.readFileSync(path.join(dir, entry.name), 'utf8') }));
  } catch {
    return null;
  }
};

/**
 * The shape reading a plan card takes for one Draft or Design plan.
 *
 * @param gates - the `Shape gates` level.
 * @param planText - the plan's text.
 * @param panel - the plan's panel files from the same tree; `null` for a failed read.
 * @returns `unrecognised` with the word; `off` under `off`; the level and the
 *   reading from `shapeReadingAt` under `on`, `disagree` and `all`; `undefined`
 *   for a failed read, so the card shows no shape reason and the approval
 *   refuses for its own reason.
 */
export const cardShapeOf = (
  gates: ShapeGates, planText: string, panel: readonly PanelFile[] | null,
): ApproveShape | undefined => {
  if (gates.gates === 'unrecognised') return { gates: 'unrecognised', word: gates.word };
  if (gates.gates === 'off') return { gates: 'off' };
  if (panel === null) return undefined;
  return { gates: gates.gates, reading: shapeReadingAt(planText, panel) };
};

/**
 * Remote-tracking refs under the configured branch prefixes, minus the default
 * branch. Prefixes come from `## Plot Config` (`idea/, feature/, bug/, …`), so
 * nothing here hardcodes `idea/` — an adopting project renames its prefixes and
 * the board follows.
 *
 * `feature/` and `bug/` are searched as well as `idea/`, deliberately: an
 * `Impl: same branch` plan rides its work branch, so its Draft phase would be
 * invisible for exactly the same reason if the net were narrowed to idea
 * branches.
 */
const prefixedBranches = async (
  refs: Refs,
  repoRoot: string,
  prefixes: string[],
  defaultBranch: string,
): Promise<{ branch: string; sha: string }[]> => {
  if (prefixes.length === 0) return [];
  // `repoRoot` must BE the repository, not merely sit inside one. git resolves
  // upwards from the cwd, so a plans directory nested in an unrelated checkout
  // would otherwise inherit that checkout's branches and stage plan files from
  // them — cards for work belonging to a different project entirely. Cheap to
  // check (~2 ms) and it fails the safe way: no branches, behaving exactly as
  // a repo with none.
  //
  // A ref reader that could not answer WHERE it is reading fails the same way,
  // and deliberately: the check exists to refuse a repository that is not this
  // one, so a reader that cannot name its repository has not passed it.
  const top = await refs.repoRoot();
  if (!top.ok || !top.value) return [];
  try {
    if (fs.realpathSync(top.value) !== fs.realpathSync(repoRoot)) return [];
  } catch {
    return [];
  }
  // The tip SHA comes back in the SAME call as the name — free there, and what
  // lets the cache below skip everything when no branch has moved.
  const tips = await refs.branchTips(prefixes.map((p) => `refs/remotes/origin/${p}*`));
  // An unreadable listing is no branches, matching a repo that genuinely has
  // none: this feeds the Draft plans, which are ADDITIVE to the estate the
  // default branch already supplied. Failing loudly here would take an
  // otherwise complete board down over the plans it could not add to it.
  if (!tips.ok) return [];
  return tips.value.filter(
    (tip) => tip.branch !== '' && tip.branch !== defaultBranch,
  ).map((tip) => ({ branch: tip.branch, sha: tip.sha }));
};

/**
 * The default branch, resolved WITHOUT the network — same order as
 * `plot-fleet-scan.sh`, which is the script this file's git reading has to
 * agree with: the `Main branch` config key, then the local `origin/HEAD`
 * symbolic ref, then `main`.
 *
 * Deliberately not `plot-host.sh default-branch`: on GitHub that shells out to
 * `gh repo view`, and the board's plan walk runs on every /api/board request.
 * The one place a host CLI belongs is the PR fetch, which has its own slow
 * timer for exactly this reason.
 *
 * ONE BEHAVIOUR CHANGED with the port, and it is an improvement rather than a
 * drift: where `origin/HEAD` is unset, `Refs.defaultBranch` falls back to the
 * checkout's own current branch before this falls back to `main`. A fresh
 * clone with no `origin/HEAD` and a default branch called `trunk` used to read
 * `main` here and find no plans; it now reads what is checked out. The
 * configured key still outranks both, so an adopting project that says so is
 * unaffected either way.
 */
export const defaultBranchOf = async (opts: BuildBoardOptions, refs: Refs): Promise<string> => {
  const configured = await readConfigAsync(opts, 'Main branch', '');
  if (configured) return configured;
  // `main` where the port cannot answer, which is the same fallback the script
  // this agrees with applies: an unresolvable `origin/HEAD` is a repo that has
  // never been told, and every branch name below is built from this string, so
  // an empty one would ask git for `origin/:docs/plans/`.
  const symbolic = await refs.defaultBranch();
  return (symbolic.ok ? symbolic.value : '') || 'main';
};

/** Plan-file paths in a tree — regular blobs only, never the active/ symlinks. */
const planPathsInTree = async (
  refs: Refs,
  ref: string,
  planDir: string,
  source?: RecordSource,
): Promise<Set<string>> => {
  // The MODE is what separates a plan file from the symlink pointing at it,
  // and the port carries it for exactly this reason. A 120000 entry holds its
  // target's path as content, so parsing one would hand plot-plan-meta.sh a
  // line of text where a plan should be — and would also double-count every
  // plan that is indexed under active/.
  //
  // An unreadable ref is an empty set: this is asked once per branch, and a
  // branch whose tree cannot be read contributes no Draft plans, exactly as a
  // branch that carries none.
  const listing = source ? await listRecordBlobs(refs, source, ref, planDir) : await refs.listBlobs(ref, planDir);
  if (!listing.ok) return new Set<string>();
  return new Set(
    listing.value
      .filter(
        (blob) =>
          (blob.mode === '100644' || blob.mode === '100755') && blob.path.endsWith('.md'),
      )
      .map((blob) => blob.path),
  );
};

/**
 * Plan files that exist on a prefixed branch and NOT on the default branch.
 *
 * That set is the Draft plans, and it needs no new convention to be true: a
 * plan under review lives on its own branch until the plan PR merges, and
 * everything else on that branch matches the default branch because the branch
 * was cut from it. Nothing is inferred from the branch NAME beyond where to
 * look — the phase is still read out of the file by `plot-plan-meta.sh`,
 * exactly as for a working-tree plan.
 *
 * Returns the plan CONTENT rather than a file: staging is the caller's problem,
 * and keeping it out of here is what lets the result be cached across requests.
 */
export const readBranchPlans = async (
  refs: Refs,
  planDir: string,
  branches: { branch: string; sha: string }[],
  defaultBranch: string,
  stateBranch = '',
): Promise<BranchPlan[]> => {
  // A plan the state ref holds is not a Draft even where the default branch lacks it.
  const onDefault = await planPathsInTree(
    refs,
    `origin/${defaultBranch}`,
    planDir,
    stateBranch === '' ? undefined : { stateBranch, defaultBranch },
  );
  // THE SET IS THE DOMAIN'S `branchPlanSet`, the rule fleetd's `branchPlans`
  // reading calls too: merged branches skipped, default-branch paths skipped,
  // de-duplicated by path with the first branch winning.
  const trees: BranchPlanTree[] = [];
  for (const { branch } of branches) {
    // plot-ancestry: prefilter — a wrong "no" or "unknown" only costs reading a
    // tree this branch did not need read; `onDefault` below still drops any path
    // the default branch already carries. A wrong "yes" would skip a branch
    // whose tip is genuinely still ahead, which `contains` does not produce: it
    // answers from real ancestry, never from a squash-merge's rewritten history.
    const merged = await refs.contains(`origin/${branch}`, `origin/${defaultBranch}`);
    const containment = merged.ok ? merged.value : 'unknown';
    if (containment === 'yes') {
      trees.push({ branch, merged: containment, blobs: null });
      continue;
    }
    // An unreadable tree contributes no Draft plans, exactly as a branch that carries none.
    const listing = await refs.listBlobs(`origin/${branch}`, planDir);
    trees.push({ branch, merged: containment, blobs: listing.ok ? listing.value : [] });
  }
  const plans: BranchPlan[] = [];
  const authorsOf = new Map<string, ReadonlyMap<string, string> | null>();
  const tipOf = new Map(branches.map(({ branch, sha }) => [branch, sha]));
  for (const { branch, path: relPath } of branchPlanSet(trees, onDefault)) {
    const blob = await refs.showFile(`origin/${branch}`, relPath);
    // An unreadable or empty blob is skipped rather than parsed, so a branch
    // the board cannot read costs a card and never produces a blank one. The
    // emptiness test is kept alongside the failure test rather than replaced
    // by it: a plan file with no bytes parses to no phase, and a card with no
    // phase belongs in no column.
    if (!blob.ok || !blob.value) continue;
    // One author read per branch that contributes a plan: the commits on the
    // branch that `origin/<default>` lacks. A failed read leaves the author undefined.
    if (!authorsOf.has(branch)) {
      const read = await refs.branchPlanAuthors(`origin/${defaultBranch}`, `origin/${branch}`, planDir);
      authorsOf.set(branch, read.ok ? read.value : null);
    }
    // The panel directory at the branch tip the listing named, so the juror
    // letter comes from the branch the plan was read from.
    const panel = await panelFilesAt(refs, tipOf.get(branch) || `origin/${branch}`, relPath);
    plans.push({ path: relPath, content: blob.value, author: authorsOf.get(branch)?.get(relPath) ?? (authorsOf.get(branch) === null ? undefined : ''), panel });
  }
  return plans;
};

/**
 * Branch plans, re-read only when a branch tip has actually moved.
 *
 * Each `git` invocation costs ~55 ms of process spawn regardless of how little
 * work it does, so reading eight branches' trees is ~0.5 s — on a path the
 * client polls every few seconds. The refs, though, barely move: a plan branch
 * changes when someone pushes to it, which is minutes apart at best.
 *
 * So the tip SHAs (which `for-each-ref` already returned, in the one call that
 * has to happen anyway) are the cache key. An unchanged fleet of branches costs
 * exactly that one call; a moved one re-reads everything. The key covers branch
 * names as well as SHAs, so a branch appearing or disappearing invalidates too.
 *
 * THE KEY ALSO COVERS THE DEFAULT BRANCH'S TIP, and that is not free the way
 * the prefixed branches' tips are: `prefixedBranches` gets those from the one
 * `for-each-ref` call it already makes, but the default branch is excluded from
 * that listing (`prefixedBranches` filters it out) and `readBranchPlans` reads
 * it separately, inside the cached call. Without the default branch's tip in
 * the key, a merge that adds a plan file to the default branch — leaving the
 * idea branch's own tip untouched — does not change the key, so the cache keeps
 * serving the list computed while that file was still absent from the default
 * branch, and the default-branch reader supplies the same path a second time.
 * That is the defect this cache existed to avoid re-introducing (#2410).
 *
 * Keyed by repo, because the module is shared and the board takes its root as a
 * parameter — the same reason `fleet.ts` keys its cache that way.
 */
const branchPlanCache = new Map<string, { key: string; plans: BranchPlan[] }>();

const collectBranchPlans = async (
  refs: Refs,
  repoRoot: string,
  planDir: string,
  prefixes: string[],
  defaultBranch: string,
  stateBranch = '',
): Promise<BranchPlan[]> => {
  const branches = await prefixedBranches(refs, repoRoot, prefixes, defaultBranch);
  // A THIRD `branches.length === 0`, AND IT ASKS A DIFFERENT QUESTION. The
  // other two are about ONE SLICE — `rules/eligible.ts` calls a branchless
  // slice `empty` and `rules/deliverable.ts` refuses to deliver over one. This
  // one is about the WHOLE ESTATE: the repository has no plan branch at all, so
  // there is nothing to read and nothing to cache. Named here because a reader
  // searching for *what does empty mean* finds three sites and only two of them
  // are the same fact.
  if (branches.length === 0) {
    branchPlanCache.delete(repoRoot);
    return [];
  }
  const defaultTip = await refs.resolve(`origin/${defaultBranch}`);
  const stateTip = stateBranch === '' ? null : await resolveRecordRef(refs, { stateBranch, defaultBranch });
  const stateSha = stateTip?.kind === 'state' ? await refs.resolve(stateTip.ref) : null;
  const key = `${branches.map((b) => `${b.branch}@${b.sha}`).join(' ')} default@${defaultTip.ok ? defaultTip.value : ''}${stateSha?.ok ? ` state@${stateSha.value}` : ''}`;
  // An unresolved default branch means the key cannot name what the read
  // depended on, so the answer must not be stored: a later successful read
  // would otherwise find a cache entry it can never match (the key is always
  // the same unresolved placeholder) and read fresh forever, which is safe but
  // pointless — or worse, a second unresolved read WOULD match it and serve an
  // answer from whatever the default branch was when it failed to resolve.
  if (!defaultTip.ok) return readBranchPlans(refs, planDir, branches, defaultBranch, stateBranch);
  const cached = branchPlanCache.get(repoRoot);
  if (cached && cached.key === key) return cached.plans;
  const plans = await readBranchPlans(refs, planDir, branches, defaultBranch, stateBranch);
  branchPlanCache.set(repoRoot, { key, plans });
  return plans;
};

/**
 * Condense a plan's slice state for its card, reading each source where that
 * source is authoritative.
 *
 * Shape comes from the plan (`waves`, `branches`, `deferred`): the plan file is
 * what says how the work is divided, and it says so whether or not git can be
 * read. Occupancy comes from the PULSE (`claimed`, `eligible`): a claim is an
 * empty `plot: claim <branch>` commit pushed as a ref, so the plan's `claimed`
 * annotation is a note *about* a claim that nobody writes — which is why the
 * card's count was not merely stale but permanently 0.
 *
 * A missing pulse omits both counts rather than reporting zeros. `claimed: 0`
 * must not be the same rendering as "git has not been read yet"; that
 * indistinguishability IS the bug.
 *
 * `eligible` counts branches that could be started right now: still `open` (not
 * claimed, not merged), in a slice the scan judged `eligible`. A blocked slice's
 * open branches are outstanding work but not startable work, and conflating
 * them would answer a different question than the one a tile is asked.
 */
export function summariseFromPulse(meta: PlanMeta, pulse: FleetReading | null): SliceSummary {
  let branches = 0, deferred = 0;
  for (const w of meta.slices) {
    for (const b of w.branches) {
      if (b.deferred) deferred += 1;
      else branches += 1;
    }
  }
  const summary: SliceSummary = { slices: meta.slices.length, branches, deferred };

  // The pulse names plans by basename (symlink-resolved), while meta.file is an
  // absolute real path — so the basename is the join key both sides agree on.
  const plan = pulse?.plans.find((p) => p.file === path.basename(meta.file));
  if (!plan) return summary;

  let claimed = 0, eligible = 0;
  for (const wave of plan.slices) {
    for (const b of wave.branches) {
      if (b.state === 'claimed') claimed += 1;
      else if (b.state === 'open' && wave.verdict === 'eligible') eligible += 1;
    }
  }
  summary.claimed = claimed;
  summary.eligible = eligible;
  return summary;
}

/**
 * The deliverable rule, re-exported from `@plot-pm/domain`.
 *
 * Re-exported rather than imported directly by each caller so this module stays
 * the one place the board names the rule — the same shape `deriveSlices` and
 * `planStatus` beside it already have.
 */
export { allSlicesConfirmed, allSlicesMerged, deliveryPulse, type Landed } from '@plot-pm/domain';

/**
 * Whether the pulse shows a claim ref on any of this plan's branches — the
 * fleet's half of the *someone picked this up* fact that `Started:` records are
 * the plan file's half of.
 *
 * A claim is a pushed ref, the atomic act of taking a branch; the `claimed`
 * annotation in the file is only its reflection. So `in-progress` splits from
 * `approved` on EITHER signal — a `Started:` record OR a claim the scan saw —
 * because both mean the same thing and either can arrive first.
 *
 * Joined on basename, the same key `allSlicesMerged` uses. Absent plan, cold
 * cache, or an unmatched name all read as *no claim*, which is the honest
 * answer: the scan has said nothing to the contrary.
 */
function anyBranchClaimed(meta: PlanMeta, pulse: FleetReading | null): boolean {
  const plan = pulse?.plans.find((p) => p.file === path.basename(meta.file));
  if (!plan) return false;
  return plan.slices.some((w) => w.branches.some((b) => b.state === 'claimed'));
}

/**
 * Whether the pulse shows the plan's spike branch merged.
 *
 * Display only: the card words its control from this, and `approve` re-reads the
 * host's `mergedAt` before it writes anything. Absent plan, cold cache, an
 * unmatched name and a plan with no single spike all read as not merged.
 */
export const spikeBranchMerged = (meta: Pick<PlanMeta, 'file' | 'slices'>, pulse: FleetReading | null): boolean => {
  const branch = spikeOf(meta.slices)?.branch;
  if (branch === undefined) return false;
  const plan = pulse?.plans.find((p) => p.file === path.basename(meta.file));
  if (!plan) return false;
  return plan.slices.some((w) => w.branches.some((b) => b.branch === branch && b.state === 'merged'));
};

/**
 * The key `approvedSpikes` holds a branch under: the plan file's basename, as
 * the pulse names a plan, and the branch.
 */
export const approvedSpikeKey = (planFile: string, branch: string): string =>
  `${path.basename(planFile)}\u0000${branch}`;

/**
 * A plan's MEASURED status — one of seven, derived every scan and stored
 * nowhere. See {@link PlanStatus} for the contract and the measurement-vs-
 * decision distinction this field exists to hold.
 *
 * Composed from the plan file (`meta`: phase, review channel, `Started:` count)
 * and the pulse (merge state, claim refs). It returns a string and touches
 * nothing — no phase is flipped, no record written — exactly as `allSlicesMerged`
 * returns a boolean and `deriveSlices` returns slices.
 *
 * The phase is read FIRST, and three of the seven are read straight off it:
 * `released`, `delivered`, and the two draft-side values. Those three can never
 * disagree with `phase` because they ARE the phase — a test that constructs a
 * disagreement (a delivered plan with an open branch) must still read
 * `delivered`, and this ordering is why.
 *
 * Only within `approved` does the measurement matter, and it splits three ways
 * in a fixed order:
 *   - `deliverable` first — every non-deferred branch merged (`allSlicesMerged`),
 *     the decision outstanding. It is the value that earns the field, so it is
 *     tested before the two that would otherwise also hold.
 *   - `in-progress` — a `Started:` record OR a claim ref: someone picked it up.
 *   - `approved` — none of the above: the queue the Start button serves.
 *
 * `open` vs `draft` is the draft-side split, and it is about the PLAN's own PR,
 * not availability. `Review: pr` is the channel that leaves a PR to observe; a
 * draft plan on it is out for approval (`open`). A `Review: in-session` plan has
 * no plan PR and moves draft → approved WITHOUT passing through `open` — a legal
 * path, not an error, and the reason this reads the channel rather than probing
 * for a PR that a whole class of plans never has.
 */
/**
 * A plan's status, gathered from the estate and decided in the domain.
 *
 * THE READINGS ARE TAKEN HERE, THE DECISION IS NOT. `planStatus` in
 * `packages/domain/src/rules/phase.ts` takes values and returns a status; this
 * runs the two pulse queries it needs and hands them over. That split is why
 * the rule is testable without a `FleetReading` and why this function has nothing
 * left to get wrong except which pulse it read.
 *
 * `anyBranchClaimed` stays here rather than moving with the rule: it is a
 * lookup into a payload, not a judgement about a Plan.
 */
export function planStatus(
  meta: PlanMeta,
  pulse: FleetReading | null,
  complete: boolean,
  hostLanded?: Landed,
): PlanStatus {
  return decidePlanStatus({
    phase: meta.phase,
    review: meta.review,
    started: meta.started_raw.length > 0,
    landed: hostLanded ?? allSlicesMerged(meta, pulse, complete),
    anyClaimed: anyBranchClaimed(meta, pulse),
    tracer: meta.tracer,
  });
}


/**
 * Where this plan's branches are checked out on THIS machine, from the pulse.
 *
 * Presence, not dirtiness — the inverse of what lifts a row's group, and
 * deliberately so: dirtiness is evidence of *work*, presence is evidence of
 * *location*, and the modal this feeds asks about location. A clean checkout
 * answers "where did I put this" exactly as well as a dirty one.
 *
 * Empty where this machine has no worktree for any of the plan's branches,
 * which is the common case and the one that keeps the field honest: a path is
 * true here and meaningless anywhere else, so a reader elsewhere gets nothing
 * rather than a directory that does not exist for them.
 */
export function worktreesFromPulse(
  meta: PlanMeta,
  pulse: FleetReading | null,
): { branch: string; path: string }[] {
  // Same join key as `summariseFromPulse`: the pulse names plans by basename
  // (symlink-resolved), while meta.file is an absolute real path.
  const plan = pulse?.plans.find((p) => p.file === path.basename(meta.file));
  if (!plan) return [];
  const found: { branch: string; path: string }[] = [];
  for (const wave of plan.slices) {
    for (const b of wave.branches) {
      if (b.local_worktree) found.push({ branch: b.branch, path: b.local_worktree });
    }
  }
  return found;
}

/**
 * The `YYYY-MM-DD` at the head of a transition record, or "".
 *
 * The records are written by hand and carry a tail — `2026-08-16, v2.3.0`,
 * `2026-08-16, jwloka, plan-PR #146 merged` — so only the leading date is read.
 * A record that does not begin with one yields "" rather than being coerced:
 * this is the same rule `approvalDates` in `fleet.ts` states, and for the same
 * reason. `Date.parse` is lenient enough to turn a typo into a confident wrong
 * answer, and a wrong date here reorders a column silently.
 */
export function leadingDate(record: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})(?![\d-])/.exec(record.trim());
  return m ? m[1] : '';
}

/**
 * The date belonging to a card's OWN plan state — the whole reason the card
 * carries one field rather than four.
 *
 * Each column measures recency on its own clock, and a column that holds several
 * states reads the state the card is in: `released` by when the work shipped,
 * `delivered` by when it was delivered, `approved` by when the plan was approved,
 * `design` by when it entered Design. A `draft` has recorded no transition yet,
 * so there is no date to be recent by and such cards keep the order they arrived
 * in. The key is the state rather than the column name because the declared map
 * names the columns.
 *
 * Exported for test — this mapping is the load-bearing half of the truncation,
 * and getting it wrong produces a column that looks sorted and is not.
 */
export function phaseDateOf(state: string, meta: PlanMeta): string {
  switch (state) {
    case 'released':
      return leadingDate(meta.released_raw);
    case 'delivered':
      return leadingDate(meta.delivered_raw);
    case 'design':
      return leadingDate(meta.design_raw);
    case 'approved':
      return leadingDate(meta.approved_raw);
    default:
      return '';
  }
}

/**
 * The declared phase map, or the default with the reason the declaration was refused.
 *
 * @param value - the `Workflow phases` config value; empty when the key is absent.
 * @returns the phases to draw and the refusal text, `null` when nothing was refused.
 */
export const declaredPhaseMap = (value: string): { map: PhaseMap; refusal: string | null } => {
  if (value.trim() === '') return { map: DEFAULT_PHASE_MAP, refusal: null };
  const parsed = parsePhaseMap(value);
  if (parsed.ok) return { map: parsed.map, refusal: null };
  const { entry, reason } = parsed.refusal;
  return { map: DEFAULT_PHASE_MAP, refusal: entry ? `Workflow phases: "${entry}" — ${reason}` : `Workflow phases: ${reason}` };
};

/** slug from a date-prefixed plan filename (YYYY-MM-DD-<slug>.md). */
export function planSlug(file: string): string {
  const base = path.basename(file, '.md');
  const m = base.match(/^\d{4}-\d{2}-\d{2}-(.+)$/);
  return m ? m[1] : base;
}

/**
 * Run the plan-format helper once over all plan files → validated records.
 *
 * ONE SPAWN over the whole list, and that is the design rather than an
 * optimisation of it: a ~55 ms spawn per plan is ~8 s on this estate, on a path
 * the client polls every few seconds.
 *
 * `maxBuffer` is 64 MB because the whole estate arrives in one response
 * (2.1 MB measured), and the failure mode of guessing low is a truncated final
 * record that would fail `PlanMetaSchema` rather than parse wrongly.
 *
 * A FAILED PARSER IS NO PLANS, where it used to be a thrown exception the
 * route turned into a 500. That is the one behaviour this changes, and the
 * board is better for it: the parser is Plot's own script, so its absence
 * means the artifact is being run outside a Plot checkout, and an empty board
 * that still serves is a more useful answer than a 500 that says the same
 * thing less clearly. A record that is present but MALFORMED still throws, via
 * the schema — a plan the parser mis-describes must not be shown at all.
 *
 * @param opts - where the repository and the scripts are.
 * @param files - every plan file to parse, as real paths.
 * @returns one validated record per plan, or none where the parser failed.
 */
const readPlanMeta = async (opts: BuildBoardOptions, files: string[]): Promise<PlanMeta[]> =>
  (await parsePlanMetas(opts, files)) ?? [];

/**
 * The git blob id of some bytes: SHA-1 over `blob <length>\0<bytes>`, computed
 * in-process. It keys a held parse by content, so it need only be stable; a
 * SHA-256 repository gets the same key it would get here.
 */
export const blobIdOfBytes = (bytes: Buffer): string =>
  createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

/**
 * Parses plan files through `plot-plan-meta.sh`, starting it only for files
 * whose content the process has not parsed.
 *
 * The key is the file's content (its blob id, computed from its bytes whether
 * it was read from a ref or from the working tree, never from its mtime), its
 * base name, the parser script's hash and the `Tracker` value, which changes
 * the parser's `issues` output. A held record is returned with `file` set to
 * the path it is asked for now. A file that cannot be read is parsed without
 * the cache.
 *
 * @param opts - where the repository and the scripts are.
 * @param files - every plan file to parse, as real paths.
 * @returns the records in the order of `files`, or `null` where the parser failed.
 * @throws where a record fails `PlanMetaSchema`.
 */
export const parsePlanMetas = async (opts: BuildBoardOptions, files: string[]): Promise<PlanMeta[] | null> => {
  if (files.length === 0) return [];
  let held: PlanMetaFile[];
  try {
    held = files.map((file) => ({ path: file, name: path.basename(file), blobId: blobIdOfBytes(fs.readFileSync(file)) }));
  } catch {
    return parsePlanMetaFiles(opts, files.map((file) => ({ path: file, name: path.basename(file), blobId: null })));
  }
  return parsePlanMetaFiles(opts, held);
};

const thisRepos = new Map<string, string | null>();

/**
 * This repository as `owner/repo` from its `origin` URL, read once per repository root and process; `null` where the
 * repository has no readable `origin` URL. The URL is local config, so an unread answer is kept as well.
 */
const thisRepoOf = async (refs: Refs, repoRoot: string): Promise<string | null> => {
  if (thisRepos.has(repoRoot)) return thisRepos.get(repoRoot)!;
  const url = await refs.remoteUrl('origin');
  const repo = url.ok ? repoOfRemote(url.value) : null;
  thisRepos.set(repoRoot, repo);
  return repo;
};

/** A parsed plan with each branch's claim line read from its file; the record unchanged where the file cannot be read. */
const withPlanText = (meta: PlanMeta): PlanMeta => {
  try {
    return withClaimLines(meta, fs.readFileSync(meta.file, 'utf8'));
  } catch {
    return meta;
  }
};

/**
 * {@link parsePlanMetas} over files whose blob ids the caller already holds.
 *
 * A file with a `null` blob id is parsed and not held. `prepare` runs on the
 * paths about to be parsed, so a caller that stages content can write only the
 * files the parser will read.
 *
 * @param opts - where the repository and the scripts are.
 * @param files - the plan files, in the order the result follows.
 * @param prepare - called with the paths of the files not yet held, before the parser starts.
 * @returns the records in the order of `files`, or `null` where the parser failed.
 * @throws where a record fails `PlanMetaSchema`.
 */
export const parsePlanMetaFiles = async (
  opts: BuildBoardOptions,
  files: ReadonlyArray<{ path: string; name: string; blobId: string | null }>,
  prepare?: (paths: string[]) => void,
): Promise<PlanMeta[] | null> => {
  const parse = async (paths: string[]): Promise<PlanMeta[] | null> => {
    prepare?.(paths);
    const answer = await scriptsFor(opts).planMeta(paths, { maxBuffer: 64 * 1024 * 1024 });
    if (!answer.ok) return null;
    // Each branch keeps its claim line, which the parser does not emit: a
    // slice's recorded `→ #N` is read from it (`sliceRecordedPrs`).
    return answer.value
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => withPlanText(PlanMetaSchema.parse(JSON.parse(l))));
  };
  if (files.length === 0) return [];
  const unheld = files.filter((f) => f.blobId === null);
  if (unheld.length > 0) {
    // Order matters to callers, so an unkeyable file parses the whole list.
    return parse(files.map((f) => f.path));
  }
  const parser = bundleHashOf(opts, planParserPath({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir })) ?? '';
  const tracker = await readConfigAsync(opts, 'Tracker', '');
  return cachedPlanMetas(
    walkCacheFor(opts),
    files.map((f) => ({ path: f.path, name: f.name, blobId: f.blobId! })),
    `${parser}\0${tracker.trim()}`,
    parse,
  );
};

/**
 * What the parsers report for a state their schema does not admit.
 *
 * A READING, NOT AN ERROR — `plot-plan-meta.sh:338` is the contract: the plan
 * parser matches an explicit list, maps two legacy spellings, and falls through
 * to `UNKNOWN`. Nothing downstream is refused; the consumer decides what an
 * unparseable state means for it, the same direction `unaskable` takes for a
 * host.
 *
 * A file claiming a state nobody admits is what this makes visible. Measured
 * 2026-09-06: three stories wrote `status: archived` — a value `#707` made
 * unrepresentable in TypeScript — and one sprint wrote `Phase: Planned`, and a
 * person reading files found all four because nothing else asked.
 */
export const UNADMITTED_STATE = DOMAIN_UNADMITTED_STATE;

/**
 * Sprint files are not plan files, so they are read here rather than via
 * plot-plan-meta.sh (which owns the plan format only). Minimal, faithful port
 * of the previous walker's parseSprint, plus the member list.
 */
export function parseSprintFile(absPath: string): SprintCard | null {
  let content: string;
  try {
    content = fs.readFileSync(absPath, 'utf8');
  } catch {
    return null;
  }
  return parseSprintContent(content, path.basename(absPath));
}

/**
 * The same parse, over bytes that need not be a file.
 *
 * Split out so a sprint read from a git ref goes through ONE parser with the
 * working-tree one rather than a copy that drifts. `name` is the BASENAME the
 * slug and the fallback title are cut from — the identity a ref blob has as
 * surely as a file does, and the only thing the parse needed a path for.
 */
export function parseSprintContent(content: string, name: string): SprintCard | null {
  // THE DOMAIN'S PARSE, `sprintRecordOf`, which fleetd's `sprints` reading
  // calls too. The timebox is NOT decided here: this parse has no clock.
  // `collectSprints` stamps it against one day for every sprint it returns.
  const sprint = sprintRecordOf(content, name);
  if (!sprint) return null;
  return {
    ...sprint,
    timebox: 'none', timeboxLabel: '',
    members: sprint.members.map((member) => ({ ...member, known: true })),
  };
}

/**
 * Discover the sprints under `<sprintDir>/active/`.
 *
 * `knownSlugs`, when supplied, is the set of plan slugs the board actually
 * found; a member whose slug is not in it is flagged `known: false` and kept —
 * a sprint listing a renamed or deleted plan must still report it, or its own
 * scope becomes unknowable. Omitting the set leaves every member `known: true`
 * (the file's own answer), which is what a caller with no plan estate wants.
 */
export async function collectSprints(
  repoRoot: string,
  sprintDir: string,
  knownSlugs?: ReadonlySet<string>,
  ref?: string,
  refs?: Refs,
  today: string = new Date().toISOString().slice(0, 10),
): Promise<SprintCard[]> {
  // SPRINTS COME FROM THE REF TOO, by the same rule and for a sharper reason
  // than the plans: a sprint feeds the release gate and the tally, so reading a
  // stale one is a WRONG RELEASE DECISION rather than a cosmetic lag. Same
  // one-directional merge — the ref's sprints win, the working tree may only
  // add one the ref lacks.
  //
  // `ref` and `refs` are BOTH optional and both must be present for the ref to
  // be read: `ref` says WHICH revision, `refs` says what to read it through. A
  // caller supplying neither reads the working tree alone, which is what
  // {@link workingTreeSprints} does directly and synchronously — this function
  // is the ref half plus that walk, and the split is what keeps a caller with
  // no ref off the await.
  const fromRef = ref && refs ? await refSprintCards(refs, ref, sprintDir) : [];
  return mergeSprints(fromRef, repoRoot, sprintDir, knownSlugs, today);
}

/**
 * The active sprints at `ref`, parsed by {@link parseSprintContent}.
 *
 * `activeSprintFiles` resolves each `active/` symlink at the ref, so a sprint
 * indexed by link is read as surely as one written as a regular file. Each
 * sprint is parsed under the basename of the file that holds its text, the
 * name {@link workingTreeSprints} parses after `realpathSync`.
 *
 * @param refs - the ref reader.
 * @param ref - the revision to read, such as `origin/main`.
 * @param sprintDir - the configured sprint directory.
 * @returns the sprints that parse, in listing order; none where the ref's
 *   listing or blobs cannot be read.
 */
export const refSprintCards = async (refs: Refs, ref: string, sprintDir: string): Promise<SprintCard[]> => {
  const read = await activeSprintFiles(refs, ref, sprintDir);
  if (!read.ok) return [];
  return read.value.flatMap(({ path: file, text }) => {
    const sprint = parseSprintContent(text, path.basename(file));
    return sprint === null ? [] : [sprint];
  });
};

/**
 * The sprints the ref carries, plus the working-tree sprints it lacks, with
 * each timebox stamped against `today`.
 *
 * @param fromRef - the sprints read from the ref, in listing order; null where a file did not parse.
 * @param repoRoot - the repository holding the working-tree sprints.
 * @param sprintDir - the configured sprint directory.
 * @param knownSlugs - the plan slugs the board found; a member outside it is marked `known: false`.
 * @param today - the day the timebox is measured against, `YYYY-MM-DD`.
 * @returns the sprints, the ref's first, first-wins by slug.
 */
const mergeSprints = (
  fromRef: readonly (SprintCard | null)[],
  repoRoot: string,
  sprintDir: string,
  knownSlugs?: ReadonlySet<string>,
  today: string = new Date().toISOString().slice(0, 10),
): SprintCard[] => {
  const sprints: SprintCard[] = [];
  const takenSlugs = new Set<string>();
  for (const sprint of fromRef) {
    addSprint(sprints, takenSlugs, sprint === null ? null : { ...sprint, members: [...sprint.members] }, knownSlugs);
  }
  // The ref wins where both carry the sprint — `addSprint` drops a slug already
  // taken, so a working-tree sprint can only ADD.
  for (const sprint of workingTreeSprints(repoRoot, sprintDir)) {
    addSprint(sprints, takenSlugs, sprint, knownSlugs);
  }
  // The timebox is stamped HERE, once, against one day. Deciding it per card in
  // the browser would compare each sprint against whenever that card rendered,
  // so a board left open overnight would show sprints crossing their end at
  // different moments. `today` is a parameter for the reason every rule in the
  // domain takes its readings as values: a clock read inside the answer cannot
  // be tested against a date that matters.
  return sprints.map((sprint) => {
    const readings = { start: sprint.start, end: sprint.end, today };
    return {
      ...sprint,
      timebox: timeboxStanding(readings),
      timeboxLabel: timeboxLabel(readings),
    };
  });
};

/**
 * Takes one sprint into the collection, first-wins by slug.
 *
 * The one-directional merge in one place, so the ref arm and the working-tree
 * arm cannot drift on what "already taken" means.
 *
 * @param into - the collection being built.
 * @param taken - the slugs already accepted.
 * @param sprint - the candidate, or null where the file did not parse.
 * @param knownSlugs - the plan slugs the board found; a member outside it is
 *   marked `known: false` rather than dropped. Omitted leaves every member the
 *   file's own answer.
 */
const addSprint = (
  into: SprintCard[],
  taken: Set<string>,
  sprint: SprintCard | null,
  knownSlugs?: ReadonlySet<string>,
): void => {
  if (!sprint || taken.has(sprint.slug)) return;
  taken.add(sprint.slug);
  if (knownSlugs) {
    // A MEMBER NAMING NO PLAN IS NOT AN UNKNOWN PLAN. `known: false` means *the
    // sprint lists a plan the board cannot find*, which is worth a badge; a bare
    // item never claimed one, so flagging it would report a missing plan that
    // was never named — the separation `scoreItem` draws with `no-plan-named`.
    sprint.members = sprint.members.map((m) =>
      m.slug === '' || knownSlugs.has(m.slug) ? m : { ...m, known: false },
    );
  }
  into.push(sprint);
};

/**
 * The sprint files in `<sprintDir>/active/`, from the working tree alone.
 *
 * Synchronous: a `readdirSync` and a `realpathSync` per entry, no spawn.
 *
 * It reads the checkout, so its answer can be older than the ref's.
 * {@link collectSprints} and {@link readOwnEstate} read the ref through
 * {@link refSprintCards} and take from this walk only a sprint the ref lacks.
 * `fleet.ts`'s `sprintMembership` and `activeSprints` read the ref the same
 * way and call this walk only where the ref does not resolve.
 *
 * @param repoRoot - the repository holding the sprints.
 * @param sprintDir - the configured sprint directory.
 * @returns each parsed sprint, in directory order; an unreadable directory
 *   yields none.
 */
export const workingTreeSprints = (repoRoot: string, sprintDir: string): SprintCard[] => {
  const dir = path.join(repoRoot, sprintDir, 'active');
  if (!fs.existsSync(dir)) return [];
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const sprints: SprintCard[] = [];
  for (const entry of entries) {
    if (!entry.endsWith('.md')) continue;
    let resolved: string;
    try {
      resolved = fs.realpathSync(path.join(dir, entry));
    } catch {
      continue;
    }
    const sprint = parseSprintFile(resolved);
    if (sprint) sprints.push(sprint);
  }
  return sprints;
};

/**
 * List DESIGN-*.md files in a story directory.
 */
function listDesignDocs(storyDir: string): string[] {
  try {
    return fs.readdirSync(storyDir)
      .filter((f) => /^DESIGN-.*\.md$/.test(f))
      .sort();
  } catch {
    return [];
  }
}

/**
 * Parse a story file to extract all metadata and content sections.
 * Story files use story-tracking's YAML front matter.
 */
function parseStoryFile(absPath: string, slug: string, relPath: string, storyDir: string): StoryInput | null {
  let content: string;
  try {
    content = fs.readFileSync(absPath, 'utf8');
  } catch {
    return null;
  }
  return parseStoryContent(content, slug, relPath, storyDir);
}

/** Strips one matching pair of surrounding quotes from a string: the domain's `unquoteScalar`. */
export const unquoteScalar = domainUnquoteScalar;

/**
 * The same parse, from content a caller already holds.
 *
 * THE SPLIT SPRINTS ALREADY HAVE, and stories needed it for the same reason: a
 * story read out of a git ref arrives as a string with no path to open. Before
 * this, `collectStories` walked the working tree and nothing else, so the
 * Stories filter — and the Topics list derived from it — was empty on any
 * checkout whose `docs/stories/` differed from the ref the plans came from,
 * while the plans themselves showed. Reported 2026-09-04 against the published
 * board.
 *
 * `storyDir` is still a PATH because design docs are listed from disk. A story
 * read from a ref passes `''` and lists none, which is the honest answer: the
 * ref carries the story file the caller asked for, not its siblings.
 *
 * @param content - the story file's text.
 * @param slug - the story's slug, from its filename.
 * @param relPath - the file's path relative to the repository root.
 * @param storyDir - the story's own directory, or `''` when it came from a ref.
 * @returns the parsed story, or null when the content is not one.
 */
export function parseStoryContent(
  content: string,
  slug: string,
  relPath: string,
  storyDir: string,
): StoryInput | null {
  // THE DOMAIN'S PARSE, `storyRecordOf`, which fleetd's `stories` reading
  // calls too. Design docs are listed from disk here.
  const story = storyRecordOf(content, slug, relPath, listDesignDocs(storyDir), STORY_LEGACY_ISSUE_KEY);
  return { ...story, designDocs: [...story.designDocs] };
}

/**
 * Derive story status from plan phases.
 *
 * **The rule is `derivedStanding`'s, and this function only feeds it.** The
 * three phase counts were computed here inline against a `string` return type
 * until 2026-09-05, which is how the board came to return `'archived'` — a
 * seventh status neither the domain's six nor this package's hand-copied six
 * admitted, and nothing objected because `string` admits everything.
 *
 * The return type is now `StoryStanding`, so a status the domain cannot
 * represent does not compile.
 *
 * A story whose declared status is unreadable is read as `draft`: the domain
 * takes a `StoryStatus`, and frontmatter is a file a person edits.
 */
export function deriveStoryStatus(
  declaredStatus: string,
  plans: Array<{ phase: string }>,
): StoryStanding {
  const declared = (STORY_LIFECYCLE as readonly string[]).includes(declaredStatus)
    ? (declaredStatus as StoryStatus)
    : 'draft';
  return laneStanding(declared, derivedStanding(declared, plans));
}

/**
 * Discover live stories under `<storyDir>/<slug>/STORY-<slug>.md`, the shape
 * `isLiveStoryPath` names; a file under `<storyDir>/archived/` is never one.
 *
 * Also lists each story's plans and sprints from the provided plans, and, with
 * `context`, its card facts.
 */
export const collectStories = async (
  repoRoot: string,
  storyDir: string,
  allPlans: PlanMeta[],
  ref?: string,
  refs?: Refs,
  context?: StoryFactsContext,
): Promise<StoryCard[]> =>
  (await collectStoryCards(repoRoot, storyDir, allPlans, false, ref, refs, context)).stories;

/**
 * Discover archived stories under `<storyDir>/archived/<slug>/STORY-<slug>.md`.
 * Archived is a location, not a status: only files physically under `archived/`
 * count. Reads the ref first and the working tree second, the ref winning, as
 * `collectStories` does. Returns `[]` where no archived directory exists.
 */
export const collectArchivedStories = async (
  repoRoot: string,
  storyDir: string,
  allPlans: PlanMeta[],
  ref?: string,
  refs?: Refs,
  context?: StoryFactsContext,
): Promise<StoryCard[]> =>
  (await collectStoryCards(repoRoot, storyDir, allPlans, true, ref, refs, context)).stories;

/**
 * The stories under one root, live or archived, and whether `ref` was read.
 * With `context`, each story carries its card facts.
 */
export const collectStoryCards = async (
  repoRoot: string,
  storyDir: string,
  allPlans: PlanMeta[],
  archived: boolean,
  ref?: string,
  refs?: Refs,
  context?: StoryFactsContext,
): Promise<{ stories: StoryCard[]; refRead: boolean }> => {
  const refFiles = ref && refs ? await readRefFiles(refs, ref, storyDir) : null;
  return storyCardsOver(repoRoot, storyDir, allPlans, archived, refFiles === null ? null : refStoriesIn(refFiles, storyDir, archived), context);
};

/** A parsed story file: the card's input and the whole `## Objective` section, which the card does not carry. */
export type StoryInput = StoryCardInput & { objectiveText: string };

/** One story file a ref carries, parsed, with no design documents listed. */
export interface RefStory {
  slug: string;
  input: StoryInput;
  /** The plan slugs the story's plan table names. */
  tablePlans: readonly string[];
}

/**
 * The stories among a ref's files under the story directory, first-wins by slug.
 *
 * @param files - repository path → file text, in listing order.
 * @param storyDir - the declared story directory, relative to the repository root.
 * @param archived - whether to take the archived story files (`isArchivedStoryPath`), or the live ones (`isLiveStoryPath`).
 * @returns each `STORY-<slug>.md`, committed, with no design documents: the
 *   board renders none for a story it read from a ref.
 */
const refStoriesIn = (files: ReadonlyMap<string, string>, storyDir: string, archived: boolean): RefStory[] => {
  const found: RefStory[] = [];
  for (const [relPath, content] of files) {
    const m = path.basename(relPath).match(/^STORY-(.+)\.md$/);
    if (!m) continue;
    // An archived story is a file at `<storyDir>/archived/<slug>/STORY-*.md` and
    // a live one a file at `<storyDir>/<slug>/STORY-*.md`; every other path is
    // neither. The walk in `storyCardsOver` reads the same two shapes.
    if (!(archived ? isArchivedStoryPath : isLiveStoryPath)(relPath, storyDir)) continue;
    const slug = m[1];
    if (found.some((story) => story.slug === slug)) continue;
    // No design docs from a ref: `listDesignDocs('')` answers [].
    const input = parseStoryContent(content, slug, relPath, '');
    if (input !== null) found.push({ slug, input: { ...input, committed: true }, tablePlans: storyPlanTableSlugs(content) });
  }
  return found;
};

/**
 * The story cards under one root, live or archived: the ref's stories, then
 * the working tree's stories the ref lacks. With `context`, each story carries
 * its card facts.
 *
 * @returns the cards, and whether the ref's stories were read.
 */
const storyCardsOver = (
  repoRoot: string,
  storyDir: string,
  allPlans: PlanMeta[],
  archived: boolean,
  fromRef: readonly RefStory[] | null,
  context?: StoryFactsContext,
): { stories: StoryCard[]; refRead: boolean; topicStories: TopicStory[] } => {
  const root = archived
    ? path.join(repoRoot, storyDir, 'archived')
    : path.join(repoRoot, storyDir);
  const stories: StoryCard[] = [];
  const topicStories: TopicStory[] = [];
  const takenSlugs = new Set<string>();

  // Build a map of story slug -> plans for efficient lookup
  const plansByStory = new Map<string, PlanMeta[]>();
  for (const plan of allPlans) {
    if (plan.story) {
      const existing = plansByStory.get(plan.story) || [];
      existing.push(plan);
      plansByStory.set(plan.story, existing);
    }
  }

  // THE REF FIRST, THEN THE WORKING TREE, and the ref wins — the same
  // one-directional merge `collectSprints` makes, and for the same reason. The
  // plans come from `origin/<main>`; stories came from the checkout alone, so
  // the Stories filter and the Topics list derived from it were EMPTY on any
  // checkout whose `docs/stories/` differed from that ref, while the plans
  // beside them showed. Reported 2026-09-04 against the published board, where
  // `repoRoot` defaults to `process.cwd()`.
  //
  // `fromRef` is null where no ref was read: the working tree alone answers.
  const found: RefStory[] = [];
  for (const story of fromRef ?? []) {
    takenSlugs.add(story.slug);
    found.push({
      slug: story.slug,
      input: { ...story.input, designDocs: [...(story.input.designDocs ?? [])] },
      tablePlans: [...story.tablePlans],
    });
  }

  for (const entry of fs.existsSync(root) ? fs.readdirSync(root, { withFileTypes: true }) : []) {
    if (!entry.isDirectory() || (!archived && entry.name === 'archived')) continue;
    const dir = path.join(root, entry.name);
    let storyFile: string | undefined;
    try {
      storyFile = fs.readdirSync(dir).find((f) => /^STORY-.*\.md$/.test(f));
    } catch {
      continue;
    }
    if (!storyFile) continue;
    const m = storyFile.match(/^STORY-(.+)\.md$/);
    const slug = m ? m[1] : entry.name;
    if (takenSlugs.has(slug)) continue;
    const abs = path.join(dir, storyFile);
    // Repo-relative, computed once here rather than reassembled by whoever
    // needs it. Same rule as `planFile` on a fleet row: stripping and rebuilding
    // a path is where the mistakes live, so the consumer is handed the answer.
    const input = parseStoryFile(abs, slug, path.relative(repoRoot, abs), dir);
    if (!input) continue;
    takenSlugs.add(slug);
    let text = '';
    try {
      text = fs.readFileSync(abs, 'utf8');
    } catch {
      // parseStoryFile read it a moment ago; a vanished file reads no table.
    }
    found.push({ slug, input, tablePlans: storyPlanTableSlugs(text) });
  }

  for (const { slug, input, tablePlans } of found) {

    const storyPlans = plansByStory.get(slug) || [];

    // Build plan references for the card
    const plans = storyPlans.map((p) => ({
      slug: planSlug(p.file),
      title: p.title,
      phase: p.phase,
      sprint: p.sprint,
    }));

    // Compute sprints with plan counts
    const sprintCounts = new Map<string, number>();
    for (const p of storyPlans) {
      if (p.sprint) {
        sprintCounts.set(p.sprint, (sprintCounts.get(p.sprint) || 0) + 1);
      }
    }
    const sprints = Array.from(sprintCounts.entries()).map(([sprintSlug, count]) => ({
      slug: sprintSlug,
      planCount: count,
    }));

    // `status` carries the standing the plans prove; `declaredStatus` and the
    // facts keep what the file writes.
    const fullInput: StoryCardInput = {
      ...input,
      status: deriveStoryStatus(input.status, storyPlans),
      archived,
      plans,
      sprints,
      ...(context ? { facts: storyFactsOf(input, storyPlans, archived, context, tablePlans) } : {}),
    };

    // Parse through Zod to apply defaults and validate
    const parsed = StoryCardSchema.safeParse(fullInput);
    if (!parsed.success) continue;
    stories.push(parsed.data);
    topicStories.push(storyTopicInput({ ...parsed.data, objectiveText: input.objectiveText }));
  }
  return { stories, refRead: fromRef !== null, topicStories };
};

/** A story as the default branch holds it: its committed file and what it states. */
export interface CommittedStory {
  slug: string;
  title: string;
  /** The `status:` the file writes; `''` where absent and `UNKNOWN` where the domain does not admit it. */
  status: string;
  archived: boolean;
  /** The file's repository-relative path on the ref. */
  path: string;
  /** The file's text, verbatim. */
  content: string;
}

/**
 * The story named `slug` as `origin/<default>` holds it, under the configured
 * story directory or its `archived/` directory, never from the working tree.
 *
 * @param opts - the board's repo root and scripts directory.
 * @param slug - the story's slug.
 * @returns the story; `null` where the ref holds none by that slug; `'unread'`
 *   where the ref could not be read.
 */
export const readCommittedStory = async (
  opts: BuildBoardOptions, slug: string,
): Promise<CommittedStory | null | 'unread'> => {
  const refs = refsFor(opts);
  const [storyDir, defaultBranch] = await Promise.all([
    readConfigAsync(opts, 'Story directory', 'docs/stories/'),
    defaultBranchOf(opts, refs),
  ]);
  const dir = storyDir.replace(/\/+$/, '');
  for (const archived of [false, true]) {
    const storyHome = `${dir}/${archived ? 'archived/' : ''}${slug}`;
    // Only the story's own directory is read, never the whole story estate.
    const files = await readRefFiles(refs, `origin/${defaultBranch}`, storyHome);
    if (files === null) return 'unread';
    const relPath = `${storyHome}/STORY-${slug}.md`;
    const content = files.get(relPath);
    if (content === undefined) continue;
    const input = parseStoryContent(content, slug, relPath, '');
    if (input === null) return null;
    return { slug, title: input.title, status: input.declaredStatus ?? '', archived, path: relPath, content };
  }
  return null;
};

/**
 * Resolve a story SLUG to its absolute file, restricted to the stories the
 * board itself collects.
 *
 * The slug is a directory name AND a filename component (`<dir>/STORY-<slug>.md`),
 * so it is checked against the collected stories rather than joined into a path
 * — the same structural defence `resolvePlanFile` uses, and for the sharper
 * reason: two path positions means two places a `../` could land.
 */
const resolveStoryFile = async (
  opts: BuildBoardOptions,
  slug: string,
): Promise<string | null> => {
  if (!slug) return null;
  const repoRoot = resolvedRepoRoot(opts);
  const storyDir = await readConfigAsync(opts, 'Story directory', 'docs/stories/');
  // Pass empty plans array - resolveStoryFile only needs the path, not plan counts
  for (const story of await collectStories(repoRoot, storyDir, [])) {
    // `story.slug` came from a real STORY-*.md filename the board walked; a
    // request naming anything else — traversal, an archived story, a typo —
    // matches nothing and 404s.
    if (story.slug === slug) return path.join(repoRoot, story.path);
  }
  return null;
};

/**
 * A board build before its topic set: `topicStories` holds the live stories as
 * the topic set reads them, and `boardState` replaces it with `topics`.
 */
export type BuiltBoard = Omit<Board, 'topics'> & { topicStories: readonly TopicStory[] };

/**
 * Build the board JSON: plans (via the plan-format helper) grouped into the
 * four phase columns, plus discovered sprints and stories for the filters.
 * Plans whose phase is not a board phase (rejected / superseded / legacy) are
 * omitted, matching the previous walker.
 */
export async function buildBoard(opts: BuildBoardOptions): Promise<BuiltBoard> {
  const { refs, cache } = await heldRefsFor(opts);
  cache?.begin();
  const board = await buildBoardOver(opts, refs, undefined, await planningCloneOf(opts));
  // Swept only after a completed build: a build that threw touched part of its
  // keys, and sweeping on it would drop the rest.
  cache?.sweep();
  return board;
}

/**
 * A PR's checks page on the host, from the PR's own URL: GitHub's `<pr>/checks`.
 *
 * @param prUrl - the PR's URL as the host reported it; `''` where unknown.
 * @param branchBase - the repository's branch-page prefix; its `/tree/` shape
 *   names a GitHub host.
 * @returns the checks page, or `''` where the URL is unknown or the host has
 *   no checks page of its own.
 */
export const checksUrlOf = (prUrl: string, branchBase: string): string =>
  prUrl !== '' && branchBase.endsWith('/tree/') && /\/pull\/\d+$/.test(prUrl) ? `${prUrl}/checks` : '';

/** What the board's plan cards read from the plan estate, whichever path read it. */
interface EstateReads {
  defaultBranch: string;
  planSource: PlanSourceReport;
  /** The plans the ref did not carry, by repository-relative path. */
  localOnlyPaths: Set<string>;
  /** Every parsed plan, its `file` the repository-relative path. */
  metas: PlanMeta[];
  /** Each Delivered plan's text and delivery commit, by repository-relative path. */
  delivered: Map<string, { text: string; deliveryCommit: string | null }>;
  /** Each Draft or Design plan's open questions, by repository-relative path; `null` where the plan has neither heading. */
  openQuestions: Map<string, OpenQuestions | null>;
  /** Each Superseded plan's `Superseded:` record, verbatim, by repository-relative path. */
  superseded: Map<string, string>;
  /**
   * Each Draft or Design plan's shape reading, read from the tree the plan was
   * read from, by repository-relative path. A plan with no entry has no
   * reading: a failed read, or an estate reader that takes none.
   */
  shapes: Map<string, ApproveShape>;
  planAuthors: ReadonlyMap<string, string>;
  /**
   * The repository-relative paths of the plans whose author read failed: every
   * default-branch plan where `refs.planAuthors` failed, and every branch-only
   * plan whose branch's author read failed. A working-tree-only plan is never
   * in it.
   */
  authorsUnread: ReadonlySet<string>;
  /** The sprint files the default branch carries, before the working tree adds to them. */
  refSprints: SprintCard[];
  /** The stories the default branch carries, live and archived; null where the ref could not be read. */
  refStories: { live: RefStory[]; archived: RefStory[] } | null;
  checkoutClean: boolean | null;
  /**
   * The `Plan source` config key's repository as `owner/repo`, by the
   * repository-relative path of each plan read from that clone. Empty where no
   * key is declared. Not the board's read provenance, which `planSource` reports.
   */
  planningRepo: ReadonlyMap<string, string>;
}

/** What both estate readers read from config. */
interface EstateConfig {
  repoRoot: string;
  planDir: string;
  stateBranch: string;
}

/**
 * The plan estate as the board reads it for itself: from `origin/<default>`,
 * the working tree, the prefixed branches and one `plot-plan-meta.sh` run.
 */
/** The record-commit answers each repository's builds share, for the life of the process. */
const recordCommitMemos = new Map<string, RecordCommitMemo>();

/**
 * The record-commit memo of one repository, read at this build's `origin/<main>`.
 *
 * @param tip - the commit this build already resolved `origin/<main>` to, or
 *   `null`; read from `refs` where omitted.
 * @returns the memo, its held answers dropped where `origin/<main>` moved.
 */
const recordCommitsAt = async (refs: Refs, repoRoot: string, defaultBranch: string, tip?: string | null): Promise<RecordCommitMemo> => {
  const memo = recordCommitMemos.get(repoRoot) ?? recordCommitMemo();
  recordCommitMemos.set(repoRoot, memo);
  await memo.build(refs, defaultBranch, tip);
  return memo;
};

const readOwnEstate = async (
  opts: BuildBoardOptions,
  refs: Refs,
  { repoRoot, planDir, sprintDir, storyDir, stateBranch }: EstateConfig & { sprintDir: string; storyDir: string },
): Promise<EstateReads> => {
  const defaultBranch = await defaultBranchOf(opts, refs);
  // THE PLAN ESTATE COMES FROM THE REF, and the working tree may only add to
  // it. See `collectPlanSources` for the one-directional rule and why the
  // direction is the whole fix.
  const recordSource: RecordSource | undefined = stateBranch === '' ? undefined : { stateBranch, defaultBranch };
  const { sources: planSources, report: planSource, tip: mainTip } = await collectPlanSources(
    refs, repoRoot, planDir, `origin/${defaultBranch}`, recordSource,
  );
  // Which plans the ref did not have — carried by repo-relative path, the one
  // identity that survives staging, so the card can be marked after parsing.
  const localOnlyPaths = new Set(
    planSources.filter((src) => src.local).map((src) => src.path),
  );
  // EVERY PATH `planSources` ALREADY COVERS, ref-read or local — the final
  // de-duplication guard below needs the whole set, not just the local half.
  // `planSources` was read fresh this call, so this reflects the default
  // branch as it is NOW, unlike `branchPlanCache`'s answer, which can still be
  // serving a path the default branch had not gained when the cache was warmed.
  const planSourcePaths = new Set(planSources.map((src) => src.path));

  // Plans under review are not in the working tree at all: a plan PR keeps its
  // file on its own branch until it merges, so of every plan file on the
  // default branch, none is in phase Draft. Reading only the filesystem is
  // therefore not merely incomplete — it makes Draft unreachable, which is why
  // the Discovery column could never fill.
  //
  // The staging directory is created per build and removed in the `finally`
  // below: the parser needs real paths, and nothing outside this function may
  // ever see one.
  const prefixes = (await readConfigAsync(opts, 'Branch prefixes', ''))
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  let stageDir: string | null = null;
  // The canonical path per staged file, so the card can be given its identity
  // back after parsing. `meta.file` would otherwise be the staging path, and
  // PlanCard renders `card.path` verbatim.
  const canonicalPath = new Map<string, string>();
  // Everything the parser will be handed, as real paths. ONE list, because
  // `plot-plan-meta.sh` is spawned ONCE over all of it — a ~55 ms spawn per
  // plan would be ~8 s on this estate and would undo the batch read entirely.
  const files: string[] = [];
  // Ref-read plans have bytes but no file, so each is staged; working-tree
  // plans already are files and are parsed where they lie.
  for (const src of planSources) {
    if (src.content === undefined) {
      if (src.file) files.push(src.file);
      continue;
    }
    if (stageDir === null) {
      stageDir = makeStageDir('plot-board-plans-');
    }
    // Written under a numbered subdirectory rather than as a renamed file, so
    // the BASENAME survives intact — `planSlug` cuts the slug out of it, and a
    // mangled name would be a second thing to undo. The canonical path is
    // restored after parsing either way.
    const dir = path.join(stageDir, String(canonicalPath.size));
    const file = path.join(dir, path.basename(src.path));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, src.content, 'utf8');
    canonicalPath.set(file, src.path);
    files.push(file);
  }
  // Plans under review are not on the default branch at all: a plan PR keeps
  // its file on its own branch until it merges, so of every plan the ref above
  // carries, none is in phase Draft. Reading the default branch alone is
  // therefore not merely incomplete — it makes Draft unreachable, which is why
  // the Discovery column could never fill.
  const staged: string[] = [];
  // Each staged branch plan's author, read from the commit on its branch that
  // added it; `planAuthors` below takes it where the default branch has none.
  const branchAuthors = new Map<string, string>();
  // Each staged branch plan whose branch's author read failed.
  const branchAuthorsUnread = new Set<string>();
  // Each staged branch plan's panel files, read at its branch tip.
  const branchPanels = new Map<string, readonly PanelFile[] | null>();
  try {
    if (prefixes.length > 0) {
      const branchPlans = await collectBranchPlans(
        refs, repoRoot, planDir, prefixes, defaultBranch, stateBranch,
      );
      if (branchPlans.length > 0) {
        if (stageDir === null) {
          stageDir = makeStageDir('plot-board-plans-');
        }
        for (const plan of branchPlans) {
          // THE ONE GUARD, AND IT IS NOT A SUBSTITUTE FOR `readBranchPlans`'s
          // OWN EXCLUSION. That one runs inside the cached call and can only
          // compare the paths the cache was built from; it cannot see a path the
          // default branch gained AFTER the cache was warmed, because the cache
          // key is what decides whether `readBranchPlans` runs again at all
          // (#2410: a merge lands a plan on the default branch while the idea
          // branch's tip — and so the cache key, before this change — stays
          // put). `planSourcePaths` was read fresh this call, so it reflects the
          // default branch as it is NOW — the default-branch reading wins.
          // `planSources` includes every working-tree-only plan, so this set also
          // covers what a separate `localOnlyPaths` check once did.
          if (planSourcePaths.has(plan.path)) continue;
          // Numbered off the same counter as the ref plans above, so the two
          // staged populations cannot collide on a shared basename.
          const dir = path.join(stageDir, String(canonicalPath.size));
          const file = path.join(dir, path.basename(plan.path));
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(file, plan.content, 'utf8');
          canonicalPath.set(file, plan.path);
          staged.push(file);
          if (plan.author === undefined) branchAuthorsUnread.add(plan.path);
          else if (plan.author !== '') branchAuthors.set(plan.path, plan.author);
          branchPanels.set(plan.path, plan.panel);
        }
      }
    }
  } catch {
    // A repo with no git, no origin, or no readable refs simply contributes no
    // branch plans. Additive and silent when empty — the common case for an
    // adopting project, and it must behave exactly as before.
  }
  const deliveredReadings = new Map<string, { text: string; deliveryCommit: string | null }>();
  // A Draft or Design plan's open questions, read while the staged copies exist; keyed by the plan's canonical path.
  const openQuestionsByPlan = new Map<string, OpenQuestions | null>();
  const supersededByPlan = new Map<string, string>();
  const shapesByPlan = new Map<string, ApproveShape>();
  const shapeGates = shapeGatesOf(await readConfigAsync(opts, 'Shape gates', ''));
  // The plans read from the default branch's tree rather than the working tree.
  const refReadPaths = new Set(planSources.filter((src) => src.content !== undefined).map((src) => src.path));
  let metas: PlanMeta[];
  try {
    metas = await readPlanMeta(opts, [...files, ...staged]);
    // The staged copies are deleted below, so the text a Delivered plan's
    // verification record is read from is taken while they exist. A plan whose
    // delivery commit cannot be read gets no verification: an error is not a
    // reading that agrees with the record.
    let recordCommits: RecordCommitMemo | undefined;
    for (const meta of metas) {
      const superseded = meta.phase.toLowerCase() === 'superseded';
      if (meta.phase !== 'delivered' && meta.phase.toLowerCase() !== 'draft' && meta.phase.toLowerCase() !== 'design' && !superseded) continue;
      const text = (() => { try { return fs.readFileSync(meta.file, 'utf8'); } catch { return null; } })();
      if (text === null) continue;
      const canonical = canonicalPath.get(meta.file);
      const rel = canonical ?? path.relative(repoRoot, meta.file);
      if (superseded) {
        supersededByPlan.set(rel, statusField(text, 'Superseded'));
        continue;
      }
      if (meta.phase !== 'delivered') {
        openQuestionsByPlan.set(rel, planOpenQuestions(text));
        // The panel directory is read where the plan was read: its branch tip,
        // the default branch's tree, or the working tree.
        const panel = shapeGates.gates === 'off' || shapeGates.gates === 'unrecognised'
          ? []
          : branchPanels.has(rel)
            ? branchPanels.get(rel) ?? null
            : refReadPaths.has(rel)
              ? await panelFilesAt(refs, `origin/${defaultBranch}`, rel)
              : panelFilesOnDisk(repoRoot, rel);
        const shape = cardShapeOf(shapeGates, text, panel);
        if (shape !== undefined) shapesByPlan.set(rel, shape);
        continue;
      }
      // The Delivered record sits at the state ref where one holds the records.
      const found = await (recordCommits ??= await recordCommitsAt(refs, repoRoot, defaultBranch, mainTip))
        .recordCommit(refs, rel, 'Delivered', recordSource === undefined ? `origin/${defaultBranch}` : (await resolveRecordRef(refs, recordSource)).ref);
      if (!found.ok) continue;
      deliveredReadings.set(rel, { text, deliveryCommit: found.value });
    }
  } finally {
    // The staged copies exist only for the duration of that one parse. Removed
    // in a `finally` so a parser failure cannot leave temp directories behind
    // on a path the server walks every few seconds. A signal skips this
    // `finally`; `stage-dirs.ts` removes the directory at exit instead.
    //
    // READ 2026-09-01, by `a-teardown-does-not-fail-a-suite`, which fixed the
    // same shape of call in the test tree and deliberately left this one. It is
    // recorded rather than changed, so a later plan starts from a reading:
    //
    //   - The only writer into `stageDir` is THIS function, synchronously,
    //     before the parse. No child is given the path to write to.
    //   - `readPlanMeta` awaits `run`, which resolves in `execFile`'s exit
    //     callback. So `plot-plan-meta.sh` has EXITED before this line runs, and
    //     it only ever read these files.
    //   - That makes it unlike the test failure: there the doomed child was a
    //     `git` process still writing into the tree being removed.
    //
    // So the race the tests hit is not reachable here on the evidence above.
    // What is NOT established is behaviour under an external writer — a backup
    // agent or an editor indexing `os.tmpdir()` — and a throw here escapes into
    // a request the board serves every few seconds. If that is judged worth
    // closing, `rmTree`'s bounded retry is the shape; it lives in the test tree
    // today and would have to move to be used from `src/`.
    if (stageDir) removeStageDir(stageDir);
  }

  // Whether THIS checkout — the one every read above just walked — is itself
  // clean. A local `git status --porcelain`, no network, the same cost class
  // as `measureBehind` above it. `null` where it could not be read, never a
  // guessed clean: see `checkoutHealthStatus`, which treats null as "say
  // nothing" rather than "fine".
  // Asked on every build, and held under the checkout's stamp, so the first
  // build on `snapshot` after this one reads the same answer without asking.
  const checkoutClean = await askCheckoutClean(opts, repoRoot);

  // EACH PLAN'S AUTHOR — ONE BATCHED GIT-LOG WALK, READ ONCE ABOVE THE LOOP.
  // Same hoist as `spendLines` above: a per-plan call here would be one `git
  // log` spawn per plan per refresh, on the same ~290-plan estate.
  //
  // The author is the git author of the commit that FIRST added the plan
  // file, read off `origin/${defaultBranch}` — the same ref `collectPlanSources`
  // already walks. A plan that exists only on a prefixed branch takes the
  // author `collectBranchPlans` read from the commit on that branch that added
  // it, and only where the default branch's map has no entry for the path. A
  // plan with neither (freshly created, still local) is absent from the map,
  // and gets no `card.author` below, the same way `card.assignee` is left off
  // a field the parser could not read.
  const authorsRead = await refs.planAuthors(`origin/${defaultBranch}`, planDir);
  const planAuthors = new Map<string, string>(authorsRead.ok ? authorsRead.value : []);
  for (const [planPath, author] of branchAuthors) {
    if (!planAuthors.has(planPath)) planAuthors.set(planPath, author);
  }
  const authorsUnread = new Set([
    ...(authorsRead.ok ? [] : planSources.filter((src) => !src.local).map((src) => src.path)),
    ...branchAuthorsUnread,
  ]);
  const ref = `origin/${defaultBranch}`;
  const refSprints = await refSprintCards(refs, ref, sprintDir);
  const storyFiles = await readRefFiles(refs, ref, storyDir);
  return {
    defaultBranch,
    planSource,
    localOnlyPaths,
    // A plan's identity is its canonical path, never wherever it was staged
    // for parsing, so the slug and `card.path` are the strings a working-tree
    // plan would produce. Copied: a parse the walk cache holds stays as held.
    metas: metas.map((meta) => ({ ...meta, file: canonicalPath.get(meta.file) ?? path.relative(repoRoot, meta.file) })),
    delivered: deliveredReadings,
    openQuestions: openQuestionsByPlan,
    superseded: supersededByPlan,
    shapes: shapesByPlan,
    planAuthors,
    authorsUnread,
    refSprints,
    refStories: storyFiles === null ? null : { live: refStoriesIn(storyFiles, storyDir, false), archived: refStoriesIn(storyFiles, storyDir, true) },
    checkoutClean,
    planningRepo: new Map(),
  };
};


/**
 * One plan record as fleetd's snapshot holds it, in the parser's shape the
 * board's assembly reads.
 *
 * @param entry - the snapshot's record.
 * @param file - the plan's repository-relative path.
 * @returns the record, validated by `PlanMetaSchema`.
 */
export const planMetaOf = (entry: SnapshotPlanEntry, file: string = entry.file): PlanMeta =>
  PlanMetaSchema.parse({
    file,
    format: entry.format,
    phase: entry.phase,
    type: entry.type,
    title: entry.title,
    sprint: entry.sprint,
    story: entry.story,
    assignee: entry.assignee,
    branches: entry.branches,
    slices: entry.slices.map((slice) => ({
      name: slice.name,
      branches: slice.branches.map((b) => ({
        branch: b.branch,
        deferred: b.deferred,
        deferred_reason: b.deferredReason,
        claimed: b.claimed,
        spike: b.spike === true,
        commits: b.commits ?? [],
        ...(b.line === undefined ? {} : { line: b.line }),
      })),
    })),
    prs: entry.prs,
    issues: entry.issues,
    review: entry.review,
    design_raw: entry.designRaw,
    spike_approved_raw: entry.spikeApprovedRaw,
    tracer: entry.tracer === true,
    approved_raw: entry.approvedRaw,
    released_raw: entry.releasedRaw,
    delivered_raw: entry.deliveredRaw,
    verified_raw: entry.verifiedRaw,
    started_raw: entry.startedRaw,
    ...(entry.rounds === undefined ? {} : { rounds: entry.rounds }),
    unread_branch_items: entry.unreadBranchItems,
  });

/**
 * A ref reader whose `resolve` answers every `refs/…` and `origin/…` name from
 * the refs fleetd listed, a trailing `^{commit}` included, and starts nothing
 * for them. A name the listing lacks fails, as git fails for a ref it lacks.
 * A name with any other `^{…}` suffix, such as `^{tree}`, names an object the
 * listing does not hold and goes to `refs`.
 *
 * @param refs - the reader every other read goes through.
 * @param entries - the refs fleetd's snapshot listed.
 * @returns the reader.
 */
export const servedRefs = (refs: Refs, entries: readonly RefState[]): Refs => {
  const listed = snapshotOf(entries);
  return {
    ...refs,
    resolve: async (name) => {
      const peel = /\^\{[^}]*\}$/.exec(name)?.[0];
      if (peel !== undefined && peel !== '^{commit}') return refs.resolve(name);
      const bare = name.replace(/\^\{commit\}$/, '');
      if (!bare.startsWith('refs/') && !bare.startsWith('origin/')) return refs.resolve(name);
      const oid = listed.oidOf(bare);
      return oid === undefined ? { ok: false, why: 'failed' } : answered(oid);
    },
  };
};

/** The checkout's last cleanliness reading per repository, with the stamp it was read at. */
const cleanReadings = new Map<string, { stamp: string; clean: boolean | null }>();

/**
 * The stamp a checkout's cleanliness reading is held under: the size and
 * mtime of its index file and the text of its `HEAD`. `git checkout`, `git
 * add`, `git commit`, `git stash` and `git reset` each rewrite one of them.
 *
 * @returns the stamp, or null where neither file can be read.
 */
const checkoutStamp = (repoRoot: string): string | null => {
  const gitDir = (() => {
    const dotGit = path.join(repoRoot, '.git');
    try {
      if (fs.statSync(dotGit).isDirectory()) return dotGit;
      const pointer = /^gitdir: (.+)$/m.exec(fs.readFileSync(dotGit, 'utf8'))?.[1]?.trim();
      return pointer === undefined ? null : path.resolve(repoRoot, pointer);
    } catch {
      return null;
    }
  })();
  if (gitDir === null) return null;
  const part = (file: string, read: (f: string) => string): string => {
    try {
      return read(path.join(gitDir, file));
    } catch {
      return '-';
    }
  };
  const index = part('index', (f) => {
    const stat = fs.statSync(f);
    return `${stat.size}:${stat.mtimeMs}`;
  });
  const head = part('HEAD', (f) => fs.readFileSync(f, 'utf8').trim());
  return index === '-' && head === '-' ? null : `${index}\0${head}`;
};

/**
 * Whether the checkout is clean, asked again only when its index or `HEAD`
 * changed. An edit to a tracked file that no git command recorded leaves the
 * stamp as it was, so the reading lags it until the next one that does.
 *
 * @returns the reading, or null where it could not be read.
 */
const heldCheckoutClean = async (opts: BuildBoardOptions, repoRoot: string): Promise<boolean | null> => {
  const stamp = checkoutStamp(repoRoot);
  const held = cleanReadings.get(repoRoot);
  if (stamp !== null && held !== undefined && held.stamp === stamp) return held.clean;
  return askCheckoutClean(opts, repoRoot, stamp);
};

/**
 * Asks whether the checkout is clean and holds the answer under the stamp read
 * before the question, so a change during the question makes the next stamp differ.
 *
 * @returns the reading, or null where it could not be read.
 */
const askCheckoutClean = async (
  opts: BuildBoardOptions,
  repoRoot: string,
  stamp: string | null = checkoutStamp(repoRoot),
): Promise<boolean | null> => {
  const status = await treesFor(opts).isClean(repoRoot);
  const clean = status.ok ? status.value : null;
  if (stamp !== null && clean !== null) cleanReadings.set(repoRoot, { stamp, clean });
  return clean;
};

/**
 * The plan estate from fleetd's snapshot, with the checkout's own files the
 * board reads beside it: the working-tree plans the ref lacks, how far the
 * checkout is behind, and whether it is clean.
 *
 * Reads no ref listing, no plan blob and runs no `plot-plan-meta.sh` for a plan
 * the snapshot holds. A working-tree-only plan is parsed through the
 * blob-keyed cache, so an unchanged one starts no process.
 */
const readServedEstate = async (
  opts: BuildBoardOptions,
  refs: Refs,
  served: BoardInputs,
  { repoRoot, planDir, stateBranch }: EstateConfig,
): Promise<EstateReads> => {
  const { defaultBranch, planRef } = served;
  const recordSource: RecordSource | undefined = stateBranch === '' ? undefined : { stateBranch, defaultBranch };
  const refPaths = new Set(served.plans.map((plan) => plan.file));
  const local = [...workingTreePlans(repoRoot, planDir)].filter(([relPath]) => !refPaths.has(relPath));
  const localMetas = (await readPlanMeta(opts, local.map(([, entry]) => entry.absPath)))
    .map((meta) => ({ ...meta, file: path.relative(repoRoot, meta.file) }));
  const planSourcePaths = new Set([...refPaths, ...local.map(([relPath]) => relPath)]);
  const branchOnly = served.branchPlans.filter(({ path: planPath }) => !planSourcePaths.has(planPath));
  const branchMetas = branchOnly.map(({ path: planPath, record }) => planMetaOf(record, planPath));
  // A branch-only plan takes the author of the commit on its branch that
  // added it, where the default branch's authors have no entry for the path.
  // An absent `author` is a failed read of its branch's authors.
  const planAuthors = new Map(Object.entries(served.authors));
  const authorsUnread = new Set<string>();
  for (const { path: planPath, author } of branchOnly) {
    if (planAuthors.has(planPath)) continue;
    if (author === undefined) authorsUnread.add(planPath);
    else if (author !== '') planAuthors.set(planPath, author);
  }
  const metas = [...served.plans.map((plan) => planMetaOf(plan)), ...localMetas, ...branchMetas];
  const delivered = new Map<string, { text: string; deliveryCommit: string | null }>();
  const openQuestions = new Map<string, OpenQuestions | null>();
  const superseded = new Map<string, string>();
  let recordCommits: RecordCommitMemo | undefined;
  for (const meta of metas) {
    if (meta.phase.toLowerCase() === 'superseded') {
      const planText = (() => { try { return fs.readFileSync(path.join(repoRoot, meta.file), 'utf8'); } catch { return null; } })();
      if (planText !== null) superseded.set(meta.file, statusField(planText, 'Superseded'));
      continue;
    }
    if (meta.phase.toLowerCase() === 'draft' || meta.phase.toLowerCase() === 'design') {
      const planText = (() => { try { return fs.readFileSync(path.join(repoRoot, meta.file), 'utf8'); } catch { return null; } })();
      if (planText !== null) openQuestions.set(meta.file, planOpenQuestions(planText));
      continue;
    }
    if (meta.phase !== 'delivered') continue;
    const input = served.delivered[meta.file];
    if (input !== undefined) {
      delivered.set(meta.file, { text: verificationText(input.claimLines), deliveryCommit: input.deliveryCommit });
      continue;
    }
    if (refPaths.has(meta.file)) continue;
    // A Delivered plan only the working tree holds: its text and record, read as the board's own path reads them.
    const text = (() => { try { return fs.readFileSync(path.join(repoRoot, meta.file), 'utf8'); } catch { return null; } })();
    if (text === null) continue;
    const found = await (recordCommits ??= await recordCommitsAt(refs, repoRoot, defaultBranch))
      .recordCommit(refs, meta.file, 'Delivered', recordSource === undefined ? planRef : (await resolveRecordRef(refs, recordSource)).ref);
    if (found.ok) delivered.set(meta.file, { text, deliveryCommit: found.value });
  }
  const storyOf = (record: StoryRecord): RefStory => ({
    slug: record.slug,
    // The board renders no design documents for a story it read from a ref.
    input: { ...record, designDocs: [], committed: true },
    tablePlans: record.tablePlans,
  });
  return {
    defaultBranch,
    planSource: { ref: planRef, resolved: true, localOnly: local.length, behind: await measureBehind(refs, planRef, true) },
    localOnlyPaths: new Set(local.map(([relPath]) => relPath)),
    metas,
    delivered,
    openQuestions,
    superseded,
    // The served inputs carry no panel files, so this reader takes no shape reading.
    shapes: new Map(),
    planAuthors,
    authorsUnread,
    refSprints: served.sprints.map(({ sprint }) => ({
      ...sprint,
      timebox: 'none',
      timeboxLabel: '',
      members: sprint.members.map((member) => ({ ...member, known: true })),
    })),
    refStories: { live: served.stories.live.map(storyOf), archived: served.stories.archived.map(storyOf) },
    checkoutClean: await heldCheckoutClean(opts, repoRoot),
    planningRepo: new Map(),
  };
};

/**
 * The estate with a declared planning clone's plans added.
 *
 * `own` returns the estate as read. A `source` clone adds each of its plans
 * that this repository does not hold at the same path, tagged with the clone's
 * `owner/repo`, its author and its Delivered inputs. `unknown`, and a clone
 * whose plans do not read, list no plan at all: neither the clone's nor this
 * repository's `docs/plans/` as a substitute.
 *
 * @param reads - this repository's own estate.
 * @param clone - the planning-clone answer.
 * @returns the estate, and the sentence naming why the clone was not read, or `null`.
 */
const withPlanningClone = async (
  reads: EstateReads,
  clone: PlanningCloneAnswer,
): Promise<{ reads: EstateReads; refusal: string | null }> => {
  if (clone.kind === 'own') return { reads, refusal: null };
  const read = clone.kind === 'source' ? await readPlanningClonePlans(clone) : null;
  if (clone.kind === 'unknown' || read === null || !read.ok) {
    const refusal = clone.kind === 'unknown' ? clone.sentence : `Plan source ${clone.root} holds plans of ${clone.repo} that could not be read`;
    return {
      reads: {
        ...reads,
        localOnlyPaths: new Set(),
        metas: [],
        delivered: new Map(),
        openQuestions: new Map(),
        superseded: new Map(),
        shapes: new Map(),
        refSprints: [],
        refStories: null,
        planningRepo: new Map(),
      },
      refusal,
    };
  }
  const ownPaths = new Set(reads.metas.map((meta) => meta.file));
  const added = read.value.plans.filter((plan) => !ownPaths.has(plan.file));
  const delivered = new Map(reads.delivered);
  for (const plan of added) {
    const input = read.value.delivered[plan.file];
    if (input !== undefined) delivered.set(plan.file, { text: verificationText(input.claimLines), deliveryCommit: input.deliveryCommit });
  }
  return {
    reads: {
      ...reads,
      metas: [...reads.metas, ...added.map((plan) => planMetaOf(plan))],
      delivered,
      planAuthors: new Map([...reads.planAuthors, ...Object.entries(read.value.authors).filter(([file]) => !ownPaths.has(file))]),
      planningRepo: new Map(added.map((plan) => [plan.file, read.value.repo])),
    },
    refusal: null,
  };
};

/**
 * The board built from fleetd's snapshot: the plan estate comes from `served`,
 * and only the checkout's own files are read here.
 *
 * @param opts - where the repository and the scripts are.
 * @param served - the inputs `boardInputsFrom` answered for the snapshot.
 * @returns the board, in the shape `buildBoard` returns.
 */
export const buildBoardFrom = async (opts: BuildBoardOptions, served: BoardInputs): Promise<BuiltBoard> => {
  // NO `begin`/`sweep`: this build reads few cached entries, and a sweep after
  // it would drop the parses and listings the PR beat's `planMetasAtDefault`
  // holds in the same cache, so the next beat would read and parse them again.
  // A DECLARED PLAN SOURCE IS READ HERE ON BOTH PATHS. fleetd's snapshot then
  // holds the clone's estate alone, so the board reads this repository's own
  // plans and the clone's itself, and lists the same plans with no fleetd.
  const clone = await planningCloneOf(opts);
  if (clone.kind !== 'own') return buildBoardOver(opts, (await heldRefsFor(opts)).refs, undefined, clone);
  const held = await heldRefsFor(opts, served.refs);
  return buildBoardOver(opts, servedRefs(held.refs, served.refs), served, clone);
};

/** One planning-clone reader per repository, so its config reads are not rebuilt per request. */
const planningReaders = new Map<string, PlanningCloneReader>();

/**
 * Where this repository's plans are read, offline: the board never fetches the
 * clone, and fleetd owns the fetch cadence.
 *
 * @param opts - where the repository and the scripts are.
 * @returns `own` where no `Plan source` is declared, the clone where it reads,
 *   or `unknown` with the refusal's sentence.
 */
const planningCloneOf = async (opts: BuildBoardOptions): Promise<PlanningCloneAnswer> => {
  if (opts.planningClone !== undefined) return opts.planningClone.read({ offline: true });
  if ((await readConfigAsync(opts, 'Plan source', '')).trim() === '') return { kind: 'own' };
  const repoRoot = resolvedRepoRoot(opts);
  const reader = planningReaders.get(repoRoot) ?? planningCloneGit({ repoRoot, scriptDir: opts.scriptsDir });
  planningReaders.set(repoRoot, reader);
  return reader.read({ offline: true });
};

async function buildBoardOver(
  opts: BuildBoardOptions,
  refs: Refs,
  served: BoardInputs | undefined,
  clone: PlanningCloneAnswer,
): Promise<BuiltBoard> {
  // SIX INDEPENDENT CONFIG READS, ASKED TOGETHER. Each is its own
  // `plot-config.sh` spawn and none needs another's answer, so awaiting them
  // in sequence would serialise five ~58 ms waits for nothing. They are off
  // the event loop now, which is what makes the concurrency free — the point
  // of this migration in one line.
  // `Tracker` keeps its whole answer: an unread key gives no issue page, where an
  // empty one means the git host answers the issues.
  const [planDir, sprintDir, storyDir, phasesValue, tracker, ticketPrefixes] = await Promise.all([
    readConfigAsync(opts, 'Plan directory', 'docs/plans/'),
    readConfigAsync(opts, 'Sprint directory', 'docs/sprints/'),
    readConfigAsync(opts, 'Story directory', 'docs/stories/'),
    readConfigAsync(opts, 'Workflow phases', ''),
    configFor(opts).config('Tracker', ''),
    readConfigAsync(opts, 'Ticket prefixes', ''),
  ]);
  const { map: phaseMap, refusal: phaseMapRefusal } = declaredPhaseMap(phasesValue);

  const repoRoot = resolvedRepoRoot(opts);
  const stateBranch = await stateBranchOf(opts);
  // THE PLAN ESTATE: read from fleetd's snapshot where the board serves it,
  // else read here. Either path hands the assembly below the same reads.
  const ownReads = served === undefined
    ? await readOwnEstate(opts, refs, { repoRoot, planDir, sprintDir, storyDir, stateBranch })
    : await readServedEstate(opts, refs, served, { repoRoot, planDir, stateBranch });
  const { reads, refusal: planningRepoRefusal } = await withPlanningClone(ownReads, clone);
  const { defaultBranch, planSource, localOnlyPaths, metas, planAuthors, checkoutClean } = reads;
  // The declared `People` spellings, read once per process; plan and story
  // cards resolve their owner through it.
  const directory = await people(opts);
  // Links come from the host adapter's own `url`, read out of the fleet's PR
  // cache — the board holds no rule for turning a number into an address. null
  // until the first fetch lands, which costs a card its link and never a wrong
  // one.
  const delivery = deliveryReadings();
  const prLinks = delivery.prsByNumber(opts);
  // This repository as `owner/repo`, which a long `→ owner/repo#N` record names.
  const thisRepo = await thisRepoOf(refs, repoRoot);
  // The host's branch-page prefix, read from `origin` by the scan; `''` where unknown.
  const urlBase = delivery.branchUrlBase(opts);
  // The host's issue-page prefix, where the git host answers the issues; `''` otherwise.
  const issueBase = delivery.issueUrlBase(opts, tracker.ok ? tracker.value : null);
  // Claims live in git refs, so the card's occupancy counts are read from the
  // same cached pulse the Delivery tab classifies from — one source, so a card
  // and a row can no longer disagree about whether work is in flight. null on a
  // cold cache, and the counts are then omitted rather than zeroed.
  const pulse = delivery.pulse(opts);
  // Beside the pulse, never inside it: a partial pulse holds only the plans that
  // arrived before the scan was cut short, and nothing in its shape says so. A
  // card must not read a plan's absence from an unfinished read as its work
  // being unfinished.
  const pulseComplete = delivery.pulseComplete(opts);
  // THE LAST FINISHED SCAN'S pulse, read once beside the live one. A delivery
  // verdict reads this where the live pulse is a fragment; every other reading
  // below still reads `pulse`, because a partial answer is the honest one for
  // a count and a wrong one only for a decision.
  const lastComplete = delivery.lastCompletePulse(opts);
  const cards: CardFields[] = [];
  // What each card's facts read beyond its own fields, keyed by the plan's
  // repo-relative path (two plans may share a slug), and completed once the
  // stories and sprints below are read.
  const factsExtras = new Map<string, PlanFactsExtras>();
  // Each PR's head branch, for the facts' per-PR branch and the slice refs.
  const prHeads = new Map<number, string>([...(prLinks?.values() ?? [])].map((r) => [r.number, r.head]));
  const prByHead = new Map<string, number>([...prHeads].map(([n, h]) => [h, n]));
  // WHAT EACH PLAN'S SLICES COST — READ ONCE, ABOVE THE LOOP.
  //
  // THE HOIST IS THE WHOLE POINT AND THE LOOP BELOW IS WHY. `planStatus` is
  // called per plan a few lines down, and the obvious reading — take the spend
  // beside it — is one `readFile` PER PLAN PER REFRESH: `sliceSpendFile`
  // caches the resolved DIRECTORY and never the contents, so `lines()` opens
  // the record on every call. Roughly 290 plans on this estate, on a board
  // that refreshes every few seconds.
  //
  // `readPlanSpend` is deliberately NOT used here for the same reason: it
  // re-reads the record per call by design, so calling it per plan is the same
  // defect wearing a helper's name. One `lines()` call, then `planSpend` —
  // which is a PURE function over those lines and reaches nothing — per plan.
  //
  // A FAILED READ IS `null`, NOT AN EMPTY RECORD, and the distinction survives
  // all the way to the card: `planSpend(null, …)` reports every slice
  // `unreadable`, where `planSpend([], …)` reports them `absent`. A missing
  // file is an empty record — the state of every checkout that has measured
  // nothing yet — and only a failed call is unreadable.
  const spendLines = await (async () => {
    const read = await spendRecordFor(opts).lines();
    return read.ok ? read.value : null;
  })();

  // fleetd's own file, read once per build — no host call, matching the
  // spend-record read above. `undefined` where the store has no reading or
  // the read failed; neither means the branch is green.
  const defaultBranchReading = await (async () => {
    const read = await defaultBranchStoreFor(opts).read();
    return read.ok ? read.value ?? undefined : undefined;
  })();

  // The person hold of a release: the hold file and the PR index, both local
  // files, plus the backend word and the default branch's name. No host call.
  const checksWaitMs = checksWaitMsOf(await readConfigAsync(opts, 'Checks wait', '3600'));
  const releaseHold = await delivery.releaseHoldView(opts, checksWaitMs);

  // The run main's head waits behind, derived from fleetd's file on each
  // build. Absent where the file is missing, does not decode, the read
  // failed, names no run, was asked longer than `Checks wait` ago, or names a
  // head other than the default-branch reading's.
  const mainRunBlockedReading = await (async () => {
    const read = await mainRunBlockingStoreFor(opts).read();
    if (!read.ok || read.value === null) return undefined;
    const reading = mainRunBlockedFromFile(read.value, defaultBranchReading?.headSha, Date.now(), checksWaitMs);
    return reading === 'none' ? undefined : reading;
  })();

  // The person holds of the open PRs: one file per PR, read per build, and
  // the PR index's OPEN rows name which. No host call; no copy kept.
  const prHolds = await prHoldsViewFor(opts);

  // The board's own spawn contract against the gate's. `bundleHash` rides in
  // on `opts.startBundle`, captured once at process start; everything
  // else here — including the comparison "now" hash — is read fresh per
  // build, the same split `worker-loop.ts` draws for its own bundle drift.
  const spawnContract = await spawnContractReadingFor(opts);


  // WITH NO PULSE REGISTERED THE HOST DECIDES, as it does for `deliverability`:
  // an approved plan's landing is asked of the host, so its card can offer
  // Deliver. A registered pulse is read below and the host is not asked. A plan
  // that names no non-deferred branch is not asked: no slice of it can merge.
  const hostLandings = pulseRegistered(delivery)
    ? new Map<string, Landed>()
    : await delivery.hostLanded(
        opts,
        metas
          .filter((m) => m.phase.toLowerCase() === 'approved' && m.slices.some((s) => s.branches.some((b) => !b.deferred)))
          .map((m) => ({ slug: planSlug(m.file), file: m.file })),
      );
  for (const meta of metas) {
    // A plan's identity is its canonical path, never wherever it was staged for
    // parsing. Restored here, BEFORE anything is derived from it, so the slug
    // and `card.path` are the same strings a working-tree plan would produce —
    // otherwise a Discovery card would render `/var/folders/…/probe.md`, which
    // fails silently and merely looks untidy.
    const relPath = meta.file;
    const started = meta.started_raw.length > 0;
    const mapped = phaseOfPlan(phaseMap, { state: meta.phase, tracer: meta.tracer });
    if (!mapped) continue;
    // An approved plan whose every non-deferred branch has merged reaches the
    // phase after Development on its own — the code has landed and git can prove
    // it, so the column need not wait for a person to remember `/plot-deliver`.
    // This computes the CARD's column and nothing else: no phase is flipped in
    // the plan file, no `Delivered:` record is written, no PR is merged. Reaching
    // the column asserts the work landed; delivering stays a decision a person
    // makes from here (`docs/board-domain-model.md`). Guarded on `mapped` rather
    // than `meta.phase` so a plan the mapper already advanced past Development —
    // `delivered`, `released` — is left exactly where it was, untouched.
    // The plan's MEASURED status, computed ONCE and read three ways below: the
    // card's `status` field, its Deliver control (`cardControls`' `deliver`),
    // and the auto-bump into Testing. `planStatus` reports `deliverable` exactly
    // when the plan is approved and every non-deferred branch has merged
    // (`proven` for a tracer plan).
    // THE PULSE A DELIVERY VERDICT IS JUDGED AGAINST, chosen per plan rather
    // than taken from the cache. `pulse` is a fragment for most of every scan,
    // and the card then reads *not deliverable yet* on every pulse — the same
    // defect `deliverability` carried (#1113), seen here as a Deliver control
    // that flickers. The chosen pulse is one a finished scan produced, so
    // `complete` is true beside it; a null answer keeps today's `unknown`.
    //
    // PER PLAN BECAUSE THE RULE IS PER PLAN: a last-complete pulse may judge
    // one plan and not its neighbour, which gained a slice after that scan.
    const judging = chooseDeliveryPulse(meta, pulse, pulseComplete, lastComplete);
    const status = planStatus(meta, judging, judging !== null, hostLandings.get(meta.file));
    // Only the `deliverable` status feeds the Testing bump: a `proven` tracer plan
    // offers Deliver through `controls.deliver` and stays in Design.
    const phase = phaseOfPlan(phaseMap, { state: meta.phase, deliverable: status === 'deliverable', tracer: meta.tracer });
    if (!phase) continue;
    const slug = planSlug(relPath);
    const controls = cardControls({
      state: meta.phase,
      status,
      started,
      slices: meta.slices,
      spikeApproved: meta.spike_approved_raw,
      spikeMerged: spikeBranchMerged(meta, pulse),
    });
    const card: CardFields = {
      slug,
      title: meta.title || slug,
      type: meta.type || 'unknown',
      phase,
      controls,
      path: relPath,
      // The parser emits a GitHub `#N` as a number; the row prints a string.
      issues: meta.issues.map(String),
      // THE READING WAS ALWAYS HERE AND WAS ALWAYS DROPPED. `prsByNumber` hands
      // back a whole `PrRecord` — `checks` and `mergeable` among them — and
      // this map took `url` and discarded the rest, so the board computed a
      // build state at four layers and lost it at the wire.
      //
      // BOTH DEFAULT TO `unknown`, NEVER TO AN ANSWER. No PR map yet, a number
      // the host does not know, or a record from a server too old to carry the
      // fields: each is *the board did not find out*, which is a different fact
      // from `none` and must not be rendered as one. That is the whole plan.
      prs: meta.prs.map((number): CardPr => {
        const record = prLinks?.get(number);
        const url = record?.url ?? '';
        return {
          number,
          url,
          checksUrl: checksUrlOf(url, urlBase),
          checks: asChecks(record?.checks),
          mergeable: asMergeability(record?.mergeable),
          author: record?.author ?? '',
          headSha: record?.headSha,
          checksSha: record?.checksSha,
          checksLookup: record?.checksLookup,
        };
      }),
      // Read from the record this card's OWN column measures recency by. Always
      // present (possibly "") rather than conditionally attached like the fields
      // below: "" is a real answer here — this plan records no date for its
      // phase — and a truncating column must be able to tell that apart from a
      // card built by a server too old to have looked.
      phaseDate: phaseDateOf(controls.deliver ? 'delivered' : meta.phase, meta),
      // Filled beside `verification` below, from the same reading; `[]` wherever it is absent.
      refutedIssues: [],
    };
    const delivered = reads.delivered.get(relPath);
    if (delivered !== undefined) {
      const plan = {
        text: delivered.text,
        tracer: meta.tracer,
        deliveredRaw: meta.delivered_raw,
        verifiedRaw: meta.verified_raw,
      };
      const state = verificationOf(plan, delivered.deliveryCommit);
      const claims = refutedClaims(delivered.text);
      const refuted = claims.length;
      card.verification = { state, refuted, badge: refutedBadge(state, refuted) };
      card.refutedIssues = claims.flatMap((c) => (c.issue === null ? [] : [c.issue]));
    }
    if (meta.sprint) card.sprint = meta.sprint;
    if (meta.story) card.story = meta.story;
    if (meta.assignee) card.assignee = meta.assignee;
    const author = planAuthors.get(relPath);
    if (author) card.author = author;
    const approver = approverOf(meta.approved_raw);
    if (approver) card.approver = approver;
    // `!== undefined` rather than a truthiness test, deliberately: a recorded
    // `round: 0` is a real answer (the block exists, no round has completed) and
    // must survive to the client as 0. Only the parser's OWN silence — no block,
    // or an unreadable one — leaves the field off the card.
    if (meta.rounds !== undefined) card.rounds = meta.rounds;
    const openQuestions = reads.openQuestions.get(relPath);
    if (openQuestions) card.openQuestions = openQuestions;
    // WHAT THIS PLAN'S SLICES COST, partitioned out of the ONE read taken
    // above the loop. `planSpend` is pure — it takes the lines as a value and
    // reaches nothing — so this costs no I/O per plan.
    //
    // THE BRANCHES COME FROM THE PLAN, never from globbing the record: one
    // file holds every branch this machine has measured, and a record naming a
    // branch no plan lists is not this plan's cost.
    //
    // ATTACHED ONLY WHERE THE PLAN NAMES SLICES. A plan with no branches has
    // no coverage to report — `0 of 0` is not a fact about cost — and leaving
    // the field off is the same silence `rounds` keeps for an unrecorded count.
    // `tokens: null` still ATTACHES: that is a plan whose slices exist and were
    // not measured here, which is exactly the state the card must distinguish
    // from a free run.
    if (meta.branches.length > 0) {
      const spend = planSpend(spendLines, meta.branches);
      card.cost = {
        tokens: spend.tokens,
        measured: spend.measured,
        absent: spend.absent,
        unreadable: spend.unreadable,
        fromRuns: spend.fromRuns,
        slices: spend.slices.length,
      };
    }
    // The wire's Ready/In-progress flag. The card no longer renders it — its
    // facts say the same thing through Start work's place in the action row —
    // and it stays on the wire for the payload's other readers. Gated
    // on the card's OWN state, not the plan's: an approved plan whose slices have
    // all merged has been bumped out of Development, and the Ready/In-progress
    // flag is a Development affordance that must not ride along into Testing.
    //
    // SETTLED 2026-08-26 (the-board-reads-approval-not-phase): the phase gate
    // is KEPT, not moved onto `started_raw`. The two conditions — `phase ===
    // 'Development'` here and `started` (`started_raw.length > 0`) above — agree
    // on every plan today and diverge in exactly one case: a plan bumped out of
    // Development that still carries `Started:` records (all its slices merged, so
    // its card sits in Testing as `deliverable`). There, `started` is true but
    // the phase is not Development, and the gate is RIGHT to withhold the flag:
    // Ready/In-progress answers *can an agent pick this up*, and a plan whose
    // work has all landed is past that question. Gating on `started_raw` would
    // ride the Development affordance into Testing — the very thing this comment
    // forbids. The phase is the correct gate; the record is not.
    if (meta.phase === 'approved' && !controls.deliver) card.started = started;
    // Computed for every plan that HAS slices, single-slice ones included. The
    // old `> 1` guard was right about "2 slices · 3 branches" being noise on a
    // one-slice plan and wrong about the rest: whether anyone is working on a
    // single-slice plan's one branch is the same question, and this repo's plans
    // are mostly single-slice. What the tile renders stays a display decision.
    if (meta.slices.length > 0) card.sliceSummary = summariseFromPulse(meta, pulse);
    // Only where this machine actually has one. An empty array and "no
    // worktrees here" are the same statement, so the field is simply absent
    // rather than present-and-empty — the modal then renders nothing, which is
    // the right answer everywhere the path would not exist.
    const worktrees = worktreesFromPulse(meta, pulse);
    if (worktrees.length > 0) card.worktrees = worktrees;
    // Whether the DISPATCHER left a log for this plan — one `stat`, so the row's
    // menu can offer a `Status` entry that reads it on demand. Attached only when
    // true, like the fields above: absent and false are the same statement (*no
    // dispatcher has run this plan*), and the client leaves the entry off either
    // way. The log's contents never ride the pulse — see `dispatchLogExists`.
    if (delivery.dispatchLogExists(repoRoot, slug)) card.hasDispatchLog = true;
    // The plan's MEASURED status — always attached, because every card that
    // reaches the board has one of the statuses (a plan the mapper drops never
    // becomes a card). A card with no status is one an older server built.
    // The `deliverable` bit and the column bump read the same `planStatus` call.
    card.status = status;
    // The affordance the Deliver control reads, copied from `controls.deliver`.
    // Attached only when true: absent and false both read as *not deliverable*.
    if (controls.deliver) card.deliverable = true;
    const spikeBranches = meta.slices.flatMap(({ branches }) => branches.filter((b) => b.spike).map((b) => b.branch));
    if (spikeBranches.length > 0) card.spikeBranches = spikeBranches;
    // A plan the REF DID NOT HAVE — written here but not yet pushed, so what
    // this card reports is true of one machine and of nowhere else.
    //
    // Attached only when true, like the fields above: absent and false are the
    // same statement, and the overwhelmingly common card is one the ref carries.
    // In the board's own dedicated checkout this fires for NOTHING (measured
    // 2026-08-27: zero local-only plans there, because nobody authors in it),
    // and that silence is the intended reading rather than evidence the feature
    // is dead — it exists for an AUTHORING checkout, where `pnpm board` is also
    // legitimately run and where five plans were each invisible for the minutes
    // between being written and being pushed.
    if (localOnlyPaths.has(relPath)) card.notPushed = true;
    const spikeBranch = spikeOf(meta.slices)?.branch;
    factsExtras.set(relPath, {
      state: meta.phase,
      authorUnread: reads.authorsUnread.has(relPath),
      records: {
        designRaw: meta.design_raw,
        approvedRaw: meta.approved_raw,
        startedRaw: meta.started_raw.join('\n'),
        deliveredRaw: meta.delivered_raw,
        releasedRaw: meta.released_raw,
        supersededRaw: reads.superseded.get(relPath) ?? '',
      },
      slices: slicesFromPulse(meta, pulse, prByHead),
      spike: spikeBranch === undefined ? null : { branch: spikeBranch, pr: prByHead.get(spikeBranch) ?? null },
      prHeads,
      // Each slice's PR: a recorded `→ #N` is read from the slice's own line,
      // so it shows before the PR index holds a row for it, and an OPEN PR on a
      // slice branch the plan names no PR for shows as unrecorded. `null` until
      // the first PR map lands: the board did not find out, which is not *no PR*.
      slicePrs: prLinks === null ? null : unrecordedSlicePrs(
        sliceRecordedPrs(meta, thisRepo, reads.planningRepo.get(relPath)),
        [...prLinks.values()],
      ),
      spendRead: spendLines !== null,
      directory,
      shapeGate: (() => {
        const shape = reads.shapes.get(relPath);
        return shape === undefined ? null : { shape, review: meta.review, branches: meta.branches };
      })(),
      ...(reads.planningRepo.has(relPath) ? { planningRepo: reads.planningRepo.get(relPath) } : {}),
    });
    cards.push(card);
  }
  // The fleet payload keeps the issue rows these keys name in `planTicketRows`.
  delivery.recordRefutedIssues(opts, cards.flatMap((c) => c.refutedIssues));

  // THE SPRINTS FIRST, then the stories: a story's card facts link the sprints
  // its plans name. The sprint estate and the release directory need nothing
  // from each other, so they are asked together, hoisted out of the object
  // literal because an `await` inside one would serialise them against every
  // sibling field around it.
  const sprints = mergeSprints(reads.refSprints, repoRoot, sprintDir, new Set(cards.map((c) => c.slug)));
  const releaseDir = await readConfigAsync(opts, 'Release directory', 'docs/releases/');
  const issueContext: StoryIssueContext = {
    issuePrefix: repoIssuePrefixOf(urlBase),
    jiraProjects: tracker.ok ? jiraProjectsOf(tracker.value, TRACKER_PROJECT_KEY_SCHEMES, ticketPrefixes) : [],
  };
  const storyContext: StoryFactsContext = {
    issueContext,
    plans: new Map(cards.map((c) => [c.slug, { status: c.status ?? 'approved', issues: c.issues }])),
    sprints,
    directory,
  };
  const live = storyCardsOver(repoRoot, storyDir, metas, false, reads.refStories?.live ?? null, storyContext);
  const archivedRead = storyCardsOver(repoRoot, storyDir, metas, true, reads.refStories?.archived ?? null, storyContext);
  const stories = live.stories;
  const archivedStories = archivedRead.stories;

  // THE FACTS, once per build, after the stories and sprints they link to are read.
  const allStories = [...stories, ...archivedStories];
  const archived = new Set(archivedStories.map((s) => s.slug));
  const withFacts: Card[] = cards.map((card) => ({
    ...card,
    facts: planFactsOf(card, { ...factsExtras.get(card.path), stories: allStories, archived, sprints }),
  }));
  const columns: Column[] = phaseColumns(phaseMap).map(({ name, ...drawing }) => ({
    phase: name,
    ...drawing,
    cards: withFacts.filter((c) => c.phase === name),
  }));

  // The open sync PR runs from the state branch. The PR records carry no base branch, so the head alone identifies it here.
  const syncTarget = writeTarget(stateBranch, defaultBranch);
  const syncPr = syncTarget.kind !== 'state' ? null
    : [...(prLinks?.values() ?? [])].find((r) => r.state === 'OPEN' && isSyncHead(r.head, syncTarget))?.number ?? null;
  // A recorded forward-merge conflict names its files in the lag line while both recorded tips are current; an unread record or tip shows none.
  const refusal = syncTarget.kind !== 'state' ? null : await stateSyncRecordFor(repoRoot).refusal();
  const conflictFiles = syncTarget.kind !== 'state' || refusal === null || !refusal.ok || refusal.value === null ? []
    : await standingConflictAt(refs, syncTarget, refusal.value);
  const recordFindings = await readRecordFindings(refs, { stateBranch, defaultBranch }, syncPr, conflictFiles);
  return {
    generatedAt: new Date().toISOString(),
    columns,
    branchUrlBase: urlBase,
    issueUrlBase: issueBase,
    phaseMapRefusal,
    phaseMap: phaseMap.map((entry) => ({ name: entry.name, plan: [...entry.plan], story: [...entry.story] })),
    lastRelease: lastRelease(metas.map((m) => m.released_raw)),
    // WHERE THE PLANS ABOVE CAME FROM. Reported on every board, not only a
    // broken one: "these came from origin/main" is a fact a reader needs stated
    // rather than inferred from the absence of a warning, and its absence is
    // exactly what made a wrong badge and a refusing Deliver button mysteries
    // rather than diagnoses on 2026-08-27.
    planSource,
    ...(planningRepoRefusal === null ? {} : { planningRepoRefusal }),
    ...recordFindings,
    // Unavailable until the server says otherwise: this walker reads plans and
    // knows nothing about the socket the board is bound to, and "can I start
    // work" is a question about that socket. index.ts overwrites it at response
    // time, where the binding is known.
    dispatch: { available: false, reason: '' },
    // Empty for the same reason and by the same hand: the port is known only
    // inside `listen()`, so index.ts overwrites this at response time. An empty
    // command renders no restart hint rather than a guessed one.
    server: { restartCommand: '', port: 0, branch: '', hostUser: '', gitEmail: '', people: {}, repo: '', ci: '' },
    // Same rule, same reason: whether the board may approve depends on the
    // socket AND on a config key, and this walker reads plans. index.ts
    // overwrites it where both are known.
    approve: { available: false, reason: '' },
    // And again for continuing an answered agent — the same socket question,
    // the same hand overwriting it. Unavailable here means *this walker cannot
    // say*, never *the answer is no*.
    continue: { available: false, reason: '' },
    restart: { available: false, reason: '' },
    // And once more for turning an issue into a plan. Same socket question,
    // same hand overwriting it in index.ts. Unavailable here means *this walker
    // cannot say*, never *the answer is no* — the distinction the other three
    // record, and the one that keeps a default from becoming a claim.
    idea: { available: false, reason: '' },
    // And for interrogating a Draft plan — the same placeholder, overwritten in
    // index.ts, where the binding and the `Interrogate command` key are read.
    interrogate: { available: false, reason: '' },
    // And once more for reslicing a tangled slice — the same socket question,
    // the same hand overwriting it in index.ts. Unavailable here means *this
    // walker cannot say*, never *the answer is no*, exactly as the four above.
    reslice: { available: false, reason: '' },
    // And once more for delivering a fully-merged plan — the same socket
    // question, the same hand overwriting it in index.ts. Unavailable here means
    // *this walker cannot say*, never *the answer is no*, exactly as the five
    // above. Whether a given plan is deliverable rides on each card's own
    // `deliverable` bit, which this walker DOES know and sets above.
    deliver: { available: false, reason: '' },
    // And once more for implementing an approved plan — the same socket question,
    // the same hand overwriting it in index.ts. Unavailable here means *this
    // walker cannot say*, never *the answer is no*, exactly as the six above.
    // Whether a given plan has eligible work rides on each card's own
    // `sliceSummary`, which the fleet fills in, not this walker.
    implement: { available: false, reason: '' },
    // And once more for dropping a broken agent's manifest — the eighth write
    // route, and the same socket question: who can reach localhost can remove a
    // file from this disk. Unavailable here means *this walker cannot say*,
    // never *the answer is no*, exactly as the seven above. Whether a given
    // agent can be dropped rides on its state, which the endpoint checks.
    drop: { available: false, reason: '' },
    // And once more for turning a ticket into a story — the ninth write route,
    // and the same socket question it has asked eight times. Unavailable here
    // means *this walker cannot say*, never *the answer is no*, exactly as the
    // eight above. Whether the repo configured `Story command`, and whether it
    // declares one story home or several, rides on the endpoint, which reads
    // both keys and refuses by naming the one that is missing or ambiguous.
    story: { available: false, reason: '' },
    checklist: readChecklist(repoRoot, releaseDir),
    // The plan slugs the board actually found, so a sprint member naming a
    // renamed or deleted plan is flagged rather than silently dropped. `slug` on
    // a card is `planSlug(relPath)` — the same date-stripped basename a sprint's
    // `[slug]` carries, so the two join directly.
    sprints,
    stories,
    archivedStories,
    // The ticket → story index, from the stories committed on the default branch.
    ticketStories: ticketStoriesOf(allStories, live.refRead && archivedRead.refRead, metas, issueContext),
    // The live stories as the topic set reads them; `boardState` builds `topics` from them.
    topicStories: live.topicStories,
    defaultBranch: defaultBranchReading,
    ...(releaseHold === undefined ? {} : { releaseHold }),
    ...(mainRunBlockedReading === undefined ? {} : { mainRunBlocked: mainRunBlockedReading }),
    prHolds,
    checkoutClean,
    spawnContract,
    // Unset until `discoveryLanes` fills them in: the Discovery lane cache
    // lives in `fleet.ts`, which this walker has no dependency on. index.ts
    // overwrites all three at response time, the same hand and the same
    // socket-knowledge split the ten capability flags above follow.
    tickets: null,
    plansUnreadable: false,
    storyLanes: [],
  };
}

/**
 * Every plan's MEASURED status, keyed by slug — the join the fleet's per-sprint
 * counts read. It calls {@link planStatus}, the ONE function that answers *is
 * this plan done?*; it does not re-derive that answer. This plan is the field's
 * first consumer, and a second computation of the same thing here is precisely
 * the "fifth definition of done" `a-plan-has-a-phase-and-a-status` exists to
 * prevent.
 *
 * WORKING-TREE PLANS ONLY, and that is exactly right for these counts rather
 * than a shortcut. The four the fleet tallies — `delivered`, `deliverable`,
 * `in-progress`, `approved` — are all post-approval statuses, and an approved
 * plan lives in the working tree (its plan PR merged). A plan that lives only on
 * a prefixed branch is under review, so its status is `draft` or `open`, which
 * no count here holds. Reading branch plans would stage git trees on the render
 * clock to produce statuses no consumer of this map counts.
 *
 * The pulse supplies merge and claim state; `planStatus` composes it with each
 * plan's phase, review channel and `Started:` count. A null pulse yields the
 * plan-only answer — `deliverable` collapses to `in-progress`/`approved`, since
 * nothing can say a slice merged — exactly as `planStatus` specifies.
 */
export async function planStatusBySlug(
  opts: BuildBoardOptions,
  pulse: FleetReading | null,
  complete: boolean,
): Promise<Map<string, PlanStatus>> {
  return (await planEstate(opts, pulse, complete)).statusBySlug;
}

/**
 * The Draft plan entry for one parsed plan, or null where the plan is past Draft.
 *
 * Only the phase `draft` qualifies: `approved`, `delivered`, `released` and every
 * other phase answer null. `rounds` is copied only where the parser sent it,
 * because an absent key means no `Rounds:` field and `0` means a recorded 0.
 *
 * @param meta - the plan as `plot-plan-meta.sh` parsed it.
 * @param relPath - the plan's canonical path; its basename is the plan file.
 * @param ownerFields - the same `assignee`/`author`/`approver` the caller
 *   already computed for `fieldsBySlug` from this `meta`/`relPath` pair.
 */
export const draftPlanOf = (meta: PlanMeta, relPath: string, ownerFields: PlanOwnerFields, openQuestions?: OpenQuestions | null): DraftPlan | null =>
  meta.phase === 'draft'
    ? {
      plan: planSlug(relPath),
      planFile: path.basename(relPath),
      title: meta.title,
      issues: meta.issues.map(String),
      assignee: ownerFields.assignee,
      author: ownerFields.author,
      approver: ownerFields.approver,
      ...(meta.rounds === undefined ? {} : { rounds: meta.rounds }),
      ...(openQuestions ? { openQuestions } : {}),
    }
    : null;

/**
 * A plan's assignee, author and approver — the fields an `AgentRow` with no PR
 * needs to answer whose it is. See `AgentRowSchema.assignee`.
 */
export interface PlanOwnerFields {
  assignee: string;
  author: string;
  approver: string;
}

/** The answers one plan-estate parse yields; see {@link planEstate}. */
export interface PlanEstate {
  statusBySlug: Map<string, PlanStatus>;
  fieldsBySlug: Map<string, PlanOwnerFields>;
  draftPlans: DraftPlan[];
  approvedSpikes: Set<string>;
}

/**
 * The plan estate, parsed once: every plan's status keyed by slug, every
 * plan's owner fields keyed by slug, and every plan at `Draft` with its
 * `rounds`.
 *
 * `statusBySlug`, `draftPlans` and `approvedSpikes` read `origin/<default>`
 * plus the working tree. `fieldsBySlug` also reads every plan that exists only
 * on a branch under a configured `Branch prefixes` entry — the population
 * `buildBoard`'s cards read through `collectBranchPlans`, and served from the
 * same tip-SHA cache. A branch-only plan's author is the author of the
 * commit on its branch that added it, which `collectBranchPlans` reads through
 * `refs.branchPlanAuthors`; the card reads it the same way.
 *
 * All answers come from one `plot-plan-meta.sh` parse, so the fleet's sprint
 * counts, its Draft plan list and its rows' owner fields cannot read two
 * versions of one plan.
 */
async function readPlanEstate(
  opts: BuildBoardOptions,
  pulse: FleetReading | null,
  complete: boolean,
  held?: Refs,
): Promise<PlanEstate> {
  const refs = held ?? (await heldRefsFor(opts)).refs;
  const planDir = await readConfigAsync(opts, 'Plan directory', 'docs/plans/');
  const repoRoot = resolvedRepoRoot(opts);
  // THE SAME ESTATE THE CARDS COME FROM, read the same way. This map is what
  // the Deliver control's gate consults, and it reading a checkout while the
  // cards read a ref is how one row came to hold two answers of different ages
  // — the defect, in the one place whose wrongness is a refused button rather
  // than a stale label.
  const defaultBranch = await defaultBranchOf(opts, refs);
  const stateBranch = await stateBranchOf(opts);
  const { sources } = await collectPlanSources(
    refs, repoRoot, planDir, `origin/${defaultBranch}`,
    stateBranch === '' ? undefined : { stateBranch, defaultBranch },
  );
  // EACH PLAN'S AUTHOR, read the same way the Discovery card's `author` field
  // is: one batched `git log` walk over the default branch, keyed by the
  // repository-relative path `planAuthors` returns — the same key `relPath`
  // below produces. A plan that exists only on a branch takes the author
  // `collectBranchPlans` read from that branch's range, as the card does; a
  // plan on neither is absent from both and gets no author.
  const planAuthors = await (async () => {
    const read = await refs.planAuthors(`origin/${defaultBranch}`, planDir);
    return read.ok ? read.value : new Map<string, string>();
  })();
  const bySlug = new Map<string, PlanStatus>();
  const fieldsBySlug = new Map<string, PlanOwnerFields>();
  const draftPlans: DraftPlan[] = [];
  const approvedSpikes = new Set<string>();
  // Ref-read plans have no file, so the parse needs a scratch copy — the same
  // staging `buildBoard` does, and removed in the same `finally` for the same
  // reason. `slug` is cut from the CANONICAL path, never the staged one.
  let stageDir: string | null = null;
  const canonicalPath = new Map<string, string>();
  const files: string[] = [];
  try {
    for (const src of sources) {
      if (src.content === undefined) {
        if (src.file) files.push(src.file);
        continue;
      }
      if (stageDir === null) {
        stageDir = makeStageDir('plot-board-status-');
      }
      const dir = path.join(stageDir, String(canonicalPath.size));
      const file = path.join(dir, path.basename(src.path));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, src.content, 'utf8');
      canonicalPath.set(file, src.path);
      files.push(file);
    }
    // PLANS THAT EXIST ONLY ON A BRANCH, for `fieldsBySlug` alone. A Draft
    // plan on `idea/<slug>` owns its rows' "no PR" case (#2389), and neither
    // source above carries it. The same exclusion `buildBoard` applies: a plan
    // the working tree already supplies is not staged twice.
    const branchOnly = new Map<string, string>();
    const prefixes = (await readConfigAsync(opts, 'Branch prefixes', ''))
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const known = new Set(sources.map((src) => src.path));
    const branchPlans = prefixes.length === 0
      ? []
      : await collectBranchPlans(refs, repoRoot, planDir, prefixes, defaultBranch, stateBranch).catch(() => []);
    for (const plan of branchPlans) {
      if (known.has(plan.path)) continue;
      if (stageDir === null) {
        stageDir = makeStageDir('plot-board-status-');
      }
      const dir = path.join(stageDir, String(canonicalPath.size));
      const file = path.join(dir, path.basename(plan.path));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, plan.content, 'utf8');
      canonicalPath.set(file, plan.path);
      branchOnly.set(plan.path, plan.author ?? '');
      files.push(file);
    }
    for (const meta of await readPlanMeta(opts, files)) {
      const canonical = canonicalPath.get(meta.file);
      const relPath = canonical ?? path.relative(repoRoot, meta.file);
      const slug = planSlug(relPath);
      if (branchOnly.has(relPath)) {
        // Owner fields only: the status, Draft list and spike answers keep the
        // default-branch-plus-working-tree population their callers count.
        if (!fieldsBySlug.has(slug)) {
          fieldsBySlug.set(slug, {
            assignee: meta.assignee,
            author: branchOnly.get(relPath) ?? '',
            approver: approverOf(meta.approved_raw),
          });
        }
        continue;
      }
      bySlug.set(slug, planStatus(meta, pulse, complete));
      const ownerFields: PlanOwnerFields = {
        assignee: meta.assignee,
        author: planAuthors.get(relPath) ?? '',
        approver: approverOf(meta.approved_raw),
      };
      fieldsBySlug.set(slug, ownerFields);
      const planText = meta.phase === 'draft'
        ? (() => { try { return fs.readFileSync(meta.file, 'utf8'); } catch { return null; } })()
        : null;
      const draft = draftPlanOf(meta, relPath, ownerFields, planText === null ? null : planOpenQuestions(planText));
      if (draft) draftPlans.push(draft);
      if (meta.phase.toLowerCase() === 'design') {
        const spike = licensedSpike(meta.spike_approved_raw, meta.slices);
        if (spike.licensed) approvedSpikes.add(approvedSpikeKey(relPath, spike.branch));
      }
    }
  } finally {
    // Same removal, same reading — see the longer note on the other stage-dir
    // `finally` above. This function is also the only writer into `stageDir`,
    // and it also awaits the parser before reaching this line.
    if (stageDir) removeStageDir(stageDir);
  }
  return { statusBySlug: bySlug, fieldsBySlug, draftPlans, approvedSpikes };
}

const planEstateCache = new Map<string, {
  key: string;
  pulse: FleetReading | null;
  complete: boolean;
  estate: Promise<PlanEstate>;
}>();

/**
 * Everything a plan-estate parse reads that can change without the default
 * branch moving: the prefixed branch tips and the working-tree plan files.
 */
const estateInputsKey = async (
  opts: BuildBoardOptions,
  refs: Refs,
  planDir: string,
  defaultBranch: string,
): Promise<string> => {
  const prefixes = (await readConfigAsync(opts, 'Branch prefixes', ''))
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const branches = prefixes.length === 0
    ? []
    : await prefixedBranches(refs, resolvedRepoRoot(opts), prefixes, defaultBranch);
  const files = [...workingTreePlans(resolvedRepoRoot(opts), planDir)].map(([rel, entry]) => {
    const st = fs.statSync(entry.absPath, { throwIfNoEntry: false });
    return `${rel}:${st?.mtimeMs ?? ''}:${st?.size ?? ''}`;
  });
  return `${branches.map((b) => `${b.branch}@${b.sha}`).join(' ')} | ${files.join(' ')}`;
};

/**
 * The plan estate for the default branch's current tip, parsed once per head
 * change rather than once per call.
 *
 * A repeat call with the same tip, the same `pulse` object and `complete`, and
 * unchanged branch tips and working-tree plan files returns the earlier parse.
 * Any difference, or an unresolvable default branch, parses again. A parse that
 * rejects is not kept.
 *
 * @param opts - where the repository and the scripts are.
 * @param pulse - merge and claim state for the plan statuses; compared by identity.
 * @param complete - whether `pulse` covers every plan.
 * @returns the parsed estate; see {@link readPlanEstate}.
 */
export const planEstate = async (
  opts: BuildBoardOptions,
  pulse: FleetReading | null,
  complete: boolean,
): Promise<PlanEstate> => {
  const refs = (await heldRefsFor(opts)).refs;
  const repoRoot = resolvedRepoRoot(opts);
  const defaultBranch = await defaultBranchOf(opts, refs);
  const tip = await refs.resolve(`origin/${defaultBranch}`);
  if (!tip.ok) return readPlanEstate(opts, pulse, complete, refs);
  const planDir = await readConfigAsync(opts, 'Plan directory', 'docs/plans/');
  const key = `${tip.value} ${await estateInputsKey(opts, refs, planDir, defaultBranch)}`;
  const cached = planEstateCache.get(repoRoot);
  if (cached && cached.key === key && cached.pulse === pulse && cached.complete === complete) {
    return cached.estate;
  }
  const estate = readPlanEstate(opts, pulse, complete, refs);
  planEstateCache.set(repoRoot, { key, pulse, complete, estate });
  estate.catch(() => {
    if (planEstateCache.get(repoRoot)?.estate === estate) planEstateCache.delete(repoRoot);
  });
  return estate;
};

// ─── Plan viewer: render a single plan file to HTML ──────────────────────────

/** Strip a leading YAML front-matter block so it isn't rendered as markdown. */
function stripFrontMatter(md: string): string {
  return md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
}

/** Escape text interpolated into the page shell (the `<title>`). */
function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string,
  );
}

/**
 * Resolve a plan file *basename* to its absolute path, restricted to the plans
 * that actually exist under the configured plan dir — so a request can never
 * name a file outside it. Path traversal is blocked structurally, not by string
 * sanitizing; the leading basename check just rejects any separators up front.
 * Returns null for anything not in the allowlist (→ 404).
 *
 * DELIBERATELY STILL A FILESYSTEM QUESTION, though the board now reads its
 * cards from a ref. This resolves a path something will `readFileSync`, and a
 * ref blob has no path to return — a plan that exists only on the ref is served
 * by `readPlanMarkdown`'s git branch instead, which already reads content
 * rather than resolving a file. Widening this to ref paths would hand a
 * non-existent path to an opener; the two questions stay apart.
 */
const resolvePlanFile = async (
  opts: BuildBoardOptions,
  filename: string,
): Promise<string | null> => {
  if (!filename || filename !== path.basename(filename) || !filename.endsWith('.md')) return null;
  const planDir = await readConfigAsync(opts, 'Plan directory', 'docs/plans/');
  const repoRoot = resolvedRepoRoot(opts);
  for (const entry of workingTreePlans(repoRoot, planDir).values()) {
    // Match against any entry name (symlink names or real basename)
    if (entry.entryNames.has(filename)) return entry.absPath;
  }
  return null;
};

/**
 * The markdown behind a plan name, from EITHER source the board draws cards
 * from — the working tree, or a plan that lives only on a prefixed branch.
 *
 * The second half is why this exists. Cards gained a branch source, so the
 * board renders Discovery cards for plans under PR review; `/plan/<file>` kept
 * resolving against the working tree alone and answered 404 for exactly those
 * cards. One consumer, two sources, and it saw half of them: opening a
 * Discovery plan failed with "Failed to load plan: HTTP 404" while its card sat
 * on screen.
 *
 * Branch plans are read from git rather than staged to disk, because the
 * content is already in hand — `collectBranchPlans` carries it — and a request
 * path has no business creating temp files.
 */
const readPlanMarkdown = async (
  opts: BuildBoardOptions,
  filename: string,
): Promise<string | null> => {
  const file = await resolvePlanFile(opts, filename);
  if (file) return fs.readFileSync(file, 'utf8');

  if (!filename || filename !== path.basename(filename) || !filename.endsWith('.md')) return null;
  const refs = (await heldRefsFor(opts)).refs;
  const repoRoot = resolvedRepoRoot(opts);
  const planDir = await readConfigAsync(opts, 'Plan directory', 'docs/plans/');
  const defaultBranch = await defaultBranchOf(opts, refs);
  // A plan the REF has and this checkout does not. Cards are read from the ref
  // now, so a stale checkout renders cards for plans whose files it has never
  // seen — and without this branch every one of them would 404 on click, which
  // is the same "two sources of different ages" defect wearing a 404.
  //
  // The basename is matched against paths the tree listing produced, so a
  // request still cannot name anything outside the plan dir: the allowlist is
  // the ref's own contents, exactly as the working-tree arm's is the disk's.
  const stateBranch = await stateBranchOf(opts);
  const fromRef = await readPlansFromRef(
    refs, `origin/${defaultBranch}`, planDir,
    stateBranch === '' ? undefined : { stateBranch, defaultBranch },
  );
  for (const [relPath, content] of fromRef) {
    if (path.basename(relPath) === filename) return content;
  }
  const prefixes = (await readConfigAsync(opts, 'Branch prefixes', ''))
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (prefixes.length === 0) return null;
  const branchPlans = await collectBranchPlans(
    refs, repoRoot, planDir, prefixes, defaultBranch, stateBranch,
  );
  for (const plan of branchPlans) {
    if (path.basename(plan.path) === filename) return plan.content;
  }
  return null;
};

/** Minimal, theme-aware page CSS — readable plan prose, no external assets. */
const PLAN_PAGE_STYLE = `
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 0;
    font: 15px/1.65 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #1e293b; background: #ffffff;
  }
  .plan-titlebar {
    position: sticky; top: 0; z-index: 1;
    padding: 0.7rem 1rem; border-bottom: 1px solid #e2e8f0;
    background: #f8fafc;
  }
  .plan-back { color: #2563eb; text-decoration: none; font-weight: 500; font-size: 0.9rem; }
  .plan-back:hover { text-decoration: underline; }
  main { max-width: 52rem; margin: 0 auto; padding: 2rem 1rem; }
  h1, h2, h3 { line-height: 1.25; margin: 1.6em 0 0.5em; }
  h1 { font-size: 1.7rem; } h2 { font-size: 1.3rem; } h3 { font-size: 1.1rem; }
  a { color: #2563eb; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em;
    background: #f1f5f9; padding: 0.1em 0.35em; border-radius: 4px; }
  pre { background: #f1f5f9; padding: 0.9rem 1rem; border-radius: 8px; overflow-x: auto; }
  pre code { background: none; padding: 0; }
  blockquote { margin: 1em 0; padding-left: 1rem; border-left: 3px solid #cbd5e1; color: #475569; }
  table { border-collapse: collapse; } th, td { border: 1px solid #cbd5e1; padding: 0.4rem 0.7rem; }
  img { max-width: 100%; }
  @media (prefers-color-scheme: dark) {
    body { color: #e2e8f0; background: #0f172a; }
    a, .plan-back { color: #60a5fa; }
    code, pre { background: #1e293b; }
    blockquote { border-left-color: #475569; color: #94a3b8; }
    th, td { border-color: #334155; }
    .plan-titlebar { border-bottom-color: #1e293b; background: #0b1220; }
  }
`;

export interface RenderPlanOptions {
  /**
   * When true, omit the "back to board" titlebar. The in-board modal injects
   * `?embed=1` so its embedded view is chrome-free; the standalone new-tab /
   * direct-URL view (no param) keeps the titlebar for navigation.
   */
  embed?: boolean;
  /**
   * The board's root relative to where the page is shown, as
   * {@link documentRootOf} gives it; the back link and the rewritten document
   * links start with it. Defaults to `./` for an embedded copy and `../` otherwise.
   */
  root?: string;
}

/**
 * The board's root, relative to where a document page is shown.
 *
 * A proxy can serve the board under a path it strips, so the server cannot name
 * the root absolutely. The full page resolves its links against its own
 * address, one or more segments below the root; the embedded copy is shown in
 * the board page's `srcdoc` and resolves against the board page.
 *
 * @param pathname - the request's path below the board's root: `/plan/<file>`,
 *   `/story/<slug>`, `/design/<story>%2F<doc>` or `/design/<story>/<doc>`.
 * @param embed - whether the request asked for the embedded copy (`?embed=1`).
 * @returns `./` for the embedded copy; otherwise one `../` per segment below the route prefix.
 */
export const documentRootOf = (pathname: string, embed: boolean): string =>
  embed ? './' : '../'.repeat(Math.max(1, pathname.split('/').length - 2));

/**
 * Markdown → the standalone, theme-aware page both viewer routes serve.
 *
 * Shared for the same reason the request handler is: the two documents differ
 * in where their markdown comes from and in nothing else, and a second copy of
 * the shell is a second place for the front-matter strip or the titlebar to
 * drift. `fallbackTitle` is used only when the document has no `# ` heading.
 */
function renderMarkdownPage(md: string, fallbackTitle: string, embed: boolean, root: string): string {
  let body = marked.parse(stripFrontMatter(md), { async: false }) as string;
  // Rewrite relative plan/story links to their board routes, under `root`.
  body = body.replace(/href="([^"]+)"/g, (match, href) => {
    const rewritten = planRouteOfDocLink(href);
    return rewritten !== href ? `href="${root}${rewritten.slice(1)}"` : match;
  });
  const heading = md.match(/^#\s+(.+)$/m);
  const title = heading ? heading[1].trim() : fallbackTitle;
  const titlebar = embed
    ? ''
    : `<header class="plan-titlebar"><a class="plan-back" href="${root}">← Board</a></header>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${PLAN_PAGE_STYLE}</style>
</head>
<body>${titlebar}<main>${body}</main></body>
</html>`;
}

/**
 * Render a plan file to a standalone, theme-aware HTML page — or null if the
 * name doesn't resolve to a board plan (→ 404). One response serves both the
 * new-tab route (with a back-to-board titlebar) and the modal's fetched srcdoc
 * (embed=1, no titlebar).
 */
export async function renderPlanPage(
  opts: BuildBoardOptions,
  filename: string,
  { embed = false, root = embed ? './' : '../' }: RenderPlanOptions = {},
): Promise<string | null> {
  const md = await readPlanMarkdown(opts, filename);
  if (md === null) return null;
  return renderMarkdownPage(md, filename, embed, root);
}

/**
 * Render a story's STORY-<slug>.md the way `renderPlanPage` renders a plan — or
 * null if the slug names no collected story (→ 404).
 *
 * Only the working tree, deliberately: a story is a long-lived umbrella that
 * lives on the default branch, unlike a Draft plan whose file exists only on
 * its review branch. There is no branch fallback to write, because there is no
 * equivalent state to miss.
 */
export async function renderStoryPage(
  opts: BuildBoardOptions,
  slug: string,
  { embed = false, root = embed ? './' : '../' }: RenderPlanOptions = {},
): Promise<string | null> {
  const file = await resolveStoryFile(opts, slug);
  if (!file) return null;
  let md: string;
  try {
    md = fs.readFileSync(file, 'utf8');
  } catch {
    // The allowlist named it a moment ago; if it is gone now, that is a 404
    // rather than a 500 — the answer a reader can act on.
    return null;
  }
  return renderMarkdownPage(md, slug, embed, root);
}

/**
 * Render a design doc (DESIGN-*.md) from a story directory — or null if not
 * found (→ 404).
 *
 * The path format is `<story-slug>/<design-doc-name>`, e.g.
 * `the-master-agent-holds-the-fleet/DESIGN-entities.md`.
 *
 * Security: only files matching DESIGN-*.md in collected story directories are
 * served — no traversal, no arbitrary files.
 */
export async function renderDesignDocPage(
  opts: BuildBoardOptions,
  docPath: string,
  { embed = false, root = embed ? './' : '../' }: RenderPlanOptions = {},
): Promise<string | null> {
  // Parse the path: <story-slug>/<design-doc-name>
  const parts = docPath.split('/');
  if (parts.length !== 2) return null;
  const [storySlug, docName] = parts;

  // Validate docName matches DESIGN-*.md pattern
  if (!docName || !/^DESIGN-[\w-]+\.md$/.test(docName)) return null;

  // Resolve the story directory
  const storyDir = await readConfigAsync(opts, 'Story directory', 'docs/stories/');
  const repoRoot = resolvedRepoRoot(opts);
  const storyPath = path.join(repoRoot, storyDir, storySlug);

  // Check the story directory exists (validates storySlug against allowlist)
  if (!fs.existsSync(storyPath) || !fs.statSync(storyPath).isDirectory()) {
    return null;
  }

  // Read the design doc
  const docFile = path.join(storyPath, docName);
  let md: string;
  try {
    md = fs.readFileSync(docFile, 'utf8');
  } catch {
    return null;
  }

  return renderMarkdownPage(md, docName, embed, root);
}

/**
 * What a plan's next start waits for, by branch name.
 *
 * Read from the earliest incomplete slice: every later slice is blocked behind
 * it, so it is the prerequisite. Its unmerged branches name themselves — the
 * plan waits on them landing — except a branch the pulse reads `waiting` or
 * `blocked` with a `waits_on` declaration, which names the branches it waits on.
 */
const waitedOn = (slices: FleetReading['plans'][number]['slices']): string[] => {
  const pending = slices.find((slice) => slice.verdict !== 'complete' && slice.verdict !== 'empty');
  return (pending?.branches ?? [])
    .filter((b) => !b.deferred && b.state !== 'merged')
    .flatMap((b) => ((b.state === 'waiting' || b.state === 'blocked') && b.waits_on.length > 0 ? b.waits_on : [b.branch]));
};

/**
 * A plan's slices as the pulse reports them, for its card facts: the total the
 * plan names, the complete and eligible counts where a pulse covers the plan,
 * and the unmerged branches of the earliest incomplete slice.
 *
 * Joined on basename, as `summariseFromPulse` joins. `null` where the plan names
 * no slices; `complete` and `eligible` are `null` where no pulse covers it.
 */
export const slicesFromPulse = (
  meta: PlanMeta, pulse: FleetReading | null, prByHead: ReadonlyMap<string, number>,
): PlanSlicesReading | null => {
  // A slice that names no branch (the pulse's `empty`) holds no work, so it is
  // neither counted towards the total nor towards the complete slices.
  const named = meta.slices.filter((slice) => slice.branches.length > 0).length;
  if (named === 0) return null;
  const plan = pulse?.plans.find((p) => p.file === path.basename(meta.file));
  // A delivered or released plan's slices are complete whether or not a scan
  // covers it — the pulse's own rule (`sliceVerdict`), and the scan leaves such
  // plans out. Read from the plan file, so it holds with no pulse at all.
  if (!plan && FINISHED_PHASES.includes(meta.phase)) return { total: named, complete: named, eligible: 0, waitsOn: [] };
  if (!plan) return { total: named, complete: null, eligible: null, waitsOn: [] };
  const working = plan.slices.filter((slice) => slice.branches.length > 0);
  let eligible = 0;
  for (const slice of plan.slices) {
    for (const b of slice.branches) if (b.state === 'open' && slice.verdict === 'eligible') eligible += 1;
  }
  const waitsOn = [...new Set(waitedOn(plan.slices))].map((branch) => ({ branch, pr: prByHead.get(branch) ?? null }));
  return {
    total: working.length,
    complete: working.filter((slice) => slice.verdict === 'complete').length,
    eligible,
    waitsOn,
  };
};
