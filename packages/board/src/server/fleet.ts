import { endedDeskView } from './ended-desks.ts';
import { PlanMetaSchema, RELEASE_BRANCH, issueKey, sectionKey, type FleetPlanEntry, type FleetWaiting, type PlanMeta, type SprintCard } from '../contract/schema.ts';
import { scanListingFile } from '@plot-pm/domain/adapters/scan-listing-index/scan-listing-file';
import type { ScanListingIndexStore } from '@plot-pm/domain/ports/scan-listing-index';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  BLOCKED_NOTE,
  blockedNote,
  DRAFT_PLAN_NOTE,
  ELIGIBLE_NOTE,
  FINISHED_PLAN_NOTE,
  FleetScanLineSchema,
  isBrokenState,
  isLiveState,
  PR_UNKNOWN_NOTE,
  unknownPhaseNote,
  type AgentRow,
  type BranchState,
  type BriefState,
  type Fleet,
  type VerificationStatus,
  type DesignStatus as DesignStatusPayload,
  type FleetReading,
  type FleetSprint,
  type ReleaseTickets,
  type IssueAbsenceKind,
  type IssueAnswer,
  type IssueRow,
  type MachineProcess,
  type PlanStatus,
  type PulseShrink,
  type RowKind,
  type StuckRun,
  type WaitingGroup,
  type WaitingOn,
  type Slice,
  type SliceVerdict,
  type WorkerState,
  type SprintCounts,
  type PlanTicketRow,
} from '../contract/schema.ts';
import { stuckState, summarizeStuck } from './stuck.ts';
import { listRecordBlobs } from '@plot-pm/domain/workflows/record-listing';
import { blobIdOfBytes, parsePlanMetaFiles, planMetaOf, planSlug, heldRefsFor, workingTreeSprints, refSprintCards, planStatusBySlug, planEstate, approvedSpikeKey, readConfigAsync, declaredPhaseMap, scriptsFor, refsFor, defaultBranchOf, fleetStateFor, treesFor, hostFor, buildPortFor, readerLockFor, detachedFor, processProbeFor, type BuildBoardOptions, type PlanOwnerFields } from './board.ts';
import { releaseTagsFor, releaseUnbookedFor } from './release-unbooked-reading.ts';
import type { RefState, Refs } from '@plot-pm/domain/ports/refs';
import type { BuildPort, ReaderState } from '@plot-pm/domain';
import type { DetachedProcess } from '@plot-pm/domain/ports/detached';
import { releaseRowPr } from '@plot-pm/domain/rules/release-row-pr';
import { electReader, HEARTBEAT_STALE_MS, type ReaderClaim, type ReaderVerdict } from '@plot-pm/domain/rules/reader-election';
import { prAnsweredAt } from '@plot-pm/domain/rules/pr-answered-at';
import { PR_READ_BEAT_MS } from '@plot-pm/domain/rules/pr-status';
import { isReviewIssueTitle } from '@plot-pm/domain/rules/review-issue';
import { isRefutedIssueTitle } from '@plot-pm/domain/rules/verification';
import type { ReaderLock } from '@plot-pm/domain/ports/reader-lock';
import type { ProcessProbe } from '@plot-pm/domain/ports/process-probe';
import { claimOnly, CLAIM_SUBJECT_PREFIX } from '@plot-pm/domain/rules/empty-claim';
import { logDir } from '@plot-pm/fleet/shared/process-log';
// The cadence division is a DOMAIN rule, not a board decision: `CLAUDE.md`
// settles that every rendered or wired state is a domain property, and this one
// is asserted as arithmetic in `packages/domain/test/cadence.test.ts` rather
// than only observable through a live 60 s timer.
import {
  localSpenders,
  supervisorVerdict,
  supervisorSource,
  fleetdFacts,
  type FleetdHeartbeat,
  timeboxLabel,
  timeboxStanding,
  type LimitBasis,
  type SupervisorRun,
  handedTo,
  issueAbsence,
  issueIntervalMs,
  issueSource,
  offlineIssueRows,
  type OfflineIssueRows,
  ISSUE_INDEX_OPEN_LIMIT,
  type InboxAnswer,
  type IssueIndex,
  type IssueIndexRow,
  draftPlacement,
  prRowPlacement,
  checksReadOnOlderHead,
  awaitsMarkReady,
  prChecksSuppressedByMerge,
  waitingTickets,
  type TicketPlan,
  typeOf,
  ticketSourceOf,
  ticketSourceOfIndex,
  type Reader,
  type TicketSource,
  type PersonDirectory,
  freeWaitEnded,
  prIndexFailure,
  readEnding,
  serverPlanRefAgeSeconds,
  unworkedPlacement,
} from '@plot-pm/domain';
import { readReleaseVersions } from '@plot-pm/domain/workflows/board-reads';
import { planBaseFor } from './entry/plan-lookup.ts';
// THE ONE ADAPTER THIS FILE CONSTRUCTS FOR ITSELF, and the reason it is here
// rather than behind `BuildBoardOptions`: the cap is shared state on the
// COMPUTER, not a fixture a caller substitutes — a board handed an in-memory
// one would bound only itself, which is the failure the port's own comment
// names. `slotsFile` is seamed by `PLOT_BUDGET_HOME`, which is how a test moves
// it, exactly as `budgetFile` is.
import { makeStageDir, removeStageDir } from '@plot-pm/domain/adapters/stage-dirs';
import { readReviewLocks, readReviewRuns, reviewLocksDir } from '@plot-pm/domain/adapters/review-start/review-start-node';
import { commonGitDir } from '@plot-pm/fleet/shared/agent-log';
import { listFixerAttempts } from '@plot-pm/domain/adapters/fixer-attempts/fixer-attempts-file';
import { roleRuns, type PlanRunsRead, type RoleRun } from '@plot-pm/domain/rules/agent-roles';
import { fleetTokensFigure, lastRunTokens, tokensOnDay } from '@plot-pm/domain/rules/agent-run-tokens';
import type { AgentRole } from '@plot-pm/domain/rules/delivery-placement';
import { FIXER_BOUND_SECONDS } from '@plot-pm/domain/rules/fixer-attempts';
import { REVIEW_BOUND_MS } from '@plot-pm/fleet/shared/auto-review';
import { localDayBounds, localDayLabel, spendFor, workerBoundFor } from './agent-readings.ts';
import { runLogLinesFor, withNobody } from './run-log-read.ts';
import { withRouteDecide } from './route-decide-facts.ts';
import { ticketPlanRetryReadersFor, withTicketPlanRetry } from './ticket-plan-retry-facts.ts';
import { fixerAttemptsFile } from '@plot-pm/domain/adapters/fixer-attempts/fixer-attempts-file';
import { fixerInFlight } from '@plot-pm/domain/rules/fixer-attempts';
import type { PortResult } from '@plot-pm/domain';
import type { Worktree } from '@plot-pm/domain/entities/worktree';
import { fleetdHeartbeatIn, refsGit, shellContext, treesGit, planStoreRef, planStoreShell, readerLockIndexDir, HOST_ISSUE_LISTERS, TRACKER_LISTERS, TICKET_SOURCES, trackerForIssues } from '@plot-pm/domain/adapters';
import { agentsFs } from '@plot-pm/domain/adapters/agents/agents-fs';
import { processesFiles } from '@plot-pm/domain/adapters/processes/processes-files';
import { issueIndexFile } from '@plot-pm/domain/adapters/issue-index/issue-index-file';
import { foreignPrIndexFile } from '@plot-pm/domain/adapters/foreign-pr-index/foreign-pr-index-file';
import { stateHomeFor } from './state-home.ts';
import type { IssueIndexStore } from '@plot-pm/domain/ports/issue-index';
import type { CarriedListing } from '@plot-pm/domain/rules/scan-listing';
import { fleetOwnsScan, ownedBridgeNote } from '@plot-pm/domain/rules/scan-owner';
import { boardSourceOf, heldViewNote, type BoardSource } from '@plot-pm/domain/rules/board-watch';
import type { HeldSnapshot } from '@plot-pm/domain/rules/snapshot-sync';
import { PR_INDEX_VERSION, type PrIndex } from '@plot-pm/domain/entities/pr-index';
import { HOST_BRANCH_URL_SCHEMES } from '@plot-pm/domain/adapters/host/host-branch-urls';
import { fleetViewFrom, registryViewFrom, snapshotViewNote } from '@plot-pm/domain/workflows/board-view';
import { boardInputsFrom, type BoardInputs } from '@plot-pm/domain/workflows/board-inputs';
import { fleetdLiveness, fleetdReadsIssues, fleetdReadsPrs, lateLoopNote, lateLoops } from '@plot-pm/domain/rules/fleetd-live';
import { isChainedHeading } from '@plot-pm/domain/rules/slice-chain';
import {
  applyPrMaps,
  applyReaction,
  hostReaction,
  mapsOfRows,
  memoryOverlay,
  prConcurrencyBound,
  prGateOpen,
  prNextDueAt,
  prRequestsPerRefresh,
  prStoreFor,
  refreshPrs as refreshPrsWith,
  resolveBackend,
  waitOf,
  withHostSlot,
  type PrRecord,
  type PrWorld,
} from '@plot-pm/fleet/shared/pr-refresh';
import type { PrIndexStore } from '@plot-pm/domain/ports/pr-index';
import { closedOutcomeOf, closedSince, inboxOutcomeOf, inboxSkipped, issueIndexRowOf } from '@plot-pm/fleet/shared/issue-refresh';

/** One carried listing file reader per repository, so the common git dir is resolved once. */
const listingFiles = new Map<string, ScanListingIndexStore>();

/**
 * The carried listing file of `repoRoot`, built once per process.
 *
 * @param repoRoot - the repository the board serves.
 * @returns the store; the board only reads it.
 */
const listingFileFor = (repoRoot: string): ScanListingIndexStore => {
  const held = listingFiles.get(repoRoot);
  if (held !== undefined) return held;
  const store = scanListingFile({ cwd: repoRoot });
  listingFiles.set(repoRoot, store);
  return store;
};

// The PR reader moved to the fleet package; these names stay importable from
// here because the board's tests and its payload assembly read them.
export {
  applyReaction,
  hostReaction,
  prConcurrencyBound,
  prGateOpen,
  prNextDueAt,
  prOutranks,
  prRefreshMsFor,
  prRequestsPerRefresh,
  rateLimitBackoffMs,
  waitOf,
  type PrRecord,
} from '@plot-pm/fleet/shared/pr-refresh';

export { branchUrlBase, listedBranchCount, scanListingCost } from '@plot-pm/fleet/shared/fleet-scan';
import { scanOnce, branchAges, planDirectory, type ScanResult, type WalkPorts } from '@plot-pm/fleet/shared/fleet-scan';
import { foreignMergedOf, prIndexRowsOf, storeReadTimesOf } from '@plot-pm/fleet/shared/walk-index';
import { readFleetSettings } from './fleet-settings.ts';
import { machineReaderFor } from './machine-reading.ts';
import { readSupervisor } from './supervisor-reading.ts';
import {
  readSupervisionReport,
  NO_SUPERVISION_REPORT,
  type SupervisionReportReadings,
} from './supervision-report-reading.ts';
import { readAgentRegistryWithInfo, deskCleanliness, deskLiveness, snapshotLiveness, AGENT_MANIFEST_DIR, AGENT_MANIFEST_DIR_KEY, type ReadRegistryOptions } from '@plot-pm/fleet/shared/registry';
import { readVerifyStatus, type VerifyStatus } from '@plot-pm/fleet/shared/auto-verify';
import { designBranch, readDesignStatus, type DesignStatus } from '@plot-pm/fleet/shared/auto-design';
import type { RegistryInfo } from '@plot-pm/fleet/shared/registry';
import type { AgentEntry } from '@plot-pm/fleet/shared/registry';
import { workerQuestions } from '@plot-pm/fleet/shared/worker-question';
import { briefPath as briefPathOf } from '@plot-pm/fleet/shared/brief-path';
import { briefReading } from './brief-ask-log.ts';
import { findingsFor } from './findings.ts';
import { heldIdentity, knownReader, people } from './server-info.ts';

/**
 * How long a branch may sit without a commit before it reads as quiet rather
 * than working. Thirty minutes is a guess — which is exactly why it is a config
 * key: a repo whose agents think for an hour raises it without a code change.
 * The row carries the age either way, so a misjudged window is visible rather
 * than misleading.
 */
const DEFAULT_QUIET_MINUTES = 30;
/**
 * A quiet window no age falls inside — `ageMinutes <= NO_QUIET_WINDOW` is false
 * for every age. Passed by the loose-branch loop in `rowsFromPulse`, whose rows
 * name no plan and so have no agent to wait for.
 */
const NO_QUIET_WINDOW = Number.NEGATIVE_INFINITY;

/**
 * The scan takes 0.5–1.05 s. The board is a single-threaded HTTP server, so
 * running it per request on a 4 s client poll would block the event loop
 * roughly a quarter of the time. Instead the server refreshes on its own timer
 * with the ASYNC execFile and every request reads the cache — client poll rate
 * and scan duration are thereby decoupled: twenty plans give you a *staler*
 * tab, not a *slower* board.
 */
const REFRESH_MS = 5_000;

/**
 * How often to ask the HOST for pull-request state — a different question from
 * the one above, on a different clock, for a reason that cost this repo a day.
 *
 * The git scan is local and free; the PR fetch is a metered GraphQL call. Firing
 * both on the 5 s timer meant 720 host calls an hour, which exhausts a
 * 5000/hour budget in under a working day — and did, on 2026-08-16, mid-plan
 * (`remaining 0/5000, used 5007`).
 *
 * 60 s is chosen against what the data actually does: a review landing or a
 * check turning green is a minutes-scale event, so five-second freshness buys
 * nothing here. The freshness that matters at 5 s is git's, and git stays at
 * 5 s. The domain's staleness grace counts in the same beat.
 */
const PR_REFRESH_MS = PR_READ_BEAT_MS;


/**
 * How many host calls a board allows itself at once before any refusal.
 *
 * **NULL, BECAUSE NOTHING LICENSES A NUMBER YET.** The estate's one measurement
 * is 2026-08-27, where eight workers produced a 403 naming abuse detection;
 * seven is an inference from that eight and has no independent source — not
 * GitHub's documentation, not a second observation. So no cap is compiled in
 * here either: the bound is derived from the connector's own limit reading by
 * `boundFromLimit` on every refresh, and lowered by every secondary refusal.
 *
 * A board that has read no limit yet, from a connector that reports none, runs
 * unbounded — which is what it did before this slice. The first reading
 * proposes a bound and the first refusal corrects it, and neither is a constant
 * somebody guessed.
 */
const PR_CONCURRENCY_START = null;






/**
 * How many open issues to ask for.
 *
 * Small where `PR_LIMIT` is large, because the two answer different questions.
 * `prs` is asked for HISTORY — a delivered plan's card still links its merged
 * PR — so it must reach back. Issues are asked for an INBOX, and an inbox is
 * only ever the top of the list: past this many unplanned issues the board is
 * not the thing that needs fixing. Capping it also bounds the response on a
 * repo whose tracker is used as a discussion forum.
 */
const ISSUE_LIMIT = 50;

/* ------------------------------------------------------------------------ */
/* Master agent branch — the main checkout's current branch                  */
/* ------------------------------------------------------------------------ */

/**
 * How long the master agent branch reading stands before re-asking git.
 *
 * The same 5 s TTL as `server-info.ts` (#410) and for the same reasons: a
 * branch switch shows up within seconds, and the read stays off the
 * per-request path (fleet renders every 4 s).
 *
 * The TTL was worth more when the read was two synchronous spawns. It is one
 * awaited port call now, so what it saves is a process launch rather than a
 * blocked event loop — kept because the saving is real and the staleness it
 * costs is bounded at five seconds, not because the board still depends on it.
 *
 * DISTINCT FROM `server-info.ts` DELIBERATELY. That file caches
 * `server.branch`, which is the branch the SERVER'S worktree is on. This is
 * the MAIN CHECKOUT's branch, which may differ. The brief pins that the two
 * must NOT share an implementation: `server.branch` is memoised once per
 * process (the server serves one worktree for its whole life), while this one
 * needs to follow a branch switch in a different tree. A shared helper would
 * either break the test that pins the server's read-once or silently freeze
 * this field on the branch the board started with.
 */
const MASTER_AGENT_BRANCH_TTL_MS = 5_000;

/**
 * Cached master agent branch and the time it was read.
 *
 * Module-level rather than in `CacheEntry`, for the same reason
 * `server-info.ts` puts its branch cache at module level: the cache is per
 * PROCESS, not per repo root. A process serves exactly one repo, and the
 * master agent branch is a fact about that repo's main checkout — it is the
 * same whether the request came through `/api/fleet` or `/api/board`.
 */
let masterAgentBranchCache: { branch: string; at: number } | null = null;

/**
 * The branch the MAIN CHECKOUT is on — the operator's branch, where a person
 * and the master agent do the concept work.
 *
 * NOT THE SERVER'S CHECKOUT. A board started in a linked worktree still reads
 * the main checkout; naming the board's own tree was considered and rejected
 * because that is `server.branch` again.
 *
 * ONE PORT CALL, WHERE THERE WERE TWO SPAWNS. `git worktree list` was run to
 * find the main checkout's path and `git branch --show-current` was then run
 * inside it, and both were synchronous — a stack sampled on a wedged board
 * caught `SyncProcessRunner::Spawn` under the request handler in 4258 of 4262
 * main-thread samples, and a synchronous spawn cannot yield, so a static file
 * timed out at 15 s beside it. `Trees.list()` reports every worktree WITH its
 * branch, so the second question was already answered by the first listing.
 *
 * Returns `''` for every failure: detached HEAD, not a git repo, no main
 * checkout in the listing. The schema's default is `''`, and the renderer
 * shows NO ROW rather than a placeholder.
 *
 * The empty value is not silent, though. A genuine detached HEAD returns `''`
 * quietly — the port answered, and `''` is what it answered — while a port that
 * could not answer at all is logged before it collapses to `''`. The two are
 * the same value but not the same event, and conflating them silently is what
 * let a bundling error read as a detached HEAD and hid a one-line bug through a
 * full investigation. That distinction cost a `try`/`catch` when the call
 * spawned; the port carries it in `ok`.
 */
async function readMasterAgentBranch(opts: BuildBoardOptions): Promise<string> {
  const now = Date.now();
  if (masterAgentBranchCache && now - masterAgentBranchCache.at < MASTER_AGENT_BRANCH_TTL_MS) {
    return masterAgentBranchCache.branch;
  }

  let branch = '';
  const trees = await treesFor(opts).list();
  if (!trees.ok) {
    // The port could not answer — not a repo, git absent, a listing it could
    // not parse. Distinct from "it answered and no tree is the main one", and
    // distinct again from a detached HEAD, which is an answer of `''`.
    console.warn(`[fleet] worktree listing unavailable in ${opts.repoRoot}: ${trees.why}`);
  } else {
    const main = trees.value.find((tree) => tree.isMain);
    if (main === undefined) {
      console.warn(`[fleet] no main checkout in the worktree listing for ${opts.repoRoot}`);
    } else {
      // The listing answered. An empty branch here is a genuine detached HEAD
      // — the renderer shows no row, which is correct for that case.
      branch = main.branch;
    }
  }

  masterAgentBranchCache = { branch, at: now };
  return branch;
}


// Exported for the type alone: `freshCacheEntry` already hands this object to
// callers, so naming its shape adds no surface — it lets a test spell the type
// it is already holding.
export interface CacheEntry {
  /**
   * Host calls the fleet's tick line counts per loop (`PrState.calls`,
   * `ScanState.calls`). The board holds this entry in those states' place and
   * never reads it; fleetd is the reader.
   */
  calls: number;
  /**
   * The section each row was given by the last SUCCESSFUL scan, by
   * {@link sectionKey}.
   *
   * Written only on a scan that succeeded, and read only on one that failed —
   * {@link sectionUnderFailure} is the rule, and this is the memory it needs.
   * The classification was recomputed from the cached pulse on every render and
   * stored nowhere, so a failed scan re-derived sections from refs the banner
   * had already called stale.
   *
   * Empty until the first successful scan, which is *nothing remembered* rather
   * than *nothing placed*: a row with no entry renders unplaced, never in a
   * section.
   */
  sections: Map<string, WaitingGroup>;
  /**
   * Terminal branch answers, carried from one pulse to the next.
   *
   * Measured on this repo 2026-08-19: 26 of 54 branches are terminal — merged
   * or deferred — and a terminal fact cannot change. The scan pays one host
   * round trip per such branch on the no-ref arm, and paid it again every 5 s
   * forever.
   *
   * THE BOARD HOLDS IT BECAUSE THE BOARD IS THE ONLY LONG-LIVED PROCESS. The
   * scan is spawned fresh per pulse, so it cannot span two; it takes this map
   * in through the environment and reports the map the NEXT pulse should hold
   * on stderr. What arrives back is the whole map, not a delta, so there is no
   * merge rule here to get wrong.
   *
   * IN MEMORY AND NOWHERE ELSE. Never written to disk, never to `.plot/` — a
   * restart re-derives everything. A cache that survived a restart would be a
   * second source of truth about a repo whose only source of truth is git
   * (Manifesto Principle 1), and it is the SCAN, not this field, that decides
   * an entry is still valid: git is re-consulted on every pass and the entry
   * is discarded the moment it disagrees.
   */
  terminal: string;
  /**
   * The pull-request listing the last successful scan fetched, carried from one
   * pulse to the next in the scan's own `key<TAB>STATE<TAB>checks<TAB>draft`
   * shape. Empty until the first listing arrives.
   *
   * THE BOARD HOLDS IT FOR `terminal`'s REASON, applied to a different fact. The
   * scan is spawned fresh per pulse and can span none; the board is the only
   * long-lived process here. What differs is WHY the answer is kept: a terminal
   * fact is kept because it cannot change, and this is kept because the account
   * cannot afford to ask again.
   *
   * Measured 2026-10-02 on the Bitbucket workspace `quatico`, two checkouts over
   * one hour: the fleet scan spent 2949 of 3150 account calls, 93.6%, because the
   * open listing sweeps one REST request per tracked branch per state on a 5 s
   * pulse. 1764 of those were the per-branch sweep alone.
   *
   * IN MEMORY AND NOWHERE ELSE, and a restart re-fetches. A listing on disk
   * would be a second source of truth about PR state, and {@link listingAt} is
   * what makes its age reportable rather than implied.
   */
  listing: string;
  /**
   * When the listing in {@link listing} was fetched, in ms, or null where none
   * has been. Null is what makes the first reading unconditional: a board that
   * has not listed has nothing to reuse, and `listingSpend` permits the call.
   *
   * REPORTED, NEVER IMPLIED. A reused listing is older than the pulse by
   * construction, and a board that showed it as fresh would be asserting a
   * reading it did not take.
   */
  listingAt: number | null;
  /**
   * The interval this board is currently leaving between PR listings, in ms —
   * the scan's own contribution, which is what it subtracts from the observed
   * rate. Starts at the unstretched pulse and is re-derived on every scan.
   */
  listingIntervalMs: number;
  /**
   * How many branches the last listing swept, reported by the scan that made it.
   * Decides what the next listing COSTS, which is what the cadence divides.
   *
   * MEASURED, NOT MODELLED. The sweep asks about every remote ref; a plan names a
   * subset of them, so a count taken from the plans would under-count the cost
   * and under-stretch the cadence. Starts at 0, where the cost falls back to the
   * un-swept listing — the shape a first scan makes before any count exists.
   */
  listingBranches: number;
  /**
   * How much older than this pulse the listing it served is, in ms, or null where
   * this pulse fetched its own. What the board reports rather than implies.
   */
  listingReusedAgeMs: number | null;
  /**
   * The listing last read through the host or adopted from fleetd's carried
   * listing file, or null where `listing` came from neither. Both the GitHub
   * and the Bitbucket arm of `scanOnce` set it, and `scanListingWindowFor`
   * reads it to choose a full or a delta read.
   */
  listingHeld: CarriedListing | null;
  /**
   * When the held listing back-off ends, or null where none is held. Set by a
   * refused or failed listing attempt, cleared by the next adopted one — the
   * same field `scanOnce` reads and writes directly, since this entry is the
   * `ScanState` it runs against.
   */
  backoffUntil: number | null;
  /**
   * The back-off interval that produced {@link backoffUntil}, or null where
   * none is held.
   */
  backoffMs: number | null;
  pulse: FleetReading | null;
  ages: Map<string, number | null>;
  /**
   * Each branch's tip commit time, epoch milliseconds, or null — read on the
   * same `for-each-ref` pass as {@link ages}, #1240.
   *
   * ITS OWN MAP RATHER THAN A WIDER `ages`. `now - ageMinutes * 60_000` moves
   * the tip forward by however long this entry has sat in the cache between
   * the scan and the render that reads it — two different clocks — and
   * `ages`'s existing shape is read by three render-time consumers this fix
   * does not otherwise touch. See `branchAges`.
   */
  tipAt: Map<string, number | null>;
  at: number | null;
  /**
   * When the plan ref was last SUCCESSFULLY fetched, epoch milliseconds, or
   * null before any fetch has succeeded.
   *
   * SEPARATE FROM {@link at}, which is the scan's own time and moves on every
   * finished scan whether or not its `git fetch` succeeded. A scan that kept
   * running after a failed fetch still reads the ref at its last good state,
   * so an age built from `at` would report a fresh read of a ref that was not
   * refreshed. This is what `/api/board`'s `planRefAgeSeconds` and
   * `/api/fleet`'s `readRefAge`/`ageSeconds` date instead.
   */
  fetchedAt: number | null;
  error: string | null;
  /**
   * What the last successful scan lost relative to the one before it, or null.
   *
   * Sits beside `error`, never inside it: `error` is a scan that failed and was
   * discarded, this is a scan that succeeded and was KEPT. See `pulseShrink`.
   */
  shrink: PulseShrink | null;
  /** Why an owned bridge is old: its age and the fleet's last failed attempt; `null` otherwise. */
  scanNote: string | null;
  /**
   * The branch-URL prefix for this repo's origin, read ONCE per scan rather than
   * per row: `git remote get-url origin` is a process spawn, and a fleet of
   * fifteen branches would otherwise pay fifteen of them every five seconds. ""
   * where the origin is unrecognised, which renders as plain text.
   */
  branchUrlBase: string;
  /**
   * Approval date per plan basename, epoch ms. Read on the scan's timer beside
   * the branch ages — one parser run over the pulse's plans, never one per row.
   * A plan with no `Approved:` record is absent rather than zero.
   */
  approvedAt: Map<string, number>;
  /** Plan filename per idea branch — see `ideaPlanFiles`. */
  ideaPlans: Map<string, string>;
  /** The version each release branch would ship — see `releaseVersions`. */
  versions: Map<string, string>;
  /** The `base-unreadable` hold of each plan, by plan file — see `planBaseHolds`. */
  baseHolds: Map<string, 'base-unreadable'>;
  /**
   * Every remote branch with commits the default branch lacks — see
   * {@link unmergedBranches}.
   *
   * DELIBERATELY NOT IN THE BRIDGE, unlike the ages and approval dates beside
   * it. Those are facts that stay true while the process is gone; this one is a
   * statement about what has landed, and a `node --watch` restart is frequently
   * FOR a merge. A bridged set would list branches that merged while the process
   * was down, each rendered as outstanding work in a freshly-timestamped row.
   * Absent instead, which adds no rows until the first scan lands — a board that
   * is briefly incomplete rather than one that is confidently wrong.
   */
  unmerged: Set<string>;
  /**
   * The subset of {@link unmerged} whose only commits are empty claim markers —
   * see {@link claimOnlyBranches}. Scan clock, not bridged, for the reason
   * `unmerged` is not.
   */
  claimOnly: Set<string>;
  /**
   * What each `waiting` worker asked, by branch — see `workerQuestions`.
   *
   * ON THE SCAN'S CLOCK, like the ages and the approval dates beside it, and for
   * the same reason: it is a question about THIS machine's filesystem, and the
   * render path must not be the thing that asks it.
   *
   * DELIBERATELY NOT IN THE BRIDGE. Every other field there is a fact that stays
   * true while the process is gone — a commit's age, a plan's approval date — so
   * restoring it labelled with its real age is honest. A question is the
   * opposite: it exists precisely until somebody answers it, and the answering
   * is what a `node --watch` restart is often FOR. A bridged question would name
   * something already resolved, with a fresh-looking row around it. Absent
   * instead, which renders as *reason unavailable* until the first scan lands —
   * an unknown the reader can act on rather than a stale claim they cannot.
   */
  questions: Map<string, { firstLine: string; askedAt: string; escalation?: string }>;
  /**
   * PR data is cached BESIDE the pulse, with its own timestamp and error — the
   * two sources fail independently. The host can be down while git is fine, and
   * a fetch can fail behind a VPN while `gh` works; sharing one staleness would
   * freeze data that was available the whole time.
   */
  /**
   * Open issues no plan references, and whether the tracker could be asked.
   *
   * Three fields for the same reason the contract has three: `issues` alone
   * cannot distinguish an empty inbox from a host that was never asked. Kept
   * across a failure like `prs`, so a fetch error does not retract rows.
   */
  issues: IssueRow[];
  /** `null` before the first read — not a fourth `IssueAnswer` member, see `createFromIssueVerdict`. */
  issueAnswer: IssueAnswer | null;
  issueError: string | null;
  /** Why the issue list cannot be asked, as the board shows it; null where unknown. */
  issueAbsence: string | null;
  /**
   * The kind of absence `issueAbsence` names: `no-tracker` where the repository declared no external tracker on a git
   * host with no issue list, `not-listed` for every other absence. Set and cleared with `issueAbsence`, through
   * {@link recordIssueAbsence}; null wherever `issueAbsence` is null.
   */
  issueAbsenceKind: IssueAbsenceKind | null;
  /**
   * Which of `issues`' full unplanned set WAITING ON YOU shows, decided by the
   * domain's `waitingTickets` before the `ISSUE_LIMIT` cap. `null` where the
   * read failed or the source is `nobody` — the same cases `issues` holds its
   * last good value or `[]` for.
   */
  waiting: FleetWaiting | null;
  /**
   * The plan records the last plan read in this process answered, or null
   * where none has answered. A `held` beat filters the issue index with these
   * and reads no plan itself.
   */
  planMetas: PlanMeta[] | null;
  /**
   * The dispatcher's agent registry, re-read on every scan tick.
   *
   * Not kept across a failure the way `prs` and `issues` are, and the difference
   * is the source: those ask a host that can refuse, so retracting rows on an
   * outage would be a lie. This reads a local directory, where absence means no
   * dispatch has run — a fact, not a failure.
   */
  agents: AgentEntry[];
  /**
   * Metadata about the registry read — directory, manifest count, synthesized
   * count. Makes a synthesized fleet legible: `0 manifests, 12 synthesized`
   * says the fleet is not empty, just identity-less.
   */
  registry: RegistryInfo | undefined;
  /**
   * What the last run of `plot-fleetctl.sh --status` left behind.
   *
   * THE RUN, NOT THE VERDICT. Asking costs 0.46–1.42 s measured on this
   * machine, so it happens once per refresh beside the registry read; the agent
   * count the prominence rule needs is re-derived on the render clock, and
   * `supervisorVerdict` is applied there. Storing a verdict would pin the count
   * to whenever the script was last asked.
   *
   * `undefined` until the first refresh, and that is NOT `unknown`: nothing has
   * been asked yet, so the header renders nothing rather than *could not ask*.
   */
  supervisor: SupervisorRun | undefined;
  /**
   * The heartbeat file as the last refresh read it, or null where there was
   * none. The render derives `live`, `stale` or `absent` from it with the
   * render clock's `now`, so a reading does not age in the cache.
   */
  heartbeat: FleetdHeartbeat | null;
  /**
   * Where the last refresh took the view from: `snapshot` where it installed
   * fleetd's snapshot, `own` where it read for itself, `held` where a live
   * fleetd speaks another snapshot protocol and the board installed only
   * fleetd's bridge, null before the first.
   */
  viewSource: 'snapshot' | 'own' | 'held' | null;
  prs: Map<string, PrRecord> | null;
  /**
   * The same records keyed by PR NUMBER. The fleet tab asks "what is this
   * branch waiting for" and looks up by head; the board asks "where does PR
   * #113 live" and has only the number a plan wrote down. One fetch, two
   * indexes — rather than a second `pr-list` call on the board path.
   */
  prsByNumber: Map<number, PrRecord> | null;
  /**
   * EVERY PR keyed by head branch — merged and closed ones included, which is
   * the one thing `prs` deliberately withholds.
   *
   * A third index off the same fetch, for the same reason the second exists:
   * two questions, one call. `prs` answers *what is this branch waiting for*,
   * and it must stay OPEN-only — a merged PR reaching `classify` would answer
   * for a branch whose git state has already answered, reopening a question the
   * merge closed. That filter is correct and stays.
   *
   * But it also decides the row's LINK, and there the filter is wrong: a merged
   * PR is precisely the one a reader still wants to open. Measured 2026-08-20 on
   * this repo — #252, #253 and #254 are `MERGED` with real heads and real URLs,
   * their refs deleted, and every one of them reached the row as `pr: null`.
   * The PR outlives the branch, so the link must too.
   *
   * So the two uses are split rather than the filter loosened: `classify` keeps
   * the open-only map, and the link is looked up here. Keyed by head like `prs`
   * — a row has a branch name and nothing else to ask with.
   */
  prsByHead: Map<string, PrRecord> | null;
  /**
   * Recent CI runs per branch, for the FAILING branches only — see
   * `refreshRuns`. Filled on the PR timer beside the PR map, because it is the
   * same metered clock and the same source; a branch absent from it simply has
   * no history to show.
   */
  runs: Map<string, StuckRun[]>;
  /** Who read PRs on the last tick — `fleet`, `reader <pid>`, or `this board`; see {@link whoReadsPrs}. */
  prReader: string;
  prAt: number | null;
  /**
   * The reader state's `prAt` as the last snapshot-mode tick read it: when the
   * reader's last PR read answered, or null where it published none.
   */
  prAnsweredAt: number | null;
  prError: string | null;
  /**
   * The bridge `at` the last OWNED refresh applied, or null after a fleet-less
   * one. An owned refresh that reads the same `at` skips the display reads
   * (versions, unmerged, questions). It still reads the supervisor.
   */
  appliedBridgeAt: number | null;
  /**
   * What the budget record said this account was spending at the last refresh,
   * in requests an hour, or null where it could not be read.
   *
   * ALREADY READ, NOT ASKED AGAIN. `spendRateFor` runs once per refresh to
   * divide the cadence, and this holds that same number so the banner can say
   * how many spenders the record accounts for. A second read would be a second
   * `bash` per refresh and, worse, a different number: the two would disagree
   * whenever a line landed between them.
   *
   * NULL IS AN ABSENT MEASUREMENT, never an idle account — the same direction
   * `spendRateFor` fails in. The banner then names the limit and invents no
   * population.
   */
  prSpendPerHour: number | null;
  /**
   * When the record says this account's bucket refills, epoch ms, or null.
   *
   * READ FROM THE RECORD BESIDE THE RATE, on the same `spend-rate` call, so a
   * refusal has a reset to wait for without a second question. The value is
   * `X-RateLimit-Reset` as the headers carried it — the authority the plan
   * settles on, against `gh api rate_limit`, which reported 5000 while a live
   * call's headers read 0.
   *
   * NULL IS AN UNSTATED RESET, never an immediate one. A caller reading it gets
   * `stated: false` from `reactionTo` and waits that rule's ceiling, so a
   * banner can decline to print a reset it never received.
   */
  prResetAt: number | null;
  /**
   * The bound refusals have lowered this board to, or null where none has
   * refused.
   *
   * LOWERED BY A SECONDARY REFUSAL AND BY NOTHING ELSE. It starts null — no
   * refusal, no evidence — and halves on every burst refusal, floored at one,
   * which is the correction `loweredConcurrency` performs.
   *
   * IT NEVER RISES WITHIN A SESSION. The absence of a refusal is not evidence
   * that more would have been allowed, so restoring the bound is a different
   * question with a different input.
   *
   * **IT IS THE FLOOR, NOT THE CAP.** The cap this board actually runs at is
   * `concurrencyBound(boundFromLimit(reading), this)` — the connector's own
   * proposal and this correction, whichever is lower — recomputed on every
   * refresh, because the connector's reading moves and this does not.
   */
  prConcurrency: number | null;
  /**
   * What the record last said the connector's ceiling is, and how it knows.
   *
   * READ FROM THE SAME `spend-rate` CALL the cadence divides by, so the bound
   * costs no extra host request and no extra `bash`. The record stores the
   * limit the response headers carried; a connector that reports none leaves
   * the basis `unknown`, which proposes no bound at all.
   */
  /**
   * How many of the account's slots were claimed at the last refresh, or null
   * where the claims could not be read.
   *
   * READ ONCE PER REFRESH, beside the rate, so the number a reader sees is the
   * one the gate acted on. Reading it again in the payload would be a second
   * `readdir` answering a different moment.
   */
  prSlotsHeld: number | null;
  prLimit: number | null;
  /**
   * When THIS PROCESS last saw a full PR listing fail, epoch ms, or null.
   *
   * **IN MEMORY AND NEVER IN THE STORE**, and that is the field's whole
   * contract. It is this process's observation of this host at this moment; a
   * store field would be inherited by a process that never saw the failure and
   * would stand the daily full read down on evidence it does not hold.
   *
   * Read by `prWindowFor` as a reading: a full read that failed inside
   * `PR_FULL_READ_GRACE_MS` answers a delta, so a 504 — which names no wait —
   * does not make the board repeat its heaviest query every 60 s.
   */
  prFullReadFailedAt: number | null;
  /**
   * How many consecutive re-asks a still-`pending` open PR has survived,
   * keyed by number — see {@link PR_PENDING_REASK_LIMIT}.
   *
   * **IN MEMORY, LIKE {@link prFullReadFailedAt}, AND FOR THE SAME REASON.**
   * It is this process's count of what it asked; a restart has asked nothing
   * yet and starts the bound over rather than inheriting a stranger's streak.
   *
   * **CLEARED THE MOMENT THE ROW STOPS BEING STUCK.** A PR whose checks left
   * `pending`, or whose `updatedAt` moved, is making progress — the re-ask in
   * `refreshPrs` deletes its entry the same pass it notices — and a number
   * absent from this map has never been asked or was last seen moving.
   */
  prPendingReaskStreak: Map<number, number>;
  /** Epoch ms of each PR's last re-ask by number. */
  prReaskAt: Map<number, number>;
  /** Mergeability re-asks each open PR is still owed after a merge into its base, by number. */
  prMergeabilityOwed: Map<number, number>;
  /** How the limit reading was come by — `actual`, `predicted`, or `unknown`. */
  prLimitBasis: LimitBasis;
  /**
   * The account the cap belongs to, as `plot-host.sh` resolves it.
   *
   * PER ACCOUNT, NOT PER PROCESS — the plan's whole name. Two boards are two
   * budgets against one cap, and the slot directory is keyed by this rather
   * than by a checkout or a pid.
   */
  prAccount: string | null;
  /**
   * Epoch ms before which the PR fetch must not fire again. Normally the
   * fetch's START plus `PR_REFRESH_MS`; pushed further out when the host
   * reports a rate limit, to the reset it named if it named one. A gate rather
   * than a second timer: one clock decides, and a backoff cannot leave a timer
   * orphaned.
   *
   * Measured from the start and not the finish deliberately. Stamping it from
   * the finish put it at `PR_REFRESH_MS` + the call's duration — just past the
   * rigid interval tick meant to satisfy it, so that tick was refused and the
   * next came a full period later. A 1.4 s call therefore bought a 120 s
   * cadence from a 60 s setting, which is the 111 s age this repo measured on
   * 2026-08-18.
   */
  prNextAt: number;
  /**
   * Whether `prNextAt` is a floor the HOST named rather than the ordinary
   * cadence target. True only after a rate-limit backoff.
   *
   * The two are compared with different strictness — see `prGateOpen`. A
   * cadence target tolerates a tick arriving fractionally early, because that
   * tick is the one the period is entitled to; a host's backoff tolerates
   * nothing, because calling before it is what exhausted the quota.
   */
  prNextIsBackoff: boolean;
  /**
   * Whether `prNextAt` is a read some reader scheduled: this board's own
   * refresh, or the reader state another reader published. False where the
   * board follows a reader that published no state, and `prNextAt` only paces
   * the board's own re-read of the store.
   */
  prNextScheduled: boolean;
  /**
   * The interval this board is currently leaving between PR refreshes, in ms.
   *
   * THE BOARD'S OWN CONTRIBUTION, WHICH IS WHAT IT SUBTRACTS FROM THE OBSERVED
   * RATE. The budget record counts every spender on the computer, this board
   * included, so a stretch taken straight from it would chase the board's own
   * tail. Knowing what this board is spending right now is what turns the same
   * reading into a division that settles on one board's share.
   *
   * Derived, never counted. It is exactly what the last `prRefreshMsFor`
   * returned, so the record needs no process identity to attribute a line.
   *
   * Starts at the unstretched interval, which is where a board starts, and is
   * re-derived on every refresh rather than accumulated — a value carried
   * forward through a failure would drift with nothing to correct it.
   */
  prIntervalMs: number;
  /**
   * The configured git host — `github` or `bitbucket` — or null before the
   * first lookup. Decides what one PR refresh COSTS, and therefore how far
   * apart the refreshes go; see `prRefreshMsFor`.
   *
   * Cached because it is configuration rather than state: it is read from
   * `PLOT_HOST` or the `Git host` key, so it cannot change under a running
   * process without a human editing a file the process would be restarted for.
   * Asking once also keeps the cost model honest — a cadence that spent a call
   * to decide how many calls to spend would be measuring itself.
   */
  backend: string | null;
  /**
   * Whether the pulse in `pulse` is every plan the scan found, or only the ones
   * that had resolved when it was last read.
   *
   * The streaming scan's half of the rule the rest of this file already obeys:
   * `claimed: 0` and "no pulse yet" must not render identically, and neither
   * must "no plans left" and "the rest have not arrived". A scan takes 18 s on
   * 84 branches, so for most of that window the answer is genuinely partial —
   * which is a fact about the answer, not a defect in it.
   *
   * True the moment the scan's terminal line lands, and only then. A closed
   * pipe does not set it: a killed scan closes the pipe too, and treating that
   * as completion is how a partial answer starts reading as a whole one.
   *
   * Starts true so a cold cache and a bridged pulse behave exactly as before —
   * `pulse: null` already says "nothing has arrived", and a second field
   * saying it differently is the sort of duplicate this file removes.
   */
  pulseComplete: boolean;
  /**
   * The pulse of the last scan that FINISHED, or null until one has.
   *
   * `pulse` is overwritten by every partial publication during a scan, so for
   * most of every pulse the only answer the entry holds is incomplete. A
   * delivery decision read from it is refused for that whole window — measured
   * 2026-09-30 (#1113), 20 refusals in 20 minutes over a plan whose every
   * branch had merged. This is the answer such a decision reads instead, and
   * `deliveryPulse` is the rule that says when it may.
   *
   * SET ONLY WHERE A SCAN SUCCEEDED, beside `pulseComplete = true`, and in the
   * bridge read, whose file is written on that same path. `publishPartial`
   * never touches it, so a scan cut short at the timeout leaves the previous
   * finished answer standing rather than replacing it with a fragment.
   *
   * Not a substitute for `before`, which `refresh` captures for `pulseShrink`:
   * that one is null unless the PREVIOUS pulse was complete, and is scoped to
   * one refresh. This survives across them.
   *
   * IN MEMORY AND NOWHERE ELSE, for `terminal`'s reason — a restart re-derives
   * it, and until it does, `deliveryPulse` answers null and a delivery waits.
   */
  lastComplete: FleetReading | null;
  /**
   * This machine's clock while an event stream is attached, and null otherwise.
   * `watchFleet` starts it on the first attach and stops it at zero streams.
   *
   * Replaces the `timer`/`prTimer` pair. Both cadences are subscribers on it
   * now — divisors 1 and 12 — so the two numbers that were `5_000` and `60_000`
   * in two constants are one base and one ratio.
   */
  pulseClock: RunningPulse | null;
  /**
   * Event streams attached on `GET /api/events`, as `watchEntry` last heard.
   * The board writes its reader-lock heartbeat and starts a PR reader only
   * while this is above 0.
   */
  clients: number;
  /**
   * Epoch ms the last scan a plain request started began, or null before the
   * first. Bounds cold reads where `at` stays old: a failed scan, or a scan
   * stamped with the fleet bridge's time.
   */
  coldReadAt: number | null;
  /**
   * True once `stopFleetRefresh` ran. A refresh already past its scan then
   * performs none of the automatic writes, so a stopped cache cannot write
   * `.plot/state` into a repository its owner has since removed.
   */
  stopped: boolean;
  running: boolean;
  prRunning: boolean;
  /**
   * Epoch ms the no-fleet issue read is next due. 0 so the first read runs at
   * once. In memory only: the board with no fleet writes no issue index.
   */
  issueNextAt: number;
  /** Whether `issueNextAt` is a backoff the tracker's refusal named, held with no slack. */
  issueNextIsBackoff: boolean;
  /** How many requests the last no-fleet issue read spent; 0 before the first. */
  issueRequests: number;
  /** Epoch ms the tracker's named backoff ends, or null where there is none. */
  issueBackoffUntil: number | null;
  /** The connector the last no-fleet issue read asked, or null before the first. */
  issueConnector: string | null;
  /** The account that connector's budget is keyed by, or null where unread. */
  issueAccount: string | null;
  /**
   * The open and closed issues the last read left, unfiltered, in the issue
   * index's own shape: the open set's `answer`, `at`, `rows` and `complete`,
   * and `closed` under its own answer. With no fleet, `refreshIssues` writes
   * it from its own read; with a fleet, the board copies it from the issue
   * index. Null before the first read, and where the read source is `nobody`
   * or the index holds another source.
   */
  issueSets: IssueSets | null;
  /**
   * Epoch ms the rows in `entry.issues` were last known good, or null where
   * they are not aged.
   *
   * Set only where `refreshIssues` falls back to `issues.json` with no
   * in-memory rows of its own (`offlineIssueRowsInto`) — the file's own `at`,
   * not the moment this process read the file, since the fleet pass that wrote
   * it may have run on another machine. Cleared on every other outcome: an
   * answered read, a read served from memory, or an `unsupported`/`nobody`
   * source each have no file age to show.
   */
  issueAt: number | null;
  /**
   * The plans that name each ticket, as the last issue pass's plan read
   * answered them; null before the first answer and where that read failed.
   */
  ticketPlans: Map<string, TicketPlan[]> | null;
  /**
   * The issue keys the cards' `refutedIssues` name, as the last board build
   * recorded them through {@link recordRefutedIssues}; empty before the first.
   */
  refutedIssues: ReadonlySet<string>;
}

/** The sets one read leaves, in the issue index's own shape. */
export type IssueSets = Pick<IssueIndex, 'answer' | 'at' | 'failedAt' | 'reason' | 'rows' | 'complete' | 'closed' | 'inbox' | 'inboxAt' | 'inboxAnswer'>;

const caches = new Map<string, CacheEntry>();

function cacheKey(opts: BuildBoardOptions): string {
  return `${opts.repoRoot}\0${opts.scriptsDir}`;
}

function run(cmd: string, args: string[], cwd: string, timeoutMs = 30_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 8 << 20 },
      (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

/**
 * The two facts about the REPO STATE that a timeout can honestly report, both
 * measured — what a bare `timed out after 90000ms` withholds, and nothing more.
 *
 * `worktrees` and `branches` are counts, not estimates: cheap to take, and real
 * counts of real things. They say the estate is large. They do NOT say the
 * estate is why the scan was slow, because that was measured and is false — see
 * below.
 *
 * There is no `spawnCount`. The board cannot count the spawns of a scan it just
 * SIGKILLed, so it names the branch count it CAN measure rather than printing a
 * fabricated `spawns ≈ 8 × branches` dressed as a measurement.
 *
 * There is no `perSpawnMs` either, and its removal is the same rule applied one
 * value over — the rule this file stated and then broke four lines later. It
 * timed `git rev-parse --git-dir`, which prints a path: it reads neither the ref
 * database nor the worktree list, so it was never timing the estate's effect on
 * launch cost. It timed how loaded this machine was. Acting on the report proved
 * it: 26 of 37 worktrees pruned, the count fell 70 %, the wall-clock did not
 * move (97 s), and the figure promised to fall rose 33 % (80 → 106 ms). The same
 * run clocked `git --version` — which opens no repository at all — at 2,037 ms.
 *
 * It is deleted rather than repaired because no honest version is reachable from
 * here: attributing spawn cost to an estate needs a SECOND estate to compare
 * against, and the board has only the one it runs in. The measured share of the
 * scan spent inside git was 25 s of 131 s, so where the other 81 % went is a new
 * measurement, not a correction — recorded as this plan's follow-up.
 */
export interface EstateMeasurement {
  worktrees: number;
  branches: number;
}

/**
 * The scan's timeout message, only if it IS a timeout. `runStreaming` rejects a
 * budget overrun with exactly `timed out after <n>ms`; every other rejection —
 * a non-zero exit, a spawn failure, a missing terminal line — is a different
 * fault the estate does not explain, so this matches the one shape it fits.
 */
function isTimeout(message: string): boolean {
  return /^timed out after \d+ms$/.test(message);
}

/**
 * Append the measured estate to a scan error, but ONLY when the error is a
 * timeout and the measurement succeeded.
 *
 * Every other case returns the message untouched, which is the spec's "a scan
 * under budget says nothing extra" read at full width: a scan that failed for
 * any reason but the budget, or one whose estate could not be measured (a repo
 * mid-rebase, a vanished worktree), gets the bare message rather than a
 * half-filled one. An absent number is reported as absent, never as zero.
 */
export function withEstate(message: string, m: EstateMeasurement | null): string {
  if (m === null || !isTimeout(message)) return message;
  return `${message} — ${estateReport(m)}`;
}

/**
 * The measured estate as one clause: the two counts, and no mechanism.
 *
 * Pure, and now trivially so — the numbers it prints are exactly the numbers it
 * was handed, it multiplies nothing, and it rounds nothing. It also EXPLAINS
 * nothing, which is the point. It used to close with "pruning stale worktrees
 * cuts both the count and the per-spawn cost", a cause and a remedy neither
 * count supports; a reader who trusted it pruned 26 worktrees and got a slower
 * scan reporting a higher number. A wrong explanation costs more than no
 * explanation, because it is actionable.
 *
 * So the reader learns the estate is large and the scan did not finish. That is
 * true, it is all this function measured, and it is what a timeout report owes.
 */
export function estateReport(m: EstateMeasurement): string {
  const wt = `${m.worktrees} worktree${m.worktrees === 1 ? '' : 's'}`;
  const br = `${m.branches} branch${m.branches === 1 ? '' : 'es'}`;
  return `${wt}, ${br}`;
}

/**
 * Count the estate a slow scan runs in, or null if the counting itself fails.
 *
 * Only ever called ON the timeout path, so its cost — one worktree list, one ref
 * enumeration — is paid once per failed scan, not per pulse. It used to also fire
 * five bare `git` spawns to time launch overhead; those are gone with the number
 * they fed, so the timeout path costs five spawns fewer as well as saying less.
 *
 * Returns null rather than a partial object if either read throws: a sentence
 * missing a number would be worse than the bare timeout it replaces, and the
 * `an-outage-is-not-an-answer` rule says a value that could not be observed is
 * reported as absent, not as zero.
 */
async function measureEstate(opts: BuildBoardOptions): Promise<EstateMeasurement | null> {
  try {
    const context = shellContext(opts.repoRoot);
    const trees = await treesGit(context).list();
    const remote = await refsGit(context).refState('remote');
    if (!trees.ok || !remote.ok) return null;
    return { worktrees: trees.value.length, branches: remote.value.length };
  } catch {
    return null;
  }
}

/**
 * Run a command and hand each complete stdout LINE to `onLine` as it arrives.
 *
 * The whole point of this file's streaming scan, and the reason it is not
 * `run()` with a split: `execFile` resolves when the process EXITS, so a
 * consumer reading its result waits the full 18 s no matter how early the first
 * plan resolved. Here the caller sees line one when line one is written.
 *
 * Rejects exactly as `run` does — a non-zero exit, a timeout, a spawn failure.
 * Lines already delivered are NOT retracted: `onLine` has been called and the
 * caller has kept what arrived, which is the behaviour a partial scan needs.
 * A rejection therefore means "no more is coming", never "discard the rest".
 *
 * stdout only. The scan writes its notes to stderr and its document to stdout,
 * and mixing them would put prose through `JSON.parse`.
 */
export function runStreaming(
  cmd: string,
  args: string[],
  cwd: string,
  onLine: (line: string) => void,
  timeoutMs = 30_000,
  opts: {
    /** Extra environment for the child, merged over the parent's. */
    env?: NodeJS.ProcessEnv;
    /**
     * Called with each complete STDERR line, if given.
     *
     * stderr stays drained either way — see below. This hook exists for the
     * terminal cache, which the scan reports out of band precisely so stdout
     * stays byte-identical to a run without it.
     */
    onErrLine?: (line: string) => void;
  } = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      ...(opts.env ? { env: { ...process.env, ...opts.env } } : {}),
    });
    let buf = '';
    let settled = false;
    const timer = setTimeout(() => {
      // SIGKILL rather than SIGTERM: the scan is a bash script that spawns git,
      // and a TERM it traps or a child that ignores it would leave this promise
      // pending past the timeout it exists to enforce.
      child.kill('SIGKILL');
      if (!settled) { settled = true; reject(new Error(`timed out after ${timeoutMs}ms`)); }
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buf += chunk;
      // A chunk boundary falls wherever the OS put it, so the LAST fragment is
      // kept for the next chunk rather than parsed. Splitting on '\n' and
      // handing every piece onward would deliver half a JSON object as a line.
      let nl: number;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (line.trim()) onLine(line);
      }
    });
    // DRAINED EITHER WAY. Left unread, a chatty scan fills the pipe buffer and
    // blocks writing to stdout — the stream stalls for a reason that looks
    // nothing like its cause. With a handler the draining is done by reading
    // the lines rather than by discarding them; without one, discarded exactly
    // as before.
    if (opts.onErrLine) {
      let ebuf = '';
      child.stderr?.setEncoding('utf8');
      child.stderr?.on('data', (chunk: string) => {
        ebuf += chunk;
        let nl: number;
        while ((nl = ebuf.indexOf('\n')) !== -1) {
          const line = ebuf.slice(0, nl);
          ebuf = ebuf.slice(nl + 1);
          if (line.trim()) opts.onErrLine!(line);
        }
        // A scan that writes an unbounded stderr line must not grow this
        // forever. The notes are one short line per branch; anything past that
        // is not a note and is dropped rather than buffered.
        if (ebuf.length > 1 << 16) ebuf = '';
      });
    } else {
      child.stderr?.resume();
    }
    child.on('error', (err) => {
      clearTimeout(timer);
      if (!settled) { settled = true; reject(err); }
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      // The trailing fragment, if the scan wrote no final newline.
      if (buf.trim()) onLine(buf);
      if (settled) return;
      settled = true;
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited ${code}`));
    });
  });
}

/**
 * One plan merged into a pulse being assembled, replacing any earlier entry for
 * the same file.
 *
 * Keyed by `file` because that is the key every consumer already joins on —
 * `summariseFromPulse` and `worktreesFromPulse` both find a plan by basename.
 * Replacement rather than append keeps a re-scan of the same plan idempotent,
 * so a scan that emits a plan twice cannot double a card's slice count.
 */
export function mergePlan(plans: FleetReading['plans'], plan: FleetReading['plans'][number]): FleetReading['plans'] {
  const at = plans.findIndex((p) => p.file === plan.file);
  if (at === -1) return [...plans, plan];
  const next = plans.slice();
  next[at] = plan;
  return next;
}

/**
 * The summary a PARTIAL pulse can honestly state — counted from the plans that
 * have arrived, never carried over from the last complete scan.
 *
 * Recounted rather than reused for the reason the whole branch exists: a
 * summary describing 24 plans beside a `plans` array holding 3 is a measurement
 * of one thing presented as a measurement of another. The numbers here are
 * small and true; the previous scan's numbers were large and about a different
 * document.
 *
 * `blocked`, `deferred`, `waiting` and `prereq_missing` are counted the same way
 * the scan counts them, which is the one duplication this function accepts — see the note on `summarizeStuck`
 * for why counting FROM the rows beats tallying beside them: a partial pulse has
 * no other source, and deriving it here means it cannot disagree with the plans
 * it is derived from.
 */
export function partialSummary(plans: FleetReading['plans']): FleetReading['summary'] {
  let waves = 0, branches = 0, claimed = 0, eligible = 0, blocked = 0, deferred = 0;
  // BRANCH counters, beside the SLICE `blocked` above. A branch held by its
  // `waits:` annotation is in exactly one of these and in neither of the slice
  // tallies.
  let waiting = 0, prereqMissing = 0;
  for (const plan of plans) {
    for (const wave of plan.slices) {
      waves += 1;
      if (wave.verdict === 'blocked') blocked += 1;
      for (const b of wave.branches) {
        branches += 1;
        if (b.state === 'deferred') deferred += 1;
        else if (b.state === 'claimed') claimed += 1;
        else if (b.state === 'waiting') waiting += 1;
        else if (b.state === 'blocked') prereqMissing += 1;
        else if (b.state === 'open' && wave.verdict === 'eligible') eligible += 1;
      }
    }
  }
  // `host` is deliberately `unknown` here and not `ok`. This summary is built
  // from the plan lines that have ARRIVED, mid-stream, before the scan has
  // reported whether the host answered — and a partial pulse asserting `ok`
  // would be claiming evidence it does not have. `unknown` renders no notice,
  // which is what a reader who cannot yet be told anything should see.
  return {
    plans: plans.length, waves, branches, claimed, eligible, blocked, deferred,
    waiting, prereq_missing: prereqMissing,
    host: 'unknown' as const,
  };
}


/**
 * What an incoming pulse LOST relative to the cached one, or null if it lost
 * nothing.
 *
 * The success-path counterpart to the rule `refresh` already applies to
 * failure. A pulse that describes fewer plans or fewer branches than its
 * predecessor is not necessarily wrong — plans get delivered, branches get
 * merged — but it is the one shape that produces the reported flicker, so it
 * may not pass in silence.
 *
 * SET DIFFERENCE, NOT COUNTS, in both directions of the pair. Counts are
 * cheaper and were the alternative in the plan's Open Points; they are also
 * blind to the case where one plan arrives as another leaves, which nets to
 * zero while a row really did vanish. The names are what make the eventual
 * message worth reading, and computing them costs one pass over a handful of
 * strings on a 5 s timer.
 *
 * GROWTH IS NOT SHRINKAGE and produces null: a pulse that gained a plan and
 * lost nothing is simply a better answer. Only the losing side of the
 * difference is looked at.
 *
 * Pure, exported, and given both pulses rather than reading the cache, because
 * this is the whole judgment — everything around it is plumbing, and a judgment
 * that can only be exercised through an async refresh and a subprocess is a
 * judgment that does not get tested.
 */
/**
 * What the fleet stopped seeing, in the shape the payload carries.
 *
 * THE SHRINK IS A DOMAIN RULE, and the name argues against itself. It drops
 * nothing: `readingLoss` compares two consecutive readings and reports what the
 * second no longer holds. That is a statement about the ESTATE — *the scan used
 * to see these and does not now* — which is a question about a Plan and a
 * Branch, not about a payload's size.
 *
 * What stays here is the SHAPE, and `shrinkNote` in the view keeps the
 * sentence. Three layers, and each says less than the one below it: the rule
 * decides what was lost, this names the field the payload carries it in, and
 * the note composes what a reader sees.
 */
export function pulseShrink(
  previous: FleetReading | null,
  incoming: FleetReading,
  previousAt: number | null,
): PulseShrink | null {
  return readingLoss(previous, incoming, previousAt);
}

/**
 * Every remote branch carrying commits the default branch does not have.
 *
 * `git branch -r --no-merged origin/<main>` is the whole definition, and
 * `--no-merged` is the BOUND rather than an optimisation. A merged branch has
 * nothing outstanding — that is already the rule everywhere else on this board,
 * and it is what keeps this addition from growing with history instead of with
 * abandoned work. Walking every branch would satisfy every other assertion the
 * plan makes while adding a row for each one that already landed.
 *
 * Read on the SCAN's clock beside {@link branchAges}, for the reason every
 * git-derived fact here is: `rowsFromPulse` is the synchronous render path and
 * cannot spawn a process, so anything from a ref arrives as a map the caller
 * built.
 *
 * One `for-each-ref`-shaped process per scan, not one per branch — the same
 * cost `branchAges` pays, on the same timer.
 *
 * EMPTY ON FAILURE, and empty means *not looked at* rather than *nothing
 * unmerged*. The only thing that reads this set adds rows from it, so a failed
 * read renders the board exactly as it did before the field existed rather than
 * claiming a fleet with no outstanding work.
 */
async function unmergedBranches(opts: BuildBoardOptions, main: string): Promise<Set<string>> {
  const found = new Set<string>();
  try {
    const out = await run('git',
      // plot-ancestry: prefilter — it BOUNDS which branches get a loose row, and
      // it over-includes: a squash-merged branch is listed, gets its row, and
      // the row's own verdict comes from `pr.state === 'MERGED'` below. It
      // under-includes only where the tip is genuinely in main, which is landed
      // work with nothing outstanding.
      ['branch', '-r', '--no-merged', `origin/${main}`, '--format=%(refname:short)'],
      opts.repoRoot);
    for (const line of out.split('\n')) {
      const ref = line.trim();
      if (!ref) continue;
      // `origin/HEAD` is a SYMBOLIC ref, not a branch, and it resolves to the
      // default branch — which `--no-merged` cannot exclude because a symref is
      // not merged into itself. Left in, it renders a row named `HEAD` that no
      // reader can act on.
      if (!ref.startsWith('origin/') || ref === 'origin/HEAD') continue;
      const short = ref.slice('origin/'.length);
      if (!short || short === main) continue;
      found.add(short);
    }
  } catch {
    /* no refs readable — the set stays empty, and no row is added from it */
  }
  return found;
}

/**
 * Which of the unmerged branches carry nothing but empty `plot: claim` markers.
 *
 * The planless-branch loop in `rowsFromPulse` builds a row from the refs alone
 * and used to state `wip` for every one of them, so a claim-only branch no plan
 * names read `abandoned`. This is the reading that loop was missing: the same
 * definition the plan walk uses (`claimOnly` over `Refs.commitSubjects`), not a
 * second one.
 *
 * ONE `for-each-ref` FOR THE WHOLE SET, then a `commitSubjects` walk only for
 * a branch whose TIP subject is a claim marker. A claim-only branch's tip is
 * its claim marker, so no other branch can qualify, and the walk is bounded by
 * claims rather than by every unmerged branch.
 *
 * A BRANCH WHOSE WALK FAILED IS LEFT OUT, and out means *not read as a claim*,
 * which is the reading the loop gave every branch before this existed. The set
 * only ever adds the word `claimed`; it never says a branch has real work.
 */
async function claimOnlyBranches(
  opts: BuildBoardOptions,
  main: string,
  unmerged: ReadonlySet<string>,
): Promise<Set<string>> {
  const found = new Set<string>();
  if (unmerged.size === 0) return found;
  let listing = '';
  try {
    listing = await run('git',
      ['for-each-ref', '--format=%(refname:short)%09%(subject)', 'refs/remotes/origin'],
      opts.repoRoot);
  } catch {
    return found;
  }
  const refs = refsFor(opts);
  for (const line of listing.split('\n')) {
    const at = line.indexOf('\t');
    if (at < 0) continue;
    const ref = line.slice(0, at);
    if (!ref.startsWith('origin/') || !line.slice(at + 1).startsWith(CLAIM_SUBJECT_PREFIX)) continue;
    const branch = ref.slice('origin/'.length);
    if (!unmerged.has(branch)) continue;
    const range = await refs.commitSubjects(`origin/${main}..origin/${branch}`);
    if (range.ok && claimOnly(range.value)) found.add(branch);
  }
  return found;
}

/**
 * The version a release branch would ship, read from its own `package.json`.
 *
 * **Read, never derived** — see `AgentRow.version` for why that distinction is
 * the licence for this at all. Changesets consumes the `.changeset/*.md` files
 * and writes the bumped version into `package.json` **on the release branch**,
 * so the sum this board refuses to compute has already been computed by the
 * tool whose job it is. Verified 2026-08-20:
 * `origin/changeset-release/main:package.json` reads `2.7.0` where `main` reads
 * `2.6.0`.
 *
 * It is `readReleaseVersions` over the board's refs, the reader fleetd's scan
 * records, so the board and the snapshot answer from one rule. A branch is
 * absent where its root `package.json` is unreadable or names no version, and
 * where its root version equals the base branch's, which `releaseBranchVersion`
 * reads as already released (#3562). The row then names its PR number, which
 * is the honest fallback rather than an invented tag.
 */
export const releaseVersions = async (opts: BuildBoardOptions): Promise<Map<string, string>> => {
  // ONE READER WITH THE SNAPSHOT: `readReleaseVersions` is the path fleetd's
  // scan records, so the board and the snapshot cannot answer differently.
  const read = await readReleaseVersions(refsFor(opts));
  return new Map(read.ok ? Object.entries(read.value) : []);
};

/**
 * The plans of a pulse whose slices fleetd holds as `base-unreadable`.
 *
 * Reads each plan once through `planBaseFor`, which asks the shared reader
 * `readSliceBase`. A released plan is not read.
 *
 * @param opts - the board's options.
 * @param pulse - the pulse whose plans to read.
 * @returns the hold by plan file, as the pulse spells it. A plan whose base
 *   reads, that declares no `Base:`, or whose read failed (`unread`, or a plan
 *   file that does not read on its home) has no entry.
 */
export const planBaseHolds = async (
  opts: BuildBoardOptions,
  pulse: Pick<FleetReading, 'plans'>,
): Promise<Map<string, 'base-unreadable'>> => {
  const holds = new Map<string, 'base-unreadable'>();
  const refs = refsFor(opts);
  const store = planStoreShell({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir });
  const planDir = (await readConfigAsync(opts, 'Plan directory', 'docs/plans/')).trim() || 'docs/plans/';
  for (const plan of pulse.plans) {
    if (plan.phase === 'released') continue;
    const answer = await planBaseFor(refs, store, path.join(planDir, plan.file)).catch(() => null);
    if (answer?.kind === 'held') holds.set(plan.file, 'base-unreadable');
  }
  return holds;
};







/**
 * `gh api rate_limit` IS NOT ASKED, AND `graphqlResetMs` IS GONE WITH IT.
 *
 * Both existed to answer *when does the budget return?* from the free
 * rate-limit endpoint. Measured 2026-09-01, three consecutive uncached readings
 * against the same account and moment:
 *
 *     rate_limit says graphql=5000   response header says=0
 *
 * and again in a quiet moment with nothing rate-limited: `/rate_limit` reported
 * `graphql 5000/5000, used 0` while a real call's headers read
 * `X-Ratelimit-Remaining: 4854, Used: 146`. **146 calls spent, reported as
 * zero.** A reset read from that endpoint is a number about a bucket it cannot
 * see.
 *
 * The authority is now the headers on a real response, which
 * `plot_harvest_headers` reads into the budget record and `spend-rate` reports
 * back as `resetAt`. Free where the endpoint was metered, and right where it
 * was wrong.
 */










/**
 * How many of a branch's own recent runs to fetch.
 *
 * Small on purpose. The question the history answers is *has this branch been
 * failing, or did it just start* — decided by the last few runs, and the
 * 2026-08-17 case was decided by the previous one alone (green two minutes
 * before the `403`). A longer list costs the same call and gives a reader more
 * to scroll past.
 */
const RUN_HISTORY_LIMIT = 5;

/**
 * The most FAILING branches to ask about in one PR refresh.
 *
 * Each is a separate REST call, so this is the one place the new evidence can
 * cost real budget. Failing branches are rare by construction — a fleet with
 * twelve of them has a bigger problem than a missing history — and the cap
 * bounds the pathological case rather than the normal one.
 *
 * A branch past the cap gets an empty history, which renders as *unavailable*:
 * the same honest degradation Bitbucket already gets, and never a claim that a
 * branch has not failed before.
 */
const RUN_FETCH_MAX = 8;

/**
 * A branch's own recent CI runs, for the branches whose PR already reports a
 * failure — the third line of the evidence a `ci-failing` row carries.
 *
 * ONLY FOR FAILING BRANCHES, and that restriction is what makes this affordable.
 * The board exhausted a 5000/hour GraphQL budget on 2026-08-16 by asking a
 * cheap question too often; this asks an expensive question rarely, on the
 * PR timer (60 s) rather than the git one (5 s), and only where a failure has
 * already been observed. A fleet with nothing failing issues no calls at all.
 *
 * FAILURE IS SILENT AND EMPTY, never partial-looking. A host that cannot answer
 * (Bitbucket has no run listing, an old `gh` lacks the flags) leaves the branch
 * with no history, which the row renders as *unavailable* — the same rule every
 * other absent signal here follows. It must never read as *this branch has
 * never failed before*.
 */
/**
 * Whether a branch's host answer can still change in a way a reader is waiting
 * for — the question the board spends its budget on, and the one it does not.
 *
 * THE MEASUREMENT THIS EXISTS FOR, taken 2026-08-27 after the scan batching
 * (#486) landed: the scan reads 24.2 % CPU — 6.61 s of work inside ~24 s of
 * wall clock. It is no longer computing; it is waiting on GitHub. So the lever
 * left is not to compute faster and not to refresh less often, but to ask fewer
 * questions per pass.
 *
 * A DERIVATION, NEVER A RECORD. Every input is this pass's own: the pulse the
 * scan just produced from git, and the PR map the host just answered with. No
 * verdict is written down, so there is nothing for git to invalidate and no
 * second source of truth to drift — the property `PLOT_TERMINAL_CACHE` already
 * has, and the reason no second cache was added here. A persisted verdict would
 * be a cache git cannot reach, which is precisely what the plan rejects.
 *
 * MERGED, NEVER CLOSED. A merged PR reports `state: CLOSED` through some host
 * projections, and squash-merge leaves a branch permanently "ahead of main", so
 * ancestry cannot decide merge state either. Only an explicit `MERGED` is
 * merged; a PR closed WITHOUT merging is a branch someone may still be waiting
 * on, and reading it as terminal would quietly stop reporting its CI.
 *
 * ABSENT IS NOT TERMINAL. A branch no plan mentions, or a pulse that has not
 * arrived yet, is watched. The board must never mistake *not known to be
 * finished* for *finished* — the rule every other absent signal here follows.
 *
 * @param branch the branch name, as the pulse and the PR head both spell it
 * @param pulse the scan's latest complete answer, or null before the first one
 * @param pr the branch's PR as the host reports it, or undefined where none is
 */
export function branchIsWatched(
  branch: string, pulse: FleetReading | null, pr: PrRecord | undefined,
): boolean {
  // The PR side: landed work cannot change. `MERGED` only — see above.
  if (pr && pr.state === 'MERGED') return false;
  // The plan side: `delivered` and `released` are the terminal phases, the same
  // pair `classify` treats as *nothing would move this row*. Read from the
  // pulse, which is re-derived from git every pass.
  if (pulse) {
    for (const plan of pulse.plans) {
      const phase = plan.phase.toLowerCase();
      if (phase !== 'delivered' && phase !== 'released') continue;
      for (const wave of plan.slices) {
        if (wave.branches.some((b) => b.branch === branch)) return false;
      }
    }
  }
  return true;
}

export async function refreshRuns(
  opts: BuildBoardOptions,
  entry: CacheEntry,
  prs: Map<string, PrRecord>,
  build?: BuildPort,
): Promise<void> {
  // RESOLVED HERE WHERE NOBODY PASSED ONE, and it cannot be a default parameter
  // because choosing the connector means reading the `CI` key — a call, not a
  // constant. `refreshPrs` binds one for the whole pass and hands it down; this
  // path is for a caller with no pass around it.
  const ci = build ?? (await buildPortFor(opts));
  const runs = new Map<string, StuckRun[]>();
  const candidates = [...prs.entries()].filter(([, pr]) => pr.checks === 'failing');
  // WHAT A READER IS WATCHING, and nothing else. Applied BEFORE the cap, so the
  // eight slots go to branches whose answer can still move rather than being
  // spent on landed work — a fleet with nine merged failures and one live one
  // would otherwise fill the cap with history nobody is waiting on and render
  // the live branch's as *unavailable*.
  //
  // Re-derived here on every pass and stored nowhere. See `branchIsWatched`.
  const failing = candidates
    .filter(([branch, pr]) => branchIsWatched(branch, entry.pulse, pr))
    .slice(0, RUN_FETCH_MAX);
  // SKIPPING THE QUESTION MUST NOT DROP THE ANSWER. `runs` is rebuilt from
  // scratch each pass, so a branch this pass declines to ask about would lose a
  // history it already had — and a row losing a line it carried a minute ago
  // reads as the branch changing rather than as a fetch being skipped. That is
  // the same rule the catch below states for a failed fetch; a skipped one is
  // not a worse case than a failed one.
  const asked = new Set(failing.map(([branch]) => branch));
  for (const [branch] of candidates) {
    if (asked.has(branch)) continue;
    const previous = entry.runs.get(branch);
    if (previous) runs.set(branch, previous);
  }
  for (const [branch] of failing) {
    try {
      // THE SLOT IS THE GIT HOST'S, AND IT IS TAKEN ONLY WHERE THE ACCOUNT IS
      // SHARED. `withHostSlot` bounds concurrency against the account
      // `entry.prAccount` names, which is the git host's — right for GitHub
      // Actions, whose runs are read through the same token and the same
      // window, and wrong for any CI system with its own. A Jenkins call held
      // behind a GitHub slot would wait on a budget it never spends.
      const shared = ci.system() === 'github-actions';
      const ask = () => ci.runs(branch, RUN_HISTORY_LIMIT);
      const answer = shared ? await withHostSlot(entry, ask) : await ask();
      // `unaskable` IS NOT A FAILURE AND NOT AN EMPTY HISTORY. A repository
      // with no CI has no runs to lose, so it keeps nothing and shows nothing —
      // where a fetch that BROKE keeps the last good history below, because a
      // row losing a line it had a minute ago reads as the branch changing.
      if (!answer.ok && answer.why === 'unaskable') continue;
      if (!answer.ok) throw new Error('runs unavailable');
      // The adapter parses and normalizes; `BuildRun` and `StuckRun` are the
      // same four fields, so the copy below is a widening from readonly rather
      // than a second mapping. The JSON parse that used to sit here is the
      // adapter's, which is the whole move: a controller reading `--json`
      // output is a controller holding the host's wire format.
      const list: StuckRun[] = answer.value.map((r) => ({
        workflow: r.workflow,
        conclusion: r.conclusion,
        startedAt: r.startedAt,
        url: r.url,
      }));
      if (list.length > 0) runs.set(branch, list);
    } catch {
      // One branch's history is unavailable; the other two evidence lines
      // stand. Its LAST GOOD history is kept below rather than dropped — the
      // same rule the PR map and the pulse follow, and for the same reason: a
      // row losing a line it had a minute ago looks like the branch changing
      // rather than like a fetch failing.
      const previous = entry.runs.get(branch);
      if (previous) runs.set(branch, previous);
    }
  }
  entry.runs = runs;
}

/**
 * Every plan's parsed metadata, read from `origin/<default>` rather than the
 * local checkout, plus the open draft plans — the single source `ticketPlansOf`,
 * `ticketLaneData` and `idea.ts`'s `referencedIssues` all call.
 *
 * A LOCAL CHECKOUT GOES STALE THE MOMENT A PLAN MERGES. Reading the working
 * tree answered "which plans name this issue" from whatever the worktree last
 * fetched, which can sit behind `origin/<default>` by any number of commits —
 * measured 2026-11-01: a plan 10 commits ahead of the checkout read as
 * unplanned. Resolving the default branch and listing/reading its tree answers
 * from the ref the Delivery tab already trusts.
 *
 * ONE LISTING, ONE BATCHED READ. `refs.listBlobs` is one `git ls-tree`;
 * `refs.readBlobs` is one `git cat-file --batch` over every blob the listing
 * named — the same pair `readPlansFromRef` (`board.ts:716`) uses, and the same
 * byte-length framing its own comment documents. `plot-plan-meta.sh` takes file
 * paths, not blobs, so every blob plus every open draft plan (`draftPlanFiles`)
 * is staged to one scratch directory before the single `planMeta` call.
 *
 * CACHED ON CONTENT, NEVER ON A REF NAME OR A CLOCK. Measured 2026-11-01 on
 * this machine: the working-tree parse this replaces took 598-673 ms for 623
 * plans, not the 132 ms a stale comment here once claimed for 59 — that figure
 * was never re-measured against this repo's current plan count. `ls-tree` +
 * `cat-file --batch` cost 63 ms for 623 blobs (7.5 MB); parsing the staged
 * blobs costs ~780 ms, slower than the stale figure, which is why a repeat read
 * at the same content MUST be a cache hit rather than a re-parse. Each plan is
 * held per blob: the key is the blob oid, the file's basename, a hash of
 * `plot-plan-meta.sh` and the `Tracker` config value (`parsePlanMetaFiles`).
 * An edit to one plan re-parses that plan only. Never a ref name, which would
 * hide a fast-forward, and never a TTL, which would serve a stale answer inside
 * its own window.
 *
 * NO REMOTE, NO FETCH YET: falls back to the working tree's plan directory —
 * `plan-walk-estate.ts:71-73`'s existing rule for the same situation, reused
 * rather than reinvented.
 *
 * NULL ON ANY FAILURE, NEVER AN EMPTY LIST. An unresolved ref, a listing or
 * blob-read or parse failure all answer null: an empty array would mean "no
 * plan references anything", which would surface every tracked issue as
 * unplanned. Every existing caller's null branch is unchanged.
 *
 * KEEPS Released, Rejected and Superseded plans. The pulse drops Released
 * plans for a reason that does not apply here — the pulse holds release scope,
 * this helper holds every decision ever made about an issue — so this helper
 * reads no pulse at all.
 *
 * @param opts - the board's repo root and scripts directory.
 * @param entry - the cache entry holding `ideaPlans` and `prs`, or undefined.
 * @param refEntries - the refs fleetd's snapshot read, where the board serves
 *   from it: the reads are keyed by those oids, and no `for-each-ref` runs.
 * @returns one record per plan, or null when the plans cannot be read or a
 *   line fails the schema — which is not a claim that nothing is planned.
 */
export async function planMetasAtDefault(
  opts: BuildBoardOptions,
  entry?: Pick<CacheEntry, 'ideaPlans' | 'prs'>,
  refEntries?: readonly RefState[],
): Promise<PlanMeta[] | null> {
  const refs = (await heldRefsFor(opts, refEntries)).refs;
  const planDir = await planDirectory(scriptsFor(opts));
  const defaultBranch = await defaultBranchOf(opts, refs);
  const resolved = await refs.resolve(`origin/${defaultBranch}`);
  if (!resolved.ok || resolved.value === '') {
    return planMetasFromWorkingTree(opts, planDir, entry);
  }
  // The union of the state ref and the default branch, the state ref winning per path.
  const stateBranch = await readConfigAsync(opts, 'State branch', '');
  const listing = await listRecordBlobs(refs, { stateBranch, defaultBranch }, resolved.value, planDir);
  if (!listing.ok) return null;
  const plans = listing.value.filter(
    (blob) => (blob.mode === '100644' || blob.mode === '100755') && blob.path.endsWith('.md'),
  );
  const blobs = plans.length === 0
    ? { ok: true as const, value: new Map<string, string>() }
    : await refs.readBlobs(plans.map((blob) => blob.sha));
  if (!blobs.ok) return null;
  const scratch = makeStageDir('plot-default-plans-');
  let draft: { dir: string | null; files: string[] } = { dir: null, files: [] };
  try {
    draft = await draftPlanFiles(planDir, entry, refs);
    // One subdirectory per blob keeps the real basename: `plot-plan-meta.sh`
    // reports the path it was given, and `ticketPlansOf` matches that
    // basename against the pulse's `file`. A blob's file is written only when
    // the parser is about to read it, so a plan already held costs no write.
    const files: Array<{ path: string; name: string; blobId: string | null }> = [];
    const content = new Map<string, string>();
    for (const plan of plans) {
      const text = blobs.value.get(plan.sha);
      if (text === undefined) continue;
      const target = path.join(scratch, String(files.length), path.basename(plan.path));
      content.set(target, text);
      files.push({ path: target, name: path.basename(plan.path), blobId: plan.sha });
    }
    for (const file of draft.files) {
      let id: string | null = null;
      try { id = blobIdOfBytes(fs.readFileSync(file)); } catch { /* unreadable: parsed, not held */ }
      files.push({ path: file, name: path.basename(file), blobId: id });
    }
    try {
      return await parsePlanMetaFiles(opts, files, (paths) => {
        for (const target of paths) {
          const text = content.get(target);
          if (text === undefined) continue;
          fs.mkdirSync(path.dirname(target));
          fs.writeFileSync(target, text);
        }
      });
    } catch {
      return null;
    }
  } finally {
    removeStageDir(scratch);
    if (draft.dir) removeStageDir(draft.dir);
  }
}

/**
 * The working-tree fallback for {@link planMetasAtDefault}, used only where
 * `origin/<default>` cannot be resolved — no remote, never fetched. The same
 * working-tree read the function this replaced always made, kept for exactly
 * that one situation rather than reinvented; see `plan-walk-estate.ts:71-73`
 * for the analogous rule in the domain's estate walk.
 */
async function planMetasFromWorkingTree(
  opts: BuildBoardOptions,
  planDir: string,
  entry: Pick<CacheEntry, 'ideaPlans' | 'prs'> | undefined,
): Promise<PlanMeta[] | null> {
  const dir = path.join(opts.repoRoot, planDir);
  let files: string[];
  try {
    files = fs.readdirSync(dir)
      .filter((f) => f.endsWith('.md'))
      .map((f) => path.join(dir, f))
      .filter((f) => {
        try { return fs.statSync(f).isFile(); } catch { return false; }
      });
  } catch {
    return null; // no plan directory to read — not a claim that nothing is planned
  }
  const scratch = await draftPlanFiles(planDir, entry, refsFor(opts));
  try {
    files.push(...scratch.files);
    if (files.length === 0) return [];
    const metas: PlanMeta[] = [];
    try {
      const answer = await scriptsFor(opts).planMeta(files);
      if (!answer.ok) return null;
      for (const line of answer.value.split('\n')) {
        if (!line.trim()) continue;
        metas.push(PlanMetaSchema.parse(JSON.parse(line)));
      }
    } catch {
      return null;
    }
    return metas;
  } finally {
    if (scratch.dir) removeStageDir(scratch.dir);
  }
}

/**
 * The plans that name each ticket, keyed by issue key, with the slice counts
 * {@link ticketPhase} needs.
 *
 * The merged count is read from the pulse the plan rows use (`entry.pulse`,
 * then `entry.lastComplete` for a plan a partial pulse lacks): a branch whose
 * state is `merged`. A plan the pulse does not hold gets `merged: null`, which
 * the rule words as `in progress` with no count — an absent reading is not zero.
 *
 * @param opts - the board's repo root and scripts directory.
 * @param entry - the cache entry holding the pulses, `ideaPlans` and `prs`.
 * @param refEntries - the refs fleetd's snapshot read, where the board serves from it.
 * @returns the plans per issue key, or null when the plans cannot be read.
 */
async function ticketPlansOf(
  opts: BuildBoardOptions,
  entry: Pick<CacheEntry, 'ideaPlans' | 'prs' | 'pulse' | 'lastComplete' | 'planMetas'>,
  refEntries?: readonly RefState[],
): Promise<Map<string, TicketPlan[]> | null> {
  const metas = await planMetasAtDefault(opts, entry, refEntries);
  if (metas === null) return null;
  entry.planMetas = metas;
  return ticketPlansOver(entry, metas);
}

/**
 * The plans that name each ticket, from plan records the caller read.
 *
 * @param entry - the cache entry holding the pulses.
 * @param metas - the plans at the default branch and the open draft plans.
 * @returns the plans per issue key.
 */
const ticketPlansOver = (
  entry: Pick<CacheEntry, 'pulse' | 'lastComplete'>,
  metas: readonly PlanMeta[],
): Map<string, TicketPlan[]> => {
  const byIssue = new Map<string, TicketPlan[]>();
  for (const meta of metas) {
    const issues = meta.issues;
    if (issues.length === 0) continue;
    const base = path.basename(meta.file);
    const held = entry.pulse?.plans.find((p) => p.file === base) ?? entry.lastComplete?.plans.find((p) => p.file === base);
    const branches = meta.slices.flatMap((w) => w.branches).filter((b) => !b.deferred);
    const merged = held === undefined
      ? null
      : branches.filter((b) => held.slices.some((w) => w.branches.some((x) => x.branch === b.branch && x.state === 'merged'))).length;
    const plan: TicketPlan = {
      slug: planSlug(meta.file),
      title: meta.title || planSlug(meta.file),
      story: meta.story,
      state: meta.phase.toLowerCase(),
      total: branches.length,
      merged,
    };
    for (const n of issues) {
      const key = issueKey(n);
      byIssue.set(key, [...(byIssue.get(key) ?? []), plan]);
    }
  }
  return byIssue;
};

/**
 * The `/api/fleet` plan index — every plan at the default branch, keyed by
 * slug, with its file and the tracker issues its `Issue:` field names.
 *
 * Reads the same `planMetasAtDefault` call `ticketPlansOf` already makes, so
 * this adds no parser run of its own — see the plan's Decisions section on
 * why a second read here would silently diverge from `ticketPlansOf`'s
 * answer. The slug is derived from `meta.file` the way `board.ts`'s
 * `planSlug` does — basename first, then the date prefix stripped — because
 * `PlanMeta` carries no slug field of its own, and `meta.file` is not always
 * repo-relative: `planMetasAtDefault`'s working-tree fallback (no
 * `origin/<default>` to resolve) reports the absolute staged path
 * `plot-plan-meta.sh` was given, where the default-branch path reports a
 * repo-relative blob path. Stripping the basename first makes both agree.
 *
 * @param opts - the board's repo root and scripts directory.
 * @param entry - the cache entry holding `ideaPlans` and `prs`.
 * Each entry also carries the plan's phase in lower case, its `Type:` value as
 * read, and the names of the slices that hold at least one non-deferred
 * branch, in document order.
 *
 * @returns the plan index keyed by slug, or null when the plans cannot be read.
 */
async function fleetPlanIndexOf(
  opts: BuildBoardOptions,
  entry: Pick<CacheEntry, 'ideaPlans' | 'prs' | 'planMetas'>,
): Promise<Record<string, FleetPlanEntry> | null> {
  const metas = await planMetasAtDefault(opts, entry);
  if (metas === null) return null;
  entry.planMetas = metas;
  const plans: Record<string, FleetPlanEntry> = {};
  for (const meta of metas) {
    const base = path.basename(meta.file, '.md');
    const slug = base.replace(/^\d{4}-\d{2}-\d{2}-/, '');
    plans[slug] = {
      file: meta.file,
      issues: meta.issues.map(issueKey),
      phase: meta.phase.toLowerCase(),
      type: meta.type,
      slices: meta.slices.filter((s) => s.branches.some((b) => !b.deferred)).map((s) => s.name),
    };
  }
  return plans;
}

/**
 * The plans of open `idea/` PRs, written out so the plan parser can read them.
 *
 * A plan under review lives on its `idea/<slug>` branch and reaches the plan
 * directory only when the plan PR merges, so the directory read alone misses the
 * issue it names. The branches are the ones the board already shows as draft
 * plan rows: `entry.ideaPlans` (branch to plan file) that also hold an open PR in
 * `entry.prs`. Each plan is read at its ref with one `git show` and copied to a
 * temp directory, because `planMeta` takes file paths.
 *
 * A branch whose plan cannot be read is skipped; the other plans still count.
 *
 * @param planDir - the configured plan directory, relative to the repo root.
 * @param entry - the cache entry holding `ideaPlans` and `prs`, or undefined.
 * @param refs - the ref reader the draft branches are read through.
 * @returns the files written and their directory, which the caller removes.
 */
async function draftPlanFiles(
  planDir: string,
  entry: Pick<CacheEntry, 'ideaPlans' | 'prs'> | undefined,
  refs: Refs,
): Promise<{ dir: string | null; files: string[] }> {
  const files: string[] = [];
  if (!entry?.prs) return { dir: null, files };
  let dir: string | null = null;
  for (const [branch, file] of entry.ideaPlans) {
    if (!entry.prs.has(branch)) continue;
    const raw = await draftPlanText(refs, branch, planDir, file);
    if (!raw) continue;
    dir ??= makeStageDir('plot-draft-plans-');
    // One subdirectory per plan keeps the real basename, which `ticketPlansOf`
    // cuts the slug from.
    const target = path.join(dir, String(files.length), path.basename(file));
    fs.mkdirSync(path.dirname(target));
    fs.writeFileSync(target, raw);
    files.push(target);
  }
  return { dir, files };
}

/**
 * A draft plan's text at its branch tip, read as the tree listing and blob read
 * the default-branch plans use, so both answer from the walk cache by object id.
 *
 * @param refs - the ref reader.
 * @param branch - the draft branch, without the remote prefix.
 * @param planDir - the configured plan directory.
 * @param file - the plan's file name inside `planDir`.
 * @returns the text, or `''` where the file or the branch cannot be read.
 */
const draftPlanText = async (refs: Refs, branch: string, planDir: string, file: string): Promise<string> => {
  const listing = await refs.listBlobs(`origin/${branch}`, planDir);
  if (!listing.ok) return '';
  const wanted = path.posix.join(planDir, file).replace(/^\.\//, '');
  const blob = listing.value.find((b) => b.path === wanted);
  if (blob === undefined) return '';
  const read = await refs.readBlobs([blob.sha]);
  return read.ok ? read.value.get(blob.sha) ?? '' : '';
};

/** What `ticketLane` needs beyond the rows themselves, read from the cache without a new tracker call. */
export interface TicketLaneData {
  /** The open rows the last read left, unfiltered. */
  readonly open: readonly IssueIndexRow[];
  /** The closed rows of the last {@link ISSUE_INDEX_CLOSED_DAYS} days, unfiltered. */
  readonly closed: readonly IssueIndexRow[];
  /** The plans naming each issue key, or null where the plans could not be read. */
  readonly plans: ReadonlyMap<string, readonly TicketPlan[]> | null;
  /** Whether the connector's `statusCategory` is stated rather than derived — true only for Jira. */
  readonly categoryStated: boolean;
  /** How this repository's issue source writes assignees, or null where it cannot be determined. */
  readonly ticketSource: TicketSource | null;
  /** The declared `People` spellings. */
  readonly directory: PersonDirectory;
}

/**
 * The open and closed issue rows the board's cache already holds, for the
 * Discovery tab's ticket lanes — reads the SAME cache entry `buildFleet` and
 * `refreshIssues` fill, and asks the tracker nothing itself.
 *
 * Null wherever `entry.issueSets` is null: before the first read, or where the
 * read source is `nobody`. The caller renders no ticket lanes in that case,
 * the same way a cold `/api/fleet` renders no inbox.
 *
 * @param opts - the board's repo root and scripts directory.
 * @returns the rows and readings `ticketLane`/`doneTickets` need, or null.
 */
export async function ticketLaneData(opts: BuildBoardOptions): Promise<TicketLaneData | null> {
  const entry = ensureCache(opts);
  if (entry.issueSets === null) return null;
  // ON `snapshot`, THE PLANS COME FROM fleetd'S READINGS: the default-branch
  // plans and the branch plans whose branch has an open PR. No ref listing,
  // no blob read and no parse.
  const served = await boardInputsToServe(opts);
  const plans = served === null ? await ticketPlansOf(opts, entry) : ticketPlansOver(entry, ticketMetasFrom(served.inputs, entry));
  const declared = await scriptsFor(opts).config('Tracker', '');
  const source = issueSource({
    declared: declared.ok ? declared.value : '',
    gitHost: entry.backend ?? '',
    listers: TRACKER_LISTERS,
    hosts: HOST_ISSUE_LISTERS,
  });
  return {
    ticketSource: ticketSourceOf(source, entry.backend ?? '', TICKET_SOURCES),
    directory: await people(opts),
    open: entry.issueSets.rows ?? [],
    closed: entry.issueSets.closed?.rows ?? [],
    plans,
    categoryStated: entry.issueConnector === 'jira',
  };
}

/**
 * The `releases` of the open and closed rows the issue index holds, for the release line.
 *
 * @param sets - the cache's issue sets.
 * @returns null where no open rows were read; `closed` is null where no closed read has answered.
 */
export const releaseTicketsOf = (sets: IssueSets | null): ReleaseTickets | null => {
  if (sets === null || sets.rows === undefined) return null;
  const pick = (rows: readonly IssueIndexRow[]) => rows.map((r) => (r.releases === undefined ? {} : { releases: r.releases }));
  const closed = sets.closed?.rows;
  return {
    open: pick(sets.rows),
    closed: closed === undefined ? null : pick(closed),
    closedComplete: sets.closed?.complete === true,
    closedSince: sets.closed?.since ?? null,
  };
};

/** What `GET /api/issues/closed` answers. */
export interface IssuesClosedReading {
  /** The closed rows the read returned, or the last cached answer. */
  readonly rows: readonly IssueIndexRow[];
  /** Whether a `plot-host.sh`/tracker call was spent answering this request. */
  readonly asked: boolean;
  /** Set only where nothing can be asked at all — `issueAbsence`'s text. */
  readonly absence: string | null;
}

/** This route's own last answer, keyed by repo — separate from `entry.issueSets.closed`, which an ordinary issue pass caps at {@link ISSUE_INDEX_OPEN_LIMIT} rather than this route's 1000. */
const closedAnswers = new Map<string, { at: number; requests: number; rows: readonly IssueIndexRow[] }>();

/** The wait this route's own last read met, keyed by repo; it lives in memory and no file records it. */
const closedBackoffs = new Map<string, { until: number; reason: string }>();

/**
 * The closed rows `GET /api/issues/closed` last kept for this repository.
 *
 * Asks nothing and reads no file: `/api/board?archived=1` lanes these rows
 * with the toggle on, so the 30 s poll never reaches the host.
 *
 * @param opts - the board's repo root and scripts directory.
 * @returns the kept rows, or null where the route has not answered yet.
 */
export const keptClosedRows = (opts: BuildBoardOptions): readonly IssueIndexRow[] | null =>
  closedAnswers.get(cacheKey(opts))?.rows ?? null;

/** What the issue gate says about the next closed read: its spend, and a wait it holds. */
interface IssueGate {
  readonly requests: number;
  readonly backoffUntil: number | null;
  /** The reason the gate's last read failed, where it recorded one. */
  readonly reason: string | null;
}

/**
 * The cadence the issue gate last spent, read without asking the host.
 *
 * Where the fleet owns the reads ({@link fleetOwnsPrs}), the gate is the one
 * `issues.json` holds, and only a file whose `source` is this repository's own
 * `issueSource` reading counts: a file written for another source says nothing
 * about this one, and a missing file leaves the gate at no spend and no wait.
 * With no fleet the gate is the board's own {@link CacheEntry}.
 *
 * @param opts - the board's repo root and scripts directory.
 * @param entry - the board's cache entry.
 * @param ask - the source this repository's issues are read from.
 * @returns the gate's request count, live wait and last failure reason.
 */
const issueCadence = async (
  opts: BuildBoardOptions,
  entry: CacheEntry,
  ask: 'tracker' | 'git-host',
): Promise<IssueGate> => {
  if (await fleetOwnsPrs(opts)) {
    const held = await issueStoreFor(opts.repoRoot).read();
    if (held.ok && held.value !== null && held.value.source === ask) {
      return {
        requests: held.value.requests,
        backoffUntil: held.value.backoffUntil,
        reason: held.value.answer === 'failed' ? (held.value.reason ?? null) : null,
      };
    }
    return { requests: 0, backoffUntil: null, reason: null };
  }
  return {
    requests: entry.issueRequests,
    backoffUntil: entry.issueBackoffUntil,
    reason: entry.issueSets?.answer === 'failed' ? (entry.issueSets.reason ?? null) : null,
  };
};

/** The sentence a held wait gives where no closed row is kept. */
const waitSentence = (reason: string | null, until: number): string =>
  `Closed issues are not listed: ${reason ?? 'the tracker named a wait'}. The next read opens at ${new Date(until).toISOString()}.`;

/**
 * Answers `GET /api/issues/closed`: up to 1000 closed issues, asked of the
 * tracker directly rather than through the issue gate's smaller cache.
 *
 * Request-driven, never polled: this function is the one place that may call
 * `tracker.issueListClosed` for this route, and the route handler is its only
 * caller. A call inside the cadence window answers from {@link closedAnswers}
 * and spends nothing; `asked: false` says so.
 *
 * The window is `max(issueIntervalMs(requests), issueIntervalMs(p))`: the larger
 * of what the issue gate's last pass spent and what this route's last read
 * spent. A live wait holds regardless of the window, whether the issue gate
 * holds it (`backoffUntil`, read from `issues.json` under a fleet and from the
 * cache entry otherwise) or this route's own last read met it
 * ({@link closedBackoffs}). With nothing kept, a held wait answers `absence`
 * with its reason and `rows: []`. A read that fails keeps the earlier rows,
 * answers its reason as `absence` where nothing is kept, and holds its own wait:
 * the one the host named, else one issue interval.
 *
 * @param opts - the board's repo root and scripts directory.
 * @returns the closed rows, whether this call spent a host request, and the absence sentence.
 */
export async function issuesClosedReading(opts: BuildBoardOptions): Promise<IssuesClosedReading> {
  const entry = ensureCache(opts);
  const declared = await scriptsFor(opts).config('Tracker', '');
  const source = issueSource({
    declared: declared.ok ? declared.value : '',
    gitHost: entry.backend ?? '',
    listers: TRACKER_LISTERS,
    hosts: HOST_ISSUE_LISTERS,
  });
  if (source.ask === 'nobody') {
    return { rows: [], asked: false, absence: issueAbsence(source.reason) };
  }

  const key = cacheKey(opts);
  const cached = closedAnswers.get(key) ?? null;
  const gate = await issueCadence(opts, entry, source.ask);
  const now = Date.now();
  const own = closedBackoffs.get(key) ?? null;
  const holds = [
    gate.backoffUntil !== null && gate.backoffUntil > now ? { until: gate.backoffUntil, reason: gate.reason } : null,
    own !== null && own.until > now ? { until: own.until, reason: own.reason } : null,
  ].filter((hold): hold is { until: number; reason: string | null } => hold !== null);
  if (holds.length > 0) {
    const last = holds.reduce((a, b) => (b.until > a.until ? b : a));
    return {
      rows: cached?.rows ?? [],
      asked: false,
      absence: cached === null ? waitSentence(last.reason, last.until) : null,
    };
  }
  if (cached !== null) {
    const window = Math.max(issueIntervalMs(gate.requests), issueIntervalMs(cached.requests));
    if (now - cached.at < window) {
      return { rows: cached.rows, asked: false, absence: null };
    }
  }

  const context = { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir };
  const gitHost = entry.backend ?? '';
  const tracker = trackerForIssues(declared.ok ? declared.value : '', gitHost, context);
  // No lower bound — the route answers every closed issue the tracker holds,
  // unlike the issue gate's own {@link ISSUE_INDEX_CLOSED_DAYS}-day window.
  const since = new Date(0).toISOString();
  const said = await tracker.issueListClosed(since, 1000);
  if (!said.ok) {
    const failure = closedOutcomeOf(said, undefined, since, new Date(now).toISOString(), tracker.lastRefusal(), Date.now());
    const reason = failure.error ?? 'the closed issue read failed and said nothing';
    // A failed read holds its own wait: the one the host named, else one issue interval.
    closedBackoffs.set(key, { until: Date.now() + (failure.wait ?? issueIntervalMs(1)), reason });
    return { rows: cached?.rows ?? [], asked: true, absence: cached === null ? `Closed issues are not listed: ${reason}` : null };
  }
  closedBackoffs.delete(key);
  const rows = said.value.issues.map(issueIndexRowOf);
  closedAnswers.set(key, { at: now, requests: said.value.pages, rows });
  return { rows, asked: true, absence: null };
}

/**
 * The board's issue row for one issue index row.
 *
 * @param row - the issue index row.
 * @param now - epoch ms the age is measured from.
 * @returns the row as `IssueRowSchema` shapes it, with no owner resolved.
 */
const issueRowOf = (row: IssueIndexRow, now: number) => {
  const at = row.createdAt ? Date.parse(row.createdAt) : NaN;
  return {
    // A ticket, stated rather than left to the consumer's call site — see
    // `IssueRowSchema.kind`. Every one of the seven kinds arrives the same
    // way, which is what lets one row component read slot 2 from the data.
    kind: 'ticket' as const,
    number: issueKey(row.number),
    title: row.title,
    url: row.url,
    // Null rather than 0 where the host gave no date: 0 would claim the
    // issue was opened this instant.
    ageMinutes: Number.isNaN(at) ? null : Math.max(0, Math.round((now - at) / 60_000)),
    // The tracker's own word and the category it falls in — carried BOTH,
    // because neither substitutes for the other: the name is what a person
    // reads and the category is the stable vocabulary a board could decide
    // on. Passed through untouched, empty included; the tracker's `''` for a
    // state its own vocabulary has no word for is a fact, not a gap to fill.
    status: row.status ?? '',
    statusCategory: row.statusCategory ?? '',
    // The tracker's own logins or accounts assigned — [] where the tracker
    // states none, which `ticketsForReader` reads as "nobody's."
    assignees: row.assignees ?? [],
    // The tracker's own word, lowercased — `null` where it stated none.
    // Owner is NOT resolved here: this inbox read carries no `source`/
    // `directory`, and `null` says so honestly rather than guessing.
    type: typeOf(row.type),
    owner: null,
  };
};

/**
 * The inbox rows of a set of open issues: those no plan references, at most
 * {@link ISSUE_LIMIT}, in the order given.
 *
 * @param rows - the open issues, unfiltered.
 * @param referenced - the issue keys the plans name.
 * @param now - epoch ms the ages are measured from.
 * @returns the board's issue rows.
 */
const inboxOf = (rows: readonly IssueIndexRow[], referenced: ReadonlySet<string>, now: number) =>
  rows
    .filter((row) => !referenced.has(issueKey(row.number)))
    .slice(0, ISSUE_LIMIT)
    .map((row) => issueRowOf(row, now));

/**
 * The rows the Tickets section's scope groups read: every open and closed row
 * of `sets` whose key a plan names, whose title {@link isReviewIssueTitle}
 * or {@link isRefutedIssueTitle} accepts, or whose key `refuted` holds. No {@link ISSUE_LIMIT} cut applies.
 *
 * An open row comes first, and a closed row with the same key is left out.
 * Each row carries `complete` from the open set; a set with no `complete`
 * flag counts as complete.
 *
 * @param sets - the open and closed sets the last issue read left, or null.
 * @param plans - the plans naming each issue key, or null where unread.
 * @param refuted - the issue keys the cards' `refutedIssues` name.
 * @param now - epoch ms the ages are measured from.
 * @returns the rows, open ones first, each set in its own order; `[]` where `sets` is null.
 */
export const planTicketRowsOf = (
  sets: Pick<IssueSets, 'rows' | 'complete' | 'closed'> | null,
  plans: ReadonlyMap<string, readonly TicketPlan[]> | null,
  refuted: ReadonlySet<string>,
  now: number,
): PlanTicketRow[] => {
  if (sets === null) return [];
  const complete = sets.complete ?? true;
  const kept = (row: IssueIndexRow): boolean => {
    const key = issueKey(row.number);
    return plans?.has(key) === true || isReviewIssueTitle(row.title) || isRefutedIssueTitle(row.title) || refuted.has(key);
  };
  const seen = new Set<string>();
  const out: PlanTicketRow[] = [];
  const add = (rows: readonly IssueIndexRow[], state: 'open' | 'closed'): void => {
    for (const row of rows) {
      const key = issueKey(row.number);
      if (seen.has(key) || !kept(row)) continue;
      seen.add(key);
      out.push({ ...issueRowOf(row, now), state, complete });
    }
  };
  add(sets.rows ?? [], 'open');
  add(sets.closed?.rows ?? [], 'closed');
  return out;
};

/**
 * Records the issue keys the cards of one board build name in `refutedIssues`,
 * for {@link planTicketRowsOf} to keep on the next fleet payload.
 *
 * @param opts - the board's repo root and scripts directory.
 * @param keys - the issue keys, in any spelling {@link issueKey} accepts.
 */
export const recordRefutedIssues = (opts: BuildBoardOptions, keys: Iterable<string>): void => {
  ensureCache(opts).refutedIssues = new Set([...keys].map(issueKey));
};

/**
 * What WAITING ON YOU shows for one read: the domain's `waitingTickets`,
 * given the rows and inbox, the plans naming each ticket, the reader this process is, and
 * how this source names its assignees.
 *
 *
 * @param opts - the board's repo root and scripts directory.
 * @param rows - every open row this read holds, unfiltered by `referenced`.
 * @param plans - the plans naming each issue key; a row naming one shows the plan's phase.
 * @param source - how this read's tickets name their assignees, or `null`.
 * @param complete - whether `rows` is every open row, or the read's own cap stopped first.
 * @param inbox - the reader's own open tickets from a separate D23 inbox read,
 *   or `undefined` where no inbox read happened.
 * @param inboxAnswer - how that inbox read ended; `undefined` where unknown.
 * @returns the wire shape for `FleetShape.waiting`.
 */
const waitingOf = async (
  opts: BuildBoardOptions,
  rows: readonly IssueIndexRow[],
  plans: ReadonlyMap<string, readonly TicketPlan[]>,
  source: import('@plot-pm/domain').TicketSource | null,
  complete: boolean,
  inbox: readonly IssueIndexRow[] | undefined = undefined,
  inboxAnswer: InboxAnswer | undefined = undefined,
): Promise<FleetWaiting> => {
  const [who, directory] = await Promise.all([heldIdentity(opts), people(opts)]);
  return waitingOver({ hostUser: who.hostUser, gitEmail: who.gitEmail, directory }, rows, plans, source, complete, inbox, inboxAnswer);
};

/**
 * The wire shape for `FleetShape.waiting`, for a reader the caller already holds.
 *
 * @param reader - who is reading.
 * @param rows - the open rows the read returned.
 * @param plans - the plans naming each issue key.
 * @param source - how this read's tickets name their assignees, or `null`.
 * @param complete - whether `rows` is every open row.
 * @param inbox - the reader's own open tickets, or `undefined` where no inbox read happened.
 * @param inboxAnswer - how that inbox read ended; `undefined` where unknown.
 * @returns the wire shape for `FleetShape.waiting`.
 */
const waitingOver = (
  reader: Reader,
  rows: readonly IssueIndexRow[],
  plans: ReadonlyMap<string, readonly TicketPlan[]>,
  source: import('@plot-pm/domain').TicketSource | null,
  complete: boolean,
  inbox: readonly IssueIndexRow[] | undefined,
  inboxAnswer: InboxAnswer | undefined,
): FleetWaiting => {
  const result = waitingTickets(rows, inbox, reader, source, complete, plans, inboxAnswer);
  return {
    tickets: result.tickets.map((t) => ({
      kind: 'ticket' as const,
      number: t.number,
      title: t.title,
      url: t.url,
      ageMinutes: t.ageMinutes,
      status: t.status,
      statusCategory: t.statusCategory,
      assignees: [...t.assignees],
      type: t.type,
      owner: t.owner,
      ...(t.releases === undefined ? {} : { releases: [...t.releases] }),
      ...(t.planned === true ? { planned: true as const } : {}),
    })),
    shown: result.shown,
    hidden: result.hidden,
    unassigned: result.unassigned,
    assignedToOthers: result.assignedToOthers,
    unassignedKeys: [...result.unassignedKeys],
    assignedToOthersKeys: [...result.assignedToOthersKeys],
    complete: result.complete,
    notice: result.notice,
    source,
  };
};

/**
 * Records why the open-issue list cannot be asked, or clears the reason.
 *
 * The sentence and its kind move together, so a kind never outlives the
 * sentence it describes.
 *
 * @param entry - the cache entry the board serves the issue reading from.
 * @param absence - the sentence the board shows and its kind; `null` where the list can be asked.
 */
const recordIssueAbsence = (
  entry: CacheEntry,
  absence: { readonly sentence: string; readonly kind: IssueAbsenceKind } | null,
): void => {
  entry.issueAbsence = absence === null ? null : absence.sentence;
  entry.issueAbsenceKind = absence === null ? null : absence.kind;
};

/**
 * Open tracker issues no plan references — the board's inbox — read with no
 * fleet.
 *
 * Runs on the PR timer beside `refreshPrs`, behind its own gate
 * (`issueNextAt`). It reads the same rows the fleet's issue pass folds: up to
 * `ISSUE_INDEX_OPEN_LIMIT` open issues page by page, then the issues closed in
 * the last 14 days, then — unless the closed read itself failed —
 * {@link Tracker.issueListInbox}, the reader's own person-scoped read, mirroring
 * fleetd's {@link inboxOutcomeOf}. All three sets stay unfiltered on
 * `entry.issueSets`, and `issueRequests` counts the pages all three reads
 * spent. The inbox filter and the {@link ISSUE_LIMIT} cap apply only to
 * `entry.issues`; `entry.waiting` is given the inbox read's own rows, never
 * `entry.issueSets.rows` standing in for it.
 *
 * THE THREE OUTCOMES STAY APART, and the port is where they are decided: it
 * answers `unaskable` for a host with no issue listing at all, `failed` for an
 * attempt that broke, and `answered` only on a clean exit. This function maps
 * those three words onto its own three, and reads no exit code to do it. A
 * failed lookup KEEPS the last good list, the same rule `refreshPrs` follows —
 * a row vanishing on a fetch error looks like someone planned the issue.
 *
 * The list it keeps is that of the same connector only: rows of another
 * connector are cleared on a failed lookup. Rows installed from a matching
 * issue index count as rows of the index's connector.
 */
export async function refreshIssues(opts: BuildBoardOptions, entry: CacheEntry): Promise<void> {
  // Cleared on every call and set again only by `offlineIssueRowsInto`, below —
  // every other outcome (answered, memory-served, unsupported, nobody) has no
  // file age to show.
  entry.issueAt = null;
  // A DECLARED TRACKER IS NEVER ANSWERED BY THE GIT HOST IN ITS PLACE, and the
  // domain decides which source answers. `plot-host.sh issue-list` reaches
  // Jira itself where Jira is declared; a tracker no connector lists is not
  // asked at all, so no host call is spent on a list nobody can give.
  const declared = await scriptsFor(opts).config('Tracker', '');
  const source = issueSource({
    declared: declared.ok ? declared.value : '',
    gitHost: entry.backend ?? '',
    listers: TRACKER_LISTERS,
    hosts: HOST_ISSUE_LISTERS,
  });
  if (source.ask === 'nobody') {
    entry.issues = [];
    entry.issueAnswer = 'unsupported';
    entry.issueError = null;
    recordIssueAbsence(entry, { sentence: issueAbsence(source.reason), kind: source.absence });
    entry.waiting = null;
    return;
  }
  const startedAt = Date.now();
  const stamp = new Date(startedAt).toISOString();
  const context = { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir };
  const gitHost = entry.backend ?? '';
  const tracker = trackerForIssues(declared.ok ? declared.value : '', gitHost, context);
  const spent = await tracker.spender();
  const connector = spent.ok ? spent.value.connector : gitHost;
  // Rows of another connector are not this read's to keep. `kept` is null
  // where no read of this connector has answered in this process and no index
  // of it is installed.
  const kept = entry.issueConnector === connector ? entry.issueSets : null;
  entry.issueConnector = connector;
  entry.issueAccount = spent.ok ? spent.value.account : null;
  entry.issueRequests = 1;
  entry.issueNextAt = startedAt + issueIntervalMs(entry.issueRequests);
  entry.issueNextIsBackoff = false;
  entry.issueBackoffUntil = null;
  const said = await tracker.issueListOpen(ISSUE_INDEX_OPEN_LIMIT);
  // `unaskable` is the adapter saying THIS HOST CANNOT BE ASKED — a standing
  // fact, not an outage: a disabled tracker, or a `bb` with no issue command.
  // It clears any stale error and empties the list, because there is nothing
  // to keep and nothing failed. The adapter read the exit code; this reads the
  // word, and keeps the adapter's sentence as the reason the board shows.
  if (!said.ok && said.why === 'unaskable') {
    const reason = tracker.lastRefusal() ?? said.reason ?? '';
    entry.issues = [];
    entry.issueAnswer = 'unsupported';
    entry.issueError = null;
    recordIssueAbsence(entry, { sentence: issueAbsence(reason), kind: 'not-listed' });
    entry.issueSets = { answer: 'unsupported', at: stamp, failedAt: stamp, reason };
    entry.waiting = null;
    return;
  }
  recordIssueAbsence(entry, null);
  if (!said.ok) {
    const message = tracker.lastRefusal() ?? 'the issue read failed and said nothing';
    entry.issueAnswer = 'failed';
    entry.issueError = message; // `entry.issues` keeps its last good value on purpose
    // The kept rows, `complete`, `at` and closed set stay; the failure is recorded beside them.
    entry.issueSets = { ...(kept ?? { at: stamp }), answer: 'failed', failedAt: stamp, reason: message };
    const from = await offlineIssueRowsInto(opts, entry, kept, source.ask);
    // A failed poll clears the age and the rows together where the fallback
    // lands on neither memory nor the index — otherwise stale rows from an
    // earlier poll would sit under no age, or under an age from a source
    // that no longer matches. `'memory'` means `entry.issues` holds rows of
    // this connector and is left alone; `'index'` just set both; `'none'`
    // also covers an unreadable plan read with `kept` null, where
    // `entry.issues` holds rows of an earlier connector.
    if (from === 'none') {
      entry.issues = [];
      entry.issueAt = null;
    }
    entry.waiting = null;
    // The issue poll is the neighbour the PR refresh's backoff never reached.
    // A rate limit HERE must push the PR gate (`prNextAt`) out too — otherwise
    // the PR refresh re-fires on the ordinary cadence and spends the exhausted
    // budget to be refused again. The wait comes from the host's own message,
    // exactly as the PR refresh derives it.
    // AWAITED because #272 gave this a second shape: where the message carries
    // no reset, it asks the host for the real one and returns a Promise. The
    // synchronous paths still return a number, so the await costs a microtask
    // and buys the caller one type instead of two.
    const reaction = hostReaction(message, entry.prResetAt);
    applyReaction(entry, reaction);
    const backoff = waitOf(reaction);
    if (backoff !== null) {
      // Measured from NOW — the host's "wait 90 seconds" starts when it said so.
      entry.issueBackoffUntil = Date.now() + backoff;
      entry.issueNextAt = entry.issueBackoffUntil;
      entry.issueNextIsBackoff = true;
      // EXTEND-ONLY: never pull the gate in. A longer backoff the PR fetch set a
      // tick earlier is a floor the host named, and this poll's own ceiling has
      // no business shortening it — the same "more conservative only" rule
      // `prNextDueAt` follows.
      const due = prNextDueAt(Date.now(), backoff, Date.now(), entry.backend ?? '');
      if (due.at > entry.prNextAt) {
        entry.prNextAt = due.at;
        entry.prNextIsBackoff = due.hard;
      }
    }
    return;
  }
  // The closed read follows an answered open read, as in the fleet's pass, and
  // fails on its own: a failed closed read keeps the earlier closed set and
  // leaves the open rows and the inbox as the open read set them.
  const since = closedSince(startedAt);
  const closedRead = await tracker.issueListClosed(since, ISSUE_INDEX_OPEN_LIMIT);
  const closedRefusal = tracker.lastRefusal();
  const closedFinishedAt = Date.now();
  const outcome = closedOutcomeOf(closedRead, kept?.closed, since, stamp, closedRefusal, closedFinishedAt);
  // A closed read that failed outright (not merely unaskable) skips the inbox
  // read too, as fleetd's own pass does — its previous inbox rows and age stay.
  const closedRefused = !closedRead.ok && closedRead.why !== 'unaskable';
  let inboxOutcome = inboxSkipped(kept?.inbox, kept?.inboxAt, kept === null ? 'not-read' : kept.inboxAnswer);
  let finishedAt = closedFinishedAt;
  if (!closedRefused) {
    const inboxRead = await tracker.issueListInbox(ISSUE_INDEX_OPEN_LIMIT);
    finishedAt = Date.now();
    inboxOutcome = inboxOutcomeOf(inboxRead, kept?.inbox, kept?.inboxAt, stamp, tracker.lastRefusal(), finishedAt);
  }
  entry.issueRequests = said.value.pages + outcome.spent + inboxOutcome.spent;
  entry.issueNextAt = startedAt + issueIntervalMs(entry.issueRequests);
  const ends = [
    outcome.wait === null ? null : closedFinishedAt + outcome.wait,
    inboxOutcome.wait === null ? null : finishedAt + inboxOutcome.wait,
  ].filter((until): until is number => until !== null);
  if (ends.length > 0) {
    entry.issueBackoffUntil = Math.max(...ends);
    entry.issueNextAt = entry.issueBackoffUntil;
    entry.issueNextIsBackoff = true;
  }
  const rows = said.value.issues.map(issueIndexRowOf);
  entry.issueSets = {
    answer: 'answered',
    at: stamp,
    rows,
    complete: said.value.complete,
    closed: outcome.closed,
    ...(inboxOutcome.inbox === undefined ? {} : { inbox: inboxOutcome.inbox }),
    ...(inboxOutcome.inboxAt === undefined ? {} : { inboxAt: inboxOutcome.inboxAt }),
    ...(inboxOutcome.answer === undefined ? {} : { inboxAnswer: inboxOutcome.answer }),
  };
  const plans = await ticketPlansOf(opts, entry);
  entry.ticketPlans = plans;
  if (plans === null) {
    // The plans could not be read, so "which of these is unplanned" has no
    // answer. Reporting the unfiltered list would surface issues that ARE
    // planned; reporting none would claim the inbox is clear. Neither is known.
    entry.issueAnswer = 'failed';
    entry.issueError = 'plans could not be read, so no issue can be called unplanned';
    entry.waiting = null;
    return;
  }
  entry.issues = inboxOf(rows, new Set(plans.keys()), Date.now());
  entry.issueAnswer = 'answered';
  entry.issueError = null;
  const gitHostBackend = entry.backend ?? '';
  const ticketSource = ticketSourceOf(source, gitHostBackend, TICKET_SOURCES);
  entry.waiting = await waitingOf(opts, rows, plans, ticketSource, said.value.complete, inboxOutcome.inbox, inboxOutcome.answer);
}

const overlays = new WeakMap<CacheEntry, PrIndexStore>();

/** The store a fleet-less board folds into: reads fall through, writes stay in memory. */
const overlayFor = (opts: BuildBoardOptions, entry: CacheEntry): PrIndexStore => {
  const held = overlays.get(entry);
  if (held !== undefined) return held;
  const created = memoryOverlay(prStoreFor(opts.repoRoot));
  overlays.set(entry, created);
  return created;
};

const issueStores = new Map<string, IssueIndexStore>();

/** The two issue sets an issue index holds, without its cadence fields. */
const setsOf = (index: IssueIndex): IssueSets => ({
  answer: index.answer,
  at: index.at,
  ...(index.failedAt === undefined ? {} : { failedAt: index.failedAt }),
  ...(index.reason === undefined ? {} : { reason: index.reason }),
  ...(index.rows === undefined ? {} : { rows: index.rows }),
  ...(index.complete === undefined ? {} : { complete: index.complete }),
  ...(index.closed === undefined ? {} : { closed: index.closed }),
  ...(index.inbox === undefined ? {} : { inbox: index.inbox }),
  ...(index.inboxAt === undefined ? {} : { inboxAt: index.inboxAt }),
  ...(index.inboxAnswer === undefined ? {} : { inboxAnswer: index.inboxAnswer }),
});

/** The issue index store for a repo root, cached so its `git rev-parse` runs once. */
const issueStoreFor = (repoRoot: string): IssueIndexStore => {
  const held = issueStores.get(repoRoot);
  if (held !== undefined) return held;
  const created = issueIndexFile({ cwd: repoRoot });
  issueStores.set(repoRoot, created);
  return created;
};

/**
 * On a failed live issue read with no in-memory rows, loads `entry.issues`
 * from `issues.json` — the gap #2369 reports: a board started cold after an
 * outage shows an empty inbox while the fleet's index still holds the last
 * open-issue list.
 *
 * Reads only; `refreshIssueIndex` stays the one writer (CLAUDE.md, *A Decision
 * Reads The Index*). `issueAnswer` and `issueError` are left exactly as the
 * caller already set them — `failed`, so the next poll still asks the host —
 * and only `entry.issues` and `entry.issueAt` move here, together: `issueAt`
 * is set only once `issues` actually holds the rows it describes, so the two
 * never show a mismatched age and row set.
 *
 * `kept` carrying rows means a prior read already answered in this process:
 * {@link offlineIssueRows} keeps those over the file, which may be older or
 * from a process that has since restarted. On a `'memory'` decision,
 * `entry.issues` already holds those rows from the read that populated `kept`
 * — this function has nothing to move and reports `'memory'` so the caller
 * leaves `entry.issues` alone rather than clearing a value that is correct.
 *
 * Where the index would answer but the plans cannot be read, the result
 * depends on `kept`. `kept` not null means `entry.issues` holds rows of this
 * connector, from a read or an installed index of it: the result is
 * `'memory'`, and those rows stay under the failure line with no file age.
 * `kept` null means `entry.issues` holds rows of an earlier connector or none:
 * the result is `'none'`, and the caller clears them.
 *
 * @param opts - the board's repo root and scripts directory.
 * @param entry - the cache entry a failed `refreshIssues` call is updating.
 * @param kept - the in-memory issue sets carried into this read, or `null`
 *   where none has ever answered.
 * @param ownSource - this repository's own `issueSource` reading (`'tracker'`
 *   or `'git-host'`), compared against the index file's `source`.
 * @returns `'index'` where `entry.issues` and `entry.issueAt` were just set
 *   from the file; `'memory'` where they were already correct and untouched;
 *   `'none'` where the caller should clear both, because no read or installed
 *   index of this connector has rows to show.
 */
const offlineIssueRowsInto = async (
  opts: BuildBoardOptions,
  entry: CacheEntry,
  kept: IssueSets | null,
  ownSource: 'tracker' | 'git-host',
): Promise<OfflineIssueRows['from']> => {
  const held = await issueStoreFor(opts.repoRoot).read();
  const index = held.ok ? held.value : null;
  const decision = offlineIssueRows({ memoryRows: kept?.rows ?? null, index, ownSource });
  if (decision.from !== 'index') return decision.from;
  const plans = await ticketPlansOf(opts, entry);
  entry.ticketPlans = plans;
  // With no plans to filter by, the index's rows cannot be shown. `entry.issues`
  // stays only where it holds rows of this connector (`kept` not null); rows of
  // an earlier connector, or of no read at all, are the caller's to clear.
  if (plans === null) return kept === null ? 'none' : 'memory';
  entry.issues = inboxOf(decision.rows, new Set(plans.keys()), Date.now());
  const parsed = decision.at === null ? NaN : Date.parse(decision.at);
  entry.issueAt = Number.isNaN(parsed) ? null : parsed;
  return 'index';
};

/**
 * Serves the inbox from the issue index fleetd writes, and asks the host
 * nothing.
 *
 * - A `nobody` source shows the source's reason; no index is read.
 * - A missing or unreadable index shows *the fleet has left no issue index to
 *   read*, never an empty inbox.
 * - An index whose `source` differs from this board's own `issueSource`
 *   reading shows no rows and names the mismatch.
 * - An `unsupported` index shows its reason.
 * - A `failed` index shows its kept rows under the failure line.
 * - An answered index shows its rows minus the issues a plan names, at most
 *   {@link ISSUE_LIMIT}.
 *
 * `refEntries` are the refs fleetd's snapshot read, where the board serves
 * from it; the plans an issue names are then read at those oids.
 */
const readIssuesFromStore = async (
  opts: BuildBoardOptions,
  entry: CacheEntry,
  refEntries?: readonly RefState[],
): Promise<void> => {
  const declared = await scriptsFor(opts).config('Tracker', '');
  const source = issueSource({
    declared: declared.ok ? declared.value : '',
    gitHost: entry.backend ?? '',
    listers: TRACKER_LISTERS,
    hosts: HOST_ISSUE_LISTERS,
  });
  if (source.ask === 'nobody') {
    entry.issues = [];
    entry.issueAnswer = 'unsupported';
    entry.issueError = null;
    recordIssueAbsence(entry, { sentence: issueAbsence(source.reason), kind: source.absence });
    entry.issueSets = null;
    entry.waiting = null;
    return;
  }
  const held = await issueStoreFor(opts.repoRoot).read();
  await installIssueIndex(entry, held.ok ? held.value : null, {
    expected: source.ask,
    ticketSource: ticketSourceOf(source, entry.backend ?? '', TICKET_SOURCES),
    plans: () => ticketPlansOf(opts, entry, refEntries),
    plansError: 'plans could not be read, so no issue can be called unplanned',
    waiting: (rows, plans, ticketSource, complete, inbox, inboxAnswer) =>
      waitingOf(opts, rows, plans, ticketSource, complete, inbox, inboxAnswer),
  });
};

/**
 * Serves the inbox from the issue index fleetd writes while a live fleetd
 * speaks another snapshot protocol, and starts no process.
 *
 * The same outcomes as {@link readIssuesFromStore}, from three inputs that
 * cost no process:
 *
 * - The index's own `source` and `connector` name the source, so no `Tracker`
 *   config read is made and no source mismatch is reported.
 * - The plans are `entry.planMetas`, the last plan read this process answered.
 *   Where none has answered, the read is `failed` and names why, and no row is
 *   called unplanned.
 * - The reader is the identity and `People` directory this process last read
 *   ({@link knownReader}); where none is held, each ticket's owner is unknown.
 *
 * @param opts - the board's repo root.
 * @param entry - the cache entry the inbox is installed into.
 */
const readHeldIssues = async (opts: BuildBoardOptions, entry: CacheEntry): Promise<void> => {
  const held = await issueStoreFor(opts.repoRoot).read();
  const index = held.ok ? held.value : null;
  await installIssueIndex(entry, index, {
    expected: null,
    ticketSource: index === null ? null : ticketSourceOfIndex(index, TICKET_SOURCES),
    plans: async () => (entry.planMetas === null ? null : ticketPlansOver(entry, entry.planMetas)),
    plansError: 'no plan read has answered while fleetd speaks another snapshot protocol, so no issue can be called unplanned',
    waiting: async (rows, plans, ticketSource, complete, inbox, inboxAnswer) =>
      waitingOver(knownReader(opts), rows, plans, ticketSource, complete, inbox, inboxAnswer),
  });
};

/** What {@link installIssueIndex} reads beside the index file. */
export interface IssueIndexReadings {
  /** The source this board reads issues from, or null where the index's own `source` is taken. */
  readonly expected: 'tracker' | 'git-host' | null;
  /** How the index's tickets name their assignees, or `null`. */
  readonly ticketSource: import('@plot-pm/domain').TicketSource | null;
  /** The plans naming each issue key, or null where they cannot be read. */
  readonly plans: () => Promise<Map<string, TicketPlan[]> | null>;
  /** The `issueError` where `plans` answers null. */
  readonly plansError: string;
  /** The `waiting` shape for the index's rows. */
  readonly waiting: (
    rows: readonly IssueIndexRow[],
    plans: ReadonlyMap<string, readonly TicketPlan[]>,
    ticketSource: import('@plot-pm/domain').TicketSource | null,
    complete: boolean,
    inbox: readonly IssueIndexRow[] | undefined,
    inboxAnswer: InboxAnswer | undefined,
  ) => Promise<FleetWaiting>;
}

/**
 * Installs the inbox an issue index holds into the cache entry.
 *
 * - A missing or unreadable index shows *the fleet has left no issue index to
 *   read*, never an empty inbox.
 * - An index whose `source` differs from `expected` shows no rows and names
 *   the mismatch.
 * - An `unsupported` index shows its reason.
 * - Plans that cannot be read answer `failed` with `plansError`, and
 *   `entry.issues` keeps its rows.
 * - A `failed` index shows its kept rows under the failure line.
 * - An answered index shows its rows minus the issues a plan names, at most
 *   {@link ISSUE_LIMIT}.
 *
 * @param entry - the cache entry the inbox is installed into.
 * @param index - the index file, or null where it is missing or unreadable.
 * @param readings - the expected source, the ticket source, and the plan and waiting reads.
 */
export const installIssueIndex = async (
  entry: CacheEntry,
  index: IssueIndex | null,
  readings: IssueIndexReadings,
): Promise<void> => {
  if (index === null) {
    entry.issues = [];
    entry.issueAnswer = 'unsupported';
    entry.issueError = null;
    recordIssueAbsence(entry, { sentence: 'Open issues are not listed: the fleet has left no issue index to read.', kind: 'not-listed' });
    entry.waiting = null;
    return;
  }
  const matches = readings.expected === null || index.source === readings.expected;
  entry.issueSets = matches ? setsOf(index) : null;
  // Rows installed from a matching index are rows of the index's connector, so
  // a later failed live read keeps them. An index that names no connector
  // records none.
  if (matches && index.connector) entry.issueConnector = index.connector;
  if (!matches) {
    entry.issues = [];
    entry.issueAnswer = 'failed';
    entry.issueError =
      `the issue index holds issues from \`${index.source}\`, and this repository reads them from \`${readings.expected}\``;
    recordIssueAbsence(entry, null);
    entry.waiting = null;
    return;
  }
  if (index.answer === 'unsupported') {
    entry.issues = [];
    entry.issueAnswer = 'unsupported';
    entry.issueError = null;
    recordIssueAbsence(entry, { sentence: issueAbsence(index.reason ?? ''), kind: 'not-listed' });
    entry.waiting = null;
    return;
  }
  const plans = await readings.plans();
  entry.ticketPlans = plans;
  if (plans === null) {
    entry.issueAnswer = 'failed';
    entry.issueError = readings.plansError;
    recordIssueAbsence(entry, null);
    entry.waiting = null;
    return;
  }
  const rows = index.rows ?? [];
  entry.issues = inboxOf(rows, new Set(plans.keys()), Date.now());
  recordIssueAbsence(entry, null);
  if (index.answer === 'failed') {
    entry.issueAnswer = 'failed';
    entry.issueError = index.reason ?? 'the issue gate failed to read open issues';
    entry.waiting = null;
    return;
  }
  entry.issueAnswer = 'answered';
  entry.issueError = null;
  entry.waiting = await readings.waiting(rows, plans, readings.ticketSource, index.complete ?? true, index.inbox, index.inboxAnswer);
};

/**
 * Whether the fleet owns the issue index: fleetd's heartbeat is live with its
 * `issue-reader` loop on time ({@link fleetdReadsIssues}). A late `scan` or
 * `tick` loop does not move issues to the board. The bridge is not consulted:
 * issues are read from `issues.json`, which the `issue-reader` loop keeps.
 *
 * Issues only, since `the-boards-share-one-pr-reader`: the PR read's own
 * ownership question is {@link electReader}'s, over the reader lock rather
 * than the scan's supervisor/bridge pair. This gate stays exactly as it was
 * for {@link issueCadence} and `readIssuesFromStore`'s dispatch — nothing
 * here moves PRs back onto it.
 */
const fleetOwnsPrs = async (opts: BuildBoardOptions): Promise<boolean> => {
  return fleetdReadsIssues(await fleetdHeartbeatFor(opts), Date.now());
};

/**
 * fleetd's heartbeat file for these options.
 *
 * @returns the heartbeat, or `null` where there is none to read.
 */
const fleetdHeartbeatFor = async (opts: BuildBoardOptions): Promise<FleetdHeartbeat | null> => {
  const read = await fleetdHeartbeatIn(stateHomeFor(opts)).read();
  return read.ok ? read.value : null;
};

/** The bundle a board starts as its machine's PR reader, relative to the scripts directory. */
export const PR_READER_BUNDLE = 'board/plot-pr-reader.mjs';

/**
 * The reader lock's key for these options: the connector `resolveBackend`
 * resolves, scoped to one repository by the adapter itself — never derived
 * here a second way.
 */
const readerLockKey = async (opts: BuildBoardOptions, entry: CacheEntry): Promise<string> => resolveBackend(entry, hostFor(opts));

/**
 * The `.plot/state/index/` directory this repository's reader lock lives
 * under, resolved by the lock adapter's own `readerLockIndexDir`: an explicit
 * `PLOT_PR_INDEX_HOME` first, then the COMMON git dir, `realpath`d. A spawned
 * reader receives this string over argv, so it opens the lock the board just
 * elected over.
 *
 * @returns the absolute index directory, or `null` where this is not a git
 *   repository or its common dir cannot be resolved.
 */
const indexDirFor = (opts: BuildBoardOptions): Promise<string | null> => readerLockIndexDir({ cwd: opts.repoRoot });

/**
 * Whether `.plot/state/fleetd.json` reads live (at most three beats old) with its `pr-reader` loop on time, so fleetd already reads PRs under this lock — the
 * one check the board's spawn guard and the reader's own exit check must read
 * identically, per the brief, so the board never starts a second reader while
 * fleetd already holds.
 */
const fleetdHeartbeatIsLive = async (opts: BuildBoardOptions, now: number): Promise<boolean> =>
  fleetdReadsPrs(await fleetdHeartbeatFor(opts), now);

/**
 * Creates `dir` one level at a time below `root`, and never creates `root`.
 *
 * @param root - a directory that must already exist.
 * @param dir - the directory to create, at or below `root`.
 * @returns `true` where `dir` exists afterwards; `false` where `root` or a
 *   level above `dir` is missing, or a `mkdir` fails for another reason.
 */
const ensureBelowRoot = (root: string, dir: string): boolean => {
  let at = root;
  for (const segment of path.relative(root, dir).split(path.sep).filter((s) => s !== '')) {
    at = path.join(at, segment);
    try {
      fs.mkdirSync(at);
    } catch (error) {
      if ((error as { code?: string }).code !== 'EEXIST') return false;
    }
  }
  return fs.existsSync(dir);
};

/**
 * The reader this board process last started per repository, index directory
 * and connector, when, and whether the board has since released it.
 */
const startedReaders = new Map<string, { child: DetachedProcess; at: number; released: boolean }>();

/**
 * Starts this machine's PR reader for `key`, unless the reader this board
 * process last started for the same key still runs, or started less than
 * {@link HEARTBEAT_STALE_MS} ago. The bound limits a reader that exits at
 * once to one start per bound. Mirrors `handleNeedsDesign`'s spawn shape: the
 * `Detached` port starts the bundle, logging to
 * `<repoRoot>/.plot/logs/pr-reader.log`, truncated at each start.
 *
 * Starts nothing where `repoRoot` no longer exists: the log directory is
 * created one level at a time below `repoRoot`, never `repoRoot` itself, so a
 * start after the repository was removed recreates nothing.
 *
 * @param opts - the board's options.
 * @param key - the reader lock's key.
 * @param indexDir - the lock directory handed to the reader.
 * @param now - epoch milliseconds.
 */
const startReader = (opts: BuildBoardOptions, key: string, indexDir: string, now: number): void => {
  const guardKey = `${opts.repoRoot}\0${indexDir}\0${key}`;
  const last = startedReaders.get(guardKey);
  if (last !== undefined && (last.child.exitCode() === null || (!last.released && now - last.at < HEARTBEAT_STALE_MS))) return;
  const log = path.join(logDir(opts.repoRoot), 'pr-reader.log');
  const script = path.join(opts.scriptsDir, PR_READER_BUNDLE);
  if (!ensureBelowRoot(opts.repoRoot, path.dirname(log))) return;
  const child = detachedFor(opts).node(script, ['--lock-dir', indexDir, '--connector', key], opts.repoRoot, log);
  startedReaders.set(guardKey, { child, at: now, released: false });
};

/**
 * Stops following this machine's PR reader: removes this board's
 * `board.<pid>` heartbeat under the connector the board resolved, so the
 * reader reads no follower on its next beat and exits. Marks the readers this
 * board started for the repository as released, so the start bound of
 * {@link startReader} does not hold back a reader for the next attach.
 *
 * Writes nothing where the board never resolved a connector.
 *
 * @param opts - the board's options.
 * @param entry - the board's cache entry.
 */
export const releaseReader = async (opts: BuildBoardOptions, entry: CacheEntry): Promise<void> => {
  for (const [guardKey, record] of startedReaders) {
    if (guardKey.startsWith(`${opts.repoRoot}\0`)) record.released = true;
  }
  if (entry.backend === null || entry.backend === '') return;
  await readerLockFor(opts).removeHeartbeat(entry.backend, `board.${process.pid}`);
};

/**
 * This board's own verdict on the reader lock: `elect` where no claim is held,
 * this process already holds it, or the holder is stale; `follow` where a
 * live holder is someone else; `unknown` where the lock could not be read.
 *
 * The board never calls `ReaderLock.elect`; it reads `holder()` and asks
 * {@link electReader} what the claim means. The holder's liveness comes from
 * `probe.alive` (`kill(pid, 0)`), so a claim whose pid has exited reads
 * `elect` at once, and a claim from a live pid reads `elect` once it is older
 * than `READER_STALE_MS`. The start time is not read (`null`), which skips the
 * pid-reuse check and leaves a reused pid to the age bound — the same reading
 * `readerLockFile`'s own `elect` makes.
 */
const electBoardVerdict = async (
  lock: ReaderLock,
  probe: ProcessProbe,
  key: string,
  now: number,
): Promise<{ verdict: ReaderVerdict; held: ReaderClaim | null }> => {
  const held = await lock.holder(key);
  if (!held.ok) return { verdict: 'unknown', held: null };
  const alive = held.value === null ? null : probe.alive(held.value.pid);
  const verdict = electReader(held.value, true, process.pid, alive, null, now);
  return { verdict, held: held.value };
};

/**
 * Seconds the next scheduled PR read is past due, 0 while it is still ahead.
 *
 * @param entry - the board's cache entry.
 * @param now - the current time, in ms.
 * @returns null where the entry holds no scheduled read (`prNextScheduled`
 *   false) or the schedule is a host backoff; otherwise the whole seconds
 *   since `prNextAt`, never below 0.
 */
export const prOverdueSecondsFor = (
  entry: Pick<CacheEntry, 'prNextAt' | 'prNextIsBackoff' | 'prNextScheduled'>,
  now: number,
): number | null =>
  !entry.prNextScheduled || entry.prNextIsBackoff ? null : Math.max(0, Math.round((now - entry.prNextAt) / 1000));

/**
 * The PR index the store holds, for the Done lines of the Release delivery section.
 * A store that cannot be read answers `null`, so a slice shows the bare merged line.
 */
const readMergedIndex = async (opts: BuildBoardOptions, entry: CacheEntry): Promise<PrIndex | null> => {
  try {
    const held = await prStoreFor(opts.repoRoot).read(await resolveBackend(entry, hostFor(opts)));
    return held.ok ? held.value : null;
  } catch {
    return null;
  }
};

/**
 * Serves the maps the reader's last fold left in the store, and asks the host
 * nothing. CI runs are still read here: the board owns them.
 *
 * `prError`/`prNextAt`/`prNextIsBackoff`/`prFullReadFailedAt` come from
 * {@link ReaderLock.readerState}, the one process reading PRs' own published
 * cadence — never the fleet bridge, which only `fleetd` ever writes and which
 * a machine-local reader never touches.
 *
 * A store that is missing, unparseable, of another version or unreadable
 * leaves the maps of the last read in place, and `prError` takes the text
 * {@link prIndexFailure} gives for the outcome, whether the board served a
 * read before, and the published `prError`.
 */
const readPrsFromStore = async (
  opts: BuildBoardOptions,
  entry: CacheEntry,
  key: string,
  { runs = true }: { runs?: boolean } = {},
): Promise<void> => {
  const startedAt = Date.now();
  const backend = await resolveBackend(entry, hostFor(opts));
  const held = await prStoreFor(opts.repoRoot).read(backend);
  const published = await readerLockFor(opts).readerState(key);
  const servedBefore = entry.prAt !== null;
  const outcome = !held.ok ? 'unreadable' : held.value === null ? 'missing' : 'read';
  if (held.ok && held.value !== null) {
    const maps = mapsOfRows(held.value.rows);
    applyPrMaps(entry, maps);
    const at = Date.parse(held.value.at);
    entry.prAt = Number.isNaN(at) ? startedAt : at;
    if (runs) await refreshRuns(opts, entry, maps.prs, await buildPortFor(opts));
  }
  const state = published.ok ? published.value : null;
  adoptPublishedSchedule(entry, state, startedAt);
  entry.prError = prIndexFailure(outcome, servedBefore, state?.prError ?? null);
};

/**
 * Copies the PR reader's published cadence into the cache entry.
 *
 * @param entry - the board's cache entry.
 * @param published - the state the reader lock holds for this connector, or
 *   null where none was published or it could not be read.
 * @param startedAt - when this tick started, epoch ms; with no published
 *   state, the next read is paced one ordinary interval from it and the
 *   schedule reads as unknown (`prNextScheduled` false).
 */
const adoptPublishedSchedule = (entry: CacheEntry, published: ReaderState | null, startedAt: number): void => {
  if (published !== null) {
    entry.prError = published.prError;
    entry.prNextAt = published.prNextAt;
    entry.prNextIsBackoff = published.prNextIsBackoff;
    entry.prFullReadFailedAt = published.prFullReadFailedAt;
    entry.prNextScheduled = true;
  } else {
    entry.prNextAt = startedAt + PR_REFRESH_MS;
    entry.prNextIsBackoff = false;
    entry.prNextScheduled = false;
  }
};

/**
 * Who reads PRs for this board right now, for display: `fleet` where
 * `fleetd`'s own heartbeat is live under the lock, `reader <pid>` where the
 * board follows another process's claim, or `this board` where the board
 * serves this tick from its own overlay.
 *
 * @param held - the lock's highest claim, or null where it names none.
 * @param verdict - the board's own verdict over that claim.
 * @param fleetdLive - whether `.plot/state/fleetd.json` reads live with its `pr-reader` loop on time (`fleetdReadsPrs`).
 * @returns the display label.
 */
export const whoReadsPrs = (held: ReaderClaim | null, verdict: ReaderVerdict, fleetdLive: boolean): string => {
  if (fleetdLive) return 'fleet';
  if (held !== null && verdict === 'follow') return `reader ${held.pid}`;
  return 'this board';
};

/**
 * Asks the host for pull requests and folds the answer into `store`. The
 * board calls this only where no fleet runs, and names the store it folds into:
 * a caller that means to write the real one has to say so.
 */
export const refreshPrs = async (
  opts: BuildBoardOptions,
  entry: CacheEntry,
  store: PrIndexStore,
): Promise<void> => {
  const build = await buildPortFor(opts);
  const world: PrWorld = {
    scripts: scriptsFor(opts),
    host: hostFor(opts),
    store,
    afterAnswer: (open) => refreshRuns(opts, entry, open, build),
    // The board's own copy of the issue gate's cadence; null until its first read.
    issueGate: async () =>
      entry.issueConnector === null
        ? null
        : {
            connector: entry.issueConnector,
            account: entry.issueAccount,
            requests: entry.issueRequests,
            nextAt: entry.issueNextAt,
            backoffUntil: entry.issueBackoffUntil,
          },
  };
  await refreshPrsWith(world, entry);
};

/**
 * Fetch PRs if the cadence gate allows it. Called from the PR timer and once at
 * start-up; the gate (`prNextAt`) is what turns a rate-limit into a wait rather
 * than a tighter loop, so nothing may bypass it.
 *
 * `prGateOpen` does not bypass it — it reads it correctly. A rate-limit backoff
 * is still compared exactly and still holds for its full delay; the tolerance
 * applies only to the ordinary cadence, where the timer and the gate are two
 * clocks trying to agree on the same instant.
 *
 * ELECTS OVER THE READER LOCK FIRST, NEVER OVER `fleetOwnsPrs`. The board
 * never calls `ReaderLock.elect` — only {@link electBoardVerdict}'s read-only
 * `holder()` + `electReader` — so this function only ever asks "would I win",
 * never claims the lock itself:
 *
 *   * `elect` — no live holder, or this reads as the one that would win. The
 *     board serves this tick from its own overlay, same as a fleet-less run
 *     always has, and starts this machine's reader where `readerWanted`
 *     says so: an event stream is attached, and no live `fleetd`
 *     heartbeat already reads for this lock (checked separately, since
 *     `electReader`'s own staleness math uses a ten-minute claim bound while
 *     the spawn guard needs the tighter, heartbeat-age-only bound the reader's
 *     own exit check uses).
 *   * `follow` — a live holder is someone else. Served from the index store
 *     via {@link readPrsFromStore}, which now reads its cadence fields from
 *     the reader lock's published state rather than the fleet bridge.
 *   * `unknown` — the lock itself could not be read. Served from the
 *     overlay, same as `elect`, but nothing is started: a lock this board
 *     cannot read is a lock a spawned reader could not elect over either.
 *
 * A board whose git host answers no backend has no connector to key a lock
 * by: it reads and writes no lock, starts no reader, and serves its own
 * overlay.
 *
 * Every tick with an event stream attached writes this board's own
 * heartbeat, also while the PR gate is closed, and an open tick writes it
 * before any read, whether it follows, starts a reader, or serves its own
 * overlay, so the reader this tick may have started counts this board as a
 * live follower on its first exit check. A tick with no stream attached
 * writes none, and a tick during which the last stream left removes the one
 * it wrote.
 *
 * Issues do not follow the verdict: they come from the issue index while a
 * fleet runs and from the host otherwise.
 */
export async function maybeRefreshPrs(opts: BuildBoardOptions, entry: CacheEntry): Promise<void> {
  if (entry.prRunning) return;
  // ON `snapshot`, NO PR READ AND NO READER: the PR maps come with fleetd's
  // snapshot (`installSnapshotView`), and the issue rows from fleetd's issue
  // index, which is a file read.
  // The heartbeat is read here rather than taken from the last refresh: the
  // pulse starts this read beside the first scan, before that scan has read it.
  const held = opts.channelSnapshot === undefined ? null : snapshotToServe(opts, entry, await fleetdHeartbeatFor(opts), Date.now());
  if (held !== null) {
    entry.prRunning = true;
    // THE PLANS AT fleetd'S REFS: the snapshot's `refs` reading is the
    // `for-each-ref` the board would otherwise run on every PR beat.
    const refs = held.snapshot.readings.refs;
    try {
      await readIssuesFromStore(opts, entry, refs.state === 'read' ? refs.value.entries : undefined);
      // THE SCHEDULE COMES FROM THE READER, NOT THE SNAPSHOT: the snapshot
      // carries the PR rows and when they were read, not when the next read is
      // due, so `prOverdueSeconds` measures against the reader's published
      // `prNextAt`.
      const key = await readerLockKey(opts, entry);
      if (key !== '') {
        const published = await readerLockFor(opts).readerState(key);
        adoptPublishedSchedule(entry, published.ok ? published.value : null, Date.now());
        // THE AGE COUNTS FROM THE LAST ANSWER: the snapshot's `prs` reading
        // keeps its `readAt` while the rows are unchanged.
        entry.prAnsweredAt = published.ok ? (published.value?.prAt ?? null) : null;
        const prs = held.snapshot.readings.prs;
        if (prs.state === 'read' && entry.prAt !== null) entry.prAt = prAnsweredAt(prs.readAt, entry.prAnsweredAt);
      }
    } finally {
      entry.prRunning = false;
    }
    return;
  }
  // ON `held`, THE PR ROWS fleetd'S READER LEFT IN THE STORE AND THE ISSUE ROWS
  // OF ITS ISSUE INDEX, BOTH FILE READS: no election, no reader start, no
  // CI-run read and no host read. A live fleetd on another snapshot protocol
  // still owns every read (#3528).
  if (opts.channelSnapshot !== undefined && boardSourceFor(opts, entry, await fleetdHeartbeatFor(opts), Date.now()) === 'held') {
    entry.prRunning = true;
    try {
      const key = await readerLockKey(opts, entry);
      if (key !== '') await readPrsFromStore(opts, entry, key, { runs: false });
      entry.prReader = 'fleet';
      await readHeldIssues(opts, entry);
    } finally {
      entry.prRunning = false;
    }
    return;
  }
  if (!prGateOpen(entry.prNextAt, entry.prNextIsBackoff)) {
    // A CLOSED GATE STILL HEARTBEATS. During a reader backoff longer than
    // HEARTBEAT_STALE_MS, a board that wrote no heartbeat would read as gone,
    // and the reader would exit while this board still follows it.
    if (pulseWanted({ clients: entry.clients }) && entry.backend !== null && entry.backend !== '') {
      await readerLockFor(opts).heartbeat(entry.backend, `board.${process.pid}`, Date.now());
    }
    return;
  }
  entry.prRunning = true;
  let followed = false;
  try {
    const lock = readerLockFor(opts);
    const key = await readerLockKey(opts, entry);
    const now = Date.now();
    if (key === '') {
      // NO GIT HOST ANSWERED: no connector names a lock, so the board elects
      // nothing, heartbeats nothing and starts no reader. It serves its own
      // overlay, as a board with no reader does.
      entry.prReader = whoReadsPrs(null, 'unknown', false);
      entry.prNextScheduled = true;
      await refreshPrs(opts, entry, overlayFor(opts, entry));
    } else {
      const { verdict, held } = await electBoardVerdict(lock, processProbeFor(opts), key, now);
      const fleetdLive = await fleetdHeartbeatIsLive(opts, now);
      entry.prReader = whoReadsPrs(held, verdict, fleetdLive);
      // BEFORE ANY READ, so a reader started on this tick already counts this
      // board on its first exit check, and a tick that throws still leaves it.
      // ONLY WHILE A STREAM IS ATTACHED: a board nobody watches follows no
      // reader, so the reader exits on its next beat.
      if (pulseWanted({ clients: entry.clients })) {
        await lock.heartbeat(key, `board.${process.pid}`, now);
        followed = true;
      }
      if (verdict === 'follow') {
        await readPrsFromStore(opts, entry, key);
      } else {
        if (readerWanted({ clients: entry.clients, verdict, fleetdLive })) {
          const indexDir = await indexDirFor(opts);
          if (indexDir !== null) startReader(opts, key, indexDir, now);
        }
        // NO READER CONFIRMED LIVE: the board asks the host itself and folds the
        // answer in memory, so the store stays the reader's to write. Inferred
        // from the lock's own holder, which is the only liveness signal this
        // function reads for PRs now.
        entry.prNextScheduled = true;
        await refreshPrs(opts, entry, overlayFor(opts, entry));
      }
    }
    // ISSUES FOLLOW THE FLEET, NOT THE PR LOCK. The reader reads PRs only, and
    // fleetd is the one writer of the issue index, so the index is served
    // only while a fleet runs (`fleetOwnsPrs`, over fleetd's heartbeat); otherwise the
    // board asks the host itself, whatever the PR verdict.
    //
    // Behind the issue read's own gate (`issueNextAt`, `issueIntervalMs`),
    // whose spend `refreshPrs` subtracts through `issueGate`. A rate limit
    // either read names holds both gates. Sequential rather than concurrent:
    // two calls at one instant is what a rate limit counts.
    //
    // After, and outside the PR read, because the two fail independently: a
    // tracker outage must not blank the PR map, and a PR failure must not
    // retract the inbox.
    if (await fleetOwnsPrs(opts)) await readIssuesFromStore(opts, entry);
    else if (prGateOpen(entry.issueNextAt, entry.issueNextIsBackoff)) await refreshIssues(opts, entry);
  } finally {
    entry.prRunning = false;
    // The last stream left while this tick ran: a heartbeat it wrote after
    // `watchEntry` released the reader would keep the reader for 2 minutes.
    if (followed && !pulseWanted({ clients: entry.clients })) await releaseReader(opts, entry);
  }
}

/**
 * fleetd's snapshot where the board serves from it on this beat, else null.
 *
 * `boardSourceOf` decides: a live heartbeat with no late loop, a current
 * channel and an attached stream answer `snapshot`. The hub holds the copy; this
 * reads it and starts nothing.
 *
 * @param opts - the board's options; `channelSnapshot` is the hub's copy.
 * @param entry - the cache entry, for its attached streams.
 * @param heartbeat - the heartbeat as last read, or null.
 * @param now - the current time, epoch milliseconds.
 * @returns the held snapshot, or null where the board reads for itself.
 */
export const snapshotToServe = (
  opts: BuildBoardOptions,
  entry: CacheEntry,
  heartbeat: FleetdHeartbeat | null,
  now: number,
): HeldSnapshot | null => {
  const channel = opts.channelSnapshot?.();
  const source = boardSourceOf({ clients: entry.clients, heartbeat, link: channel?.link, now });
  return source === 'snapshot' && channel?.held !== undefined ? channel.held : null;
};

/**
 * Where the board's view comes from on this beat, as `boardSourceOf` answers
 * over the hub's snapshot link.
 *
 * @param opts - the board's options; `channelSnapshot` is the hub's copy.
 * @param entry - the cache entry, for its attached streams.
 * @param heartbeat - the heartbeat as last read, or null.
 * @param now - the current time, epoch milliseconds.
 * @returns the source; `held` while a live fleetd speaks another snapshot protocol.
 */
export const boardSourceFor = (
  opts: BuildBoardOptions,
  entry: CacheEntry,
  heartbeat: FleetdHeartbeat | null,
  now: number,
): BoardSource => boardSourceOf({ clients: entry.clients, heartbeat, link: opts.channelSnapshot?.().link, now });

/**
 * The board's plan-card inputs from fleetd's snapshot, where the board serves
 * from it and the snapshot holds every reading the cards read.
 *
 * @param opts - the board's options; `channelSnapshot` is the hub's copy.
 * @returns the inputs and the key of the snapshot they came from, or null
 *   where the board reads for itself.
 */
export const boardInputsToServe = async (
  opts: BuildBoardOptions,
): Promise<{ key: string; inputs: BoardInputs } | null> => {
  if (opts.channelSnapshot === undefined) return null;
  const held = snapshotToServe(opts, ensureCache(opts), await fleetdHeartbeatFor(opts), Date.now());
  if (held === null) return null;
  const answer = boardInputsFrom(held.snapshot);
  return 'inputs' in answer ? { key: `snapshot ${held.epoch} ${held.snapshot.generation}`, inputs: answer.inputs } : null;
};

/**
 * The plans a ticket lane links, from the snapshot's inputs: every plan at the
 * default branch, and each branch plan whose branch has an open PR.
 *
 * @param inputs - the inputs `boardInputsFrom` answered.
 * @param entry - the cache entry holding the open PRs by branch.
 * @returns the plan records, each `file` its repository-relative path.
 */
const ticketMetasFrom = (inputs: BoardInputs, entry: Pick<CacheEntry, 'prs'>): PlanMeta[] => [
  ...inputs.plans.map((plan) => planMetaOf(plan)),
  ...inputs.branchPlans
    .filter(({ branch }) => entry.prs?.has(branch) === true)
    .map(({ path: planPath, record }) => planMetaOf(record, planPath)),
];

/**
 * Installs the view `fleetViewFrom` derives from a held snapshot into the cache
 * entry. A field the snapshot holds no reading for keeps its last value, and
 * `scanNote` names it.
 *
 * @param entry - the cache entry.
 * @param held - the snapshot fleetd sent.
 * @param now - the clock branch ages are measured from, epoch milliseconds.
 */
export const installSnapshotView = (entry: CacheEntry, held: HeldSnapshot, now: number): void => {
  const view = fleetViewFrom(held.snapshot, now, HOST_BRANCH_URL_SCHEMES);
  if (view.pulse !== 'unknown') {
    const before = entry.pulseComplete ? entry.pulse : null;
    entry.shrink = pulseShrink(before, view.pulse, entry.at);
    entry.pulse = view.pulse;
    entry.pulseComplete = true;
    entry.lastComplete = view.pulse;
  }
  if (view.at !== null) entry.at = view.at;
  if (view.fetchedAt !== null) entry.fetchedAt = view.fetchedAt;
  if (view.ages !== 'unknown') entry.ages = view.ages;
  if (view.tipAt !== 'unknown') entry.tipAt = view.tipAt;
  if (view.branchUrlBase !== 'unknown') entry.branchUrlBase = view.branchUrlBase;
  if (view.approvedAt !== 'unknown') entry.approvedAt = view.approvedAt;
  if (view.ideaPlans !== 'unknown') entry.ideaPlans = view.ideaPlans;
  if (view.versions !== 'unknown') entry.versions = view.versions;
  if (view.unmerged !== 'unknown') entry.unmerged = view.unmerged;
  if (view.claimOnly !== 'unknown') entry.claimOnly = view.claimOnly;
  // The snapshot carries no base reading, and this path reads nothing itself,
  // so a hold read on an earlier own-read beat is cleared rather than kept.
  entry.baseHolds = new Map();
  if (view.questions !== 'unknown') entry.questions = view.questions;
  if (view.prs !== null && view.prsByNumber !== null && view.prsByHead !== null) {
    applyPrMaps(entry, { prs: view.prs, byNumber: view.prsByNumber, byHead: view.prsByHead });
    const prs = held.snapshot.readings.prs;
    if (prs.state === 'read') entry.prAt = prAnsweredAt(prs.readAt, entry.prAnsweredAt);
    entry.prError = null;
  }
  if (view.backend !== null) entry.backend = view.backend;
  entry.prReader = 'fleet';
  entry.scanNote = snapshotViewNote(view, held.snapshot.generation);
  entry.appliedBridgeAt = null;
  entry.error = null;
  entry.viewSource = 'snapshot';
};

/**
 * The `Agent registry` directory as configured, read through the board's
 * stamp-cached config reader: one `plot-config.sh` per `CLAUDE.md` change,
 * shared by the board's own registry read and the read over a snapshot.
 *
 * @param opts - the board's options.
 * @returns the configured directory, or {@link AGENT_MANIFEST_DIR}.
 */
const manifestDirFor = async (opts: BuildBoardOptions): Promise<string> => {
  const configured = await scriptsFor(opts).config(AGENT_MANIFEST_DIR_KEY, AGENT_MANIFEST_DIR);
  return (configured.ok ? configured.value.trim() : '') || AGENT_MANIFEST_DIR;
};

/**
 * The agent registry's seams over a held snapshot: the worktree list, the
 * worker states, the cleanliness and the PR rows come from the snapshot's
 * readings, so the read starts no process for any desk the snapshot reads.
 * Manifests, transcripts and pid files are still read from disk, which starts
 * no process either. A desk the snapshot holds no worker reading for — a free
 * desk with no branch — is read live, and only that desk.
 *
 * @param opts - the board's options.
 * @param held - the snapshot fleetd sent.
 * @returns the options `readAgentRegistryWithInfo` takes.
 */
const snapshotRegistryOptions = async (opts: BuildBoardOptions, held: HeldSnapshot): Promise<ReadRegistryOptions> => {
  const view = registryViewFrom(held.snapshot);
  // ONE KEY PER PATH AND PER REALPATH: a manifest may name either form of a
  // desk the worktree listing names by the other.
  const byPath = <T,>(map: Map<string, T>): Map<string, T> => {
    const out = new Map(map);
    for (const [key, value] of map) {
      try {
        out.set(fs.realpathSync(key), value);
      } catch {
        // A desk that is gone has no realpath; its listed path stays.
      }
    }
    return out;
  };
  const lookup = <T,>(map: Map<string, T>, worktree: string): T | undefined => {
    if (map.has(worktree)) return map.get(worktree);
    try {
      return map.get(fs.realpathSync(worktree));
    } catch {
      return undefined;
    }
  };
  const manifestDir = await manifestDirFor(opts);
  const states = view.states === 'unknown' ? null : byPath(view.states);
  const clean = view.clean === 'unknown' ? null : byPath(view.clean);
  const liveDesks = deskLiveness(opts.repoRoot, opts.scriptsDir, manifestDir, (line) => process.stderr.write(`${line}\n`));
  return {
    manifestDir,
    worktrees: () => {
      if (view.trees === 'unknown') throw new Error('the snapshot holds no desks reading');
      return view.trees;
    },
    liveness: async (worktrees) => {
      if (states === null) throw new Error('the snapshot holds no workers reading');
      // A FREE DESK IS READ LIVE: fleetd reads a worker only for a desk a plan's
      // branch names, so a detached desk `plot-dispatch.sh --start N` left free
      // has no reading in the snapshot.
      return snapshotLiveness((worktree) => lookup(states, worktree), liveDesks)(worktrees);
    },
    cleanliness: (worktrees) => worktrees.map((worktree) => (clean === null ? false : lookup(clean, worktree) ?? false)),
    prIndex: (): PrIndex | null =>
      view.prRows === 'unknown'
        ? null
        : { v: PR_INDEX_VERSION, connector: '', watermark: null, complete: false, at: '', rows: [...view.prRows] },
  };
};

/**
 * One beat served from fleetd's snapshot: the supervisor from the heartbeat,
 * the agents from the registry over the snapshot's readings, and the view from
 * `fleetViewFrom`. No scan, no branch, release, unmerged or question read, and
 * no estate measure.
 *
 * The supervisor is read through `plot-fleetctl.sh --status` only where
 * `supervisorSource` answers `script`: a live fleetd started by hand.
 *
 * @param opts - the board's options.
 * @param entry - the cache entry.
 * @param held - the snapshot fleetd sent.
 * @param heartbeat - the heartbeat this beat read.
 * @param now - the current time, epoch milliseconds.
 */
const serveSnapshot = async (
  opts: BuildBoardOptions,
  entry: CacheEntry,
  held: HeldSnapshot,
  heartbeat: FleetdHeartbeat | null,
  now: number,
): Promise<void> => {
  entry.heartbeat = heartbeat;
  const supervisor = supervisorSource(heartbeat, now);
  entry.supervisor = supervisor.source === 'heartbeat' ? supervisor.run : await readSupervisor(opts);
  const registry = await readAgentRegistryWithInfo(opts.repoRoot, undefined, await snapshotRegistryOptions(opts, held));
  entry.agents = registry.entries;
  entry.registry = registry.info;
  installSnapshotView(entry, held, now);
};

/**
 * One beat while a live fleetd speaks another snapshot protocol: the
 * supervisor from the heartbeat and the pulse from fleetd's bridge, a file
 * read. No scan, no registry, branch, release, unmerged or question read.
 * Every field the bridge does not carry keeps its last value.
 *
 * @param opts - the board's options.
 * @param entry - the cache entry.
 * @param heartbeat - the heartbeat this beat read.
 * @param now - the current time, epoch milliseconds.
 */
const serveHeld = async (
  opts: BuildBoardOptions,
  entry: CacheEntry,
  heartbeat: FleetdHeartbeat | null,
  now: number,
): Promise<void> => {
  entry.heartbeat = heartbeat;
  const supervisor = supervisorSource(heartbeat, now);
  entry.supervisor = supervisor.source === 'heartbeat' ? supervisor.run : await readSupervisor(opts);
  const bridge = await fleetStateFor(opts).read();
  const bridged = bridge.ok ? bridge.value : null;
  if (bridged !== null) {
    const before = entry.pulseComplete ? entry.pulse : null;
    entry.shrink = pulseShrink(before, bridged.pulse, entry.at);
    entry.pulse = bridged.pulse;
    entry.pulseComplete = true;
    entry.lastComplete = bridged.pulse;
    entry.ages = bridged.ages;
    entry.branchUrlBase = bridged.branchUrlBase;
    entry.approvedAt = bridged.approvedAt;
    entry.ideaPlans = bridged.ideaPlans;
    entry.at = bridged.at;
    if (bridged.pulse.fetch_failed !== true) entry.fetchedAt = bridged.at;
  }
  entry.prReader = 'fleet';
  entry.scanNote = null;
  entry.error = null;
  entry.viewSource = 'held';
};

/**
 * The ports the board's display scan walks through. The walk reads the PR
 * index and the foreign PR store from their files, as fleetd's does, and the
 * board writes neither.
 *
 * @param opts - the board's options.
 * @returns the walk ports.
 */
export const boardScanWalk = (opts: BuildBoardOptions): WalkPorts => ({
  host: hostFor(opts),
  plans: (ref, planDir) => planStoreRef(refsFor(opts), { repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }, ref, planDir),
  worktree: planStoreShell({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
  trees: treesFor(opts),
  agents: agentsFs({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
  processes: processesFiles({ repoRoot: opts.repoRoot, scriptDir: opts.scriptsDir }),
  prIndexRows: prIndexRowsOf(hostFor(opts), prStoreFor(opts.repoRoot)),
  foreignMerged: foreignMergedOf(hostFor(opts), foreignPrIndexFile({ cwd: opts.repoRoot })),
  storeReadTimes: storeReadTimesOf(hostFor(opts), prStoreFor(opts.repoRoot), foreignPrIndexFile({ cwd: opts.repoRoot })),
});

export async function refresh(opts: BuildBoardOptions, entry: CacheEntry): Promise<void> {
  if (entry.running) return;
  entry.running = true;
  // The last COMPLETE answer, held across a scan that will overwrite
  // `entry.pulse` many times before it finishes. `pulseShrink` asks what the
  // previous document had and this one lacks, and a partial view of the scan
  // in progress cannot answer that.
  try {
    // WHICH SOURCE, FIRST. The heartbeat is a file read and starts no process;
    // on `snapshot` the beat installs fleetd's view and returns before any read
    // below. On `own` and `idle` the board reads for itself, as it always did.
    const heartbeatRead = await fleetdHeartbeatIn(stateHomeFor(opts)).read();
    const heartbeat = heartbeatRead.ok ? heartbeatRead.value : null;
    entry.heartbeat = heartbeat;
    const held = snapshotToServe(opts, entry, heartbeat, Date.now());
    if (held !== null) {
      await serveSnapshot(opts, entry, held, heartbeat, Date.now());
      return;
    }
    // ON `held`, fleetd'S BRIDGE AND NO READ OF THE BOARD'S OWN: a live fleetd
    // on another snapshot protocol already reads everything, and a second
    // reader beside it saturated macOS's `syspolicyd` twice (#3528).
    if (boardSourceFor(opts, entry, heartbeat, Date.now()) === 'held') {
      await serveHeld(opts, entry, heartbeat, Date.now());
      return;
    }
    entry.viewSource = 'own';
    const before = entry.pulseComplete ? entry.pulse : null;
    // FIRST, and before the scan spawns. The registry depends on neither git nor
    // the pulse — it reads `.plot/agents/` and the transcripts those manifests
    // point at — so it must not be behind anything that can fail. Two
    // consequences, both wanted:
    //
    //   * A branchless agent appears in NO plan, so nothing downstream would
    //     ever produce it. It exists only here.
    //   * A repo whose git momentarily failed still lists the agents whose
    //     manifests sit on disk. An agent invisible during an outage is an agent
    //     that gets restarted into work it is already doing.
    //
    // Assigned rather than merged: the directory is the whole truth about which
    // agents exist, so a manifest that was deleted must be able to disappear.
    // `scriptsDir` so the registry can reuse `plot-worker-state.sh` to refresh
    // each entry's liveness on this pulse — the same helper the fleet scan and
    // the dispatcher source. Without it every entry would read `unknown`, which
    // is honest but useless to the cap that will ask this count every pulse.
    // Drop settled workers from the listing: agents whose session has ended AND
    // whose worktree is clean (no uncommitted changes, no unpushed commits). Such
    // workers have nothing outstanding and clutter the panel — especially after a
    // fleet run where all workers finished successfully.
    //
    // The registry read now returns METADATA alongside entries — directory, manifest
    // count, synthesized count — so a synthesized fleet is legible. A reader seeing
    // `0 manifests, 12 synthesized` knows immediately that the drop menu is absent
    // because the board is reading an empty directory, not because nothing is broken.
    //
    // AWAITED, and the await is the slice's point rather than a detail. This
    // call sits FIRST in `refresh`, before any other, and `refresh` is started
    // — never awaited — by `ensureCache`, which every `/api/fleet` request goes
    // through. An async function runs synchronously up to its first `await`, so
    // while this was `execFileSync` its three forks (`plot-config.sh`,
    // `plot-worker-state.sh`, the cleanliness batch) ran ON the request thread
    // of whichever poll first warmed the cache. `void refresh(...)` reads like
    // fire-and-forget and was not one.
    // The directory through the cached config reader, so a beat that turns to
    // the snapshot finds the answer already held and runs no `plot-config.sh`.
    const registryResult = await readAgentRegistryWithInfo(opts.repoRoot, undefined, {
      scriptsDir: opts.scriptsDir,
      cleanliness: deskCleanliness,
      manifestDir: await manifestDirFor(opts),
    });
    entry.agents = registryResult.entries;
    entry.registry = registryResult.info;
    // WHETHER ANYTHING SUPERVISES THOSE AGENTS, asked immediately after the
    // registry names them. Measured 2026-09-07: six workers ran 23-25 hours
    // against an 8-hour bound while nothing was loaded to reap them, and the
    // board rendered six rows indistinguishable from six healthy ones.
    //
    // Here rather than on the render clock because the ask costs 0.46-1.42 s —
    // `plot-fleetctl.sh --status` walks every desk — and `refresh` is off the
    // request path. It is bounded, and a call that exceeds the bound reads as
    // `unknown` rather than `down`: silence must never become an alarm.
    //
    // The RUN is stored and the verdict derived at render, where the live agent
    // count is. That count is the second half of the prominence rule, and it
    // moves faster than this reading does.
    const bridge = await fleetStateFor(opts).read();
    const bridged = bridge.ok ? bridge.value : null;
    // The supervisor is read on EVERY tick: it is the liveness probe. A stopped
    // fleet stops moving the bridge `at`, so a skip keyed on that `at` would keep
    // `supervisor: up` and the scan unowned for up to `OWNED_BRIDGE_MAX_AGE_MS`.
    //
    // EXCEPT WHILE fleetd'S HEARTBEAT IS LIVE. A live heartbeat from a fleetd
    // that an init system started is the same fact at no cost: the script walks
    // every desk (0.46-1.42 s). A stale or absent heartbeat still asks it, so
    // `down` and `died` keep their one source.
    entry.heartbeat = heartbeat;
    const source = supervisorSource(entry.heartbeat, Date.now());
    entry.supervisor = source.source === 'heartbeat' ? source.run : await readSupervisor(opts);
    // The three display reads below (versions, unmerged, questions) are skipped
    // on an OWNED tick whose bridge `at` equals the one the last owned tick
    // applied. A fleet-less tick sets `appliedBridgeAt` to null, so the board
    // keeps computing them itself there.
    const sameBridge = bridged !== null && bridged.at === entry.appliedBridgeAt;
    // Default mode, WITH the fetch: the refresh is off the request path, so a
    // second of work is free — and the fetch is what lets the board see
    // branches a remote worker pushed. `--stream` is the only flag added.
    //
    // STREAMED rather than awaited whole. The scan is 18.3 s on 84 branches
    // against a 5 s refresh, and git alone is 12.7 s of that — so the wait is
    // structural and no host fix removes it. What removes it is not waiting for
    // the whole document: a plan is rendered when that plan resolves.
    //
    // `parsed` is filled by the terminal line and is null until then. Every
    // partial write below goes through `entry`, never through this — the
    // difference between "the scan finished and said this" and "this much has
    // arrived so far" is the one this whole function is organised around.
    let parsed: FleetReading | null = null;
    // What has arrived THIS scan, accumulated apart from `entry.pulse`.
    //
    // Starts empty rather than from the last pulse, because a plan that has
    // vanished from the scan must be able to disappear — seeding from the
    // previous answer would make deletion impossible and turn the cache into a
    // record. It is COMPOSED with the previous pulse on each write (see
    // `renderable`), which is what lets rows stay on screen meanwhile.
    let arrived: FleetReading['plans'] = [];
    // The previous scan's plans, held for exactly as long as this scan is
    // partial. A plan the new scan has not reached yet keeps rendering from
    // this; one the new scan HAS reached is overwritten by what it said.
    const previous = entry.pulse?.plans ?? [];
    /**
     * Publish what has arrived, composed over what was already on screen.
     *
     * The composition is the reason a streaming board does not flicker: at line
     * one the tab would otherwise drop 23 of 24 plans and grow them back, which
     * reads as the board losing the fleet rather than refreshing it. Plans this
     * scan has spoken about win; plans it has not reached yet stay as they were.
     *
     * `pulseComplete` is false throughout, so every consumer can tell this from
     * a finished answer. `summary` is RECOUNTED from these plans rather than
     * carried over — a summary describing 24 plans beside 3 plan rows is a
     * measurement of one document presented as a measurement of another, which
     * is the exact shape of dishonesty this branch exists to remove.
     */
    const publishPartial = (): void => {
      const spoken = new Set(arrived.map((p) => p.file));
      const plans = [...previous.filter((p) => !spoken.has(p.file)), ...arrived];
      // The head fields come from the last complete pulse until the terminal
      // line replaces them. They describe WHICH WORLD the answer is about, and
      // the streamed plan lines carry no such field — inventing one here would
      // assert a ref this scan never reported.
      entry.pulse = {
        main: entry.pulse?.main ?? '',
        head: entry.pulse?.head ?? '',
        read_ref: entry.pulse?.read_ref,
        local_head: entry.pulse?.local_head,
        plans,
        summary: partialSummary(plans),
      };
      entry.pulseComplete = false;
    };
    // What this pulse learns about terminal branches. Accumulated separately
    // and only installed on SUCCESS, below: a scan killed at the 30 s timeout
    // has reported some entries and re-derived others, and adopting that
    // partial map would quietly drop the branches it never reached — turning
    // a slow pulse into a cold cache on the pulse after it.
    // WHO SCANS. The fleet does when fleetd's heartbeat is live and its scan loop
    // has passed within its bound (`fleetOwnsScan`); the board then reads
    // the bridge, whatever its age, and spawns nothing.
    // Otherwise the board scans for display and writes NOTHING: `record: false`
    // keeps the script from touching the bridge, and the board has no writer
    // of it left, so a hung fleet cannot be corrupted by the board's fallback.
    const owned = bridged !== null && fleetOwnsScan({ heartbeat, now: Date.now() });
    entry.scanNote = owned && bridged !== null
      ? ownedBridgeNote({ bridgeAt: bridged.at, attempt: bridged.attempt ?? null, now: Date.now() })
      : heartbeat !== null && fleetdLiveness(heartbeat, Date.now()) === 'live'
        ? lateLoopNote(lateLoops(heartbeat, Date.now()).filter((loop) => loop === 'scan'))
        : null;
    const skipDisplay = owned && sameBridge;
    let scanned: ScanResult | null = null;
    if (!owned) {
      scanned = await scanOnce(
        { repoRoot: opts.repoRoot, scripts: scriptsFor(opts), refs: refsFor(opts), backend: () => resolveBackend(entry, hostFor(opts)),
          walk: boardScanWalk(opts),
          // fleetd's carried listing file, read before the host; `record: false` writes none.
          listingFile: listingFileFor(opts.repoRoot) },
        entry,
        {
          record: false,
          onLine: (line) => {
            // A line that does not parse is DROPPED, not fatal: what the board
            // loses is one line, and throwing would lose the whole partial answer.
            let msg;
            try {
              msg = FleetScanLineSchema.parse(JSON.parse(line));
            } catch {
              return;
            }
            if (msg.kind === 'plan') {
              arrived = mergePlan(arrived, msg.plan);
              publishPartial();
            }
          },
        },
      );
      parsed = scanned.reading;
    } else {
      parsed = bridged.pulse;
    }
    const complete: FleetReading = parsed;
    // Against `before`, captured at the top of this function — because
    // `entry.pulse` stopped being the previous answer the moment this scan
    // published its first plan. That capture is what keeps the sentence below
    // true now that the assignment is no longer the only moment both answers
    // exist.
    //
    // The success path's half of the cache's one-directional rule. Three lines
    // down, a FAILED scan is refused the right to overwrite a good result; this
    // is the case that rule missed, because it assumed the only way to be less
    // informative was to fail. A scan that exits 0 and describes fewer plans is
    // accepted — it may be right, and a view that cannot shrink keeps dead rows
    // forever — but it is MARKED, so the tab degrades rather than hiding.
    //
    // Overwritten on every success, including with null: this describes the
    // latest transition, not a history. A scan that recovers the missing plans
    // clears the mark, which is the behaviour that makes a populated one worth
    // looking at.
    // Comparing a finished scan to the partial view of itself would report the
    // shrink as zero every time, because the two are the same document; the
    // question this field answers is what the LAST COMPLETE answer had that
    // this one does not.
    entry.shrink = pulseShrink(before, complete, entry.at);
    entry.pulse = complete;
    // The scan finished and said this, so the composition above is retired: no
    // plan is being carried over from a previous answer any more. Set beside
    // the pulse it describes, never later — a gap between the two is a window
    // where a complete document reads as partial.
    entry.pulseComplete = true;
    // THE SAME MOMENT, AND ONLY THIS MOMENT. A delivery decision reads this
    // rather than `pulse`, which the next scan's first plan line will overwrite
    // with a fragment. Written beside the flag it mirrors so the two can never
    // disagree about which document finished.
    entry.lastComplete = complete;
    // The extra reads travel with the pulse: from this scan, or from the
    // bridge the fleet wrote. `tipAt` is not bridged, and is a display-only
    // read of the refs, so it is taken here when the fleet owns the scan.
    if (scanned !== null) {
      entry.ages = scanned.ages;
      entry.tipAt = scanned.tipAt;
      entry.branchUrlBase = scanned.branchUrlBase;
      entry.approvedAt = scanned.approvedAt;
      entry.ideaPlans = scanned.ideaPlans;
    } else if (bridged !== null) {
      entry.ages = bridged.ages;
      entry.tipAt = (await branchAges(refsFor(opts))).tipAt;
      entry.branchUrlBase = bridged.branchUrlBase;
      entry.approvedAt = bridged.approvedAt;
      entry.ideaPlans = bridged.ideaPlans;
    }
    // THE RELEASE VERSION, from the release branch's own `package.json`. From
    // the REFS for the reason stated one line up: the PR map is on its own
    // timer and is still null at the first git refresh.
    if (!skipDisplay) entry.versions = await releaseVersions(opts);
    // EACH PLAN'S BASE HOLD, from the refs on the same clock: one shared-reader
    // call per plan, never one per row.
    if (!skipDisplay) entry.baseHolds = await planBaseHolds(opts, complete);
    // WHICH BRANCHES STILL CARRY WORK, from the refs for the reason stated
    // above: this is a question about git, and the PR map is on its own timer.
    // `complete.main` rather than a literal — the default branch is the pulse's
    // to name, and a repo whose trunk is not `main` must not have every one of
    // its branches read as unmerged.
    if (!skipDisplay) {
      entry.unmerged = await unmergedBranches(opts, complete.main);
      entry.claimOnly = await claimOnlyBranches(opts, complete.main, entry.unmerged);
    }
    // WHAT THE WAITING WORKERS ASKED, read here and nowhere else.
    //
    // After `entry.pulse` is assigned, because the pulse is what says WHICH
    // branches are waiting and where their worktrees are — this reads no
    // directory the scan did not just report.
    //
    // Costs nothing on a fleet with no questions in it: `workerQuestions`
    // returns immediately when the pulse names no `waiting` branch with a local
    // worktree, so the ordinary refresh spawns nothing at all.
    if (!skipDisplay) entry.questions = await workerQuestions(parsed, opts.repoRoot);
    entry.appliedBridgeAt = owned && bridged !== null ? bridged.at : null;
    entry.at = owned && bridged !== null ? bridged.at : Date.now();
    // THE FETCH, NOT THE SCAN. `complete.fetch_failed` is this pulse's own
    // word on whether `git fetch` of the ref succeeded; a scan keeps running
    // after a failed fetch, so `entry.at` above moves regardless. Left
    // unchanged on a failed fetch — the only way an age can date the LAST
    // SUCCESSFUL fetch rather than the last finished scan.
    if (complete.fetch_failed !== true) entry.fetchedAt = entry.at;
    entry.error = null;
    // THE BOARD WRITES NO BRIDGE. The fleet is its only writer; the board reads
    // it through the `FleetState` port and a failed or absent bridge is a scan.
    //
    // THE BOARD ACTS ON NO PULSE. Auto-dispatch and auto-delivery run in
    // `plot-fleetd` on the scan it owns, so a stopped board stops neither.
  } catch (err) {
    // A failed refresh NEVER overwrites a good result. Replacing real state
    // with emptiness because one scan failed is what makes a monitoring view
    // untrustworthy — the tab keeps the last pulse, its age, and this error.
    const message = err instanceof Error ? err.message : String(err);
    // A TIMEOUT SAYS WHAT IT COUNTED, NOT WHAT MADE IT SLOW. `withEstate`
    // appends the two measured counts only when this is a budget overrun and
    // they could be read — a scan that failed any other way, or a repo that
    // could not be probed, keeps the bare message. The counts are paid here, on
    // the failure path, because it is the only path that needs them and the scan
    // is already dead.
    //
    // They describe the estate; they do not diagnose the scan. This comment
    // claimed the stronger thing until the claim was tested against reality —
    // 81 % of a 131 s scan was measured OUTSIDE git, so the estate cannot be the
    // explanation, whatever its size. Naming the plan the scan died in would be
    // a real diagnosis and `--stream` makes it reachable; that is the follow-up,
    // not this.
    entry.error = isTimeout(message)
      ? withEstate(message, await measureEstate(opts))
      : message;
  } finally {
    entry.running = false;
  }
}

/**
 * A cache entry as a fresh process starts one — every field at its cold-start
 * value, nothing bridged in. The ONE definition of that shape, so a test can
 * build an entry the same way the server does rather than copying a literal
 * that would drift from this one.
 */
export function freshCacheEntry(): CacheEntry {
  return {
    calls: 0,
    pulse: null, ages: new Map(), tipAt: new Map(), at: null, fetchedAt: null, error: null, scanNote: null, shrink: null, branchUrlBase: '',
    // Empty until the first SUCCESSFUL scan. A restart therefore remembers no
    // section, so every row is unplaced until one completes — which is the
    // honest answer rather than a section invented from a pulse this process
    // never saw.
    sections: new Map(),
    // Empty at construction, which is the whole of "a restart re-derives
    // everything": nothing survives this process, so the first pulse is cold.
    terminal: '',
    // Empty and null: no listing has been made, which is what lets the first
    // scan spend one whatever the account's rate says.
    listing: '', listingAt: null, listingIntervalMs: REFRESH_MS,
    listingBranches: 0, listingReusedAgeMs: null, listingHeld: null,
    // No back-off held at cold start: the first scan is unconditional, same as
    // the empty listing above.
    backoffUntil: null, backoffMs: null,
    approvedAt: new Map(),
    ideaPlans: new Map(),
    versions: new Map(),
    baseHolds: new Map(),
    // Empty until the first scan, which is *nothing measured* rather than
    // *nothing unmerged* — see {@link unmergedBranches}. No row is added from an
    // empty set, so a board that has not scanned yet looks exactly as it did
    // before this field existed.
    unmerged: new Set(),
    claimOnly: new Set(),
    questions: new Map(),
    // `null` before the first lookup — not `unsupported` and not `answered`:
    // a board that has not asked must not render an empty inbox as a clear
    // one, and must not stand in for a host it has not yet learned has no
    // issue read either. `createFromIssueVerdict` reads `null` as "pending".
    issues: [], issueAnswer: null, issueError: null, issueAbsence: null, issueAbsenceKind: null, waiting: null, planMetas: null, agents: [], registry: undefined,
    // Undefined until the first refresh asks, which is NOT `unknown`: nothing
    // has been asked yet, so the header renders nothing rather than reporting a
    // reading that was never attempted.
    supervisor: undefined,
    heartbeat: null,
    viewSource: null,
    // Empty at construction — nothing was dispatched before this process began,
    // and a restart re-derives liveness from git rather than trusting a set.
    prs: null, prsByNumber: null, prsByHead: null, runs: new Map(), prReader: 'this board', prAt: null, prAnsweredAt: null, prError: null, appliedBridgeAt: null, prSpendPerHour: null,
    prResetAt: null, prConcurrency: PR_CONCURRENCY_START,
    prLimit: null, prFullReadFailedAt: null, prPendingReaskStreak: new Map(), prReaskAt: new Map(), prMergeabilityOwed: new Map(),
    prLimitBasis: 'unknown',
    prAccount: null, prSlotsHeld: null,
    // 0, so the first fetch happens immediately rather than a minute in.
    prNextAt: 0, prNextIsBackoff: false, prNextScheduled: true, prIntervalMs: PR_REFRESH_MS,
    issueNextAt: 0, issueNextIsBackoff: false, issueRequests: 0, issueBackoffUntil: null, issueConnector: null, issueAccount: null,
    issueSets: null, issueAt: null, ticketPlans: null, refutedIssues: new Set(),
    // Null, never 'github': "not yet asked" and "asked, and it is GitHub" are
    // different answers, and `resolveBackend` distinguishes them to ask once.
    backend: null,
    pulseComplete: true,
    // Null, NOT the cold-start `true` above: `pulseComplete` starts true so a
    // null pulse reads as "nothing has arrived" exactly as before, while this
    // field says no scan has finished in this process. `deliveryPulse` reads
    // the pair and answers null, so a delivery waits for the first scan rather
    // than being judged against nothing.
    lastComplete: null,
    // Null: no event stream is attached yet, so no pulse runs.
    pulseClock: null, clients: 0, coldReadAt: null, stopped: false, running: false, prRunning: false,
  };
}

const cacheEntry = (opts: BuildBoardOptions): CacheEntry => {
  const key = cacheKey(opts);
  let entry = caches.get(key);
  if (entry) return entry;

  entry = freshCacheEntry();
  caches.set(key, entry);
  // THE BRIDGE, read once — the only read in the process's life.
  //
  // A `node --watch` restart takes this cache with the process, and a freshly
  // started board therefore had nothing to degrade to: measured on 2026-08-17,
  // `0 branches across 0 plans` while five agents were working. The file is the
  // previous process's last good answer, and serving it labelled with its real
  // age is #141's *degrade, do not hide* applied to the server's own side of
  // the same failure.
  //
  // `entry.at` is the SCAN's timestamp, not this moment: the page's age, its
  // banner and its stopped clocks are all driven from it, so a bridged pulse
  // must age from when it was true rather than from when it was loaded. Passing
  // `Date.now()` here would present a payload from ten minutes ago as fresh,
  // which is the one thing worse than showing nothing.
  //
  // Null covers every way of not having one — no file, unreadable, a foreign
  // shape, or simply too old to mean anything — and leaves the cold-start
  // behaviour exactly as it was.
  const seeded = fleetStateFor(opts).readSync();
  if (seeded.ok && seeded.value !== null) {
    const warm = seeded.value;
    entry.pulse = warm.pulse;
    entry.ages = warm.ages;
    entry.branchUrlBase = warm.branchUrlBase;
    entry.approvedAt = warm.approvedAt;
    entry.ideaPlans = warm.ideaPlans;
    entry.at = warm.at;
    // The bridged pulse carries its own `fetch_failed`, same rule as `refresh`:
    // a seed from a scan whose fetch failed must not seed `fetchedAt` as if it
    // had succeeded.
    if (warm.pulse.fetch_failed !== true) entry.fetchedAt = warm.at;
    entry.lastComplete = warm.pulse;
  }
  // THE FIRST READ, whoever asked: one scan and no PR read. No pulse starts
  // here; `watchFleet` starts it when an event stream attaches, and its first
  // PR read starts the PR reader. A PR read here would start a
  // `plot-pr-reader.mjs` that no attached page asked for.
  entry.coldReadAt = Date.now();
  void refresh(opts, entry);
  return entry;
};

/** What the pulse and a cold read start: a clock, the scan, the PR read, and the reader's release. */
export interface FleetWatchDeps {
  clock: Clock;
  scan: () => Promise<void>;
  readPrs: () => Promise<void>;
  /** Stops following the PR reader, so it exits on its next beat. */
  releaseReader: () => Promise<void>;
}

const watchDepsFor = (opts: BuildBoardOptions, entry: CacheEntry): FleetWatchDeps => ({
  clock: clockSystem(),
  scan: () => refresh(opts, entry),
  readPrs: () => maybeRefreshPrs(opts, entry),
  releaseReader: () => releaseReader(opts, entry),
});

/**
 * Starts or stops one cache entry's pulse for `count` attached event streams.
 *
 * With `pulseWanted` true and no pulse running, it starts the pulse and runs one
 * scan and one PR read at once, so a page that attaches after a stop catches up
 * within one scan. With `pulseWanted` false it stops the pulse, keeps the
 * cache, and releases the PR reader: the board removes its reader-lock
 * heartbeat, and the reader exits on its next beat.
 *
 * @param entry - the cache entry.
 * @param count - the event streams now attached.
 * @param deps - the clock, the scan, the PR read and the reader's release.
 */
export const watchEntry = (entry: CacheEntry, count: number, deps: FleetWatchDeps): void => {
  entry.clients = count;
  if (!pulseWanted({ clients: count })) {
    const wasRunning = entry.pulseClock !== null;
    entry.pulseClock?.stop();
    entry.pulseClock = null;
    if (wasRunning) void deps.releaseReader();
    return;
  }
  if (entry.pulseClock !== null) return;
  // ONE CLOCK, TWO DIVISORS, where there were two timers.
  //
  // This cache key IS the machine's identity — `repoRoot + scriptsDir`, which
  // is what distinguishes three Plot instances on one laptop — so one pulse per
  // entry is `DESIGN-pulse.md`'s *one machine, one pulse* rather than a timer
  // per repository that happens to look like one.
  //
  // The isolation the two timers bought is NOT spent here. It moved into
  // `beat`, which dispatches synchronously and awaits nothing: git is local and
  // free at 5 s, the host is metered and pointless below a minute, they failed
  // independently already, and they still fire independently. A rate-limited
  // host cannot stall the git scan that has nothing to do with it.
  const pulse = startPulse(deps.clock, REFRESH_MS);
  entry.pulseClock = pulse;
  // The tick per subscriber, looked up by name rather than chosen by a
  // condition: a `name === 'fleet-scan' ? … : …` would wire the PR reader twice
  // on a typo, silently, and both cadences would then be 60 s.
  const ticks: Record<string, () => Promise<void>> = {
    'fleet-scan': deps.scan,
    'pr-reader': deps.readPrs,
  };
  for (const { name, everyNthBeat } of boardDivisors()) {
    pulse.add({ name, everyNthBeat, tick: ticks[name] });
  }
  void deps.scan();
  void deps.readPrs();
};

/**
 * Starts one scan for a plain request where `coldReadDue` says so, and never
 * starts the pulse.
 *
 * @param entry - the cache entry.
 * @param now - the request's epoch milliseconds.
 * @param scan - starts one scan.
 */
export const coldRead = (entry: CacheEntry, now: number, scan: () => Promise<void>): void => {
  const due = coldReadDue({
    pulseRunning: entry.pulseClock !== null,
    scanning: entry.running,
    lastScanAt: entry.at,
    lastColdReadAt: entry.coldReadAt,
    now,
    refreshMs: REFRESH_MS,
  });
  if (!due) return;
  entry.coldReadAt = now;
  void scan();
};

/**
 * The cache entry for `opts`. A plain request reads it as it stands, and starts
 * one scan where no pulse runs and the last read is older than `REFRESH_MS`.
 */
export function ensureCache(opts: BuildBoardOptions): CacheEntry {
  const fresh = !caches.has(cacheKey(opts));
  const entry = cacheEntry(opts);
  if (!fresh) coldRead(entry, Date.now(), () => refresh(opts, entry));
  return entry;
}

/**
 * Runs the board's pulse exactly while an event stream is attached.
 * `index.ts` passes this to `startEventHub` as `onClients`.
 *
 * @param opts - the board's repo root and scripts directory.
 * @param count - the event streams now attached.
 */
export const watchFleet = (opts: BuildBoardOptions, count: number): void => {
  const entry = cacheEntry(opts);
  watchEntry(entry, count, watchDepsFor(opts, entry));
};

/**
 * Re-derives the view from fleetd's snapshot when a new generation arrives.
 * `index.ts` passes this to `startEventHub` as `onSnapshot`.
 *
 * Reads the heartbeat the last refresh read and starts nothing. The agents keep
 * the last refresh's reading until the next beat.
 *
 * @param opts - the board's repo root and scripts directory.
 * @returns true where the board serves from the snapshot and installed the
 *   new view, so the hub sends one event; false otherwise.
 */
export const fleetSnapshotArrived = (opts: BuildBoardOptions): boolean => {
  const entry = caches.get(cacheKey(opts));
  if (entry === undefined) return false;
  const now = Date.now();
  const held = snapshotToServe(opts, entry, entry.heartbeat, now);
  if (held === null) return false;
  installSnapshotView(entry, held, now);
  return true;
};

/**
 * Seconds since the cache's plan ref was last read successfully, for
 * `/api/board` to report beside `planSource` — null while no read has ever
 * succeeded.
 */
export function planRefAgeSeconds(opts: BuildBoardOptions): number | null {
  const entry = ensureCache(opts);
  return serverPlanRefAgeSeconds(entry.fetchedAt, Date.now());
}

/**
 * The board's two subscribers, and the divisor each one counts by.
 *
 * DERIVED FROM THE BASE, never written down. `12` is right only because the
 * base is 5 s — `divisorFor` reads it off `REFRESH_MS` and `PR_REFRESH_MS`, so
 * moving either constant moves the cadence with it and no literal has to be
 * found and edited. That is the whole reason a subscriber names a divisor
 * rather than a period.
 *
 * Exported so a test can assert the cadences the board actually wires, rather
 * than grepping this file for a number. What it returns IS what `ensureCache`
 * subscribes; there is no second list.
 *
 * @returns the scan at every beat, and the PR reader at every twelfth.
 */
export function boardDivisors(): { name: string; everyNthBeat: number }[] {
  const base = createPulse(REFRESH_MS, 0);
  return [
    // 1: git is local and free, so the scan takes every beat.
    { name: 'fleet-scan', everyNthBeat: divisorFor(base, REFRESH_MS) },
    // 12: the host is metered, and firing it at 5 s spent a 5000/hour budget in
    // a working day — measured 2026-08-16, `remaining 0/5000, used 5007`.
    { name: 'pr-reader', everyNthBeat: divisorFor(base, PR_REFRESH_MS) },
  ];
}

/**
 * PR records by number from the fleet cache, or null while none has landed.
 *
 * Never runs the adapter inline — same rule as `buildFleet`, and the reason the
 * board stays fast. `ensureCache` only *starts* the background refresh (it
 * returns before the first fetch resolves), so an early board request returns
 * null and its cards render PR numbers without links until the next poll picks
 * them up. Absent data, rendered as absent rather than waited for.
 */
export function prsByNumber(opts: BuildBoardOptions): Map<number, PrRecord> | null {
  return ensureCache(opts).prsByNumber;
}

/**
 * The prefix for this repository's branch pages on its host, as the scan read
 * it from `origin`; `''` where the host's branch-page shape is not known or no
 * scan has run.
 */
export const branchUrlBaseFor = (opts: BuildBoardOptions): string => ensureCache(opts).branchUrlBase;

/**
 * The prefix for this repository's issue pages on its host, where the git host
 * answers the repository's issues: `https://github.com/org/repo/issues/` on
 * GitHub, `https://bitbucket.org/ws/repo/issues/` on Bitbucket Cloud.
 *
 * @param opts - the board's repo root and scripts directory.
 * @param declaredTracker - the `Tracker` config value as read; `null` where it could not be read.
 * @returns the prefix, or `''` where a `Tracker` names another service, the
 *   config could not be read, or the host's page shape is unknown.
 */
export const issueUrlBaseFor = (opts: BuildBoardOptions, declaredTracker: string | null): string => {
  const entry = ensureCache(opts);
  const repo = entry.branchUrlBase.match(/^(.*\/)(?:tree|branch)\/$/)?.[1];
  if (repo === undefined || declaredTracker === null) return '';
  const source = issueSource({ declared: declaredTracker, gitHost: entry.backend ?? '', listers: TRACKER_LISTERS, hosts: HOST_ISSUE_LISTERS });
  return source.ask === 'git-host' ? `${repo}issues/` : '';
};

/**
 * The cached fleet pulse, or null while none has landed.
 *
 * The same shape and the same rules as `prsByNumber` above — synchronous, never
 * runs the scan inline, null on a cold cache. It exists so a board CARD can
 * report claimed/eligible counts from git rather than from a plan annotation
 * nobody writes: a claim is a pushed ref, and this is where the board already
 * knows about refs.
 *
 * Null must not be flattened into zeros by callers. "No pulse yet" and "nothing
 * is claimed" are different answers, and rendering them alike is the defect
 * this export was added to remove.
 */
export function pulseFor(opts: BuildBoardOptions): FleetReading | null {
  return ensureCache(opts).pulse;
}

/**
 * Whether the cached pulse is EVERY plan the scan found, or only what had
 * arrived before it was cut short.
 *
 * The companion `pulseFor` needs and cannot carry: a `FleetReading` describes the
 * plans in it and says nothing about the ones missing from it, so completeness
 * lives beside the pulse on the cache entry (`pulseComplete`) and travels as its
 * own answer. `/api/board` already publishes it as `complete`; this is the same
 * field for the server-side readers that gate on it.
 *
 * True on a COLD cache, matching `pulseComplete`'s own default and for the same
 * reason: `pulseFor` already returns null there, and "nothing has arrived" is
 * said once rather than twice. A caller holding a null pulse learns nothing from
 * this and must not read `true` as *the scan finished*.
 *
 * Read by the delivery gate, where the distinction decides an operator's action:
 * a plan absent from a PARTIAL pulse has not been reached, and reading that as
 * "its branches have not merged" is the defect this pair of accessors ends.
 */
export function pulseCompleteFor(opts: BuildBoardOptions): boolean {
  return ensureCache(opts).pulseComplete;
}

/**
 * The pulse of the last scan that FINISHED, or null until one has in this
 * process.
 *
 * The third member of the pair above, and the one a DELIVERY decision needs.
 * `pulseFor` answers *what is on screen* — which during a scan is a fragment —
 * and this answers *what was last measured whole*. A merged branch cannot
 * unmerge, so the older answer is still true about every branch it named; which
 * is a different claim from being true about this plan, and `deliveryPulse` is
 * the rule that tests the difference.
 *
 * Null on a cold cache, where `pulseCompleteFor` reports true over a null
 * pulse. A caller must read the pair through `deliveryPulse` rather than
 * choosing between them here.
 */
export function lastCompletePulseFor(opts: BuildBoardOptions): FleetReading | null {
  return ensureCache(opts).lastComplete;
}

/**
 * Stop the refresh clocks and keep the caches. A test that counts the processes
 * one request starts calls this after a warm call: the request then reads the
 * warm caches and the loop starts nothing of its own. `stopFleetRefresh` clears
 * the caches, so it cannot serve that count.
 */
export const pauseFleetRefresh = (): void => {
  for (const entry of caches.values()) {
    entry.pulseClock?.stop();
    entry.pulseClock = null;
  }
};

/** Stop the refresh clocks and clear the caches. Tests need this; the server never calls it. */
export function stopFleetRefresh(): void {
  // One `stop` per entry where there were two `clearInterval`s: both cadences
  // are subscribers on the one clock, so stopping it stops both.
  for (const entry of caches.values()) {
    entry.stopped = true;
    entry.pulseClock?.stop();
  }
  caches.clear();
}


/**
 * Which group a branch belongs to, and why.
 *
 * Two sources, in a deliberate order. A branch WITH a PR is answered by the PR:
 * once work is up for review, what it waits for is decided there rather than by
 * commit age. Everything else — merged, unpushed, claimed-but-empty — is
 * answered by git, exactly as before PR data existed.
 *
 * Every group still renders even when empty. An absent group is
 * indistinguishable from an empty one, and `waiting-on-machine` showing nothing
 * must mean "no CI is running", not "the board cannot tell".
 */
/**
 * What a NOT-STARTED row is waiting for — the field the colour reads.
 *
 * A SEPARATE function rather than a fourth return value on `classify`, which
 * already takes nine parameters and answers a different question: `classify`
 * decides which SECTION a row belongs to, this decides what a row in one
 * section is waiting for. Splitting them keeps each one testable against its
 * own inputs, and keeps this one pure enough to assert exhaustively.
 *
 * It takes the same inputs `classify` uses for the same rows, so the two cannot
 * disagree — and the group is passed in rather than re-derived, so a row that
 * `classify` placed elsewhere gets `null` by construction instead of by a
 * matching rule that could drift.
 *
 * The order is the same as `classify`'s and that is deliberate: an earlier slice
 * outranks a Draft plan, because both are true of a Draft plan's later slices
 * and the slice is the more specific statement. Saying the weaker of two true
 * things is how a note stops being worth reading — and the colour must not
 * contradict the note beside it.
 *
 * DEFERRED joins DRAFT under `you`. Both wait on a person with no clock
 * running; they differ in which action — approve versus un-shelve — and the
 * note already says which.
 *
 * WITHIN A PLAN THAT CAN STILL MOVE, and that bound is `classify`'s to keep
 * rather than this function's. A deferred branch of a `Delivered` or `Released`
 * plan waits on nobody — the plan shipped and the shelf is part of its history
 * — so `classify` sends it to DONE and the group guard above answers null for
 * it. This function does not repeat that test: it derives from `group` for the
 * same reason the Draft arm was deleted rather than left unreachable, and a
 * second copy of the phase rule here would be the drift that pairing prevents.
 */
/**
 * Does this PR ask NOTHING of a person right now?
 *
 * **A draft is still the author's.** A draft PR says "I am not finished" — it
 * is the clearest possible WORKING row.
 *
 * **Pending is waiting on CI, not on review.** A pending PR's checks are still
 * running — no person can review it yet.
 *
 * **A green non-draft PR needs review.** This is the #389/#390/#391 fix: three
 * ready green PRs sat reviewable and invisible because they were treated as
 * "asking nobody" while their workers ran. A green non-draft PR says "I am
 * finished and need review" — it IS somebody's errand.
 *
 * The 2026-08-17 fix that added `green || pending` here was scoped one notch
 * too wide for GREEN: that defect was an agent whose DRAFT PR went green,
 * still the author's, still WORKING. Green non-draft is now excluded.
 */
export function prAsksNobody(pr: PrRecord): boolean {
  if (pr.draft) return true;
  const s = prState(pr);
  return s === 'pending';
}

/**
 * Whether a branch carries no work: no commits, no claim, no PR.
 *
 * `open` names a branch nobody created. `waiting` and `blocked` replace `open` or
 * `unknown` (see `BranchStateSchema`), so they count only where the state under
 * them is `open`. `unknown` counts nowhere: the host could not be asked, so the
 * branch may hold merged work, and a row must not state that nobody started it.
 *
 * @param state - the branch's state, as the scan reports it.
 * @param ownState - the state before the prerequisite (`BranchSchema.own_state`);
 *   absent on a pulse from an older scan.
 * @returns true for `open`, and for `waiting` or `blocked` over `open`; false
 *   otherwise, including a `waiting` or `blocked` branch with no `ownState`.
 */
export const hasNoWork = (state: BranchState, ownState?: BranchState): boolean =>
  state === 'open' || ((state === 'waiting' || state === 'blocked') && ownState === 'open');

export function waitingOnFor(
  group: WaitingGroup,
  state: BranchState,
  verdict: string,
  planPhase: string | null,
  /** Whether the branch carries no work (`hasNoWork`). Defaults to `state === 'open'`. */
  unbegun: boolean = state === 'open',
): WaitingOn | null {
  if (group !== 'not-started') return null;
  // A shelved branch waits on a person — a deliberate hand-back. It reaches
  // `not-started` by its own route, never through the `open` arm below.
  //
  // THAT ROUTE IS NOW GUARDED, and this line is correct because of it rather
  // than in spite of it. It once read *the one row here that a phase check does
  // not account for*, and that was true and was the defect: a deferred branch of
  // a plan Released four months earlier answered `you`, naming a person who had
  // nothing left to do. `classify` now asks the plan's phase in the deferred arm
  // as well, so a finished plan's shelf leaves the section entirely and the
  // group guard above returns null before this line can run.
  //
  // So the answer is UNCHANGED and its scope is narrower: every deferred row
  // still reaching here belongs to an APPROVED plan — the only phase whose
  // shelved branch stays in NOT STARTED. A DRAFT plan's shelf leaves for WAITING
  // ON YOU in the deferred arm, and a finished plan's leaves for DONE, so both
  // are gone before the group guard above lets this run. For an approved plan
  // the hand-back is real: somebody shelved this branch and somebody may
  // un-shelve it, which is a person, with no clock running. The note beside the
  // colour says which action.
  if (state === 'deferred') return 'you';
  if (!unbegun) return null;
  // A `waiting` or `blocked` branch waits on its declared prerequisite, whatever
  // its slice's verdict says. It cannot be started until that branch lands.
  if (state === 'waiting' || state === 'blocked') return 'time';
  // An earlier slice, WITHIN an approved plan — which is now the only kind of
  // plan whose unbegun branches reach this section at all.
  if (verdict !== 'eligible') return 'time';
  // THE DRAFT ARM IS GONE, and its absence is the point rather than an
  // oversight. It used to answer `you` for a Draft plan's first slice, because a
  // Draft plan's branches sat in NOT STARTED and needed a colour saying they
  // could not be taken. They no longer sit here: `classify` sends the whole
  // plan to WAITING ON YOU, so the guard above returns null before this line
  // could run.
  //
  // Deleted rather than left unreachable. A dead arm here is a SECOND rule
  // asserting that Draft rows belong in this section — the drift this function
  // exists to prevent, and the reason it derives from `group` rather than
  // re-deciding it. The concern the old arm answered is answered better by the
  // move: a four-slice Draft plan no longer puts four loud rows on the board for
  // one pending approval, because it puts none.
  //
  // `planPhase` stays in the signature: the caller reads it from the same pair
  // of facts, and a parameter removed here would silently shift the argument
  // list of every spread-tuple caller in the suite — a trap this file has
  // sprung once already.
  void planPhase;
  return 'click';
}

/**
 * WHETHER THIS ROW CAN BE STARTED — the four verdicts, computed from the same
 * facts `waitingOnFor` reads but answering a different question.
 *
 * `waitingOnFor` answers *what is this row waiting for* — a colour, visible on
 * every row in NOT STARTED. This answers *can I start this*, a yes/no that
 * earns a word only where the question applies: approved plans with eligible
 * branches, and the three reasons such a branch cannot be taken.
 *
 * ## The four verdicts
 *
 *   `start-work`           brief present, slice eligible, plan approved
 *   `needs-brief`          slice eligible, plan approved, no brief
 *   `waiting-on-approval`  plan is Draft — approve it or leave it
 *   `someone-is-on-it`     `wip` or `claimed` — not yours to start
 *
 * NULL where the question does not apply: a merged branch is finished work, a
 * deferred branch was deliberately shelved, a blocked branch cannot advance
 * until an earlier slice lands. The row renders no startability word for any of
 * them, rather than a word that closes the question.
 *
 * ## Why the branch state gates the whole function
 *
 * `wip` and `claimed` are evidence SOMEBODY HAS IT. A claim is a pushed ref,
 * checked atomically by `plot-dispatch.sh`; `wip` is uncommitted work on a
 * previously-open branch. Both mean the branch is taken, whatever the plan
 * phase says.
 *
 * `merged` is finished work. Finished work is not someone working, and
 * startability does not apply — there is nothing to start.
 *
 * `deferred` was deliberately shelved. A shelved branch waits on a person who
 * *un-shelves* it, which is a different act from *starts* it; `someone-is-on-it`
 * would be the wrong answer and `start-work` would be a lie.
 *
 * `open` is the one state that can be started, and every guard after it refines
 * that question.
 *
 * ## Why null is not a fifth verdict
 *
 * A verdict that says *this question is inapplicable* is indistinguishable from
 * a value a server predating the field never computed. Both render the same:
 * silence. But the null is not a DEFAULT — it is the honest answer for every
 * row outside `not-started`, and for every merged, deferred or blocked branch
 * inside it.
 *
 * @returns One of the four verdicts, or null where none applies.
 */

/**
 * The slice verdict as a VALUE, or null where the scan did not report one this
 * board recognises.
 *
 * `classify` takes `verdict` as a `string` — it is a field off a JSON pulse, and
 * an older or newer scan may put anything in it — so the row's typed field needs
 * this one gate between the two. Parsed rather than cast: a cast would put an
 * unrecognised word on the row as though the scan had said it.
 *
 * NULL FOR EVERYTHING ELSE, including "". Absent is not a guess, which is the
 * rule `planPhase` already follows a few dozen lines below: a pulse that
 * reported no verdict licenses no claim about a slice, and a row with null here
 * renders exactly as the board did before the field existed.
 */
// THE VERDICTS ARE DOMAIN RULES, RE-EXPORTED HERE. `startabilityVerdict` and
// `sliceVerdict` moved to `packages/domain/src/rules/verdict.ts`: a verdict
// answers a question about a Slice, which is a judgement rather than a
// rendering concern, and this file is the view layer.
//
// Re-exported rather than repointed at every call site. The plan's condition is
// that this file holds no COPY, and a re-export is not one — it is the same
// function, named here for the callers that already import it. Changing forty
// imports would make a move look like a rename.
//
// ALIASED, AND THE ALIAS IS LOAD-BEARING. The domain exports TWO different
// functions whose names collide under this rename: `waveVerdict`
// (`rules/verdict.ts`, one string argument, parses the scan's word) and
// `sliceVerdict` (`rules/eligible.ts`, two arguments, decides a verdict from
// readings). This file wants the FIRST. Dropping the alias binds the name to
// the second, and tsc reports it as an arity error rather than as the wrong
// function — which is what it actually is.
import {
  briefWriterState,
  createPulse,
  divisorFor,
  doubleClaimedBranches,
  fetchPredatesTip,
  quietKind,
  quietPlacement,
  reportedCause,
  quietNote,
  readingLoss,
  sliceReadings,
  mergedFactOf,
  startabilityVerdict,
  startPulse,
  pulseWanted,
  coldReadDue,
  readerWanted,
  waveVerdict as sliceVerdict,
  type QuietBranchReadings,
  type QuietKind,
  type RunningPulse,
  DEFAULT_PHASE_MAP,
  phaseOfPlan,
  type PhaseMap,
} from '@plot-pm/domain';
import { planStateOf } from '@plot-pm/domain/entities/plan';
import { branchForeignReason } from '@plot-pm/domain/rules/slice-foreign-repo';

/** A plan's `State:` word as `AgentRow.planState`: the domain's reading, with an absent word and `none` as null. */
const planStateOrNull = (wire: string | undefined): AgentRow['planState'] => {
  const state = planStateOf(wire ?? '');
  return state === 'none' ? null : state;
};
import { clockSystem } from '@plot-pm/domain/adapters';
import type { Clock } from '@plot-pm/domain/ports/clock';

export { startabilityVerdict, sliceVerdict };
export type { StartabilityVerdict, BriefState } from '@plot-pm/domain';


/**
 * The one SLICE ENTITY, assembled from the pulse where the verdicts already are.
 *
 * The scan emits `plan → wave → branch` with a verdict per slice; this flattens
 * it to one {@link Slice} per `(plan, wave)`, carrying what a slice is asked
 * about — its identity, its branches, its verdict, its ONE section, its
 * completeness — so no consumer has to re-derive any of it from the rows. That
 * re-derivation, at 33 call sites choosing 33 predicates, is the defect
 * `the-wave-is-a-thing-the-board-can-hold` exists to end; this is the single
 * answer they read instead.
 *
 * DERIVED ONCE, HERE, FROM THE SCAN. `verdict` is the scan's own, parsed
 * through the same `sliceVerdict` gate the row uses — never re-computed.
 * `complete` reads the branch states this pulse already carries; `section`
 * follows from `complete`. No host call, no second scan: every field is a
 * reading of `pulse`, which `rowsFromPulse` has already been handed.
 *
 * The plan identity is the DISPLAY name — the basename with its date prefix and
 * `.md` stripped — the exact spelling `rowsFromPulse` writes into a row's
 * `plan`, so a consumer joining a slice to its rows reads one string from both.
 */
/**
 * The slices the payload carries, from the domain's readings.
 *
 * THE JUDGEMENT IS THE DOMAIN'S AND THE SECTION IS THIS FILE'S. `sliceReadings`
 * decides what a slice IS — its branches, its verdict, whether it is complete —
 * and this maps that onto the `Wave` the view groups and renders. A rule that
 * named sections would be deciding where a row is drawn.
 */
export function deriveSlices(pulse: FleetReading, index: PrIndex | null = null): Slice[] {
  return sliceReadings(pulse).map((slice) => ({
    merge: slice.merge,
    ...(slice.merge === 'merged' && mergedFactOf(slice.branches, index) !== undefined
      ? { mergedFact: mergedFactOf(slice.branches, index) }
      : {}),
    plan: slice.plan,
    name: slice.name,
    branches: [...slice.branches],
    verdict: sliceVerdict(slice.verdict),
    section: (slice.complete ? 'done' : 'not-started') as WaitingGroup,
    complete: slice.complete,
    planSliceCount: slice.planSliceCount,
  }));
}


/**
 * What `plot-dispatch.sh` names the worker's log inside the worktree it made.
 *
 * A SECOND SPELLING OF `worker-log.ts`'s `WORKER_LOG_NAME`, and importing that
 * one instead would be the obvious move. It cannot be done: `worker-log.ts`
 * imports `pulseFor` from THIS module, so the arrow already points that way and
 * reversing it closes a cycle. The name is `plot-dispatch.sh`'s, fixed at the
 * point the worktree is made, and both readers are describing the same shell
 * constant rather than agreeing on a convention of their own.
 *
 * The duplication is therefore declared rather than hidden — `continue.ts:487`
 * already spells it a third time inline. What must not drift is the SHELL,
 * which is the source both sides read.
 */
const WORKER_LOG_FILENAME = '.plot-worker.log';

/**
 * Where to go and look, for the note of a worker that broke.
 *
 * **The log first, the worktree second, and that order is the reader's.** A
 * crashed agent's log is what says WHY; the worktree is where the rest of the
 * evidence sits and where the work is resumed. Naming the directory alone would
 * make the reader guess the filename — and it is a dotfile, so a plain `ls`
 * does not show it.
 *
 * NEITHER PATH IS PROBED, and that is not laziness. Deciding the clause on
 * `existsSync` would make one sentence depend on a disk read taken at scan time
 * and rendered later, so a log rotated between the two would silently drop the
 * only pointer the row had. The clause says *where a log would be*, which is
 * true whether or not the file survived, and `/api/worker-log` is what answers
 * *is there one* — it already reports `no-log` and `no-worktree` as distinct
 * outcomes precisely so that question has one owner. This is Principle 3 in the
 * small: report the location, conclude nothing about it.
 *
 * Returns "" for an absent worktree, which the caller appends as nothing at all.
 *
 * Exported for test: an implementation that names the directory and forgets the
 * log passes every assertion that only greps for the path.
 */
export function whereToLook(localWorktree: string): string {
  if (!localWorktree) return '';
  // `path.join` rather than a template, so a worktree the scan reported with a
  // trailing slash does not produce a doubled separator in a path a person is
  // about to paste into a shell.
  return ` · log: ${path.join(localWorktree, WORKER_LOG_FILENAME)} (worktree ${localWorktree})`;
}

/**
 * Every declared prerequisite, joined for a sentence a person reads.
 *
 * `a`, `a and b`, `a, b and c` — never an Oxford comma before the final `and`,
 * matching how the one-name sentence always read. The caller guards the empty
 * case, because an empty list is *an unnamed prerequisite*, a different noun
 * rather than a joined list of zero.
 *
 * @param names every prerequisite the plan declares, non-empty.
 * @returns the names joined into one phrase.
 */
function prerequisiteList(names: readonly string[]): string {
  if (names.length === 1) return names[0] as string;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The note for a desk's outstanding question: `waiting on you: <first line>`,
 * or a reason-unavailable sentence when the first line is empty, followed by
 * `asked <age> ago` when the age is known.
 *
 * @param workerQuestion The marker's first line, "" when it could not be read.
 * @param questionAgeMinutes Minutes since the marker was written, or `null`.
 * @param escalationReason Why the unblocker escalated the question, `''` where it did not; appended as `· escalated: <reason>`.
 */
export const questionNote = (
  workerQuestion: string,
  questionAgeMinutes: number | null,
  escalationReason = '',
): string => {
  const asked = workerQuestion
    ? `waiting on you: ${workerQuestion}`
    : 'waiting on you — reason unavailable, look in its worktree';
  const aged = questionAgeMinutes === null ? asked : `${asked} · asked ${humanAge(questionAgeMinutes)} ago`;
  return escalationReason === '' ? aged : `${aged} · escalated: ${escalationReason}`;
};

/**
 * Whether a row has a question: a first line was read, or an age was read.
 * A marker whose content could not be read has an empty first line and an age.
 *
 * @param workerQuestion The marker's first line, "" when none was read.
 * @param questionAgeMinutes Minutes since the marker was written, or `null`.
 */
const hasQuestion = (workerQuestion: string, questionAgeMinutes: number | null): boolean =>
  workerQuestion !== '' || questionAgeMinutes !== null;

/** A PR record with the branch's local tip attached by `buildFleet`; absent where no tip was read. */
export type PrWithTip = PrRecord & { tip?: string };

/** The readings `prRowPlacement` takes from one PR: mergeability, checks, and the commit each names. */
const placementReadings = (pr: PrWithTip) => ({
  mergeable: pr.mergeable,
  checks: pr.checks,
  checksSha: pr.checksSha,
  tip: pr.tip,
});

/**
 * The open PR's condition as a clause: `PR #n, conflicts`, `PR #n, CI running`,
 * `PR #n, checks failing`, and so on, followed by the review note.
 *
 * @param pr The open PR on the branch.
 */
const prEvidence = (pr: PrWithTip): string => {
  if (pr.draft) return draftNote(pr);
  const base = `PR #${pr.number}`;
  const { clause } = prRowPlacement(placementReadings(pr));
  return withNote(clause === 'green' ? `${base} green` : `${base}, ${clause}`, reviewNote(pr));
};

/**
 * What kind of row this branch is — its section and its sentence.
 *
 * The whole of the old `classify`, unchanged, and split out for one reason:
 * `classify` now answers a THIRD thing, and the third answer does not depend on
 * any of the thirty branches below. Threading `verdict` through every `return`
 * would put thirty chances to forget it where there is genuinely one — and a
 * forgotten one fails by leaving the field null, which is indistinguishable
 * from an older scan. Computed once at the single exit instead.
 */
function classifyGroup(
  state: BranchState,
  verdict: string,
  ageMinutes: number | null,
  quietMinutes: number,
  pr?: PrRecord | null,
  /**
   * A local worktree for this branch has uncommitted changes — see
   * `BranchSchema.local_dirty`. Used for exactly one thing, below: to LIFT
   * a branch out of quiet. It may never downgrade an answer, because it is true
   * only on the machine doing the looking, and false is what every branch
   * elsewhere reports.
   */
  localDirty = false,
  /**
   * Commits the local branch has that the remote does not — see
   * `BranchSchema.local_ahead`. Same single use as `localDirty`: it LIFTS a
   * branch out of quiet and may never downgrade an answer, because it is true
   * only on the machine doing the looking and 0 is what every branch elsewhere
   * reports.
   */
  localAhead = 0,
  /**
   * The PLAN's own lifecycle phase, verbatim from `plot-plan-meta.sh` — see
   * `PlanSchema.phase`. Used for exactly one thing, below: to stop a
   * DRAFT plan's branches reading `eligible`.
   *
   * The pulse has carried this since #140, deliberately as data — *"It is
   * reported, never decides"* — and nothing read it. Deciding with it is this
   * layer's job, which is why the condition is here and not in the scan.
   *
   * Defaults to "" so every caller predating the field is unchanged: an unknown
   * phase must answer exactly as before rather than guess that a plan is a
   * draft. Only the literal `draft` narrows an answer; every other value,
   * including "", falls through.
   */
  planPhase = '',
  /**
   * What the scan found out about a worker on this branch — see
   * `BranchSchema.worker`. Six values, and each names a different move.
   *
   * Used to answer the two questions a claim alone cannot: *is anything
   * actually running*, and *did whatever ran end well*. A stopped worker is the
   * one case that moves a row, and it moves it UP: `failed` and `finished` land
   * in `waiting-on-you`, because both need a person and their needs are
   * opposite — restart versus review.
   *
   * `waiting` IS NOT ONE OF THOSE, and its exception is the section boundary
   * rather than a special case. WAITING ON YOU lists results to inspect on the
   * git host; WORKING lists agents. An agent that stopped to ask still holds its
   * worktree and its context, and what unblocks it is an answer — so it stays in
   * `working`, annotated with the question. See the arm.
   *
   * ONE-DIRECTIONAL, like every other local signal here. `none` and `elsewhere`
   * change no group at all: absent is not false, and reading a missing pid as
   * "nobody is working" would report every hand-started worker dead — five in a
   * single session. They narrow the NOTE and nothing else.
   *
   * Defaults to `elsewhere` so every caller predating the field is unchanged:
   * a caller with nothing to say about a worker is a caller that could not look.
   */
  worker: WorkerState = 'elsewhere',
  /**
   * The worker's exit code as the SCAN read it, or "" — see
   * `BranchSchema.worker_exit`. Shown beside `failed` so the row names how
   * the worker died rather than only that it did.
   */
  workerExit = '',
  /**
   * The worker's pid as the SCAN read it, or "" — see
   * `BranchSchema.worker_pid`. Shown beside `running` so the reader can go
   * look at the process rather than take the row's word for it.
   *
   * Never re-derived from here. `kill -0 0` signals the whole process group and
   * succeeds, so a pid of `0` checked on this side reads as running forever; the
   * scan rejects it and reports `none`, and this value only ever renders.
   */
  workerPid = '',
  /**
   * A local worktree for this branch is holding `.git/index.lock` — see
   * `BranchSchema.local_locked`. A write is in progress at this instant,
   * which is the most direct evidence of activity any of these signals carries.
   *
   * Same single use and same one-directional rule as `localDirty` and
   * `localAhead`: it LIFTS a branch out of quiet and may never downgrade an
   * answer, because it is observable only on the machine doing the looking and
   * false is what every branch elsewhere reports.
   *
   * Was last in the parameter list when it was the newest; `workerDirtyPaths`
   * now holds that place, for the same reason and by the same rule.
   */
  localLocked = false,
  /**
   * What a `stalled` worker left uncommitted — see
   * `BranchSchema.worker_dirty_paths`. Named in the note so the row
   * supports the decision it exists for: whether this branch is worth resuming.
   *
   * Empty for every other state, and empty is simply nothing to add — no state
   * changes on account of it.
   *
   * LAST, BECAUSE IT IS THE NEWEST, and that rule is not a style preference
   * here. Inserting it mid-list silently shifted every argument after it, and
   * the spread-tuple callers in the suite fed a `boolean` into this slot and
   * `undefined` into `localLocked` — six tests failed on a lock that had
   * stopped arriving. The compiler did not object, so position is the only
   * thing protecting these callers.
   */
  workerDirtyPaths: readonly string[] = [],
  /**
   * What a `waiting` worker asked — the marker line from its tree, or "" when
   * this machine could not read one. See `workerQuestions`.
   *
   * SAYS WHAT IT WAITS ON, not merely that it waits. *worker is waiting on an
   * answer* names a state and withholds the only part a reader can act on;
   * a row that carries the question lets them answer it, or decide it is not
   * theirs, without opening the worktree first.
   *
   * "" IS A STATED UNKNOWN AND RENDERS AS ONE. The scan already decided the
   * worker is `waiting` — it found a marker — so an empty string here means
   * this read did not find what that one did, never that nothing was asked. The
   * note says *reason unavailable* and the row stays in WORKING. A fabricated
   * question would be the worse failure by far: a reader who answers the wrong
   * question has done work that clears nothing, and unlike a blank they have no
   * signal that they were misled.
   *
   * LAST, BECAUSE IT IS THE NEWEST — the rule `workerDirtyPaths` records above,
   * and for the reason recorded there: inserting a parameter mid-list shifts
   * every spread-tuple caller in the suite silently past the compiler.
   */
  workerQuestion = '',
  /**
   * Whether a local worktree HOLDS this branch — checked out here AND its tip
   * has not merged. See `BranchSchema.held`.
   *
   * THE ONLY SIGNAL THAT SAYS *HELD* rather than merely *touched*, and the
   * distinction the no-ref arm below needs. A branch can be ahead with no
   * worktree — a leftover local ref nobody is on — and a worktree can be clean
   * while holding commits, which is an agent that committed and kept working.
   * Neither fact alone separates *someone is on this* from *nobody is*. A held
   * worktree does, because a worktree exists on purpose and `held` is the one
   * that has already excluded the merged leftover.
   *
   * THE AUTHORITATIVE FORM OF `local_worktree`, and the reason this branch
   * exists. #258 lifted a branch out of NOT STARTED by reading the worktree PATH
   * (`local_worktree !== ''`) directly, which also fires on a CLEAN worktree
   * left on a branch whose work has landed — a leftover directory, not somebody
   * working. That is the merged-leftover misread the plan forbids, and it is
   * visible on exactly one branch: a squash-merged-and-deleted branch reads
   * `open` (its ref is gone, so the merge is invisible to a plain ancestry
   * walk), and a worktree left on it must not read WORKING. The scan excludes
   * `merged` before it sets this, so the consumer reads one boolean here instead
   * of re-deriving `!merged` from the path. The PATH still travels to the row —
   * it is what the plan modal names — but only via the pulse's `worktrees` list,
   * never through this function, which decides the lift and nothing else.
   *
   * Same one-directional rule as `localDirty`, `localAhead` and `localLocked`:
   * it may only LIFT a branch out of quiet, and it is false on every machine
   * that holds no worktree for the branch — so the claim ref stays primary and a
   * branch worked on another host answers from its ref exactly as before.
   *
   * LAST, BECAUSE IT IS THE NEWEST — the rule `workerQuestion` and
   * `workerDirtyPaths` record above, and for the reason recorded there:
   * inserting a parameter mid-list shifts every spread-tuple caller in the suite
   * silently past the compiler. Defaults to false so every caller predating the
   * field is unchanged: absent and "nothing here holds it" are the same
   * statement.
   */
  held = false,
  /**
   * Where this branch is checked out on THIS machine, or "" — see
   * `BranchSchema.local_worktree`. Named in the note of a BROKEN worker
   * (`failed`, `ended`, `stalled`) and read for nothing else.
   *
   * THE PATH, HERE, AFTER `held` DELIBERATELY DID NOT TAKE IT. `held` is the
   * authoritative form of `local_worktree` *for the WORKING lift* — a boolean,
   * because a lift needs a yes, and a path would invite deciding on the path's
   * mere presence, which is the merged-leftover misread `held` exists to
   * prevent. That argument is about DECIDING, and this parameter decides
   * nothing: it lands in a sentence a person reads. So both are right and both
   * are here — `held` for the lift, this for the errand — and neither derives
   * from the other, since a merged leftover has a path and earns no lift, while
   * a branch held on another machine has no path here at all.
   *
   * A BROKEN AGENT IS THE ONE ROW THAT NEEDS IT. Every other section either
   * says what it means without a place (a PR is on the host, a slice is in a
   * plan) or is not a row anyone opens a directory about. A reader told an
   * agent crashed and not told where its log is has been informed, not helped —
   * they must go find the worktree themselves, which is the work the row
   * existed to save them.
   *
   * "" IS A STATED ABSENCE AND THE NOTE OMITS THE CLAUSE, never guessing a
   * path. The path is true on this machine and meaningless on any other, so a
   * reader elsewhere gets the evidence and no location — honest, where a
   * reconstructed path would name a directory that does not exist where they
   * are reading.
   *
   * The note above this line had `LAST, BECAUSE IT IS THE NEWEST`; see
   * `prUnknown` below for the current last.
   */
  localWorktree = '',
  /**
   * Whether this branch's PR could not be read from the origin — see
   * `PR_UNKNOWN_NOTE`. When true and the slice verdict would otherwise be
   * `eligible`, the verdict is WITHHELD: the row says the host could not be
   * asked rather than claiming the branch is ready for an agent.
   *
   * Withholds the VERDICT, not the row. A branch with an unknown PR still
   * names its slice, plan, and branch, and still reads `merged` where git says
   * merged. Only the verdict — the claim that an agent may take it — is what
   * the host's answer supplies, and only that part is withheld.
   *
   * Host-agnostic by design. The same rule applies whether the origin is
   * GitHub, Bitbucket, or any backend added later: an origin that could not
   * be asked propagates as a gap, never as a value a verdict can be computed
   * from. See `PR_UNKNOWN_NOTE` for the statement that backends inherit.
   *
   * LAST, BECAUSE IT IS THE NEWEST — the rule `localWorktree`, `held`,
   * `workerQuestion` and `workerDirtyPaths` each record above, and for the
   * reason recorded there: inserting a parameter mid-list shifts every
   * spread-tuple caller in the suite silently past the compiler, and this
   * file has paid that once already.
   */
  prUnknown = false,
  /**
   * Why a `deferred` branch was given up — `BranchSchema.deferred_reason`,
   * the text of the plan's `deferred:` annotation.
   *
   * LAST, BECAUSE IT IS THE NEWEST, by the rule `prUnknown` records above.
   *
   * It answers a question `planPhase` cannot. A withdrawn plan keeps
   * `Phase: Draft` deliberately — Plot has four phases and none of them is
   * *withdrawn*, and `the-board-answers-while-it-scans` says so in its own
   * text: *"the phase stays Draft because inventing a fifth"* is worse. So the
   * phase reads `draft`, the row says *plan not approved yet — still in
   * review*, and the reader is told a decision is pending that was already
   * made. Measured on the live board 2026-09-02, on that plan's own row.
   */
  deferredReason = '',
  /**
   * Whether the host merged ANY PR from this branch — the any-state answer,
   * not the open one.
   *
   * LAST, BECAUSE IT IS THE NEWEST, by the rule `prUnknown` records above.
   *
   * `wipReadings` hardcoded `hasMergedPr: false`, so `quietKind`'s first guard
   * could never fire and every merged branch fell through to `abandoned`.
   * Squash-merge is why it matters: the head ref is deleted on merge, so the
   * branch has no OPEN PR and reads *"commits, no PR ever opened"* — which is
   * false, and put ~15 branches merged the same evening into WAITING ON YOU.
   * Measured 2026-09-04: that section held 35 rows, of which 3 were work
   * anyone was waiting on.
   *
   * The same trap `plot-pr-merged.sh` exists for: a merged PR reports `CLOSED`,
   * and an absent head ref reports nothing at all.
   */
  hasMergedPr = false,
  /**
   * Whether the PR fetch never landed for this pulse — `entry.prs === null`,
   * which is the cache's own word for *no successful fetch since this process
   * started*.
   *
   * LAST, BECAUSE IT IS THE NEWEST, by the rule `prUnknown` records above.
   *
   * PER ENTRY, NEVER PER BRANCH. The outage is a property of the fetch, so one
   * boolean answers for every row of the pulse — and both readings that depend
   * on it, `prState: 'unknown'` and `prUnknown`, are supplied from this one
   * fact rather than from two independent spellings that can disagree.
   *
   * It is the fact `wipReadings` and `claimedReadings` were inventing. They
   * derived `prState` as `pr ? 'open' : 'none'`, so an absent PR and an
   * unfetchable one produced the same word, and `quietKind` turned
   * not-knowing into `abandoned` — the word that tells a person a branch can
   * be deleted. Measured 2026-09-20 on `quatico/quaweb-website`: seven
   * branches read *"commits, no PR ever opened"*, three of them carrying pull
   * requests (#358 OPEN, #405 and #445 DRAFT).
   *
   * DISTINCT FROM `prUnknown` ABOVE, which is the narrower question: that one
   * asks whether the host answered but could not report THIS PR's state, and
   * it evaluates `false` for the whole outage because a null map yields a null
   * record. This one is the outage itself.
   */
  hostUnasked = false,
  /**
   * Every branch this one waits for — `BranchSchema.waits_on`, the names in the
   * plan's `waits:` annotation, or `[]`.
   *
   * LAST, BECAUSE IT IS THE NEWEST, by the rule `prUnknown` records above.
   *
   * Named in the note of a `blocked` or `waiting` branch and read for nothing
   * else. Both states arise only from a `waits:` annotation, so the scan always
   * has a name for them; `[]` on such a row is a stated unknown and the note
   * says *an unnamed prerequisite* rather than inventing one.
   *
   * EVERY DECLARED PREREQUISITE, NOT ONLY THOSE STILL HOLDING THE SLICE. The
   * pulse carries no per-prerequisite verdict, only the plan's declaration, so
   * the sentence cannot say *which* of several still holds — only that the
   * branch waits on all of them.
   */
  waitsOn: readonly string[] = [],
  /**
   * Minutes since the desk's `PLOT-BLOCKED*` marker was written, from the
   * marker's modification time; `null` where no marker was read.
   */
  questionAgeMinutes: number | null = null,
  /**
   * The branch's tip commit time, epoch milliseconds, or `null` where it
   * could not be read — see `branchAges`.
   *
   * LAST, BECAUSE IT IS THE NEWEST. Used for exactly one thing, below: beside
   * {@link fetchAt}, to tell `claimedReadings` and `wipReadings` whether the
   * last PR fetch landed before this branch's own tip, in which case the
   * fetch cannot speak for it and `hostUnasked`'s `'none'` would be invented.
   * See `fetchPredatesTip`.
   */
  tipAt: number | null = null,
  /**
   * Epoch milliseconds of the last successful PR fetch for the whole pulse —
   * `CacheEntry.prAt`. LAST, BECAUSE IT IS THE NEWEST, beside {@link tipAt}
   * and for the same one use.
   */
  fetchAt: number | null = null,
  /**
   * Whether this branch is the spike a `design` plan's `Spike approved:`
   * record licenses — where `licensedSpike` answers `licensed: true`. That
   * branch places as a branch of an approved plan: `draftPlacement` answers
   * `null` for it, and the unrecognised-phase arms below let it through.
   * Defaults to `false`, so every caller that does not know reads as before.
   */
  approvedSpike = false,
  /**
   * The reason fleetd's unblocker escalated this desk's question, from the
   * answer record; `''` where it did not. LAST, BECAUSE IT IS THE NEWEST.
   */
  escalationReason = '',
): { group: WaitingGroup; note: string; startability?: 'no-known-worker' } {
  // A phase the board places branches under as runnable work: `approved`, and
  // `design` for the one branch its approved spike names.
  const runnablePhase = planPhase === 'approved' || (planPhase === 'design' && approvedSpike);
  // A deferred branch is never `working` — the group is about the claim the row
  // makes, not about the age of its last commit, so a fresh commit does not
  // pull it in. Work somebody gave up is not work in progress.
  //
  // WHICH section it lands in is decided inside, and by the plan's phase before
  // anything else. See there.
  if (state === 'deferred') {
    // THE PHASE ANSWERS FIRST HERE TOO, and that is the whole of slice 2.
    //
    // #231 put the phase check at the top of the `open` arm below, and it
    // worked for every row that reached NOT STARTED through it. Deferred rows
    // reach the same section through THIS arm, above that one, and so never met
    // the guard. Measured on the live board 2026-08-18, minutes after #231
    // merged: three deferred rows still in NOT STARTED, one of them
    // `feature/plot-sprint-support` — a plan Released in v1.0.0-beta.3, four
    // months earlier, whose branch was never created because February's work
    // landed directly on main.
    //
    // Two routes into one section, and a rule guarding one of them is not the
    // rule. So the section's question is asked of the plan before it is asked of
    // the shelf, whichever route brought the row here.
    //
    // ONLY THE TERMINAL PHASES, and the narrowing stops exactly there — this
    // does not replace the `'you'` answer below, it bounds it. A deferred branch
    // of an APPROVED plan genuinely waits on a person: somebody shelved it,
    // somebody may un-shelve it, and `waitingOnFor` still colours it `you`. A
    // deferred branch of a RELEASED plan waits on nobody — the plan shipped and
    // the shelf is part of its history. A `draft` branch is not finished either,
    // but it does not stay in this section: it leaves for WAITING ON YOU on the
    // line below, the same answer the `open` arm gives a draft branch, because
    // the act it waits on is the plan's approval and that lives on the plan head.
    //
    // ABOVE the three exits below rather than beside one of them. A shelved
    // branch of a shipped plan is finished whether it was shelved with no
    // commits, after a commit, or with a PR still open — those distinctions
    // refine what a LIVE plan's shelf says, and a finished plan has nothing for
    // them to refine.
    if (planPhase === 'delivered' || planPhase === 'released') {
      return { group: 'done', note: FINISHED_PLAN_NOTE };
    }
    // A DRAFT plan's shelved branch waits on a person, and it belongs in WAITING
    // ON YOU — the same answer, and the same note, the `open` arm gives a draft
    // branch a few dozen lines below. It USED to fall through to `not-started`,
    // because `'draft'` sat in the allowlist below beside `''`; that put an
    // unapproved plan's branch in the section whose hint reads *approved —
    // nobody has taken it*, offering work no phase gate would let an agent take.
    //
    // The wait it once described — approve the plan, un-shelve the branch — is
    // real, but it is one wait on one person for one next act: the approval. So
    // it goes where the approval lives, beside the plan head that now carries
    // the act, rather than pretending to be startable in NOT STARTED.
    //
    // Above the allowlist and stated as its own inclusion, exactly as the `open`
    // arm states it, so the two arms answer a draft branch the same way and
    // neither has to remember to exclude it from a list meant for phases the
    // board cannot read.
    {
      // THE ANNOTATION OUTRANKS THE PHASE, and only in this arm. A deferred
      // branch carries a reason somebody wrote; a draft phase is the absence of
      // an approval. Where both are present the written one is the specific
      // answer, and `DRAFT_PLAN_NOTE` is the generic one — so it is the
      // fallback, never the override.
      //
      // AND THE GROUP MOVES WITH IT, which the first version of this arm got
      // wrong. It changed the sentence and kept `waiting-on-you`, calling that
      // conservative — but the group is the half that asks a person for
      // something, so the row went on requesting a decision while its own note
      // said the decision had been made. `the-board-answers-while-it-scans` sat
      // in WAITING ON YOU for a day after its withdrawal was rendered
      // correctly, measured 2026-09-03.
      //
      // A DEFERRED BRANCH OF A DRAFT PLAN WAITS ON NOBODY WHEN A REASON IS
      // WRITTEN. Somebody already decided and wrote down why; the row is a
      // record, and QUIET is where records of work nobody is coming back for
      // belong. With NO reason the phase sentence still stands and so does the
      // placement: an unapproved plan's shelved branch genuinely waits on the
      // approval, which is #231's measurement and is untouched here.
      //
      // THE RULE DECIDES THIS NOW, not an inline `planPhase === 'draft'` check
      // — see `draftPlacement`. It answers `null` for any phase but `draft` and
      // `design`, and for a Design plan's approved spike, so the allowlist
      // below still runs unchanged for those.
      const placement = draftPlacement({
        planPhase,
        approvedSpike,
        state: 'deferred',
        deferredReason,
        fresh: false,
        local: false,
      });
      if (placement) {
        return placement.group === 'quiet'
          ? { group: 'quiet', note: placement.note }
          : { group: 'waiting-on-you', note: DRAFT_PLAN_NOTE };
      }
    }
    // The allowlist, as in the `open` arm and for its reason: a phase the board
    // has not been taught is not startable, and the sentence NAMES it rather
    // than inventing a placement. `''` falls through untouched — a scan
    // predating the field says nothing about the plan, and absent is not a
    // guess. `feature/the-pulse-repairs-the-artifact` rendered `plan phase:
    // NONE` in the same measurement, its plan unresolvable from the branch name;
    // filing that under DONE would be the same guess in the other direction.
    //
    // `'draft'` is NO LONGER excepted here — it answers above, on its own line,
    // rather than by being kept off this list. A plan under review is not a
    // phase the board fails to recognise, and treating it as one is how the two
    // arms came to disagree about where its shelved branch belongs.
    //
    // No worktree check sits between this and the terminal arm above, unlike in
    // the `open` arm where one deliberately does. There is nothing here for it
    // to protect: a deferred row never reads `working`, because the group is
    // about the claim the row makes and shelved work is not work in progress.
    if (planPhase !== '' && !runnablePhase) {
      return { group: 'done', note: unknownPhaseNote(planPhase) };
    }
    // BELOW THE PHASE, THE SHELF STILL SPEAKS — and the note is not the word
    // `deferred`. That was the old answer and it displaced whatever else the row
    // had to say: a branch started and then shelved read as never begun, with
    // its age and its PR erased. The fact is carried by `state`, beside the note
    // rather than instead of it — the same shape as the `no story` badge on a
    // plan card. Mark the thing; do not bend the state to encode it.
    if (pr) return { group: 'not-started', note: withNote(`PR #${pr.number}`, reviewNote(pr)) };
    if (ageMinutes === null) return { group: 'not-started', note: 'no commits' };
    return { group: 'not-started', note: `last commit ${humanAge(ageMinutes)} ago` };
  }

  // A desk with a question is waiting on you, whatever its worker is doing and
  // whatever its PR says. The PR condition follows the question as evidence.
  if (state !== 'merged' && state !== 'open' && hasQuestion(workerQuestion, questionAgeMinutes)) {
    const exited = worker === 'failed' && workerExit ? ` (worker exited ${workerExit})` : '';
    const asked = `${questionNote(workerQuestion, questionAgeMinutes, escalationReason)}${exited}`;
    return { group: 'waiting-on-you', note: pr ? withNote(asked, prEvidence(pr)) : asked };
  }
  // A PR outranks the git state for work in flight: once a branch has one,
  // what it waits for is decided there, not by commit age. Merged and
  // not-yet-pushed branches keep their git answer.
  //
  // A DRAFT IS STILL THE AUTHOR'S — A READY PR IS NOT.
  //
  // A running worker skips this arm only where the PR is a draft. The 2026-08-17
  // fix that also skipped green and pending PRs was scoped one notch too wide —
  // that defect was an agent whose DRAFT PR went green, still the author's,
  // still WORKING. Three ready green PRs (#389/#390/#391) then sat reviewable
  // and invisible because they were treated as "asking nobody".
  //
  // The partition that matters is draft versus ready, not green versus failing:
  // a draft says "I am not finished", a ready PR says "I am finished and need
  // review". So a running worker keeps its branch row only while the PR is a
  // draft, and loses it the moment the PR is marked ready.
  if (pr && state !== 'merged' && state !== 'open' && !(worker === 'running' && prAsksNobody(pr))) {
    const note = reviewNote(pr);
    // THE CONFLICT OUTRANKS THE CHECKS, and it has to be said before the switch
    // rather than inside it, because the value it corrects is `none`.
    //
    // GitHub starts no workflow for a branch that does not merge, so a
    // conflicting PR reports an EMPTY rollup and falls into the `none` arm
    // below — where the note reads *no checks*, which is true and useless: it
    // names the symptom and withholds the cause, and the two situations that
    // share those three words want opposite things. `no checks` on a bot PR
    // wants a click; on this one it wants a rebase.
    //
    // `waiting-on-you` either way, and that moves nothing: a conflicting PR
    // reports an EMPTY rollup, so every row this arm now answers was already
    // landing in `waiting-on-you` through the `none` case below. Only the
    // SENTENCE changes.
    //
    // Drafts included, and deliberately. The `green` arm below defers a draft
    // to its author, but `none` never did — a draft with no checks has always
    // been the author's errand — and a conflict is the strongest possible
    // version of that errand. Adding a draft exemption here would move rows
    // this change is not about, in the direction of saying less.
    // NO `CLOSED` ARM HERE, and the reason is one screen up: *"A merged or
    // declined PR must NOT reach `classify` by head: it would answer for a
    // branch whose git state has already answered."* The `byHead` map is
    // open-only, so a closed PR never arrives — an arm for it would be dead code.
    // I wrote one on 2026-08-21 before reading that line; `prState` is where the
    // closed case belongs, and it is handled there.
    //
    // `prRowPlacement` decides the group AND the precedence that reaches it —
    // conflict, then unknown mergeability, then the checks — so this arm no
    // longer re-derives the order itself. Only the sentence is built here, from
    // the rule's clause, keeping the exact wording each case already had.
    const placement = prRowPlacement(placementReadings(pr));
    // A green draft keeps its fall-through: still the author's, not yours, so
    // nothing returns here and the function reads on to the arms below.
    //
    // EXCEPT WHERE NO AGENT IS LIVE: a green draft whose desk finished waits only
    // for a person to mark it ready, and nothing else on the board shows it.
    if (awaitsMarkReady({ ...placementReadings(pr), draft: pr.draft, worker })) {
      return { group: 'waiting-on-you', note: withNote(`PR #${pr.number}, draft, green · mark ready`, note) };
    }
    if (!(placement.clause === 'green' && pr.draft)) {
      const sentence =
        placement.clause === 'green' ? `PR #${pr.number} green` : `PR #${pr.number}, ${placement.clause}`;
      return { group: placement.group, note: withNote(sentence, note) };
    }
  }
  if (state === 'open') {
    // A FINISHED PLAN OUTRANKS EVERYTHING THIS ARM COULD SAY, INCLUDING A LIVE
    // WORKTREE.
    //
    // Measured 2026-08-18, minutes after the NOT STARTED case this branch is
    // named for, and it is the same defect mirrored into WORKING:
    //
    //     WORKING (2)
    //       Released  not-yet-asked-is-not-not…  uncommitted work in a local worktree
    //       Released  one-place-for-what-a-ro…   uncommitted work in a local worktree
    //
    // Both PRs (#220, #224) merged and shipped in v2.5.2. Both workers were
    // DEAD. What the board read as *someone is working here* was leftover
    // scratch files — `agentlist_temp.tsx`, `.fleet_part1.js` — written after
    // the push and never cleaned up.
    //
    // So the rule is not "the phase decides NOT STARTED"; it is that the phase
    // answers FIRST in every section, and the local facts refine within it.
    // Each section asks *what would move this forward*, and for a finished plan
    // the answer is *nothing* — it is done. **Local debris is not work.**
    //
    // ONLY THE TERMINAL PHASES sit here. `draft` and an unrecognised phase stay
    // below the worktree check, because neither can honestly claim that nothing
    // would move the row: a plan under review whose branch is being edited has
    // someone working on it, and a phase the board cannot read is not evidence
    // of anything. Only `delivered` and `released` mean *finished*, and only
    // *finished* outranks the sight of somebody typing.
    if (planPhase === 'delivered' || planPhase === 'released') {
      // The work is done; no branch of it can be waiting for an agent or hold
      // one working. The note accounts for the missing ref rather than leaving
      // a DONE row unexplained — `plot-sprint-support` has no branch because
      // the change went straight onto main.
      return { group: 'done', note: FINISHED_PLAN_NOTE };
    }
    // WORK IN A LOCAL WORKTREE OUTRANKS "nobody has started this".
    //
    // `open` means git has no ref for the branch — which is what a branch that
    // was never created looks like, AND what a branch created only locally
    // looks like. The second is somebody working, and the scan can tell: it
    // reports `local_dirty` / `local_locked` from the worktree.
    //
    // Without this the row said *eligible — nobody has taken it* while carrying
    // the activity mark that means *someone is writing here*. One row, two
    // statements, and they contradict each other — measured 2026-08-17 on a
    // branch being edited at that moment.
    //
    // `local_ahead` WAS deliberately not part of this, on the reasoning that
    // unpushed commits are finished work sitting still and earn the unpushed
    // mark rather than a claim that someone is at the keyboard — the split
    // `isActive` makes on the client. That reasoning survives everywhere a
    // branch has a ref, and it was wrong here, where none does. See the note
    // at the condition itself.
    //
    // Ordered ABOVE the slice verdict on purpose: someone editing a branch of a
    // blocked slice is still someone editing. The board reports what is, not
    // what the ordering says should be. A DRAFT plan keeps that too — a plan
    // under review whose branch is being edited has someone working on it; the
    // review is what is outstanding, not the work.
    //
    // And BELOW the terminal-phase check above, which is the one thing that
    // outranks it. See there for the measurement: a shipped plan's leftover
    // scratch files are not somebody working.
    //
    // UNPUSHED COMMITS COUNT **HERE**, and only here. The paragraph above is
    // right about a branch that HAS a ref: unpushed commits there are finished
    // work sitting still, and they earn the unpushed mark rather than a claim
    // that someone is at the keyboard. This arm is the other case — `open`
    // means git has no ref for the branch at all — and there the same fact
    // means something else entirely: commits nobody else can see are the ONLY
    // evidence the branch exists. A worktree holding them is held.
    //
    // Measured 2026-08-20, three worktrees with one commit each and clean
    // trees: the board printed `WORKING: none — nothing to do, just look` and
    // offered all three as *eligible — nobody has taken it*, which is an
    // invitation to put a second agent on finished work. `local_ahead` was
    // read, plumbed to this line, and then discarded for a hardcoded 0.
    //
    // THE LIFT READS `held`, NOT THE RAW PATH. #258 keyed this on the worktree
    // PATH (`local_worktree !== ''`), which also fires on a clean worktree left
    // on a squash-merged-and-deleted branch — that branch reads `open` because
    // its ref is gone, so the merge is invisible here, and the leftover
    // directory read as *somebody working*. `held` is the path AND an unmerged
    // tip, the AND the scan already computed; reading it keeps a merged leftover
    // in NOT STARTED where it belongs. The path itself does not reach this
    // function — the row NAMES it through the pulse's `worktrees` list.
    //
    // THE DRAFT RULE ANSWERS ABOVE THE WORKTREE CHECK, and that is the fix this
    // slice makes to this arm: a held, dirty or locked worktree on a Draft
    // plan's `open` branch now reads WAITING ON YOU rather than NOT STARTED's
    // `held in a local worktree`. The comment this replaced argued that a
    // branch being edited has someone working on it — but `localActivity`
    // places that branch in NOT STARTED, not WORKING, so the argument did not
    // survive: only a live worker says someone is working, and the worker
    // block above already answers that question first.
    {
      const placement = draftPlacement({
        planPhase,
        approvedSpike,
        state: 'open',
        deferredReason: '',
        fresh: false,
        local: localDirty || localLocked || held || localAhead > 0,
      });
      if (placement) return { group: 'waiting-on-you', note: DRAFT_PLAN_NOTE };
    }
    // WORKING IS ABOUT AGENTS. Agentless local activity goes to NOT STARTED
    // — the branch is eligible for dispatch but nobody has taken it yet. The
    // section means *an agent is working on this*, not *local activity
    // observed*. See `every-section-has-one-subject`, slice Inverted.
    if (localDirty || localLocked || held) {
      return localActivity(localDirty, localAhead, localLocked, held);
    }
    // THE PLAN'S PHASE IS ASKED FIRST, AND IT DECIDES THE SECTION.
    //
    // NOT STARTED means *an agent may take this*, and only one phase means
    // that. `Approved` is precisely *decided, not yet done* — the phase in
    // which `/plot-dispatch` hands a branch to an agent, and the only one.
    // Every other phase fails the section's own question:
    //
    //     Draft      no — waits on approval        WAITING ON YOU
    //     Approved   YES                           NOT STARTED
    //     Delivered  no — the work is done         DONE
    //     Released   no — shipped                  DONE
    //
    // This is not a rule layered on top of the phase model; it IS the phase
    // model, which is why it reads as one inclusion rather than three
    // exclusions.
    //
    // The board grouped by BRANCH STATE and never asked, and that one omission
    // explains every symptom at once: a branch with no ref reads as "never
    // started", which is true of a branch nobody created and equally true of
    // one deleted at merge four months ago. Measured here 2026-08-18 —
    // ten plans in NOT STARTED, three Approved, seven Draft that
    // `/plot-dispatch` refuses, and `plot-sprint-support`, Released since
    // v1.0.0-beta.3. A later hygiene sweep set 39 delivered plans to `Released`
    // and the section grew to twenty rows, ten of them shipped work offered as
    // available. The sweep multiplied the defect rather than causing it.
    //
    // ORDERED IN TWO HALVES, and the split is by whether the phase can honestly
    // say *nothing would move this forward*.
    //
    // The TERMINAL phases answer at the top of this arm, above even the local
    // worktree check — see there for the measurement that put them there.
    // `draft` now answers even earlier, above the worktree check itself — see
    // `draftPlacement` above — so only an unrecognised phase reaches here.
    //
    // An unrecognised phase answers HERE, below the worktree check: a phase
    // the board cannot read is not evidence of anything, so it must not
    // silently claim that live editing is debris. It still sits ABOVE the
    // slice verdict, because a slice's ordering is a question about an
    // approved plan and this is not one — the verdict refines the answer
    // WITHIN `approved`, which is exactly the scope it keeps below.
    //
    // AN ALLOWLIST, like `prAsksNobody` and for its reason: a blocklist of
    // finished phases would silently start claiming "an agent may take this"
    // the first time a phase is added, which is the direction that goes quiet
    // rather than loud.
    //
    // "" IS NOT A PHASE AND MUST NOT BE TREATED AS ONE. A pulse from a scan
    // predating the field says nothing about the plan, and absent is not a
    // guess — reading it as unstartable would empty the section wholesale
    // against an older scan. It falls through to the git answer, exactly as
    // before.
    if (planPhase !== '' && !runnablePhase) {
      // A phase the board has not been taught. Not startable — see the
      // allowlist note above — and the sentence says the board cannot place it
      // rather than inventing a reason it cannot know.
      return { group: 'done', note: unknownPhaseNote(planPhase) };
    }
    // An earlier slice keeps the first word, WITHIN an approved plan. That scope
    // is what the phase check above establishes: every row reaching here is one
    // an agent may actually take, so the slice verdict is now the only thing
    // left to refine.
    //
    // THE BLOCKED CASE IS NAMED, not inferred from everything-but-eligible.
    // This read `verdict !== 'eligible'`, which sent three inputs to one
    // sentence: `blocked` (true), `complete` (FALSE — a finished slice blocks
    // nobody), and an unrecognised or absent verdict (unknowable). The middle
    // one is the defect the plan measured, and it is the same blocklist-collapse
    // shape as the blocker search above — an allowlist of one good value, so
    // every other input inherits the bad answer.
    if (verdict === 'blocked') return { group: 'not-started', note: BLOCKED_NOTE };
    // AN UNKNOWN PR WITHHOLDS THE VERDICT, NOT THE ROW.
    //
    // The slice verdict from the scan says `eligible`, but the host could not
    // answer — a spent quota, an unreachable server, a backend the board
    // cannot ask. The row may not claim readiness from a gap: `eligible` is
    // an answer about the host, and the host did not answer.
    //
    // `waiting-on-you` RATHER THAN `not-started`, because the errand is
    // explicitly about the reader: check your connection, wait for the quota
    // to reset, look at the banner that names the outage. It is the same
    // section an unreadable `mergeable` field goes to, for the same reason.
    //
    // EVERYTHING ELSE STAYS. Git answered, and the branch still carries its
    // slice, its plan, its git state. Only the PR-derived verdict is withheld;
    // Done-when 4 is the assertion that a naive fix does not blank the row.
    if (prUnknown && verdict === 'eligible') {
      return { group: 'waiting-on-you', note: PR_UNKNOWN_NOTE };
    }
    if (verdict === 'eligible') return { group: 'not-started', note: ELIGIBLE_NOTE };
    // `complete` AND EVERY UNRECOGNISED VERDICT, INCLUDING "", and the answer is
    // deliberately the OLD sentence rather than a new one.
    //
    // An `open` branch of a `complete` slice is a contradiction: the scan counts
    // an `open` branch as outstanding, so a slice holding one cannot be
    // complete. So this arm is unreachable from a scan that agrees with itself,
    // and the row it would build is one nobody has ever seen — which is exactly
    // why it may not invent a sentence. `BLOCKED_NOTE` says *blocked by an
    // earlier slice*: not startable, ordering not satisfied, no claim about
    // WHICH slice. That is the honest reading of a verdict this board cannot
    // place, and it is what every such row already said.
    //
    // What changed is that the reasoning is now recorded at the arm instead of
    // being a side effect of the predicate. The row's `verdict` field says
    // which case actually arrived — `complete`, or null for the unrecognised —
    // so a consumer no longer has to infer it from a sentence shared by three
    // inputs. The prose is the fallback; the field is the fact.
    return { group: 'not-started', note: BLOCKED_NOTE };
  }
  // A WORKER'S OWN STATE outranks the commit clock, whatever that clock says.
  //
  // The arm used to be titled *a worker that stopped is a person's errand*, and
  // it now holds two that are not. `running` moved in when a live agent was
  // being pulled out of WORKING by its own first commit; `waiting` moved in
  // when a stopped-to-ask agent was being filed as a result. Both are agents
  // holding a branch, and they answer FIRST, above the three that need a person.
  //
  // Placed after the PR arm and before the git arms on purpose. A PR is a
  // stronger statement about what a branch waits for — the review is happening
  // whether or not the worktree still has a process in it — but everything
  // below here is reasoning from commit AGE, and age cannot see a worker at all.
  // A crashed worker three minutes into a claim is `working` by age and needs
  // restarting in fact.
  //
  // `merged` and `open` are left alone: a merged branch is done regardless of
  // what its worktree holds, and an `open` branch was never claimed, so a stale
  // worktree from an earlier attempt must not speak for it. `open` has already
  // returned above, so only `merged` needs excluding here.
  //
  // THE FOUR STOPPED STATES SPLIT TWO WAYS, and the split is what earns them
  // separate values. `failed` and `finished` both go to `waiting-on-you` because
  // both need a person — but the notes stay apart because the ACTIONS are
  // opposite: restart a crash, review a success. One label over both would send
  // the reader to a log to find out which, which is the same defect this whole
  // change exists to remove. `ended` joins them saying exactly what it knows:
  // it stopped, and the status was not recorded.
  if (state !== 'merged') {
    // A RUNNING WORKER PUTS THE ROW IN WORKING, WHATEVER ELSE IS TRUE OF IT.
    //
    // This used to sit inside the `state === 'claimed'` arm below, and the
    // effect was that an agent LOST its place in WORKING at the moment it
    // proved it was working: the first real commit takes a branch out of
    // `claimed` and into `wip`, and opening a PR sends it to `waiting-on-you`
    // from the PR arm 120 lines above — before anything asks about a worker.
    //
    // Measured on 2026-08-17: two agents ran for a quarter of an hour with
    // WORKING empty, while WAITING ON YOU showed their branches. Both sections
    // were lying in opposite directions.
    //
    // Placed here, beside the other three worker verdicts, because the whole
    // point of this arm is that a worker's own state outranks reasoning from
    // commit age — and `running` is the strongest evidence of the four. The
    // three below say a person is needed; this one says nobody is.
    //
    // `merged` still excludes itself, by the arm's own condition: a branch that
    // landed is done regardless of what its worktree still holds.
    //
    // The PR arm above is now the ONE thing that can still outrank a live
    // worker, and deliberately: a PR with conflicts or failing checks is a
    // person's errand even while an agent is mid-run. That is a narrower claim
    // than the old ordering made, and it is the one this change keeps.
    if (worker === 'running') {
      return { group: 'working', note: `worker running (pid ${workerPid})` };
    }
    // A broken agent is what this section holds besides a question: `failed`,
    // `ended`, `stalled`. A row with a question never reaches this point.
    //
    // THE NOTES SAY WHAT WAS OBSERVED, NEVER WHAT TO DO. They read *restart it*
    // and *resume it* until now, and both were verdicts about the schedule — a
    // conclusion the row is not entitled to. Whether a crashed agent is worth
    // restarting depends on what its log says and on what else is in flight,
    // neither of which this function can see; and the board restarts nothing
    // in any case, since relaunching is `/plot-dispatch`'s to do. Evidence is
    // the estate's rule for exactly this reason — scripts collect, humans
    // conclude (Manifesto Principle 3), the same discipline `HOST_ANSWER_HINT`
    // and the changed-files modal already follow.
    //
    // AND EACH NAMES WHERE TO LOOK. A reader told an agent crashed and not told
    // where its log is has been informed, not helped: they still have to find
    // the worktree, which is the errand the row existed to save them. See
    // `whereToLook` for why the path is never probed first.
    if (worker === 'failed') {
      // THE EXIT CODE IS THE OBSERVATION, and it is what separates this arm
      // from `stalled` below — a non-zero status is the process saying it died,
      // which no amount of work left on the floor can tell you. Kept in the
      // sentence for the same reason it is kept in the enum: `failed` and
      // `finished` are opposite actions, and the number is the evidence for
      // which one arrived.
      return {
        group: 'waiting-on-you',
        note: workerExit
          ? `worker crashed — exited ${workerExit}${whereToLook(localWorktree)}`
          : `worker crashed${whereToLook(localWorktree)}`,
      };
    }
    if (worker === 'finished') {
      return { group: 'waiting-on-you', note: 'worker finished — review it' };
    }
    // `waiting` without a question reading: the scan found a marker and no
    // reading of it reached this function.
    if (worker === 'waiting') {
      return { group: 'working', note: 'worker waiting on you — reason unavailable, look in its worktree' };
    }
    // A person's errand, and a different one from a question: nothing is being asked, work
    // is simply on the floor with no PR over it. The board REPORTS it and
    // restarts nothing — relaunching is `/plot-dispatch`'s to do, and this row
    // exists so a person can decide to.
    if (worker === 'stalled') {
      // NAME WHAT IS ON THE FLOOR. The row exists so a reader can decide
      // whether to resume the branch, and the files are what that decision is
      // made on — a bare count reads the same for three scratch notes and
      // three half-finished modules. Capped at three names so one branch mid-
      // refactor cannot push every other row off the screen, and the remainder
      // is COUNTED rather than dropped: a silent truncation reads as "that is
      // all of it".
      const shown = workerDirtyPaths.slice(0, 3).join(', ');
      const rest = workerDirtyPaths.length - 3;
      const what = shown
        ? ` (${shown}${rest > 0 ? ` +${rest} more` : ''})`
        : '';
      // *STOPPED WITHOUT FINISHING* AND *CRASHED* ARE DIFFERENT SENTENCES, and
      // the reader does different things with them — which is the whole reason
      // this arm and `failed` are not one label. This worker EXITED 0: the
      // process ended normally and the tree says the task did not end with it,
      // which is why `stalled` is a TASK state rather than a process one. So
      // there is no exit code to report and nothing crashed; what is observable
      // is that it stopped without finishing and without asking.
      //
      // A row with a question is placed above, so this note holds only where
      // no marker was found.
      return {
        group: 'waiting-on-you',
        note: `worker stopped without finishing and without asking${what}${whereToLook(localWorktree)}`,
      };
    }
    if (worker === 'ended') {
      // THE THIRD BROKEN CASE, and it says only what it knows. `ended` is the
      // state that means *the status was not recorded* — so it names neither a
      // crash nor a clean stop, because the record that would settle which is
      // the thing that is missing. Guessing either way is the one answer that
      // tells a reader to stop looking, and the log is where the answer is.
      return {
        group: 'waiting-on-you',
        note: `worker stopped, exit status not recorded${whereToLook(localWorktree)}`,
      };
    }
  }

  if (state === 'claimed') {
    // `running` is handled ABOVE, for every unmerged state rather than for this
    // one — a live worker is direct evidence and outranks the clock in both
    // directions the clock gets wrong. The pid is the scan's, never re-derived
    // here: `kill -0 0` succeeds against the whole process group, so a pid of
    // `0` read on this side would be alive forever.
    // NO KNOWN WORKER, and the two ways of not knowing are different answers.
    //
    // Neither downgrades the group — absent is not false, and `plot-dispatch`
    // writes a pid only where it started the worker itself, so a hand-started
    // agent leaves none. Reading that as "nobody is working" would have reported
    // all five of one session's agents dead. What changes is the NOTE, which
    // stops claiming commits are on the way and says what is actually known.
    //
    // `elsewhere` is not a weaker `none`: the pid lives in the worktree, so a
    // branch claimed on another machine has nowhere here to look. Looking and
    // finding nothing sends the reader into this checkout; having nowhere to
    // look sends them to the machine that took it. Different errands, so
    // different sentences.
    const elsewhere = worker === 'elsewhere';
    const unstarted = elsewhere ? 'claimed elsewhere' : 'claimed, no known worker';
    // A claim IS a commit — the empty `plot: claim <branch>` push — so its age
    // is known and must be used. Sending every claim straight to `quiet` put a
    // branch claimed three minutes ago in the same group as one abandoned for
    // three weeks, and `quiet` means "go check whether it died". That is the
    // wrong prompt for work that just started, and it is the same mis-answer
    // already fixed for merged branches below: right state, wrong group.
    //
    // An agent that has claimed but not yet committed is the NORMAL opening of
    // every dispatch — it is reading the plan. Only once the quiet window has
    // passed with nothing committed does "go look" become the useful thing to
    // say.
    //
    // A CLAIMED BRANCH WITH NO KNOWN WORKER IS IN WORKING, labelled
    // `no-known-worker`. The claim ref says someone took it, and a hand-started
    // worker writes no pid file, so the scan cannot see it. `unworkedPlacement`
    // answers section and label together for a fresh claim and for one with
    // local activity (operator decision A, 2026-11-03).
    //
    // THE DRAFT RULE ANSWERS BEFORE EITHER RETURN BELOW, so a fresh claim and
    // a claim with local activity both meet the phase first — see
    // `draftPlacement`. A STALE claim (neither fresh nor local) answers
    // `null`: the orphaned-claim path below already answers WAITING ON YOU
    // with an abandonment note that says more than the generic draft one.
    {
      const fresh = ageMinutes !== null && ageMinutes <= quietMinutes;
      const local = localDirty || localAhead > 0 || localLocked;
      const placement = draftPlacement({ planPhase, approvedSpike, state: 'claimed', deferredReason: '', fresh, local });
      if (placement) return { group: 'waiting-on-you', note: DRAFT_PLAN_NOTE };
    }
    {
      const fresh = ageMinutes !== null && ageMinutes <= quietMinutes;
      const local = localDirty || localAhead > 0 || localLocked;
      const unworked = unworkedPlacement({
        state: 'claimed', workerLive: worker === 'running' || worker === 'waiting', fresh, local,
      });
      if (unworked) {
        return {
          ...unworked,
          note: fresh ? unstarted : localActivity(localDirty, localAhead, localLocked).note,
        };
      }
    }
    // AN ORPHANED CLAIM, AND THE RULE NAMES IT. `state === 'claimed'` IS
    // `isEmptyClaim`: the scan reaches that word only where a branch's commits
    // beyond main are all empty `plot: claim` markers — *"A CLAIM is a branch
    // whose only commits beyond main are claim commits"*, `plot-fleet-scan.sh`
    // — which is the same definition `QuietBranchReadings.isEmptyClaim` takes
    // from `ClaimRefReadings`. So the reading is read off the state rather than
    // re-derived, and no new field crosses the pulse.
    //
    // QUIET, NOT WAITING ON YOU. Operator decision B (2026-11-03) keeps an
    // orphaned claim's Open item, kind word and note, but moves the group out
    // of the action list: `quietPlacement` answers `quiet` for this kind, the
    // same answer it gives the `abandoned` arm below. QUIET means *go check
    // whether it died*, and an orphaned claim is exactly that — a branch
    // nobody started, holding a worktree slot.
    //
    // THE AGE RIDES BESIDE THE SENTENCE, never instead of it. Age is what the
    // fallthrough said when it had nothing else, and it is the fact this rule
    // exists to stop standing in for a state — but *how long has nobody
    // started this* is exactly the question a reader answers a stale claim
    // with, so it is appended where it is known. `quietNote` supplies the
    // state; this supplies the duration; neither is asked to be the other.
    //
    // THE SENTENCE TAKES THE OUTAGE TOO, and it must: the note and the kind are
    // two renderings of one reading, so a fetch that never landed has to reach
    // both or the row says *no PR ever opened* beside a kind that declines to
    // say it.
    const claimReadings = claimedReadings(pr, hostUnasked, tipAt, fetchAt);
    const orphaned = quietNote(claimReadings);
    return {
      group: quietPlacement(claimReadings),
      note:
        ageMinutes === null
          ? withNote(orphaned, elsewhere ? 'claimed elsewhere' : '')
          : withNote(
            `${orphaned} — claimed ${humanAge(ageMinutes)} ago`,
            elsewhere ? 'claimed elsewhere' : '',
          ),
    };
  }
  if (state === 'merged') {
    // Merged work is DONE, not quiet. "Go check whether it died" is the wrong
    // prompt for a branch that landed — putting it in `quiet` was the first
    // thing that looked wrong on screen, and it is a real mis-answer rather
    // than a cosmetic one.
    return verdict === 'complete'
      ? { group: 'done', note: 'merged' }
      : { group: 'done', note: 'merged — slice still open' };
  }
  // A BRANCH NOBODY WORKED ON WAITS IN NOT STARTED, whatever its state says.
  //
  // `blocked`, `waiting` and `unknown` reached the `wip` tail below until
  // 2026-09-30, and the tail read them as `abandoned`: `bug/every-state-file-
  // declares-its-bound` had no ref anywhere and sat in WAITING ON YOU as
  // *commits, no PR ever opened, age unknown*. None of the three carries a
  // commit to abandon.
  //
  // AFTER THE WORKER BLOCK, NOT BEFORE IT. A live agent outranks every branch
  // state, and all three already pass through that block — so a running agent
  // on a `waiting` branch reads WORKING, and these arms answer only for a branch
  // no worker holds.
  //
  // NOT `BLOCKED_NOTE`. That sentence answers the slice verdict — the wave's
  // eligibility — and this answers the branch's own state.
  //
  // THE DRAFT RULE ANSWERS BEFORE `blocked`, `waiting`, `unknown` AND THE
  // UNRECOGNISED CATCH-ALL below — see `draftPlacement`. None of these arms
  // read `planPhase` before this slice, which is the defect: each new no-work
  // arm forgot the phase, and one rule called once here means a later arm
  // cannot forget it again. NOT called for `wip` here: that state's `fresh`
  // and `local` depend on its own quiet-window check below, so it asks the
  // rule there instead, with the real readings rather than `false`/`false`.
  if (state !== 'wip') {
    const placement = draftPlacement({ planPhase, approvedSpike, state, deferredReason: '', fresh: false, local: false });
    if (placement) return { group: 'waiting-on-you', note: DRAFT_PLAN_NOTE };
  }
  const prerequisite = waitsOn.length === 0 ? 'an unnamed prerequisite' : prerequisiteList(waitsOn);
  if (state === 'blocked') {
    // SEVERAL PREREQUISITES: "which has no pull request" NAMES ONLY ONE OF
    // THEM, so it is wrong once the list grows past one — only one declared
    // branch may be the typo. `waitsOn.length === 0` keeps the one-name
    // sentence byte-identical, because an unnamed prerequisite is still
    // singular.
    const missing =
      waitsOn.length > 1 ? 'one of which has no pull request' : 'which has no pull request';
    return { group: 'not-started', note: `waits for ${prerequisite}, ${missing}` };
  }
  if (state === 'waiting') {
    return { group: 'not-started', note: `waits for ${prerequisite}` };
  }
  if (state === 'unknown') {
    return { group: 'not-started', note: "state unknown — the host's answer is incomplete" };
  }
  // A STATE THIS FUNCTION DOES NOT RECOGNISE NEVER REACHES THE TAIL. The tail
  // reads real commits into its sentence, and a word the scan added after this
  // arm list was written has no commits this function knows about.
  if (state !== 'wip') {
    return { group: 'not-started', note: `state ${String(state)} not recognised` };
  }
  // state === 'wip'
  //
  // A `wip` BRANCH WITH NO KNOWN WORKER IS IN WORKING, labelled
  // `no-known-worker`, when its tip is fresh or a local worktree shows
  // activity: `unworkedPlacement` answers section and label together
  // (operator decision A, 2026-11-03).
  //
  // THE DRAFT RULE ANSWERS BEFORE EITHER RETURN BELOW, so a fresh commit and
  // local activity both meet the phase first — see `draftPlacement`. A STALE
  // `wip` branch (neither fresh nor local) answers `null`: the abandoned path
  // further down already answers with its own note.
  {
    const fresh = ageMinutes !== null && ageMinutes <= quietMinutes;
    const local = localDirty || localAhead > 0 || localLocked;
    const placement = draftPlacement({ planPhase, approvedSpike, state: 'wip', deferredReason: '', fresh, local });
    if (placement) return { group: 'waiting-on-you', note: DRAFT_PLAN_NOTE };
  }
  {
    const fresh = ageMinutes !== null && ageMinutes <= quietMinutes;
    const local = localDirty || localAhead > 0 || localLocked;
    const unworked = unworkedPlacement({
      state: 'wip', workerLive: worker === 'running' || worker === 'waiting', fresh, local,
    });
    if (unworked) {
      return {
        ...unworked,
        note: fresh && ageMinutes !== null
          ? `last commit ${humanAge(ageMinutes)} ago`
          : localActivity(localDirty, localAhead, localLocked).note,
      };
    }
  }
  // ABANDONED, AND THE RULE DECIDES WHICH. Reaching here with `state === 'wip'`
  // means real commits, no local activity, and — because the PR arm far above
  // catches every branch carrying an open one — NO OPEN PR. That is
  // `quietKind`'s `abandoned` exactly: *real commits, no PR ever opened, nobody
  // on it*, the six rows measured on this estate 2026-09-03.
  //
  // QUIET, because `quietPlacement` answers `quiet` for this kind (operator
  // decision B, 2026-11-03): the row keeps its kind word and its note, and the
  // revive-or-drop call stays a person's to make from QUIET.
  //
  // THE AGE FOLLOWS THE STATE rather than replacing it, the same shape as the
  // orphaned claim above. *no commit for 126 days* was the whole note and it
  // named a duration where a state belonged; *how long* is still the fact the
  // revive-or-drop call turns on, so it is said second and only where known.
  // THE KIND DECIDES THE SECTION, not this arm. `waiting-on-you` was hardcoded
  // here, so a merged branch got the right sentence in the wrong place — the
  // same half-fix #669 made on the withdrawn-plan row and #675 had to finish.
  // The group is the part that asks a person for something, and nobody is
  // waiting on work the host already merged.
  // `hostUnasked` IS THE THIRD READING THIS LINE HAS STOPPED INVENTING. The
  // note is where the defect was visible — *"commits, no PR ever opened"* on
  // seven branches, three of them carrying pull requests, measured 2026-09-20 —
  // so the sentence is asked of the same fact the kind is.
  const readings = wipReadings(pr, hasMergedPr, hostUnasked, tipAt, fetchAt);
  const abandoned = quietNote(readings);
  // MERGED IS DONE, AND THIS ARM IS WHERE IT HAS TO BE SAID. `quietPlacement`
  // places `merged` as done, and `closed-pr`, `quiet`, `abandoned` and
  // `orphaned-claim` as quiet. This arm is reached by a branch that
  // squash-merged with its head ref deleted, which arrives `wip` with no open PR
  // and never meets the `state === 'merged'` arm above.
  // A MERGED PR IS DONE, NOT QUIET — the same answer the `state === 'merged'`
  // arm above already gives, and this arm exists for the branch that reaches
  // the same truth by a different road: squash-merged with its head ref gone,
  // so the scan calls it `wip` and only the host knows it landed. Quiet means
  // *nobody is on this and nobody need be*; done means *this shipped*. Reading
  // one as the other is what put six landed branches under a heading that asks
  // the reader to go and look at them.
  const group: WaitingGroup = quietPlacement(readings);
  if (ageMinutes === null) {
    return { group, note: `${abandoned}, age unknown` };
  }
  return { group, note: `${abandoned} — last commit ${humanAge(ageMinutes)} ago` };
}

/**
 * What a `claimed` branch is, as {@link QuietBranchReadings}.
 *
 * `isEmptyClaim: true` IS THE STATE, not an assumption about it.
 * `plot-fleet-scan.sh` answers `claimed` only for a branch whose commits beyond
 * the default branch are all empty `plot: claim` markers, which is the
 * definition `ClaimRefReadings` gave the field. A branch carrying real work
 * reads `wip` there and never reaches this function.
 *
 * `hasMergedPr: false` because a merged branch reads `merged` from the scan and
 * is answered two arms above this one — it cannot arrive here.
 *
 * @param pr - the branch's OPEN PR, or null. Open-only by `classifyGroup`'s
 * contract, so `'closed'` is not reachable from here; the closed case is
 * `prState`'s and is read in `rowsFromPulse`.
 * @param hostUnasked - whether the PR fetch never landed for this pulse. A
 * null map is an ABSENCE OF EVIDENCE, and `pr ? 'open' : 'none'` read it as
 * evidence of absence — see {@link QuietBranchReadings.prState}.
 * @param tipAt - the branch's tip commit time, epoch ms, or null.
 * @param fetchAt - the last successful PR fetch time for this pulse, epoch
 * ms, or null. #1240: a fetch that landed BEFORE this tip answers a question
 * about an earlier version of the branch, and `hostUnasked` alone cannot
 * tell — see {@link fetchPredatesTip}.
 * @returns the readings for a claim nobody has worked.
 */
const claimedReadings = (
  pr?: PrRecord | null,
  hostUnasked = false,
  tipAt: number | null = null,
  fetchAt: number | null = null,
): QuietBranchReadings => ({
  branch: '',
  prState: pr ? 'open' : hostUnasked || fetchPredatesTip(fetchAt, tipAt) ? 'unknown' : 'none',
  hasMergedPr: false,
  isEmptyClaim: true,
});

/**
 * What a `wip` branch nobody is on is, as {@link QuietBranchReadings}.
 *
 * `isEmptyClaim: false` IS THE STATE: `wip` is what the scan answers for a
 * branch carrying real commits, and it is the state `claimed` exists to be
 * distinguished from.
 *
 * @param pr - the branch's OPEN PR, or null. A branch WITH one never reaches
 * the fallthrough — the PR arm above answers it — so this is `null` in
 * practice and passed anyway rather than assumed, since an assumption here
 * would be the rule re-derived on this side.
 * @param hasMergedPr - whether the host merged ANY PR from this branch.
 * @param hostUnasked - whether the PR fetch never landed for this pulse.
 * @param tipAt - the branch's tip commit time, epoch ms, or null.
 * @param fetchAt - the last successful PR fetch time for this pulse, epoch
 * ms, or null. #1240: a fetch that landed BEFORE this tip answers a question
 * about an earlier version of the branch, and `hostUnasked` alone cannot
 * tell — see {@link fetchPredatesTip}.
 *
 * THIS IS THE SECOND HARDCODED CONSTANT REMOVED FROM THIS FUNCTION, and the
 * first is why the second was worth looking for. `hasMergedPr` was pinned
 * `false` here, so `quietKind`'s first guard could never fire and every merged
 * branch fell through to `abandoned` — WAITING ON YOU held 35 rows on
 * 2026-09-04, of which 3 were work anyone was waiting on. `prState` was the
 * same mechanism one field over: `pr ? 'open' : 'none'` states an absence the
 * caller never checked.
 * @returns the readings for pushed work nobody is on.
 */
const wipReadings = (
  pr?: PrRecord | null,
  hasMergedPr = false,
  hostUnasked = false,
  tipAt: number | null = null,
  fetchAt: number | null = null,
): QuietBranchReadings => ({
  branch: '',
  prState: pr ? 'open' : hostUnasked || fetchPredatesTip(fetchAt, tipAt) ? 'unknown' : 'none',
  hasMergedPr,
  isEmptyClaim: false,
});

/**
 * What a branch whose PR the host CLOSED is, as {@link QuietBranchReadings}.
 *
 * Read in `rowsFromPulse`, never in `classifyGroup` — that function's `pr` is
 * open-only and it says so twice. The caller establishes `prState(held) ===
 * 'closed'` from the any-state map before asking, so this states the reading
 * the rule is being handed rather than deciding anything itself.
 *
 * `hasMergedPr: false` is not an assumption: `prStates` answers `closed` for
 * `state === 'CLOSED'`, and the caller excludes `b.state === 'merged'` beside
 * it — the branch-side fact that outranks the word, since some hosts spell a
 * merge `CLOSED`.
 *
 * `isEmptyClaim: false` because the decision outranks every fact about the
 * branch's contents: it does not matter how much work is on a branch somebody
 * rejected, which is the precedence `quietKind` states in its own second arm.
 *
 * @returns the readings for a declined PR.
 */
const closedReadings = (): QuietBranchReadings => ({
  branch: '',
  prState: 'closed',
  hasMergedPr: false,
  isEmptyClaim: false,
});

/**
 * The note of a branch whose PR the host closed unmerged, with the age said
 * second, in the shape `classifyGroup` gives the `wip` fallthrough.
 *
 * @param ageMinutes - minutes since the branch's last commit, or null.
 * @returns the note.
 */
const closedPrNote = (ageMinutes: number | null): string => {
  const said = quietNote(closedReadings());
  return ageMinutes === null ? `${said}, age unknown` : `${said} — last commit ${humanAge(ageMinutes)} ago`;
};

/**
 * Which kind of quiet this ROW is in, or null where the question is not asked.
 *
 * The row-level counterpart to the two arms inside `classifyGroup`: it answers
 * for a branch NOBODY IS ON, which is the population `quietKind` is about, and
 * says nothing about any other. See {@link AgentRow.quietKind} for why the
 * answer travels on the row rather than being derived in the view.
 *
 * NULL IS THE COMMON ANSWER AND IS NOT A FAILURE. A branch with a live agent, a
 * merged branch, a PR under review — none of them is quiet, and a kind attached
 * to one would be a claim about a state the rule never examined. Only the two
 * groups the quiet kinds actually land in are asked: `quiet`, and the
 * `waiting-on-you` rows that got there through the two fallthrough arms.
 *
 * IT REFUSES THE ROWS THAT REACH `waiting-on-you` BY EVERY OTHER ROUTE, and the
 * WORKER is the gate that matters. A `claimed` or `wip` branch also lands in
 * that section through the four broken-worker arms — `failed`, `finished`,
 * `stalled`, `ended` — and none of those is quiet: something ran, and what the
 * row asks for is a restart or a review. Reading one as `abandoned` would put
 * *nobody ever opened a PR* on a branch whose worker finished an hour ago.
 *
 * So the states that answer are the two the fallthrough arms are reachable
 * from: a worker that is absent (`none`, `elsewhere`) on a branch with no open
 * PR. A draft plan's branch is `open` and a shelved one is `deferred`, so both
 * fall out on the state gate without needing a phase.
 *
 * @param closed - `'closed'` where the any-state map reports a declined PR,
 * null otherwise. Passed rather than re-read, because the caller established it
 * against `b.state !== 'merged'` and a second reading could disagree.
 * @param state - the branch's state as the scan answered it.
 * @param group - the section the row landed in.
 * @param worker - what the scan found out about a worker on the branch.
 * @param pr - the branch's OPEN PR, or null.
 * @returns the kind, or null where the branch is not one nobody is on.
 */
const rowQuietKind = (
  closed: 'closed' | null,
  state: BranchState,
  group: WaitingGroup,
  worker: WorkerState,
  pr?: PrRecord | null,
  /** Whether the host merged ANY PR from this branch — see `classifyGroup`. */
  merged = false,
  /**
   * Whether the PR fetch never landed for this pulse — `entry.prs === null`.
   * Last, because it is the newest, by the rule `classifyGroup`'s `prUnknown`
   * records. Handed to the two readings that would otherwise state `'none'`
   * about a host nobody reached.
   */
  hostUnasked = false,
  /**
   * The branch's tip commit time, epoch ms, or null — see `branchAges`. Last,
   * because it is the newest, beside {@link fetchAt} and for the one use
   * `classifyGroup`'s own `tipAt`/`fetchAt` pair documents.
   */
  tipAt: number | null = null,
  /**
   * The last successful PR fetch time for this pulse, epoch ms, or null —
   * `CacheEntry.prAt`.
   */
  fetchAt: number | null = null,
): QuietKind | null => {
  if (closed) return quietKind(closedReadings());
  if (group !== 'waiting-on-you' && group !== 'quiet') return null;
  // ABSENT IS THE ONLY ANSWER THAT REACHES THE FALLTHROUGH. Every other worker
  // state is handled by an arm above it, and each of those means something ran.
  if (worker !== 'none' && worker !== 'elsewhere') return null;
  if (state === 'claimed') return quietKind(claimedReadings(pr, hostUnasked, tipAt, fetchAt));
  if (state === 'wip' && !pr) return quietKind(wipReadings(pr, merged, hostUnasked, tipAt, fetchAt));
  return null;
};

/**
 * The processes this machine can see running for a branch — the entities the
 * WAITING ON A MACHINE section lists.
 *
 * A BUILD OR A PIPELINE, AND NOTHING ELSE. The section answers *what am I
 * waiting on?*, and the only honest answers are automated: a check running, a
 * build queued — something nobody can hurry and everybody must wait out.
 *
 * AN AGENT IS THE MACHINE, NEVER THE WAIT, and this function carried the
 * opposite claim until 2026-08-20. It pushed an `origin: 'local'` entry for
 * every `running` worker, on the argument that *"an agent watching its own CI"*
 * is two entities — an agent to list in WORKING and a process to list here.
 * The sections do list different things, which is precisely why the conclusion
 * does not follow: an agent watching its own CI is **two subjects, not one
 * subject twice.** The agent belongs in WORKING; the PR whose checks are
 * running belongs here, and it arrives on its own through the host half below.
 *
 * Measured on the live board 2026-08-20: `bug/one-component-renders-every-row`
 * appeared in WORKING *and* in WAITING ON A MACHINE, five minutes apart on one
 * screen, with **`pr: None`** — no CI, no check, nothing automated in sight. The
 * rule was keyed on a MECHANISM (*a process is running*) when the intent was a
 * SITUATION (*an agent is watching its own CI*), and an agent is always a
 * process — so the entry fired for every worker, including the ones with
 * nothing to wait on. WORKING already named it, and named it better, because it
 * says *who*.
 *
 * NO ROW IS LOST TO THE REMOVAL, and that was the objection raised against it:
 * *an agent that exited while its checks still run would land nowhere.* It
 * lands here by two paths that never consult a worker — the classifier's
 * `pr.checks === 'pending'` arm sets `group: 'waiting-on-machine'`, and the host
 * half below pushes an entry off the same reading. The local half was credited
 * with a case it never covered: the worker in that case is `finished`, so it
 * pushed nothing.
 *
 * DERIVED FROM WHAT THE PULSE ALREADY CARRIES, and deliberately nothing more.
 * `pr.checks` is read by `classify` two arguments away. No process enumeration,
 * no `ps`, no scanning for cwds inside worktrees: a sweep of that kind would
 * collect every editor and shell a person happens to have open in a checkout
 * and report them as machines working, and it would be a new cost on a scan
 * that is already 18.3 s.
 *
 * EVIDENCE, NEVER A FORECAST. The entry says what was observed and stops there.
 * GitHub publishes no remaining time for a queued check, so none is named — the
 * rule this plan estate repeats at every level, and the reason `evidence` is
 * prose beside a value rather than a verdict in place of one.
 */
export function machineProcesses(
  // THE WORKER ARGUMENTS SURVIVE THE ENTRY THEY FED, unread on purpose. Every
  // caller passes them positionally and the suite calls this with spread tuples
  // whose argument positions this file has broken once before; dropping two
  // parameters to delete one `if` would churn every call site for no behaviour.
  // Underscored so the compiler states the fact rather than tolerating it: this
  // function is handed a worker state and has nothing to say about it, which is
  // the whole point of the change.
  _worker: WorkerState,
  _workerPid: string,
  pr?: PrRecord | null,
): MachineProcess[] {
  const out: MachineProcess[] = [];
  // CI ON THE HOST — the one source this section has ever had, and now again the
  // only one. Kept verbatim through the local half's removal: its reading is
  // load-bearing and was never what the doubling was about.
  //
  // `pending` only, and read through `prState` for the reason the classifier
  // reads it there: a conflicting PR reports an EMPTY rollup, so `pr.checks`
  // alone would call it `none` and this would agree with a sentence the row does
  // not say. One derivation of the PR's state, used by both.
  if (pr && prState(pr) === 'pending') {
    out.push({
      origin: 'host',
      // The host's own wording, matching the note the row already carries so a
      // reader does not have to reconcile two sentences about one check. No
      // duration: a queued check publishes no finish time, and *CI will be done
      // in three minutes* is the claim this whole plan removes.
      evidence: `CI is running for PR #${pr.number}`,
      pid: '',
    });
  }
  return out;
}

/**
 * What kind of row this branch is: its section, its sentence, and the verdict of
 * the slice it sits in.
 *
 * THE THIRD ANSWER TRAVELS WITH THE OTHER TWO, and that is the whole reason it
 * is returned here rather than read off the slice by the caller. The note and the
 * verdict are two renderings of one input, and a consumer that finds them
 * disagreeing has found a bug it cannot act on — so they leave this function
 * together, from one reading of one `verdict` argument. `rowsFromPulse` has the
 * slice in hand and could take the field from there; that would be a SECOND
 * derivation, and the pair would then be able to drift.
 *
 * The signature is unchanged. Every caller — including the spread-tuple ones in
 * the suite, whose argument positions this file has broken once before — passes
 * exactly what it passed before and gets one more field back.
 */
export function classify(
  ...args: Parameters<typeof classifyGroup>
): { group: WaitingGroup; note: string; verdict: SliceVerdict | null; startability?: 'no-known-worker' } {
  // The verdict is WITHHELD when the PR is unknown and the slice verdict would
  // be `eligible`. `args[16]` is `prUnknown`; `args[1]` is the slice verdict
  // string. See the arm in `classifyGroup` for the group/note side; this is
  // the verdict side, and both must agree.
  const prUnknown = args[16] ?? false;
  const sliceVerdictStr = args[1];
  const withholdVerdict = prUnknown && sliceVerdictStr === 'eligible';
  return {
    ...classifyGroup(...args),
    verdict: withholdVerdict ? null : sliceVerdict(sliceVerdictStr),
  };
}

/**
 * Local activity on a branch WITHOUT a known agent → NOT STARTED.
 *
 * WORKING IS ABOUT AGENTS. A branch with local activity but no known worker is
 * an invitation to dispatch, not evidence that an agent is on it. The section
 * means *who is working*, and a dirty worktree or a lock does not answer that.
 * See `every-section-has-one-subject`, slice Inverted.
 *
 * The note describes WHAT was observed — uncommitted work, unpushed commits, a
 * write lock, a held checkout — and the reader infers whose. The section is
 * NOT STARTED because an agent may claim this branch; once `worker ===
 * 'running'` or `worker === 'waiting'`, the branch moves to WORKING through
 * the worker arm in `classifyGroup`, not through this function.
 *
 * This function replaced `workingLocally` on 2026-08-23: same notes, different
 * section. The notes kept their wording — a human reading "held in a local
 * worktree" should recognise it as the same fact, only filed where it belongs.
 */
function localActivity(
  dirty: boolean,
  ahead: number,
  locked = false,
  held = false,
): { group: WaitingGroup; note: string } {
  if (locked) return { group: 'not-started', note: 'a write is in progress in a local worktree' };
  // HELD WITH NOTHING ELSE TO REPORT. A worktree holds the branch, the tree is
  // clean, and `local_ahead` is 0 — which for a branch with no upstream is what
  // "could not compare" reports, not what "no commits" reports. So this says the
  // one thing that IS observed: somebody has this checked out. Saying
  // "uncommitted work" here would invent a fact; saying nothing put the row in
  // NOT STARTED as *nobody has taken it*, which is what sent a second agent at
  // finished work on 2026-08-20.
  //
  // `held` RATHER THAN THE RAW PATH. A path is present on a leftover worktree
  // too; `held` is the path with the merged tip already excluded, so only a
  // genuinely-held branch prints this note — the merged leftover it used to
  // fire on now stays in NOT STARTED, which is the whole of the fix.
  if (!dirty && ahead <= 0 && held) {
    return { group: 'not-started', note: 'held in a local worktree' };
  }
  if (ahead <= 0) return { group: 'not-started', note: 'uncommitted work in a local worktree' };
  const unpushed = `${ahead} commit${ahead === 1 ? '' : 's'} not pushed locally`;
  return {
    group: 'not-started',
    note: dirty ? `${unpushed}, uncommitted changes` : unpushed,
  };
}

/**
 * Review state is SHOWN, never gates. An agent waiting on a review is exactly
 * what the person reading the tab can resolve, so it must be visible — but
 * approved is approved with or without a review: a recorded approval is the
 * plan's `Approved:` record, not a host review. Nothing may treat this as a
 * condition, here or downstream in dispatch.
 *
 * An empty value produces no note, which is the honest rendering of "this host
 * has nothing to say about review" rather than "nobody has reviewed it".
 */
export function reviewNote(pr: PrRecord): string {
  switch (pr.review) {
    case 'APPROVED': return 'approved';
    case 'CHANGES_REQUESTED': return 'changes requested';
    case 'REVIEW_REQUIRED': return 'awaiting review';
    default: return '';
  }
}

/**
 * A draft PR's note: the draft framing, plus what its checks say inside it.
 *
 * Written as its own function rather than inline because the two facts are
 * independent — a draft can be green, red, running or unchecked — and the
 * defect being fixed was exactly one of them swallowing the other.
 *
 * `green` says nothing extra on purpose. "PR #131, draft" already means *not
 * ready for you*, and appending "checks green" would put the reassuring word on
 * the row whose whole point is that it is unfinished. Every other value is a
 * reason to look, so every other value is said.
 */
export function draftNote(pr: PrWithTip): string {
  const base = `PR #${pr.number}, draft`;
  // Same precedence as `classify`, via the same rule: a conflicting draft
  // reports an empty rollup, so reading `checks` first would say *no checks* on
  // every one of them. A draft is not exempt from needing a rebase.
  //
  // `unknown` mergeability sits directly below `conflicting`, exactly as in
  // `prState` and `classify`. Without it a draft whose mergeability could not be
  // read falls to its `checks`, and a green one then says nothing extra — the
  // silence that means *not ready for you, but otherwise fine* on a row where
  // the host declined to say so.
  const { clause } = prRowPlacement(placementReadings(pr));
  const checks = clause === 'green' ? '' : clause;
  return withNote(checks ? `${base}, ${checks}` : base, reviewNote(pr));
}

/**
 * The PR's condition as a VALUE, for the row to render however it likes.
 *
 * The same facts `classify` spells into a sentence, stated as one of six words
 * instead. The note keeps everything a PR state cannot say — *uncommitted work*,
 * *blocked by an earlier slice*, *claimed elsewhere* — and is only relieved of
 * this one duty; what changes is that the PR's condition stops existing SOLELY
 * inside prose that a consumer would have to parse back apart.
 *
 * `conflicts` is checked FIRST, and that order is the whole point. GitHub starts
 * no workflow for a branch that does not merge cleanly, so a conflicting PR
 * always also reports an empty rollup: check `checks` first and every conflict
 * in the repo reads `none`. That is the defect being fixed — measured twice,
 * on PR #149 and PR #160, both of which said *no checks* while GitHub said
 * *this branch has conflicts that must be resolved*. The conflict is the cause;
 * the missing checks are its consequence, and a row that reports the consequence
 * has told the truth and hidden the reason.
 *
 * Only the literal `conflicting` promotes to `conflicts`. `unknown`
 * mergeability is not a conflict — but it is not a clearance either, and that
 * second half is what this function used to omit.
 *
 * UNKNOWN MERGEABILITY YIELDS `unknown`, BEFORE `checks` IS CONSULTED AT ALL.
 * Measured on PR #57, which read `green` in the agents row for 22 days while
 * the host said `mergeable=CONFLICTING`: under load GitHub returns `UNKNOWN`
 * for the lazily-computed mergeability while `statusCheckRollup` — a plain
 * stored field — still answers `green`. Falling through to `checks` then puts
 * the one word a reader acts on without checking onto a branch that cannot
 * merge. `green` says *this is fine, move on*; `pending` invites waiting and
 * `unknown` invites asking, so a stale `green` is worse than a stale anything.
 *
 * `checks` is not consulted to break the tie, and that is the point rather than
 * an omission: the two fields answer DIFFERENT QUESTIONS, and a green check
 * says nothing about whether a branch merges. Twenty-two days of green on a
 * conflicting branch is the proof.
 *
 * This is not only an outage case. Bitbucket reports `mergeable: "unknown"` on
 * every row, permanently — `bb` cannot answer the question — so `unknown` there
 * is the correct answer forever. The defect has not shipped on that host only
 * because the same adapter hard-codes `checks: "unknown"` as well, so the wrong
 * answer and the right one coincide by accident. Teaching that adapter real
 * checks would otherwise have shipped this defect on every Bitbucket row.
 *
 * `draft` is NOT consulted here. It is its own field on the row for the reason
 * `AgentPr` states: a draft has CI like anything else, and answering both
 * questions with one value is what kept WAITING ON A MACHINE empty.
 */
export function prState(pr: PrRecord): PrStateWord {
  // DERIVED FROM `prStates`, never computed a second time. The set is ordered
  // most-blocking first, so its head IS this answer — and deriving it here is
  // what makes `states[0] === state` true by construction rather than by two
  // functions agreeing. `classify` mirroring this function, and saying so in a
  // comment, is the cost of the other arrangement; one derivation is cheaper
  // than a mirror that has to be maintained.
  //
  // Non-empty on every input: `prStates` always answers at least `unknown`.
  return prStates(pr)[0];
}

/** The words a PR's condition can be reported in — see `AgentPr.states`. */
export type PrStateWord =
  'green' | 'pending' | 'failing' | 'none' | 'conflicts' | 'unknown' | 'closed';

/**
 * EVERYTHING the PR is waiting for, most-blocking first — see `AgentPr.states`.
 *
 * The primitive `prState` is now derived from. What it fixes is a loss that was
 * invisible in a single value: a PR that conflicts AND has a failed check
 * reported `conflicts` and the build failure was gone before the row was built.
 *
 * **The precedence is unchanged and the discarding is what stopped.** `conflicts`
 * still leads, for the reason `prState` has always given — GitHub starts no
 * workflow for a branch that does not merge, so a conflicting PR reports an
 * empty rollup and `none` there names the symptom while withholding the cause.
 * A conflicting PR whose checks DID run and DID fail is the case that value
 * could not express, and it is not hypothetical: a run can complete before main
 * moves underneath the branch.
 *
 * `unknown` AND `green` ARE ALWAYS ALONE except for one case, and the early
 * return below is what guarantees the rest. Unknown mergeability poisons the
 * checks answer — the `green-never-outranks-unknown` rule this function has
 * carried since #165 — so it answers `['unknown']` and appends nothing: a
 * second entry beside it would claim a knowledge the row does not have. Green
 * is the absence of every errand rather than a peer of one, so nothing
 * composes with it either.
 *
 * `pending` is the one checks value unknown mergeability does NOT poison,
 * matching `prRowPlacement`: a check already running is evidence the row's
 * group reports regardless of what `mergeable` says, so the word agrees with
 * the group instead of calling the same row `unknown` in one place and
 * *waiting on a machine* in another.
 */
export function prStates(pr: PrWithTip): [PrStateWord, ...PrStateWord[]] {
  // CLOSED OUTRANKS EVERY CHECK, and it has to come first — the same rule the
  // singular `prState` carried before this function existed, restored here
  // because this is now where precedence is decided.
  //
  // A closed PR is ABANDONED work — somebody decided against it. Its checks are
  // whatever they were when it was closed, and reporting `green` about it says
  // *this is ready* when the truth is *this was given up*.
  //
  // Measured on the live board 2026-08-21: PRs #51-#55, all CLOSED as drafts 26
  // days ago, rendered `green` + `draft` on five rows — the board reading *five
  // reviews are waiting on you* about a slice that was deliberately dropped.
  //
  // ALONE IN THE SET, not appended to. The set exists to report conditions a
  // reader can act on separately, and there is no errand beneath abandonment:
  // a failing check on a PR nobody will merge is not a second problem.
  //
  // `merged` is deliberately NOT given a state: a merged PR's row is already
  // `merged` via the branch state, and the two vocabularies would then disagree
  // about the same row.
  if (pr.state === 'CLOSED') return ['closed'];
  if (prChecksSuppressedByMerge(pr.state)) return ['unknown'];
  // Anything that is not one of the two ANSWERS counts, not just the literal
  // word: an adapter predating the field, and a word from a future host, are
  // both in exactly the position Bitbucket is in. The ingest normalizes absent
  // to `'unknown'` already, so this is belt-and-braces there — but `prStates` is
  // exported and called directly, and a pure function that says `green` on a
  // record it was handed without the field would be a defect one call site away.
  //
  // ABOVE the conflict check, unlike the old ordering, and that is not a change
  // of precedence: `mergeable === 'conflicting'` and `mergeable !== 'mergeable'`
  // are disjoint, so no input reaches a different answer. It reads in the order
  // the field is actually consulted.
  if (pr.mergeable !== 'mergeable' && pr.mergeable !== 'conflicting') {
    return pr.checks === 'pending' ? ['pending'] : ['unknown'];
  }
  // Failing checks computed for an older commit than the branch's tip are not
  // this head's checks: they read `pending`, as `prRowPlacement` places them.
  const checks = pr.checks === 'failing' && checksReadOnOlderHead(pr) ? 'pending' : checkWord(pr.checks);
  if (pr.mergeable === 'conflicting') {
    // The conflict leads. The checks follow it ONLY where they are an errand of
    // their own: `none` beside a conflict is the empty rollup the conflict
    // CAUSED, so appending it would print the symptom next to its own cause as
    // though they were two problems. `pending` and `unknown` say nothing a
    // reader can act on beneath a conflict, and `green` is not an errand.
    return checks === 'failing' ? ['conflicts', 'failing'] : ['conflicts'];
  }
  return [checks];
}

/** One PR's check rollup as a word, with every unrecognised value as `unknown`. */
function checkWord(checks: PrRecord['checks']): PrStateWord {
  switch (checks) {
    case 'green': return 'green';
    case 'pending': return 'pending';
    case 'failing': return 'failing';
    case 'none': return 'none';
    // Anything the adapter could not report, including a value this build does
    // not know. A new word from a future host must read as "cannot say", never
    // as the reassuring end of the range.
    default: return 'unknown';
  }
}


/**
 * The branch a `changeset-release` PR rides on — the ONE name this file matches.
 *
 * A release reaches the board as a PR like any other, and nothing in its fields
 * distinguishes it: same head, same checks, same mergeability. What marks it is
 * the branch Changesets opens, and the name is a convention of the tool rather
 * than a guess about one — the same standing this file already grants
 * `idea/<slug>`, which `rowsFromPulse` reads to recover a plan slug.
 *
 * MATCHED HERE AND NOWHERE ELSE, which is the point of the constant. The plan
 * that introduced `kind` argued that a renderer deriving a row's kind would
 * have to hardcode this name or misclassify the row; hardcoding it in the
 * SERVER, once, beside the other convention it already reads, is the version of
 * that cost this contract accepts. A second copy on the client would be the
 * defect.
 *
 * Exported for test.
 */
export { RELEASE_BRANCH };

/**
 * The branch `/plot-idea` cuts for a plan under review — `idea/<slug>`.
 *
 * A CONVENTION PLOT WRITES, which is what makes reading it sound rather than a
 * guess: the same argument the row-building site makes when it recovers the plan
 * slug from this name. The prefix is configurable per repo (`Branch prefixes` in
 * `## Plot Config`), and `idea/` is the default every Plot repo starts from —
 * a repo that renames it loses the mark and gets a `pr` row, which is the
 * pre-2026-08-20 behaviour rather than a wrong answer.
 *
 * Exported for test.
 */
export const IDEA_BRANCH = /^idea\//;

/**
 * WHICH OF THE SEVEN a row is — the judgement `AgentRow.kind` carries.
 *
 * Made HERE because this is where all the facts are in hand at once. See
 * `RowKindSchema` for why it must not be remade in the renderer.
 *
 * The order of the three arms is the rule, and each earns its place:
 *
 *   1. **A release is a release**, whatever else is true of it. It is the one
 *      row nobody should merge by reflex, and the mark exists to stop that — so
 *      it cannot be outranked by the PR arm that would otherwise claim it.
 *   1b. **An `idea/` branch's PR is a `plan`**, for the same reason and by the
 *      same test: what the reader is deciding about is the PLAN, not the code.
 *      Technically it is a pull request — and that is exactly why the mark is
 *      needed, since without it a plan awaiting APPROVAL renders as one more
 *      open PR awaiting review, and the two ask for different acts. Merging it
 *      is `plot-approve.sh`'s job, which takes a plan and no branch.
 *
 *      The branch name is the whole detection, and it is a convention **Plot
 *      itself writes** (`/plot-idea` names the branch after the plan's slug) —
 *      not a guess about one, which is the argument the row-building site one
 *      screen down already makes for reading the slug out of the same name.
 *   2. **A merge conflict makes it a `branch`**, even with an open PR, because
 *      no PR resolves a conflict: the reader has to go to the branch and rebase.
 *      This is the rule `the-row-leads-with-its-subject` settled, applied here
 *      rather than restated per column.
 *   3. **Anything else with an open PR is a `pr`**, because the fix updates the
 *      PR — and 67 of 80 live rows carry both a branch and a PR, so this is the
 *      normal case rather than an edge.
 *
 * Everything remaining is a `branch`: a claim nobody has started, a quiet ref,
 * a merged branch whose PR has gone. `branch` is the fallback rather than a
 * fourth arm, because a row with no PR has nothing else it could be about.
 *
 * `build`, `agent` and `ticket` are NOT decided here — each is built elsewhere
 * and says its own kind at its own site, which is the same rule: the kind is
 * stated where the row is created. `plan` used to be in that list and now has
 * one arm here, because an idea branch's PR is a row this loop DOES build and
 * the fact that identifies it (the branch name) is in hand at this site.
 *
 * Exported for test.
 */
/**
 * WHAT A BRANCH CARRIES — the facts that decide what its row is about.
 *
 * ## The branch abstraction
 *
 * The operator's rule, 2026-08-21: *"the branch is carrying the information, but
 * we should only see a branch row if the branch does not carry a slice, and the
 * branch does not carry a draft plan, and the branch does not have a PR, and the
 * branch is not a release branch. These are distinct tests."*
 *
 * So a branch row is the FALLBACK, reached by answering no four times — and each
 * test is a property of the branch, named here rather than spelled as a
 * condition at a call site. `carriesSlice` and `carriesDraftPlan` are the two that
 * were previously implicit: the slice test lived in the CLIENT (`sliceGroupsFor`
 * grouping rows per section), and the draft-plan test was an inline regex.
 *
 * Splitting the decision across server and client is what cost tonight: a
 * slice-grouped branch lost its plan link, its stuck cell and its accessible name
 * one at a time, because the client was deciding a kind the server did not know
 * about. `RowKindSchema` states the rule this restores — the kind is the server's
 * judgement and must not be remade in the renderer.
 */
export interface BranchFacts {
  /** The ref's short name — `feature/x`, `idea/y`, `changeset-release/main`. */
  branch: string;
  /** Whether an open PR names it. NOT what condition the PR is in. */
  hasPr: boolean;
  /** Whether the SCAN found a conflict — never *whether one was looked for*. */
  conflicts: boolean;
  /** The slice it belongs to, or "" — a name only, never the test for one. */
  wave: string;
  /**
   * The plan this branch belongs to, or "" where none names it.
   *
   * THE TEST FOR A SLICE, and the slice's own name is not. A slice is the unit a
   * plan is cut into, so a branch no plan names cannot be in one whatever the
   * slice field says.
   */
  plan: string;
}

/** Is this the branch changesets cuts for a release? */
export function isReleaseBranch(f: Pick<BranchFacts, 'branch'>): boolean {
  return RELEASE_BRANCH.test(f.branch);
}

/**
 * Does it carry a plan?
 *
 * An `idea/<slug>` branch — `/plot-idea` names the branch after the plan's own
 * slug, so the prefix IS the statement that this branch carries a plan.
 *
 * **THE PR WAS REQUIRED UNTIL 2026-08-21**, on the reasoning that *a plan is not
 * under review until something asks for the review*. That reads the kind as a
 * phase, and it is not: the operator's rule is *"Ein plan Branch (idea/) mit oder
 * ohne PR ist ein PLAN"*. A plan written and not yet opened for review is still a
 * plan, and calling it a bare branch is exactly the confusion the kind exists to
 * remove — the reader is told *a name somebody pushed* about the one row that is
 * a document waiting for them.
 *
 * Where it is in its lifecycle belongs to the row's PHASE and its status, which
 * carry Draft, Approved and the rest. The kind says what the row IS; the status
 * says where it has got to. Same split as `release`, whose arm has always read
 * the ref name alone.
 */
export function carriesDraftPlan(f: Pick<BranchFacts, 'branch'>): boolean {
  return IDEA_BRANCH.test(f.branch);
}

/**
 * Does it belong to a slice — that is, does a plan name it?
 *
 * **THE PLAN IS THE TEST, and it replaced the slice's NAME on 2026-08-21.** This
 * read `wave !== UNNAMED_SLICE`, on the reasoning that *a slice with no name
 * cannot head a row, so a branch in one is just a branch*. That was true while a
 * slice was a heading. It is not true of a carrier: `MANIFESTO.md` gives a plan
 * with no subheadings one slice, so a plan nobody cut into `### ` sections
 * still has exactly one slice — an unnamed one — and its branch is that slice's
 * work.
 *
 * Measured when the operator caught it on the live board: a merged branch under
 * plan `the-no-ref-arm-asks-once-too`, with PR #255, rendering as `BRANCH`. Its
 * plan carries no `### ` heading, so its slice parsed as `(unnamed)` and the arm
 * refused it. 23 of this repo's 83 plans with a `## Branches` section have no
 * named slice — a template rule (*"EVERY wave gets a `### <Name>` heading"*) with
 * no gate behind it, violated 27% of the time.
 *
 * The operator's two rules settle both halves:
 *
 *   *"Ein branch der zu keinem Plan gehört ist keine WAVE"* — no plan, no slice.
 *   *"Ein PR der einen Branch hat der zu keinem Plan gehört ist ein PR"* — and
 *   what such a row IS instead is decided by the arm below this one.
 *
 * So the unnamed slice is a naming defect in the plan file, repaired by
 * `/plot-reslice`, and never a reason for the board to call a plan's work a bare
 * branch.
 */
export function carriesSlice(f: Pick<BranchFacts, 'plan'>): boolean {
  return Boolean(f.plan);
}

export function rowKind(
  branch: string,
  /**
   * WHETHER the row has a PR, not what condition it is in — and the boolean is
   * the honest signature.
   *
   * An earlier draft took the PR record so the arms could read its `state`, and
   * none of them do: `conflicts` arrives as its own argument, from the SCAN's
   * conflict set rather than from the host's mergeability, because those are
   * two different questions and only one of them is answered for a branch
   * nobody examined. A parameter carrying a condition no arm reads is a
   * standing invitation to start reading it, which is how a two-fact decision
   * quietly becomes a three-fact one.
   */
  hasPr: boolean,
  /**
   * Whether the scan FOUND a conflict — never *whether one was looked for*.
   *
   * The caller passes `conflicts_known && conflicts.length > 0`, so an
   * unexamined branch arrives as `false` and takes the PR arm. That is correct
   * and is the point: *not looked at* must not read as *clean*, and it must not
   * read as conflicting either. A branch whose conflict set was never computed
   * has produced no evidence for the branch arm.
   */
  conflicts: boolean,
  /**
   * The PLAN this branch belongs to, or "" — the test for a slice.
   *
   * It took the slice's NAME until 2026-08-21, and a name cannot answer the
   * question: a plan with no `### ` heading has one unnamed slice, and its branch
   * is that slice's work. `carriesSlice` states the operator's rule in full — no
   * plan, no slice.
   *
   * Last in the parameter list because it is the newest, so every existing caller
   * is unchanged and a caller that says nothing about a plan gets the behaviour
   * it had.
   */
  plan = '',
): RowKind {
  // ## A BRANCH ROW IS THE FALLBACK, and it takes four distinct negatives
  //
  // The operator's rule, 2026-08-21: *"we should only see a branch row if the
  // branch does not carry a slice, and the branch does not carry a draft plan, and
  // the branch does not have a PR, and the branch is not a release branch. These
  // are distinct tests."*
  //
  // Each arm below is one of those tests, in the order a stronger claim outranks
  // a weaker one. Everything that answers no to all four is a branch — a name
  // somebody pushed and nothing else is true of yet.
  //
  // **The SLICE test was being made in the CLIENT** until now, by `sliceGroupsFor`
  // grouping rows per section. That split the one decision across two places, and
  // the client's half could not see what the server had decided — which is why a
  // slice-grouped branch lost its plan link, its stuck cell and its accessible
  // name one at a time. `RowKindSchema` says this judgement is the server's and
  // must not be remade in the renderer; the slice arm belongs here with the rest.
  if (isReleaseBranch({ branch })) return 'release';
  // A PLAN AWAITING APPROVAL, not code awaiting review — see arm 1b. Ordered
  // ABOVE the conflict arm on purpose: a conflicting plan PR is still a plan,
  // and the act it wants is approval rather than a rebase. It is BELOW the
  // release arm only because the two cannot both match.
  if (carriesDraftPlan({ branch })) return 'plan';
  // A RUN IN PROGRESS IS A BUILD, and this arm is why the `build` kind existed
  // for weeks with nothing ever assigned to it — `tupleFromBuild` was written,
  // tested, and unreachable, because this function's own docstring said *"a build
  // and an agent have no row yet"* while `classify` was already routing these
  // rows to WAITING ON A MACHINE.
  //
  // The result was a section whose subject is *what is a machine doing* holding
  // a row labelled `PR`, with a note reading `CI is running for PR #304`.
  // Reported from a screenshot; the section knew, the kind did not.
  //
  // A CONFLICT MAKES IT A BRANCH even with an open PR, because no PR resolves a
  // conflict: the reader has to go to the branch and rebase. This is the one arm
  // that answers *yes* to a later test and still returns `branch`, and it is
  // deliberate — see the rule `the-row-leads-with-its-subject` settled.
  if (conflicts) return 'branch';
  // ## THE SLICE IS WHAT CARRIES THE PLAN, so it outranks what happens to it
  //
  // This arm was LAST until 2026-08-21, on the argument that a slice is *"the
  // weakest claim"* because it only says *which slice of a plan* a branch belongs
  // to. That was a mis-classification rather than a mis-ranking, and the method
  // this board serves had already written down why.
  //
  // *Ein Team, ein Plan, viele Agenten* — the published factsheet — names the
  // defect in the row: *"Sie sind nicht der Gegenstand, sie sind das Vehikel …
  // Wer die Zeile mit dem Branchnamen führt, zeigt allen dreien dasselbe
  // Gesicht."* Its table of what a person waits on keeps subject and vehicle in
  // separate columns: a SLICE is the subject, and it *"fährt auf einem Branch mit
  // Pull Request und eigenem Worktree auf"*. `rowKind` had the two in one column
  // and let the vehicle win.
  //
  // The model says the same: `plan → wave → branch`. A slice is what a plan is cut
  // into, what `plot-dispatch` claims, what a worktree exists for, and what must
  // finish before the next one opens. A PR, a run, a review are EVENTS at a
  // branch while its slice is carried out — each comes and goes without the slice
  // changing, and the slice cannot change without the plan's progress changing.
  // So the row is about the carrier; the events are its status, links and notes.
  //
  // The conflict arm above is the deliberate exception, and the same table argues
  // for it: *"Branch in Flug — fährt auf sich selbst — das Vehikel ist das
  // Problem"*. There the vehicle IS the subject.
  //
  // Two measurements corroborate and decide nothing, which is the right weight
  // for them: 67 of 76 rows on this repo's board are already `wave` and `build`
  // is 0 of 76, rendering in `mock-fleet.ts` and nowhere else. The count once
  // cited FOR `pr` inverts on reading — *67 of 80 rows carry BOTH a branch and a
  // PR* — so `pr` separated almost nothing.
  //
  // This is also the structural fix for a defect the `build` arm was patching.
  // That arm was added because WAITING ON A MACHINE showed a row labelled `PR`
  // whose note read *"CI is running for PR #304"* — the section knew and the kind
  // did not. Making the kind track the machine was one way to close the gap;
  // making the kind the SLICE closes it permanently, because a slice row cannot
  // contradict a section that is asking what is happening to a slice.
  if (carriesSlice({ plan })) return 'wave';
  if (hasPr) return 'pr';
  return 'branch';
}

/**
 * The PR fields a row carries: the link, and the two independent conditions.
 *
 * `state` and `states` both travel, and `state` is read out of `states` rather
 * than computed beside it — so the row cannot ship a head that disagrees with
 * its own winner. A consumer that wants *the one thing this waits for* reads
 * `state`; one that wants *what is true of this PR* reads `states`.
 */
export function agentPr(pr: PrRecord): {
  number: number; url: string; draft: boolean;
  state: PrStateWord; states: PrStateWord[]; author: string;
  open: boolean;
  headSha?: string; checksSha?: string; ciChecks?: PrRecord['ciChecks'];
  plotReview?: PrRecord['plotReview']; plotReviewSha?: string;
  plotReviewJudged?: PrRecord['plotReviewJudged']; plotReviewCheckedSha?: string;
  updatedAt?: string; personComment?: PrRecord['personComment'];
} {
  const states = prStates(pr);
  return {
    number: pr.number, url: pr.url ?? '', draft: pr.draft === true, state: states[0], states,
    author: pr.author ?? '',
    open: pr.state === 'OPEN',
    headSha: pr.headSha, checksSha: pr.checksSha, ciChecks: pr.ciChecks,
    plotReview: pr.plotReview, plotReviewSha: pr.plotReviewSha,
    plotReviewJudged: pr.plotReviewJudged, plotReviewCheckedSha: pr.plotReviewCheckedSha,
    updatedAt: pr.updatedAt, personComment: pr.personComment,
  };
}

function withNote(base: string, note: string): string {
  return note ? `${base} · ${note}` : base;
}

/**
 * Minutes are the right unit for the first hour and useless after that: a note
 * reading "no commit for 30300 min" is arithmetic the reader has to do.
 */
export function humanAge(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? '1 hour' : `${hours} hours`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day' : `${days} days`;
}

/**
 * Minutes since an ISO-8601 instant, against `now` (epoch milliseconds),
 * rounded and never negative; `null` where the string does not parse.
 *
 * @param iso An ISO-8601 timestamp.
 * @param now The reference time in epoch milliseconds.
 */
export const minutesSince = (iso: string, now: number): number | null => {
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : Math.max(0, Math.round((now - at) / 60_000));
};

/**
 * The order the served rows keep: by their `group` field, then by age.
 *
 * Private to the server. The Delivery tab orders by `DELIVERY_LAYOUT` and does
 * not read this; the sort stays so the order of `rows` in the payload does not
 * change for any other consumer.
 */
const SERVED_GROUP_ORDER: WaitingGroup[] = [
  'waiting-on-you', 'working', 'waiting-on-machine', 'not-started', 'quiet', 'done',
];

/**
 * What a row's section should be when the CURRENT scan failed — the section the
 * last successful scan gave it, or `null` where that scan never saw the row.
 *
 * WHY THE CURRENT ANSWER IS NOT USED. A failed scan does not empty the cache:
 * `entry.pulse` survives and the banner says so — *"showing the last successful
 * pulse below"*. The sections, though, are RE-DERIVED from that pulse every
 * render, and re-derivation runs the classification rules over refs that have
 * moved on. Those rules are not safe on input the banner has already labelled
 * stale.
 *
 * THE ARM THAT PROVES IT, measured 2026-09-25 against `branchState`:
 *
 *     fresh pulse (commitsAhead=1, realCommitsAhead=0) -> claimed
 *     stale pulse (commitsAhead=0, refTip != mainTip)  -> merged
 *
 * A claim-only branch reads `claimed` while the pulse can see its claim commit,
 * and `merged` once it cannot — `branch-state.ts:264`, reached because
 * `commitsAhead === 0` skips the `claimed` arm at `:215` entirely. From there
 * `classify` sends `merged` straight to `{ group: 'done' }`, which is how five
 * approved, unstarted plans rendered under DONE with no PR and no code on the
 * default branch (#995).
 *
 * `null` IS NOT A SECTION AND MUST NOT BECOME ONE. A row the last good pulse
 * never held has no remembered answer, and inventing one is the failure this
 * function exists to stop. The caller shows the row — hiding it would be its own
 * lie — without sorting it anywhere, and least of all into DONE.
 *
 * THIS IS A TRADE, NOT A STRICT IMPROVEMENT. A slice that genuinely merges
 * during the outage keeps its old section and reads as still working. That is
 * accepted: a stale WORKING row understates progress, a stale DONE row hides
 * work somebody is waiting on, and only the second is acted on by
 * `auto-deliver`.
 *
 * Pure and exported for the reason `coldState` is: the bug it answers is a
 * CONDITION, not a layout, and a condition is only testable where it can be
 * called without a render.
 *
 * @param failed - whether the current scan failed or timed out.
 * @param remembered - sections by {@link sectionKey}, from the last good scan.
 * @param row - the row being placed.
 * @param fresh - the section this scan derived, used only when it succeeded.
 * @returns the section to render the row under, or `null` for unplaced.
 */
export const sectionUnderFailure = (
  failed: boolean,
  remembered: ReadonlyMap<string, WaitingGroup>,
  row: { repo: string; branch: string; plan?: string | null },
  fresh: WaitingGroup,
): WaitingGroup | null => {
  // A SUCCESSFUL SCAN IS UNCHANGED, byte for byte. This function is a detour
  // around one failure mode and must be invisible on every other pass.
  if (!failed) return fresh;
  return remembered.get(sectionKey(row)) ?? null;
};

/**
 * Order two rows of the SAME group.
 *
 * Everywhere but one group this is descending commit age: the longest
 * unattended work surfaces, which is what a reader scanning for neglect wants.
 * A missing age coerces to `-1` and falls to the end — "we do not know" is not
 * "ancient".
 *
 * `not-started` inverts, and consults a different clock entirely. Its rows have
 * no commit at all, so every one of them tied at `-1` under the general rule and
 * the group came out in whatever order the scan produced —
 * `feature/plot-sprint-support`, waiting since February, sat among branches
 * approved minutes earlier. The clock that dates them is `waitingDays`, from the
 * plan's `Approved:` record.
 *
 * The DIRECTION flips because old means something else here. Elsewhere old means
 * neglected and belongs on top; in this group it means *nobody wants it* — six
 * months of availability is evidence of that, not urgency — while a plan
 * approved minutes ago is the one still in the reader's head and the one a
 * dispatch is actually likely to pick up. A row with no date at all has just
 * arrived and has not yet been ignored by anyone, so it leads.
 *
 * Confined to this one group on purpose: a rule that flips direction depending
 * on where it is applied is two rules wearing one name, and applying it
 * generally would silently reverse `quiet`, the group that most needs
 * oldest-first.
 *
 * Exported for test — the current code ties every not-started row at `-1`, so
 * any order passes an assertion that only checks the rows are all present.
 */
export function compareWithinGroup(a: AgentRow, b: AgentRow): number {
  if (a.group === 'not-started') {
    // Ascending, and an absent date takes -1 so it sorts BELOW `today` (0)
    // rather than tying with it. The two are different statements — "approved
    // at an unknown time" and "approved today" — and `waitingDays` already
    // keeps them apart by storing null for the first.
    return (a.waitingDays ?? -1) - (b.waitingDays ?? -1);
  }
  return (b.ageMinutes ?? -1) - (a.ageMinutes ?? -1);
}

/**
 * Does this branch have its brief? `present`, `missing`, or `unknown`.
 *
 * THE THIRD ANSWER IS THE WHOLE REASON THIS IS NOT `existsSync` INLINE, and it
 * is what separates this from `attention.ts`'s boolean twin, which returns
 * `false` on any error. That boolean is right for its caller — an agent handed a
 * path either way, whose next move is to look. It is wrong for a ROW: *no brief
 * — write one first* is a claim about the repository, and made on the strength
 * of an unreadable `.plot/briefs` it sends a person to write a file that may
 * already be there.
 *
 * So the two failures are told apart by ASKING A SECOND QUESTION rather than by
 * inspecting an errno. A missing FILE is the common case and a real answer:
 * `plot-dispatch.sh` reports `brief=missing` unconditionally, because it cannot
 * write a brief and never will — that is interpretation, and `/plot-implement`
 * owns it. So most eligible branches genuinely have none. A DIRECTORY that
 * exists and will not be read is not evidence about the file, and `unknown` is
 * what the board says when it has not asked. The same shape
 * `plot-board-probe.sh` uses for auth and `conflicts_known` for an unexamined
 * branch.
 *
 * `existsSync` rather than a read: nothing here wants the contents, and it is
 * exactly the question. Measured 2026-08-19 on this repo — 60 branches, 100
 * iterations — 0.2 ms per pulse, against a scan that takes 14 s.
 *
 * DIRECTORY FIRST, and the order is load-bearing rather than an optimisation.
 * `existsSync` cannot distinguish its own two falses: it swallows the error and
 * returns `false` both for *not there* and for *could not look* — measured, on a
 * readable file inside a `0o000` directory. Asking about the directory with a
 * throwing call first is what makes the second call's `false` mean the one thing
 * it is allowed to mean.
 */
export function briefState(repoRoot: string, branch: string): BriefState {
  const rel = briefPathOf(branch);
  try {
    // Can the directory be READ AT ALL? `accessSync` throws where `existsSync`
    // would quietly answer `false`, which is the distinction this function
    // exists to preserve. A missing `.plot/briefs` is NOT unknown — a repo that
    // has never had a brief written honestly has no such directory, and every
    // branch in it is `missing`, which is the answer `/plot-implement` acts on.
    // Only a directory that EXISTS and will not be read is unanswerable.
    const dir = path.join(repoRoot, path.dirname(rel));
    if (fs.existsSync(dir)) fs.accessSync(dir, fs.constants.R_OK);
    return fs.existsSync(path.join(repoRoot, rel)) ? 'present' : 'missing';
  } catch {
    // The directory is there and would not answer. Not a claim about the file.
    return 'unknown';
  }
}

/**
 * Which plans claim each branch — the index that finds a double claim.
 *
 * Built once per pulse over the whole estate, because the question is about the
 * ESTATE and not about any one plan: a branch listed in two plans' `## Branches`
 * sections looks perfectly ordinary from inside either one.
 *
 * Only collisions are kept. The common answer is one plan, and a map holding
 * every branch would be a map nobody reads — the same rule `stuckState` follows
 * in returning null for a branch that is not stuck.
 */
// A DOUBLE CLAIM IS A DOMAIN RULE — a branch belongs to one plan, and two
// naming it means one of the two plan files is wrong. Moved to
// `packages/domain/src/rules/pulse.ts`; re-exported for this file's callers.
export { doubleClaimedBranches };


/**
 * The note a row carries between the registry handing its branch to one agent
 * and that agent taking the branch up.
 *
 * NEW WORDING, deliberately: `handed to agent` and `not taken up` occur nowhere
 * else in this package. It names the STATE and not the session, because the
 * moved row is not drawn itself — WORKING renders registry agents through
 * the agent row, and the note appears beside a link that already shows the
 * agent's session.
 */
const HANDED_NOTE = 'handed over — not taken up yet';

/**
 * Marks each planless open-PR row with whether a fleetd fixer runs on it now.
 *
 * Reads `.plot/state/fixer-attempts/<pr>.json` for those rows alone — the rows the
 * loose-end rule asks — and leaves every other row untouched. A failed read leaves
 * the field absent, so the rule reads the row as unplaced rather than as loose.
 *
 * @param rows - the derived rows.
 * @param repoRoot - the repository the records live under.
 * @returns the rows, with `fixerInFlight` set on each planless open-PR row whose record was read.
 */
export const withFixerInFlight = async (rows: readonly AgentRow[], repoRoot: string): Promise<AgentRow[]> => {
  const store = fixerAttemptsFile(repoRoot);
  return Promise.all(
    rows.map(async (row) => {
      if (row.plan !== '' || row.pr === null || row.state === 'merged' || row.pr.state === 'closed' || row.pr.open === false) return row;
      const read = await store.read(row.pr.number);
      return read.ok ? { ...row, fixerInFlight: fixerInFlight(read.value) } : row;
    }),
  );
};

/**
 * Marks each planless row with whether a worktree on this machine holds its branch.
 *
 * A planless row is built from the PR map or the refs, and no worktree is visited
 * for it, so the loose-end rule has no desk reading without this one. A failed
 * listing leaves the field absent, and the rule then reads the row as unplaced
 * rather than as loose.
 *
 * @param rows - the derived rows.
 * @param trees - this machine's worktree listing.
 * @returns the rows, with `desk` set on each planless row where the listing answered.
 */
export const withDesks = (rows: readonly AgentRow[], trees: PortResult<readonly Worktree[]>): AgentRow[] => {
  if (!trees.ok) return [...rows];
  const desks = new Set(trees.value.filter((tree) => tree.branch !== '').map((tree) => tree.branch));
  return rows.map((row) => (row.plan !== '' || row.wave !== '' ? row : { ...row, desk: desks.has(row.branch) }));
};

/**
 * The PR the refs loop reads for a branch: a release branch's PR only where its head is the tip.
 *
 * @param branch - the branch's short name.
 * @param listed - the PR listed for the branch name, with the branch tip where it was read.
 * @returns `listed` for a branch that is not a release branch; for a release branch, the PR `releaseRowPr` pairs, else null.
 */
const releaseKnown = (branch: string, listed: PrWithTip | null): PrWithTip | null => {
  if (!isReleaseBranch({ branch })) return listed;
  const paired = releaseRowPr(listed?.tip, listed);
  return paired === 'none' || paired === 'unread' ? null : paired;
};

/**
 * Every row rewritten to read the hand-over the registry has already recorded.
 *
 * **The rows read the scan; WORKING reads the registry.** A free agent reads its
 * manifest once every 60 s (`plot-worker-loop.sh`), and until it does, no
 * worktree holds the branch — so `worker_of` answers `elsewhere` and
 * `classifyGroup` reads the branch as `open` or `claimed` with no known worker.
 * Measured 2026-10-01 on three of this sprint's slices: WORKING listed the
 * agent while the same slice's row read `eligible — nobody has taken it` in NOT
 * STARTED, with that agent's own activity dot beside it. The registry knew the
 * answer the whole time and no row had read it.
 *
 * **IT RUNS AFTER `classifyGroup`, NOT INSIDE IT.** That function takes the
 * scan's readings for one branch and the registry is not one of them; its
 * parameter list holds 30 positional arguments, and its own comments record six
 * tests broken by one insertion. This reads one more reading at the place that
 * reading already exists, and `rowsFromPulse`'s signature is unchanged.
 *
 * **A candidate is narrow, and each guard has its own failure.** A row whose
 * `worker` is live is already answered by the scan, which has seen more than the
 * registry has. A row whose `verdict` is `unapproved` belongs to a Draft plan,
 * and #1161's rule wins there: dispatch refuses a Draft slice, so a live agent
 * on one is a fault in its own right and the row must keep naming the approval a
 * person owes. And the group is `not-started`, OR a WORKING row labelled
 * `no-known-worker` (`unworkedPlacement` moved it), OR the orphaned claim —
 * `claimed`, `quiet`, no PR — because a `not-started`-only rule leaves the
 * past-the-quiet-window case reading as an orphan while WORKING shows its agent.
 *
 * **Absence is not falsehood.** A row no live agent names keeps
 * `classifyGroup`'s answer whole, so #1090's orphan reading survives every case
 * where the registry says nothing — an agent that dies on an empty claim turns
 * `failed`, stops matching, and its row returns to WORKING inside the window
 * and QUIET after it.
 *
 * **Two live agents is a fault for a person, not a no-op.** The row goes to
 * WAITING ON YOU naming the count. The double hand-out itself is #1039 and
 * #1152; this only reports it.
 *
 * Every moved row carries `someone-is-on-it`, and `quietKind: null` — a handed
 * row has an agent, so it is not quiet. Or an `open` row would keep
 * `start-work` from `startabilityVerdict` and a menu would offer to start a
 * slice an agent already holds. Every other field is kept, and the rows are
 * REPLACED rather than mutated — the objects `rowsFromPulse` returned are read
 * again by `deriveSlices` from the same pulse.
 *
 * @param rows - the rows as the scan's classifier answered them.
 * @param agents - the registry's entries, as `refresh` loaded the manifests.
 * @returns the rows, each either rewritten or exactly as it arrived.
 */
export const withHandOver = (rows: readonly AgentRow[], agents: readonly AgentEntry[]): AgentRow[] =>
  rows.map((row) => {
    if (row.worker === 'running' || row.worker === 'waiting') return row;
    if (row.verdict === 'unapproved') return row;
    const orphanedClaim = row.state === 'claimed' && row.group === 'quiet' && row.pr === null;
    const unworked = row.group === 'working' && row.startability === 'no-known-worker';
    if (row.group !== 'not-started' && !orphanedClaim && !unworked) return row;
    const sessions = handedTo(row.branch, agents);
    if (sessions.length === 0) return row;
    return sessions.length === 1
      ? {
        ...row,
        group: 'working' as const,
        note: HANDED_NOTE,
        startability: 'someone-is-on-it' as const,
        quietKind: null,
      }
      : {
        ...row,
        group: 'waiting-on-you' as const,
        note: `handed to ${sessions.length} agents at once`,
        startability: 'someone-is-on-it' as const,
        quietKind: null,
      };
  });


export function rowsFromPulse(
  pulse: FleetReading,
  ages: Map<string, number | null>,
  repo: string,
  quietMinutes: number,
  prs?: Map<string, PrRecord> | null,
  urlBase = '',
  approvedAt?: Map<string, number> | null,
  now = Date.now(),
  ideaPlans?: Map<string, string> | null,
  /**
   * The version each release branch would ship, by branch — see
   * `releaseVersions`. Threaded like `ideaPlans` and for the same reason: this
   * function is SYNCHRONOUS and cannot read git, so anything from a ref arrives
   * as a map the caller built.
   */
  versions?: Map<string, string> | null,
  /**
   * Recent CI runs per branch, for the failing ones — see `refreshRuns`. Last in
   * the parameter list because it is the newest, so every existing caller is
   * unchanged: a caller with nothing to say about a branch's history is a caller
   * that did not look, and the row then shows the other two evidence lines.
   */
  runs?: Map<string, StuckRun[]> | null,
  /**
   * What each desk's marker asks, and when it was written, by branch — see
   * `workerQuestions`. The map is built on the scan, not on this render path.
   * A caller that passes nothing gives every row no question.
   */
  questions?: Map<string, { firstLine: string; askedAt: string; escalation?: string }> | null,
  /**
   * Every PR keyed by head — merged and closed included — for the LINK only.
   * See `CacheEntry.prsByHead`.
   *
   * A SECOND MAP RATHER THAN A WIDER `prs`, and the split is the whole design.
   * `prs` decides the group and the note, and it must stay open-only: a merged
   * PR handed to `classify` answers for a branch whose git state already has.
   * This one decides the address, where the same filter drops exactly the PRs a
   * reader most wants — a merged one, on a branch whose ref is gone.
   *
   * Last in the parameter list because it is the newest, so every existing
   * caller is unchanged. A caller passing nothing gets today's behaviour: the
   * open map answers both questions, and a merged branch shows no number — which
   * is what a caller that did not look should get, rather than a guess.
   */
  prsByHeadMap?: Map<string, PrRecord> | null,
  /**
   * The repository root, so a row can be asked whether its brief exists — the
   * one file a worker is told to read first. See `briefState`.
   *
   * A ROOT RATHER THAN A PREBUILT MAP, which is the opposite of the choice
   * `questions` above makes, and the difference is what each costs. A question
   * costs a subprocess per waiting row, so it is read on the scan's clock and
   * arrives already built. This is one `existsSync` — 0.2 ms per pulse for 60
   * branches, measured — so passing the root and looking here keeps the answer
   * as fresh as the row: a brief written between two pulses shows up on the
   * next one, where a map built at scan time would hold the older answer for as
   * long as the scan's cadence.
   *
   * Last in the parameter list because it is the newest, so every existing
   * caller is unchanged. A caller passing nothing has not looked, and every row
   * then reads `unknown` — which is exactly true of it, and renders as the board
   * did before the field existed.
   */
  repoRoot = '',
  /**
   * Which ACTIVE sprint lists each plan, keyed by plan SLUG — the plan file with
   * its date prefix and `.md` stripped, the same spelling the row writes into
   * `plan`. Built by the caller from {@link collectSprints}, because that read
   * touches `docs/sprints/` and this function is the synchronous render path: a
   * filesystem read here would be the cost `questions` and `versions` are threaded
   * as maps to avoid.
   *
   * A slug the map does not name gets `sprint: ''`, which is the honest answer
   * for a plan no active sprint commits to. Last in the parameter list because it
   * is the newest, so every existing caller is unchanged: a caller passing
   * nothing leaves every row's `sprint` empty — exactly the board that predates
   * the field.
   */
  sprintOf?: Map<string, string> | null,
  /**
   * Every remote branch with commits the default branch lacks — see
   * {@link unmergedBranches}. The set a branch must be IN to get a row from the
   * loop below, and the reason that loop is bounded.
   *
   * A SET RATHER THAN A LIST OF ROWS TO ADD, because the decision is this
   * function's: the guards that keep one branch off the board twice live here,
   * beside the rows they compare against, and a caller cannot see them.
   *
   * Last in the parameter list because it is the newest, so every existing
   * caller is unchanged. A caller passing nothing has not looked, and no branch
   * row is added — which is exactly the board that predates the field, rather
   * than a claim that nothing is unmerged.
   */
  unmerged?: Set<string> | null,
  /**
   * What the supervisor's last tick decided about each desk, and when it ran —
   * see `readSupervisionReport`.
   *
   * A READING, NEVER A COMPUTATION. The daemon computed these causes and wrote
   * them; this function neither calls `supervise()` nor could — it is the
   * synchronous render path, and the tick's own readings include a host call per
   * agent. A board re-deriving the cause is the defect this field exists to fix,
   * reproduced: 180 host calls an hour at three agents, doubled to answer a
   * question already answered.
   *
   * THE CLOCK TRAVELS WITH THE CAUSES because staleness is decided per report,
   * not per row — one tick wrote them all. `reportedCause` applies the bound, so
   * a report nobody has refreshed reads as *not judged* rather than as current.
   *
   * Last in the parameter list because it is the newest, so every existing caller
   * is unchanged. A caller passing nothing has not looked, and every row reads
   * `supervisionCause: null` — the board that predates the field, rather than a
   * claim that every desk is fine.
   */
  supervision: SupervisionReportReadings = NO_SUPERVISION_REPORT,
  /**
   * Each branch's tip commit time, epoch milliseconds — see `branchAges`,
   * which reads `%(committerdate:unix)` beside the minutes it already
   * returns. A branch absent from the map, or a null entry, means the tip
   * could not be read.
   *
   * CARRIED AS ITS OWN MAP RATHER THAN RECONSTRUCTED FROM `ages`.
   * `now - ageMinutes * 60_000` moves the tip forward by however long the
   * age map has sat in the cache between the git refresh and this render —
   * `ages` and `now` are read on two different clocks. #1240.
   *
   * Last in the parameter list because it is the newest, so every existing
   * caller is unchanged: a caller passing nothing has not looked, and every
   * row reads exactly as it did before this field existed.
   */
  tipAt?: Map<string, number | null> | null,
  /**
   * Epoch milliseconds of the last successful PR fetch for this pulse, or
   * null where none has landed — `CacheEntry.prAt`. Paired with {@link tipAt}
   * for the one use `fetchPredatesTip` documents: a fetch older than a
   * branch's own tip cannot assert that no PR exists for it.
   *
   * PER PULSE, NOT PER BRANCH, the same scope `hostUnasked` already has — one
   * fetch answers for every row.
   *
   * Last in the parameter list because it is the newest. A caller passing
   * nothing has not looked, and every row reads exactly as it did before this
   * field existed.
   */
  prAt?: number | null,
  /**
   * The declared phases. A row reads its plan's state through this map and never auto-bumps: no
   * `deliverable` flag is passed. Defaults to the map a repository gets with no `Workflow phases` key.
   */
  phaseMap: PhaseMap = DEFAULT_PHASE_MAP,
  /**
   * The approved spike of each `design` plan, keyed by `approvedSpikeKey` —
   * `planEstate`'s `approvedSpikes`. A branch in it places as a branch of an
   * approved plan. Absent reads as none.
   */
  approvedSpikes?: ReadonlySet<string> | null,
  /**
   * Each plan's assignee, author and approver, keyed by slug — `planEstate`'s
   * `fieldsBySlug`. Read onto a branch-under-a-plan row so `ownedFromRow` can
   * answer whose it is without a PR; absent where no plan names this slug, or
   * where the caller has not looked.
   *
   * Last in the parameter list because it is the newest, so every existing
   * caller is unchanged: a caller passing nothing leaves every row's
   * `assignee`, `author` and `approver` empty, exactly the board that
   * predates the fields.
   */
  fieldsBySlug?: Map<string, PlanOwnerFields> | null,
  /**
   * The unmerged branches carrying only empty claim markers — see
   * {@link claimOnlyBranches}. The planless-branch loop reads each as
   * `claimed` rather than `wip`.
   *
   * Last in the parameter list because it is the newest, so every existing
   * caller is unchanged: a caller passing nothing has not looked, and every
   * planless branch reads `wip` as it did before.
   */
  claimOnly?: ReadonlySet<string> | null,
  /**
   * The `base-unreadable` hold of each plan, by plan file — see
   * {@link planBaseHolds}. Every branch row of a held plan carries
   * `baseHold`. A caller passing nothing gives no row a hold.
   */
  baseHolds?: Map<string, 'base-unreadable'> | null,
): AgentRow[] {
  const rows: AgentRow[] = [];
  // WHETHER THE HOST WAS ASKED AT ALL, read once for the whole pulse because
  // that is the scope of the fact. `prs` is `CacheEntry.prs`, whose null means
  // *no successful PR fetch since this process started* — an outage belongs to
  // the fetch, not to any branch it failed to describe.
  //
  // ONE SPELLING, TWO READINGS. Both `prState: 'unknown'` and `prUnknown` are
  // supplied from this boolean rather than derived independently downstream,
  // so the two can never answer differently about one pulse.
  //
  // ABSENT IS NOT FALSE — the invariant this whole fix is an instance of. A
  // caller that passes no map has not looked, and every row below then says
  // the host could not be asked instead of asserting that nothing was ever
  // opened.
  //
  // `undefined` IS NOT `null`, AND THE DIFFERENCE IS THE WHOLE POINT. `prs` is
  // an OPTIONAL parameter, so a caller that omits it and a caller that passes
  // an unfetched map are indistinguishable by `== null` — and the first is not
  // a claim about any host. Measured 2026-09-21: `prs == null` here failed 12
  // tests across three files, every one of them a fixture calling
  // `rowsFromPulse(pulse, ages, repo, quiet)` with no map at all, which then
  // read as *the host could not be asked* and withheld every verdict.
  //
  // The ONE production caller (`buildFleet`) always passes `entry.prs`, which
  // is `null` exactly while no fetch has landed. So `=== null` is the reading
  // that means what this rule needs, and `undefined` keeps the old behaviour
  // for every caller that never asked the question.
  const hostUnasked = prs === null;
  // ONE PASS OVER THE ESTATE, before the plan loop — a double claim cannot be
  // seen from inside either plan that makes it.
  const doubleClaimed = doubleClaimedBranches(pulse);
  for (const plan of pulse.plans) {
    // A RELEASED PLAN HAS DRAINED, and the board has nothing left to say about
    // it. DONE is the RELEASE SCOPE — work that has landed and whose version has
    // NOT shipped, waiting on its endgame test — and `Released` is exactly the
    // leave-condition: `/plot-release` resolves the version from `git tag
    // --contains`, so `released` means *the release shipped* rather than a date
    // that can drift. The section is a queue that drains, not an archive that
    // decays, and cutting the version empties it.
    //
    // DROPPED HERE, at the PLAN, not filtered per row in `classify`. Three
    // reasons this is the plan's decision and not the branch's:
    //   - The scope is the plan's. A plan releases with ALL its slices at once —
    //     there is no partial release — so a released plan's every branch is out
    //     of scope together, and asking the question once per plan says that.
    //   - `classify` answers with one of six WaitingGroups and has no "not
    //     rendered" among them; a released row it kept would have to land in a
    //     section, and every section is a call to action a shipped plan is not.
    //   - This is the ONE place a row may be dropped from the board — the
    //     membership rule's easy failure is losing a live row silently, so the
    //     drop is confined to the single phase that licenses it and nothing else
    //     leaves for any other reason.
    //
    // `released` ONLY, never `delivered`: a delivered plan is complete and
    // unreleased — the core of the scope, ready for the endgame — and it stays.
    // The asymmetry is the design: every slice being complete is a MEASUREMENT,
    // releasing is a DECISION, and only the decision drains the queue.
    //
    // The scan admits no `released` plan since 2026-10-01, when its 24-hour
    // window gave way to the phase rule; this guard stays for a pulse written
    // by an older scan, where a freshly-released plan would otherwise crowd
    // DONE with shipped work — 41 of 61 DONE rows, measured 2026-08-23.
    if (plan.phase === 'released') continue;
    // WHICH earlier slice is blocking — the plan's FIRST incomplete one, read
    // once per plan rather than searched per row.
    //
    // The first, not the nearest: a row three slices down is released by its
    // predecessors in order, so the one a reader can do something about is the
    // one at the front of the queue. Naming a nearer slice that is itself
    // blocked would answer *blocked by which one* with another blocked thing.
    //
    // Empty name → null, never "": a plan with no `###` sub-headings has an
    // unnamed slice, and the row then keeps the old sentence (*blocked by an
    // earlier slice*) rather than printing `blocked by ``.
    //
    // TWO SEARCHES, NOT ONE — the split this slice exists for. The predicate was
    // `verdict !== 'complete'`, which is the blocklist-collapse shape
    // `green-never-outranks-unknown` removed from `prState`: it catches
    // everything but one good value, so `eligible` and `blocked` arrive as the
    // same answer. They are not. An ELIGIBLE slice is the one a person can start
    // — startable, unclaimed, at the front of the queue — and it is the honest
    // answer to *blocked by which one*. A BLOCKED slice is not: naming it
    // answers that question with another blocked thing, which the paragraph
    // above forbids and the old predicate permitted.
    //
    // They agree on today's pulses and that is precisely the danger. The scan
    // clears `prior_ok` at the first incomplete slice, so exactly one slice per
    // plan can be `eligible` and it is the first non-complete one — the two
    // predicates pick the same slice by an INVARIANT OF THE SCAN that this file
    // never states and does not own. A scan that ever reports two eligible
    // slices, or a blocked slice ahead of an eligible one, would make the old
    // predicate wrong silently. This one is right by its own reasoning.
    //
    // The fallback keeps the first-not-nearest property for the case the split
    // opens up: no eligible slice at all. That happens where every slice is
    // complete (no row is blocked, so nothing reads this) or where the scan
    // reports blocked slices with none eligible — and there the front of the
    // queue is still the most useful thing a reader can be pointed at.
    const eligibleSlice = plan.slices.find((w) => w.verdict === 'eligible');
    const blocker = eligibleSlice ?? plan.slices.find((w) => w.verdict !== 'complete');
    const blockerName = blocker?.name?.trim() ? blocker.name.trim() : null;
    // HOW MANY branches are left in the blocking slice — the second half of the
    // sentence *blocked by Fold — 2 outstanding*. The scan already decides this
    // number (`plot-fleet-scan.sh` Pass 2); it just ships the list rather than
    // the count, and Principle 3 puts the counting on this side. A branch is
    // outstanding when it is neither deferred nor merged — the SAME predicate the
    // scan uses to settle a slice, so the board's count and the scan's verdict
    // read one fact. Derived per plan beside the name, since both answer the same
    // reader's question about the same slice.
    const blockerOutstanding = blocker
      ? blocker.branches.filter((w) => !w.deferred && w.state !== 'merged').length
      : 0;
    for (const wave of plan.slices) {
      for (const b of wave.branches) {
        const age = ages.get(b.branch) ?? null;
        const pr = prs?.get(b.branch) ?? null;
        // TWO LOOKUPS, ONE FETCH — the split `prsByHeadMap` documents. `pr` is
        // the OPEN PR and answers *what is this branch waiting for*; `linked` is
        // whichever PR this head carries, in any state, and answers *where do I
        // go to read it*. They are the same record on an open branch and differ
        // only after a merge, which is precisely the case that was losing its
        // link.
        //
        // A CLOSED PR IS AN ENDED ARTIFACT, NOT AN ENDED BRANCH. `prOutranks`
        // already prefers an open PR over a closed one — "a head can carry
        // several PRs over its life — a closed attempt and its reopened
        // successor" — but it ranks what EXISTS and never asks whether the
        // winner is worth showing. Where a head's ONLY PR is closed, that rank
        // hands the row a withdrawn attempt.
        //
        // Measured 2026-08-24: ten branches were in exactly that state, every
        // one of them with a single closed PR. `feature/the-plan-row-carries-
        // slice-actions` rendered `worker finished — review it` over a PR closed
        // as superseded an hour earlier, so the board asked a reader to review
        // something that had been withdrawn.
        //
        // THE SLICE LIVES ON IN THE BRANCH. Work continues toward another PR, so
        // hiding the closed one leaves the row saying what remains true — the
        // branch, its slice, its git state — and stops it citing an artifact that
        // ended. This is a display decision and touches no verdict: `classify`
        // already receives `pr` (open-only), so the slice arithmetic is
        // unchanged either way.
        const held = prsByHeadMap?.get(b.branch) ?? null;
        const linked = held && held.state === 'CLOSED' ? pr : (held ?? pr);
        // The desk's question reading, used for the first line, the age and the row's `question`.
        const questionReading = questions?.get(b.branch) ?? null;
        const { group: openGroup, note: openNote, verdict, startability: unworkedStartability } = classify(
          b.state, wave.verdict, age, quietMinutes, pr, b.local_dirty, b.local_ahead,
          // The plan's own phase, which the pulse has carried since #140 and
          // nothing read. It is the half git cannot answer: every branch of a
          // drafted plan is `open` with no ref, exactly like a branch of an
          // approved plan nobody has started.
          plan.phase,
          // Whether anything is actually running on the branch. The pid and the
          // exit code travel as the SCAN read them — the pid-of-0 trap was
          // sprung once already by re-deriving liveness, and this layer only
          // renders what it is handed.
          b.worker, b.worker_exit, b.worker_pid,
          // A write in progress at this instant — the third local signal, and
          // the only one that can go stale before the next poll. Like its two
          // neighbours it may only lift a row out of quiet.
          b.local_locked,
          // What a `stalled` worker left uncommitted, so the note can name it.
          // Empty for every other state, and empty adds nothing.
          b.worker_dirty_paths,
          // The marker's first line; "" where no marker was read or its content did not read.
          questionReading?.firstLine ?? '',
          // Whether a worktree HOLDS this branch — the path with the merged tip
          // excluded, the AND the scan computed. It decides the WORKING lift, so
          // a leftover worktree on a merged branch stays in NOT STARTED instead
          // of reading as somebody working.
          b.held,
          // WHERE TO LOOK when the worker broke — the path, which `held` above
          // deliberately does not carry because a lift must not be decided on a
          // path's presence. This decides nothing; it lands in the sentence of a
          // `failed`, `ended` or `stalled` row so a reader can go read the log.
          //
          // The note above this line said the path was NOT passed here, and that
          // it names the place through the pulse's `worktrees` list instead. That
          // was true while no note needed it: the list serves the plan modal,
          // which is a place a reader navigates TO. A broken agent's row has to
          // carry the location itself — it is read in a list, often over a
          // terminal, by someone deciding whether to open anything at all.
          b.local_worktree,
          // Whether this branch's PR could not be read from the origin — see
          // `PR_UNKNOWN_NOTE`. TWO WAYS TO NOT KNOW, and the second was
          // missing. `held?.state === 'unknown'` is the narrow one: the host
          // answered but could not report THIS PR's state — a spent quota, an
          // unreachable server, a backend that returned successfully with no
          // data. It evaluates `false` for a whole-fetch outage, because a
          // null map yields a null record and a null record has no state. So
          // `hostUnasked` is asked beside it, and the field means what its own
          // docstring always claimed: *an origin that could not be asked
          // propagates as a gap, never as a value a verdict can be computed
          // from*. When true and the slice verdict would be `eligible`, the
          // verdict is withheld: the row says the host could not be asked
          // rather than claiming the branch is ready for an agent.
          hostUnasked || held?.state === 'unknown',
          // WHY a deferred branch was given up, so the row can say it instead of
          // reporting a review nobody is running. Read on a `deferred` branch of
          // a `draft` plan only; empty everywhere else, and empty falls back to
          // the phase sentence.
          b.deferred_reason,
          // WHETHER THE HOST MERGED ANY PR — the scan's own answer, the same one
          // `closedPr` and the `rowQuietKind` call below already trust. Reached
          // by its position: `hostUnasked` after it is what this call now needs,
          // and the list is positional, so the default can no longer be left
          // implicit.
          b.state === 'merged',
          // WHETHER THE FETCH LANDED AT ALL. `classifyGroup` builds the row's
          // SENTENCE from the same readings `rowQuietKind` builds its kind
          // from, so an outage that reaches one and not the other leaves the
          // row captioned *"commits, no PR ever opened"* under a kind that
          // declines to claim it.
          hostUnasked,
          // WHAT A `blocked` OR `waiting` BRANCH WAITS FOR, so its NOT STARTED
          // row names the prerequisite rather than only that there is one.
          b.waits_on,
          // Minutes from the marker's `askedAt` to this render's `now`.
          questionReading ? minutesSince(questionReading.askedAt, now) : null,
          // THIS BRANCH'S TIP, and the PULSE'S FETCH TIME — #1240. A fetch
          // that landed before this branch's own tip cannot assert that no
          // PR exists for it; see `fetchPredatesTip`.
          tipAt?.get(b.branch) ?? null, prAt ?? null,
          // WHETHER THIS IS THE DESIGN PLAN'S APPROVED SPIKE, which places as
          // a branch of an approved plan rather than one waiting on review.
          approvedSpikes?.has(approvedSpikeKey(plan.file, b.branch)) ?? false,
          // WHY THE UNBLOCKER ESCALATED THE QUESTION, where it did.
          questionReading?.escalation ?? '');
        // THE CLOSED PR, READ HERE BECAUSE `classifyGroup` CANNOT SEE ONE.
        //
        // That function states the rule twice and records the mistake being
        // made against it: *"NO `CLOSED` ARM HERE… the `byHead` map is
        // open-only, so a closed PR never arrives — an arm for it would be dead
        // code. I wrote one on 2026-08-21 before reading that line; `prState`
        // is where the closed case belongs."* So the reading is taken from
        // `prState(held)` — the any-state map — at the one place both maps are
        // in hand, and `classifyGroup` gains nothing.
        //
        // IT STAYS ON THE BOARD. An earlier draft of this slice had a declined
        // PR leave, and the measurement disproved it on 2026-09-03: #53, #363
        // and #654 all still have LIVE REFS. The branch exists, still holds a
        // worktree slot, and is still findable by everything except the surface
        // a person acts through — so hiding it would make the board lie in the
        // other direction. QUIET, not DONE: DONE would read a declined branch
        // as an equal outcome to a merged one.
        //
        // AND IT ASKS FOR NOTHING, which is the move. `quietPlacement` lets a
        // closed PR go — somebody already decided, and a decision is not a
        // thing to look at. It is the answer that empties 17 of this estate's
        // 26 quiet rows and the reason the other kinds are readable at all.
        //
        // `hasMergedPr` OUTRANKS THE WORD, and it has to: a merged PR reports
        // `CLOSED` through some hosts, so reading `state === 'CLOSED'` alone
        // would file every merged branch as a rejection. `prState` already
        // draws that line — it answers `closed` only where the host closed
        // without merging — so the rule is handed its verdict rather than the
        // raw field, and `merged` travels beside it for the rule to outrank.
        const closedPr = held && prState(held) === 'closed' && b.state !== 'merged';
        // DONE, NOT QUIET, for the reason the loose-branch path gives at the
        // `placed` line: a closed PR is a decision somebody took, and the slice
        // is finished whichever way it went. Quiet asks the reader to go and
        // look; there is nothing left to look at.
        //
        // THAT HOLDS UNTIL AN AGENT IS ON THE BRANCH. A closed PR is terminal
        // for the PR, not for the branch: `bug/a-state-sweep-is-one-request`
        // opened #1089 from its claim commit, closed it 38 s later, and sat in
        // DONE with a live marker while its agent kept committing — measured
        // 2026-09-30. So `running` and `waiting` keep the row in `openGroup`,
        // and the closed PR travels as a second fact in the note. A row with a
        // question keeps it too.
        const liveAgent = b.worker === 'running' || b.worker === 'waiting' || questionReading !== null;
        const declined = closedPr && !liveAgent;
        const group = declined ? 'done' : openGroup;
        // THE SENTENCE WITHOUT A `PR #n` PREFIX, deliberately, and this is the
        // one arm where that matters. `noteWithoutPr` strips everything from
        // `PR #n` up to the first ` · ` — on the reasoning that a prefix states
        // *the PR's own condition, which the cell now carries* — so a note
        // reading `PR #53, PR closed without merging` renders as the empty
        // string and the row says only `closed`.
        //
        // That reasoning is right for `PR #53, checks failing`, where slot 5
        // renders `failing` and the clause is a duplicate. It is wrong here:
        // slot 5 renders `closed`, a WORD, while the sentence is what says the
        // decision was to decline rather than that the artifact is shut. The
        // number is not lost either — it is an artifact link in slot 4, on
        // every kind that has one.
        const note = declined
          ? withNote(quietNote(closedReadings()), reviewNote(held))
          : closedPr
            ? withNote(openNote, quietNote(closedReadings()))
            : openNote;
        // WHICH KIND OF QUIET, carried onto the row so the client renders it
        // instead of deriving a word from `state`. See `AgentRow.quietKind`:
        // `stateStatus` maps `wip` to *in progress*, which is what the board
        // said about six branches four months idle on an estate running zero
        // workers.
        //
        // Asked of the SAME readings the group and the note came from, so the
        // three cannot describe different branches — the shape `quietNote`
        // itself uses when it asks `quietKind` rather than restating its arms.
        // `b.state === 'merged'` IS THE MERGED FACT, and it is the scan's own
        // answer rather than one re-derived from the PR here. `closedPr` above
        // already trusts it for the same reason.
        const kind = rowQuietKind(
          declined ? 'closed' : null, b.state, group, b.worker, pr, b.state === 'merged',
          // THE OUTAGE, per entry rather than per branch. Without it a failed
          // fetch reads as *no PR was ever opened* — the same absence the
          // constructors were inventing, and the word that tells a person the
          // branch can be deleted.
          hostUnasked,
          // THIS BRANCH'S TIP, and the PULSE'S FETCH TIME — #1240, so the kind
          // agrees with the sentence `classify` just built from the same pair.
          tipAt?.get(b.branch) ?? null, prAt ?? null);
        // Derived once, read twice below — and derived from `group` rather than
        // re-deciding it, so a row `classify` placed outside `not-started`
        // cannot pick up a waiting-state by a rule that drifted apart from it.
        // WHETHER THIS BRANCH CARRIES NO WORK, decided once and carried on the
        // row. `waitingOnFor`, `waitingDays` below and the client's `isUnbegun`
        // read this value.
        const unbegun = hasNoWork(b.state, b.own_state);
        const waitingOn = waitingOnFor(group, b.state, wave.verdict, plan.phase, unbegun);
        // The blocking slice's NAME goes into the sentence too, not only into
        // the field. `classify` cannot do it — the name lives on the plan's
        // slice list, which that function has never been given — so the note is
        // refined here, at the one place both are in hand.
        //
        // Through `blockedNote` rather than by concatenation: the unnamed form
        // stays a single declared constant, so a future reader can see which
        // spellings exist instead of finding three assembled variants.
        //
        // The COUNT rides with the name — `blockedNote` drops it where the slice
        // is unnamed, so an unnamed blocker keeps the bare sentence with nothing
        // dangling off it. It is the blocker's own outstanding count, derived
        // once per plan above.
        //
        // A `waiting` or `blocked` branch keeps its own note: `waits for X` names
        // the declared prerequisite, which is more specific than the slice.
        const rowNote =
          waitingOn === 'time' && b.state === 'open'
            ? blockedNote(blockerName, blockerOutstanding)
            : note;
        // THE PLAN SLUG, computed once: the row's `plan` and `sprint` fields
        // read it, and so do the brief readings, whose board asker and
        // implement route are keyed on the plan rather than the branch.
        const planSlug = plan.file.replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/\.md$/, '');
        // ONE READING of the brief askers' logs per row, for both fields below.
        const askReading = repoRoot ? briefReading(repoRoot, b.branch, planSlug) : null;
        // ONE READING of the brief's presence, for `brief`, `startability` and
        // `briefWriter` below — so a sibling cannot disagree with itself about
        // whether the brief is there.
        const briefReadingState = repoRoot ? briefState(repoRoot, b.branch) : 'unknown';
        const rowStartability = startabilityVerdict(b.state, plan.phase, wave.verdict, briefReadingState);
        const foreignReason = branchForeignReason(b);
        const baseHold = baseHolds?.get(plan.file);
        rows.push({
          repo,
          // WHAT THIS ROW IS — decided here, where the branch name, the PR and
          // the conflict set are all in hand. See `rowKind`: a release outranks
          // everything, a conflict makes it a branch even with an open PR, and
          // an open PR otherwise wins.
          //
          // The conflict fact comes from `stuck`, computed a few lines below —
          // so it is read from the SCAN's own conflict set (`b.conflicts` with
          // `b.conflicts_known`) rather than from the summary, because an
          // unexamined branch reports no conflicts and *not looked at* must not
          // read as *clean*.
          kind: rowKind(
            b.branch,
            pr !== null,
            // A CLOSED PR'S CONFLICT DOES NOT MAKE IT A BRANCH.
            //
            // The conflict arm exists because *no PR resolves a conflict — the
            // reader has to go to the branch and rebase*. Nobody rebases
            // abandoned work, so on a closed PR the arm sends the row to a kind
            // that promises an act no one will perform.
            //
            // `stuckState` reaches the same conclusion one file over and drops
            // the cue; this keeps the KIND agreeing with it, which is the rule
            // `classify` states — *the row's word and its sentence must not be
            // able to disagree*.
            b.conflicts_known && b.conflicts.length > 0 && pr?.state !== 'CLOSED',
            // THE PLAN, which is what says this branch is a slice's work. Not the
            // slice's NAME: a plan with no `### ` heading has one unnamed slice and
            // its branch belongs to it all the same. Passing the name here sent a
            // merged branch under a real plan to `BRANCH`, which is the defect
            // this replaced.
            plan.file,
          ),
          branch: b.branch,
          plan: planSlug,
          planFile: plan.file,
          // WHICH ACTIVE SPRINT names this plan — joined on the slug, which is
          // exactly `plan` one line up. Read from the caller's map, "" when no
          // active sprint lists it: membership is the sprint FILE's list, not the
          // plan's own `Sprint:` field, so a plan the file omits carries no sprint
          // even where its field is filled. See `AgentRowSchema.sprint`.
          sprint: sprintOf?.get(planSlug) ?? '',
          // NEVER A RELEASE, so never a version: this loop walks the branches a
          // PLAN names, and `changeset-release/*` belongs to no plan — it
          // reaches the board through the planless-PR loop below, which is where
          // the version is read.
          version: '',
          releaseStage: '',
          wave: wave.name || '(unnamed)',
          state: b.state,
          unbegun,
          // WHY it was deferred, carried through from the plan's annotation.
          // Passed straight along rather than combined with the note: the note
          // is prose the row composes, and a reason the plan wrote is a fact
          // the row renders. "" everywhere the question does not arise.
          deferredReason: b.deferred_reason,
          // The read time of a stored answer the host could not refresh; see `BranchSchema.reading_age`.
          ...(b.reading_age === undefined ? {} : { readingAge: b.reading_age }),
          // The row sits in its plan's column, whatever its branch state says.
          phase: phaseOfPlan(phaseMap, { state: plan.phase, tracer: plan.tracer }),
          // The plan's own state, free of the column map and the tracer rule.
          planState: planStateOrNull(plan.phase),
          group,
          ageMinutes: age,
          note: b.claimed ? `${rowNote} · ${b.claimed}` : rowNote,
          // The reading `classify` was given. See `AgentRowSchema.question`.
          question: questionReading ?? null,
          // The link the row could not offer before, and now the condition too.
          // `url` is the adapter's string or "", never anything this file
          // composed; `state` and `draft` are the same facts the note spells
          // out, stated as values so the cell can format them.
          //
          // FROM THE LINK MAP, falling back to the open one. `pr` above is
          // open-only because `classify` must not be told about a merge the git
          // state has already reported — but that filter also silenced the
          // number, and a merged PR is the one a reader still wants to open.
          // Measured on #252/#253/#254: merged, refs deleted, and every row
          // carried `pr: null` while the PR page was alive.
          //
          // The fallback is what keeps every existing caller working: pass no
          // link map and the open PR still answers, exactly as before.
          pr: linked ? agentPr(linked) : null,
          // A MERGED branch gets no link, even where the base is known: the
          // remote page is gone, and this file's standing rule is that a missing
          // address renders as plain text rather than as an invented one. The
          // `merged` state already says where the work went. "" everywhere too
          // when the origin was unrecognised — same rule, different reason.
          branchUrl:
            urlBase && b.state !== 'merged'
              ? `${urlBase}${b.branch.split('/').map(encodeURIComponent).join('/')}`
              : '',
          // How long this work has been WAITING to be started — a different
          // clock from `ageMinutes`, which everywhere else means "since the
          // branch tip moved". Days rather than minutes, and carried in its own
          // field for exactly that reason: overloading one field with two
          // meanings is how "22d, no commits" becomes indistinguishable from
          // "22d, never begun".
          //
          // Only where the row has no branch to date. A branch that exists has a
          // real tip age, and that is the more useful answer; the waiting age
          // would only compete with it.
          waitingDays:
            unbegun && approvedAt?.has(plan.file)
              ? Math.max(0, Math.floor((now - approvedAt.get(plan.file)!) / 86_400_000))
              : null,
          // The two local ACTIVITY signals, forwarded onto the row.
          //
          // They were already read three lines above — `classify` takes both —
          // and then dropped, so the sharpest facts the scan produces reached
          // the classifier and never the screen. `local_locked` in particular
          // was fought for in `board-survives-its-agents` precisely so a locked
          // worktree would stop reading as silence, and it stopped here.
          //
          // FORWARDED, never re-derived: the group and the marker must answer
          // from one reading of one scan, or a row can carry a marker its own
          // group disagrees with.
          //
          // `local_ahead` travels too, as of the slice that gave it its own mark
          // — and it travels SEPARATELY on purpose. It is finished work sitting
          // still rather than activity, so it must never be OR-ed into the
          // activity predicate: that would mark a branch nobody has touched for
          // hours as though someone were writing to it. Three fields, two
          // meanings, and the row renders them as two marks.
          localDirty: b.local_dirty,
          // HOW LONG SINCE THE LAST WRITE, which is what makes a write an EVENT
          // rather than a standing condition — see `changed_ago_seconds`.
          changedAgo: b.changed_ago_seconds ?? null,
          // THE INSTANT, which is what the change mark watches. The age above
          // ticks with the clock; this moves only when something happens.
          changedAt: b.changed_at ?? null,
          localLocked: b.local_locked,
          localAhead: b.local_ahead,
          // WHAT THIS ROW IS WAITING FOR, as a value — computed from the same
          // inputs `classify` just used, so the colour and the sentence beside
          // it cannot disagree. See `waitingOnFor`.
          waitingOn,
          // WHETHER THE BRANCH HAS ITS BRIEF — the second half of *can this be
          // started*, and the half the row could not say.
          //
          // `waitingOn` above answers whether the SLICE ordering is satisfied;
          // this answers whether the branch has the specification a worker is
          // told to read first. Both must hold, and only the first was ever
          // reported — which is how nine rows read *eligible* on 2026-08-19
          // with zero briefs between them.
          //
          // ASKED FOR EVERY ROW, not only the startable ones, and the cost is
          // what makes that affordable: one `existsSync`, 0.2 ms per pulse for
          // 60 branches. Scoping the call to `not-started` would save nothing
          // measurable and would make the field mean *asked* on some rows and
          // *not asked* on others — a second meaning inside one value, which is
          // the shape this row keeps splitting apart.
          //
          // `unknown` where no root was passed: a caller that did not look, and
          // the renderer says nothing at all for it.
          brief: briefReadingState,
          // AND WHETHER ANYONE ASKED FOR IT — the state `brief: 'missing'`
          // could not tell apart. A slice nobody asked about and a slice whose
          // brief is being written right now both read `missing`, and both read
          // *approved — nobody has taken it* to the operator who reported this.
          //
          // ONE `statSync` PER BRANCH, the cost `brief` above already licenses
          // and for its reason: asked for every row rather than only the
          // startable ones, so the field cannot mean *asked* on some rows and
          // *not asked* on others. No host call, and nothing for a machine that
          // never asks.
          //
          // Null where no root was passed — a caller that did not look — which
          // is the same value an older server's pulse validates to, so the
          // renderer says nothing extra for either.
          briefAskedAt: askReading?.askedAt ?? null,
          // AND WHETHER THAT ASK'S WRITER FAILED — the implement log's path
          // when its run recorded a non-zero exit and no other asker's log is
          // newer, null otherwise (running, succeeded, re-asked, or no root to
          // look from). See
          // `briefReading` in `brief-ask-log.ts`.
          briefFailed: askReading?.failed ?? null,
          // #1417: WHAT THE BRIEF WRITER IS DOING — an age cannot say a writer
          // is still at it, or that it is done. Read from one reading of
          // `briefReadingState` (this branch's own brief) and `askReading`
          // (this branch's own writer process, via `brief-ask-log.ts`), never
          // widened by a branchless run that marks every sibling — see
          // `briefWriterState` in `@plot-pm/domain`.
          briefWriter: repoRoot
            ? briefWriterState({
                needsBrief: rowStartability === 'needs-brief',
                writing: askReading?.writing ?? false,
                failed: askReading?.failed ?? null,
                askedAt: askReading?.askedAt ?? null,
                spent: askReading?.spent ?? null,
              })
            : 'none',
          // fleetd's spent record for this branch: its brief runs ended without
          // a brief and fleetd asks no more. Null where none exists.
          briefSpent: askReading?.spent ?? null,
          // And by WHICH slice, where that is the answer. Only the server can
          // say: `verdict` lives on the slice, the row carries only its own
          // name. Null on every row that is not blocked, and on a blocked row
          // whose blocker has no name.
          //
          // A held branch in an eligible slice waits on its prerequisite, not on
          // an earlier slice, so it names no blocking slice.
          blockedBy: waitingOn === 'time' && wave.verdict !== 'eligible' ? blockerName : null,
          // THE SLICE'S VERDICT, as a value — from `classify`, which composed the
          // note beside it from the same reading. Not taken from `wave.verdict`
          // here, though it is in hand: that would be a second derivation of one
          // fact, and the field and the sentence could then drift apart. The
          // pair leaving one function together is what makes them checkable
          // against each other, which is what the tests do.
          //
          // On EVERY row, not only the blocked ones. `blockedBy` above is null
          // outside its one case because a name for a thing that is not
          // blocking is a false claim; a verdict is a fact about the slice
          // whatever the branch is doing, and a merged branch of a still-open
          // slice is precisely the row that had no way to say so.
          verdict,
          // WHETHER THIS ROW CAN BE STARTED — from the same facts `waitingOnFor`
          // reads, and answering the question a reader asks: *can I start this*.
          //
          // Four verdicts: `start-work`, `needs-brief`, `waiting-on-approval`,
          // `someone-is-on-it`. Null where the question does not apply — merged,
          // deferred, or blocked by an earlier slice.
          //
          // THE ROW RENDERS THIS, NOT `eligible`. `eligible` answered a slice-
          // ordering question; this answers an actionability question. Measured:
          // 26 rows said `eligible` and 5 could be started. `isStartable` reads
          // this field rather than re-deriving it, so the row and the menu cannot
          // disagree.
          //
          // `brief` is computed a few lines above — the fact this field completes.
          startability: group === 'working' && unworkedStartability ? unworkedStartability : rowStartability,
          // A FOREIGN BRANCH says where it lives, in the domain's words; a native one carries no field.
          ...(foreignReason === null ? {} : { foreignReason }),
          // A PLAN WHOSE `Base:` DOES NOT READ holds every branch row; no other row carries the field.
          ...(baseHold === undefined ? {} : { baseHold }),
          // WHETHER IT CAN MOVE — a fact ADDED beside the group, never folded
          // into it. `classify` above answered what this branch IS; nothing it
          // can say means *this cannot advance without someone doing
          // something*, which is how five branches sat stuck for an afternoon
          // while every row read normal.
          //
          // The group, the state and the note are untouched. A stuck branch
          // keeps the group it belongs to; bending the group to encode
          // stuckness would put a conflicting PR and an unpushed rebase under
          // one heading, which is the shape this row keeps splitting apart.
          //
          // Null for a healthy branch, and that is most of them: a watcher that
          // flags everything flags nothing.
          stuck: stuckState({
            state: b.state,
            conflicts: b.conflicts,
            conflictsKnown: b.conflicts_known,
            localAhead: b.local_ahead,
            prState: pr ? prState(pr) : null,
            changedPaths: b.changed_paths,
            failingChecks: pr?.failing_checks ?? [],
            runHistory: runs?.get(b.branch) ?? [],
            // TWO PLANS CLAIMING ONE BRANCH — from the estate-wide index, since
            // the collision is invisible from inside either plan.
            claimedBy: doubleClaimed.get(b.branch) ?? [],
            // AND THE SLICE'S OTHER BRANCHES, where it holds more than one AND
            // they do not chain. A slice is carried out in ONE branch and one
            // worktree, so several means the heading was never sliced after its
            // spike — UNLESS each branch waits on the one before it, which is a
            // sequence rather than an uncut slice. Read from the slice in hand —
            // no index needed, unlike the double claim.
            sliceSiblings: wave.branches.length > 1 && !isChainedHeading(wave.branches)
              ? wave.branches.map((x) => x.branch)
              : [],
          }),
          // WHAT THE SCAN FOUND OUT ABOUT A WORKER, forwarded onto the row.
          //
          // Read four lines above already — `classify` takes it — and then
          // dropped, so the only trace surviving onto the row was the SENTENCE
          // `classify` composed from it. That is precisely the shape
          // `localDirty` and `localLocked` were in before this same forwarding
          // fixed them, and it is the shape this file's own rules forbid
          // building on: `isStartable` was moved off `note === ELIGIBLE_NOTE`
          // for the reason that a reworded note breaks such a consumer
          // silently.
          //
          // It matters most for the two states whose moves are OPPOSITE:
          // `waiting` says answer it, `stalled` says resume it, and a consumer
          // reduced to matching prose to tell them apart is one rewording away
          // from restarting a worker into the question it asked.
          //
          // FORWARDED, NEVER RE-DERIVED — the same rule as its neighbours, and
          // sharper here: liveness is decided once, in the shared classifier,
          // and a structural test asserts it. This carries that verdict
          // outward; it does not form a second one.
          worker: b.worker,
          // The desk whose worker reading `worker` carries, so the Delivery tab
          // can join a row with no branch to the agent running on that desk.
          ...(b.local_worktree ? { workerDesk: b.local_worktree } : {}),
          // WHICH KIND OF RUNNING, beside the state that says it is running at
          // all. Forwarded exactly as `worker` is — the scan sampled the child's
          // CPU once, and this carries that verdict outward rather than measuring
          // liveness a second time on this side. Empty except beside `running`.
          worker_activity: b.worker_activity,
          // THE LIVENESS BASIS, forwarded as `worker` is: the scan read the token once.
          worker_basis: b.worker_basis ?? '',
          // THE PROCESSES, BESIDE THE AGENT — never instead of it. `worker`
          // above says which agent holds this branch; this says which processes
          // are running for it, and the WAITING ON A MACHINE section lists
          // these while WORKING lists that. A live worker with a pending check
          // therefore produces an agent entry and a process entry from one
          // reading of one pulse, which is what makes them unable to disagree.
          //
          // Derived here rather than in `classify` because `classify` answers a
          // SINGLE placement by contract, and threading a list out of its
          // thirty returns would put thirty chances to forget it where there is
          // one. Same argument the slice verdict settled by computing at one
          // exit.
          processes: machineProcesses(b.worker, b.worker_pid, pr),
          // WHAT THE MONITORS FOUND, forwarded onto the row exactly as
          // `worker` above is. Read from the desk the finding was written on —
          // `b.local_worktree` — so a branch checked out nowhere here reports
          // [] and claims nothing about a machine it cannot see.
          //
          // READ HERE RATHER THAN THREADED AS A MAP, the choice `briefState` a
          // few lines up makes and for its reason: this is a `readFileSync`
          // per watched worktree, not a subprocess, and the freshness is the
          // point. An `owes a review` entry must disappear on the pulse after
          // the PR is opened — the monitor publishes `clear` and the next read
          // sees it — where a map built on the scan's clock would hold the
          // stale debt for as long as the scan's cadence.
          findings: findingsFor(b.local_worktree, b.branch),
          // WHICH KIND OF QUIET, where nobody is on the branch — see
          // `rowQuietKind`. Null on every other row, and null is the question
          // not being asked rather than an answer of "none".
          quietKind: kind,
          // WHY THE SUPERVISOR LEFT THIS DESK WITHOUT A LIVE WORKER, forwarded
          // from the tick's report exactly as `worker` and `quietKind` are.
          //
          // THE ONLY LOOP THAT CAN ANSWER IT. The two loops below build rows
          // from the PR map and the ref list, where no desk was read and no
          // agent is registered — so the tick cannot have judged them and they
          // emit null explicitly.
          //
          // `reportedCause` APPLIES THE STALENESS BOUND, so a report nobody has
          // refreshed reads as *not judged* rather than as current.
          supervisionCause: reportedCause(
            { at: supervision.at, cause: supervision.causes.get(b.branch) ?? null },
            now,
          ),
          // THE PLAN'S OWNER FIELDS, for `ownedFromRow` to read when this row
          // carries no PR — see `AgentRowSchema.assignee`. Keyed on the same
          // `planSlug` the row's own `plan` and `sprint` fields read a few
          // lines up, from `planEstate`'s `fieldsBySlug`. "" on every field
          // where the plan names nobody, or where no map was passed.
          assignee: fieldsBySlug?.get(planSlug)?.assignee ?? '',
          author: fieldsBySlug?.get(planSlug)?.author ?? '',
          approver: fieldsBySlug?.get(planSlug)?.approver ?? '',
        });
      }
    }
  }

  // A branch no plan names is still work waiting on a person.
  //
  // The pulse walks the branches a plan lists under `## Branches`, which is what
  // makes this a FLEET view rather than a branch listing — main, release
  // branches and stale worktree refs stay out of it. But a fix branch opened
  // outside a plan carries the one thing this tab exists to surface, and could
  // not show it: two PRs sat waiting to be merged while WAITING ON YOU read
  // "none", and the pulse reported 8 branches where origin had 20.
  //
  // OPEN only, deliberately. A merged PR with no plan is finished work, and
  // letting it in would fill `done` with housekeeping nobody reads. The rule is
  // narrow on purpose: an open PR is waiting on somebody, whether or not a plan
  // claims it.
  //
  // No new host call — `prs` is the map the board already fetches on its own
  // slow timer, keyed by head branch.
  const planned = new Set(rows.map((r) => r.branch));
  for (const [branch, pr] of prs ?? []) {
    if (pr.state !== 'OPEN' || planned.has(branch)) continue;
    const ageMinutes = ages.get(branch) ?? null;
    // `state: 'wip'` is the honest git answer: the branch exists and carries
    // work. It also lets `classify` reach its PR arm, which is where an open
    // PR's checks decide between waiting-on-you and waiting-on-machine — the
    // group that had never once been populated, because the branches carrying
    // CI state were the ones missing from this list.
    // A DRAFT PR is waiting on you — to finish it, not to review it. Falling
    // through to the git answer put it in `quiet`, which means "go check
    // whether this died": the wrong errand for a plan written an hour ago.
    // `classify` deliberately declines to claim a green draft ("a draft is
    // still the author's, not yours"), and that is right for its own question;
    // here the author IS the reader, so the row says so plainly.
    //
    // The draft shortcut answers the GROUP and nothing else. It used to answer
    // the note too, and that collapsed a green draft and a red one into the
    // identical row: this plan's own PR reported `checks: failing` and rendered
    // `PR #131, draft`. Both halves were right about their own question —
    // `classify` declines to claim a green draft, and the shortcut is right that
    // a draft belongs in waiting-on-you regardless, since the author IS the
    // reader — but neither noticed that the shortcut answered for EVERY draft,
    // losing the one fact that changes what the author should do next.
    //
    // So the checks speak inside the draft framing, and the group stays put: a
    // failing draft is still waiting on its author, and moving it would claim a
    // review nobody asked for.
    const { group, note } = pr.draft
      ? { group: 'waiting-on-you' as const, note: draftNote(pr) }
      : classify('wip', 'eligible', ageMinutes, quietMinutes, pr);
    // An idea branch is not planless — it CARRIES the plan it introduces, and
    // `/plot-idea` names it `idea/<slug>` after that plan's own slug. Grouping
    // such a row under "" put two unrelated PRs under one nameless heading and
    // hid a plan that exists. The plan file is the branch's own, so it is not
    // in this pulse (which reads the default branch) and the name is all there
    // is to go on — but the name is a convention Plot itself writes, not a
    // guess about it.
    //
    // Only the slug is claimed. `planFile` stays empty, so the heading renders
    // as text rather than linking to a plan file this view cannot resolve —
    // the same rule the rows already follow.
    const ideaSlug = /^idea\/(.+)$/.exec(branch)?.[1] ?? '';
    rows.push({
      repo,
      // WHAT THIS ROW IS. Every row here has an open PR by the filter above, so
      // the ordinary answer is `pr` — and this is the site where the release
      // arm earns its keep: `changeset-release/main` reaches the board through
      // THIS loop, because no plan names it. Without the mark it renders as one
      // more open PR awaiting review, which is the row this repo must not merge
      // by reflex.
      //
      // `false` for conflicts, and it is the honest argument rather than a
      // convenience: no conflict set was ever computed for a planless branch
      // (`conflictsKnown` is false in the `stuckState` call below, for the same
      // reason), so nothing licenses the branch arm here. A conflicting PR in
      // this loop therefore reads as `pr` — the PR is still where its checks
      // and its reviewers are, and the row says `conflicts` in its status slot
      // either way.
      kind: rowKind(branch, true, false),
      plan: ideaSlug,
      // Resolvable since the plan viewer learned to read branch plans: before
      // that this was deliberately blank, because linking to a file the route
      // would 404 on is worse than plain text. The route reads both sources
      // now, so the caution is obsolete — and leaving it in cost the grouped
      // rows their only way to open the plan.
      planFile: ideaPlans?.get(branch) ?? '',
      // NO SPRINT — and "" here is a fact, not a default reached by omission. A
      // release row and an unplanned PR belong to no sprint by their nature: they
      // are outside the question a sprint filter asks, which is exactly why the
      // filter must keep them visible. An idea branch DOES carry a plan slug, but
      // that plan is under review on its own branch and no sprint commits to a
      // plan still being drafted; `sprintOf` is built from active sprints' member
      // lists, which name landed plans, so an idea slug is absent from it anyway.
      sprint: '',
      // THE VERSION a release branch would ship, read from its own
      // `package.json` — "" on every other branch. See `releaseVersions`.
      version: versions?.get(branch) ?? '',
      releaseStage: '',
      wave: '',
      state: 'wip',
      // No plan, so no deferral and nothing to explain.
      deferredReason: '',
      // An idea branch CARRIES a plan still under review, so its row reads in the
      // phase holding `plan:draft`; the branch name is a convention Plot itself
      // writes rather than a guess.
      //
      // Every other planless branch gets null. There is no plan to read a phase
      // from, and inventing one would be worse than the empty cell. Same rule as
      // `plan: ''` two lines down.
      phase: /^idea\//.test(branch) ? phaseOfPlan(phaseMap, { state: 'draft' }) : null,
      planState: /^idea\//.test(branch) ? 'draft' : null,
      group,
      ageMinutes,
      note,
      // No worktree was read for a planless branch.
      question: null,
      branch,
      // Encoded per path SEGMENT, matching the planned rows above: a branch
      // name always contains a slash, and encoding it whole yields `bug%2Ffix`
      // — a link that 404s on the host.
      branchUrl: urlBase
        ? `${urlBase}${branch.split('/').map(encodeURIComponent).join('/')}`
        : '',
      pr: agentPr(pr),
      waitingDays: null,
      // A branch built from the PR map or the refs exists, so it is not unbegun.
      unbegun: false,
      // No local activity signals, and that is the honest answer rather than a
      // gap. This row is built from the PR map — a branch no plan names — so
      // the worktree scan never looked at it and there is nothing to forward.
      //
      // False here means UNKNOWN, never "nobody is working": by `ABSENT IS NOT
      // FALSE` the row simply carries no activity marker. Guessing one from the
      // PR's age would invent an observation this machine never made.
      localDirty: false,
      // NO WORKTREE, so no write to time. These rows reach the board from the
      // host's PR list rather than from a checkout — the same reason
      // `localDirty` is false one line up.
      changedAgo: null,
      changedAt: null,
      localLocked: false,
      // 0 here means UNOBSERVED, exactly as `false` does above — this row was
      // built from the PR map, so no worktree was ever inspected for it. The
      // unpushed mark therefore does not render, which is correct: claiming a
      // branch has nothing unpushed on the strength of never having looked is
      // the same invented observation, one field along.
      localAhead: 0,
      // A PLANLESS branch has no plan to be waiting on, and no slice to be
      // blocked by. Null is the answer rather than a value, and it is the same
      // answer `waitingOnFor` gives every row outside `not-started` — which
      // this row always is, since it reaches the board through the PR map.
      waitingOn: null,
      // NO BRIEF QUESTION TO ASK, so `unknown` — and it is the honest answer
      // here rather than a default standing in for one.
      //
      // A brief is written by `/plot-implement` FOR A BRANCH A PLAN NAMES. This
      // row reaches the board through the PR map precisely because no plan names
      // it, so there is no hand-off for a brief to be the specification of. It
      // is not `missing`: nothing is absent that anything would ever write. And
      // the renderer says nothing for `unknown`, which is what a row with no
      // brief question should show.
      brief: 'unknown',
      // AND NOBODY ASKED FOR ONE, because nothing would. The ask is made by the
      // dispatcher for a branch a plan names; this row is here because no plan
      // names it, so the log is absent for a reason rather than by accident. The
      // stat is skipped rather than made and discarded.
      briefAskedAt: null,
      // AND SO NO WRITER TO HAVE FAILED — the same absence-for-a-reason as the
      // field above. No plan names this row, so no implement route was ever
      // keyed on it.
      briefFailed: null,
      // AND SO NOTHING WRITING EITHER — same absence, same reason: no plan
      // names this row, so `needsBrief` can never hold for it.
      briefWriter: 'none',
      briefSpent: null,
      blockedBy: null,
      // NO SLICE, SO NO VERDICT — null, and for the same reason as the two
      // fields above rather than as a placeholder. This row is built from the PR
      // map: no plan names the branch, so there is no slice to hold a verdict
      // about it.
      //
      // Explicitly NOT the `'eligible'` handed to `classify` a few lines up.
      // That argument exists to steer the function into its PR arm, where an
      // open PR's checks decide the group — it is a routing value, not a claim
      // about a slice, and putting it on the row would state that the ordering
      // of a plan that does not exist has been satisfied.
      verdict: null,
      // NO PLAN, so no startability question — null, the same as `verdict`
      // above and for the same reason. A planless row is a branch no plan
      // names, so there is no approval to wait on, no brief to require, and no
      // slice ordering to satisfy.
      startability: null,
      // `elsewhere` — NOWHERE TO LOOK, which is the exact truth for this row
      // and not a stand-in for one. The worker pid lives in the worktree, and
      // this row was built from the PR map: the worktree scan never visited
      // this branch, so no question about a worker was asked here.
      //
      // The same reasoning as `localDirty: false` above and a stronger version
      // of it — `elsewhere` SAYS "no worktree here" rather than leaving it to
      // be inferred, which is why the state exists as a third value beside
      // `none`. Reporting `none` would be the invented observation: looking and
      // finding nothing sends a reader into this checkout, and nothing looked.
      worker: 'elsewhere',
      // No worktree was visited, so no CPU was sampled and the activity cue
      // answers nothing — "" for the same reason `worker` is `elsewhere` above.
      worker_activity: '',
      worker_basis: '',
      // A PLANLESS branch is not in the pulse, so no conflict set was ever
      // computed for it and `conflictsKnown` is false — which is *not looked
      // at*, never *clean*. The one state reachable from PR data alone is
      // therefore `ci-failing`, and it carries the evidence it has: the failing
      // check names and whatever history was fetched.
      //
      // Its changed paths are absent for the same reason, and absent is what
      // renders. Reporting two of three evidence lines is honest; inventing the
      // third from a diff this function has no way to run is not.
      stuck: stuckState({
        state: 'wip',
        conflicts: [],
        conflictsKnown: false,
        localAhead: 0,
        prState: prState(pr),
        failingChecks: pr.failing_checks ?? [],
        runHistory: runs?.get(branch) ?? [],
      }),
      // NO LOCAL PROCESS CAN BE CLAIMED HERE, and the host one is the whole of
      // what this row knows. `worker: 'elsewhere'` eleven lines up says the
      // worktree scan never visited this branch, so `machineProcesses` is given
      // that state verbatim and emits no local entry — the same rule
      // `localDirty: false` follows, one entity along. A pending check on the
      // host is still a machine working and still belongs in the section, which
      // is the entry it does produce.
      processes: machineProcesses('elsewhere', '', pr),
      // NO DESK WAS READ, so no monitor can have found anything about this
      // branch here. [] is *nothing was looked for*, which is exactly true —
      // this row is built from the PR map and no worktree was inspected for it.
      findings: [],
      // NOT A BRANCH NOBODY IS ON. Every row in this loop has an OPEN PR by the
      // filter above, so the work is up for review and the wait is somebody
      // else's — which is the one case `quietKind` itself declines to call
      // abandoned. Null is the question not being asked.
      quietKind: null,
      // NO DESK WAS READ, so the tick cannot have judged one. This row is built
      // from the PR map; no worktree was inspected and no agent holds it, so
      // null is *the question was never put* — never `worker-alive`.
      supervisionCause: null,
      // THE IDEA PLAN'S OWNER FIELDS, keyed the same way `plan: ideaSlug` above
      // is. `fieldsBySlug` carries a plan that exists only on its `idea/`
      // branch, so these name the plan's assignee, approver and author; the
      // author of such a plan is the author of the commit on its branch that
      // added it, read through `refs.branchPlanAuthors`. `ownedFromRow` does
      // not read them for this row: every row here carries a PR, and the `pr`
      // arm wins.
      assignee: fieldsBySlug?.get(ideaSlug)?.assignee ?? '',
      author: fieldsBySlug?.get(ideaSlug)?.author ?? '',
      approver: fieldsBySlug?.get(ideaSlug)?.approver ?? '',
    });
  }

  // A BRANCH CARRYING COMMITS IS WORK, whether or not anyone opened a PR for it.
  //
  // The loop above iterates PRS, and that made *has an open PR* an unstated
  // precondition for appearing at all: a branch with commits and no PR is in
  // neither collection — no plan names it, so the plan walk misses it, and no PR
  // exists, so the PR loop never reaches it. Measured 2026-08-24 against the live
  // board: 33 remote branches, 105 rows, and 8 unmerged branches with NO ROW.
  // Re-measured on main 2026-08-27: 34 unmerged, 3 with open PRs.
  //
  // The finding was not the one the question expected. FOUR OF THE SIX were
  // named by a plan — invisible *despite* being planned — so this is not
  // "plan-less work is invisible" but **work with no open PR is invisible, plan
  // or no plan**. A row keyed on *has a PR* answers "what is under review?"; the
  // board's own sections ask "what is going on?", and three commits pushed
  // yesterday on a planned branch is something going on.
  //
  // So the subject inverts: the BRANCH is the row and its PR — if any — is one
  // fact about it. That is already how planned rows work; this loop was the odd
  // one out.
  //
  // The union walked is `git branch -r --no-merged origin/<main>`, computed on
  // the scan's clock by `unmergedBranches`. A merged branch has nothing
  // outstanding and needs no row, which is the rule everywhere else here and is
  // what keeps the addition bounded by ABANDONED WORK rather than by history.
  //
  // AFTER the PR loop, never before it, and the order is load-bearing: `seen`
  // below is rebuilt from `rows` so it holds the plan rows AND the PR rows this
  // pass just added. A branch already carrying either gets no second row — one
  // branch on the board twice is a defect this sprint has already fixed four
  // times.
  const seen = new Set(rows.map((r) => r.branch));
  for (const branch of unmerged ?? []) {
    if (seen.has(branch)) continue;
    // An OPEN PR means the loop above owns this branch and declined it only
    // because a plan already had — so `seen` has caught it. Any other PR state
    // is a branch whose PR is merged or closed while its commits are not in the
    // default branch, and that IS outstanding work: the row belongs here, and
    // the PR is one fact about it rather than its reason for existing.
    const pr = prs?.get(branch) ?? null;
    if (pr && pr.state === 'OPEN') continue;
    const ageMinutes = ages.get(branch) ?? null;
    // `wip` IS THE HONEST GIT ANSWER — the branch exists and carries work — and
    // it is the state the loop above already uses for its own rows. It also lets
    // `classify` reach its arms normally rather than needing a new state nothing
    // else understands.
    //
    // No PR is handed over, and that used to mean `classify` could not reach a
    // `waiting-on-you` arm at all — every one of them required a PR record.
    // `quiet-is-not-one-state` added the arm that requires the ABSENCE of one:
    // commits, no PR ever opened, nobody on it is ABANDONED, and it is the one
    // kind of quiet that genuinely needs a person — revive it, or drop it.
    //
    // THE QUIET WINDOW DOES NOT APPLY HERE. `classifyGroup` returns a recent
    // `wip` tip to NOT STARTED because *an agent may take it* — and an agent
    // takes a slice of a plan. Every row this loop builds carries `plan: ''`,
    // so there is nothing to dispatch it from, and NOT STARTED's hint —
    // *approved — nobody has taken it* — describes a phase this row does not
    // have. Measured on Plot 2.20.0: two such branches rendered as
    // `NOT STARTED (1 plan · 2 slices)` under a nameless `PLAN (2)` head.
    //
    // So the window is passed as `NO_QUIET_WINDOW` and the row reaches the
    // `abandoned` arm whatever its age: WAITING ON YOU, a person's call to
    // revive or drop, with the age said second in the note. The gate stays in
    // `classifyGroup` for every PLANNED branch, where its reason holds; this is
    // the one call site that knows the row has no plan, so the decision is
    // made here and not keyed on `planPhase === ''`, which means *unknown*
    // rather than *none*.
    // THE HOST'S `MERGED` REACHES THIS ARM TOO, and it did not before. This
    // loop walks `unmergedBranches`, which asks git — and **squash-merge leaves
    // a branch permanently ahead of main**, so ancestry calls a landed branch
    // unmerged forever. Measured 2026-09-04: #610, #577 and #616 all merged on
    // 09-01 and all three sat in WAITING ON YOU reading *abandoned*, because
    // this call passed no merged fact and `quietKind` defaulted to `false`.
    //
    // `pr.state === 'MERGED'` is the explicit answer the adapter normalises,
    // and line 2018 records why nothing else will do: a merged PR reports
    // `CLOSED` through some hosts, and ancestry cannot decide it either.
    //
    // #684 threaded this through the plan-slice path and stopped there. A
    // branch of a DELIVERED plan is no longer carried as a slice, so it falls
    // here — which is exactly the population that had been merged longest.
    // ASKED OF THE ALL-STATES MAP, NOT THE OPEN-ONLY ONE. `prs` is filtered to
    // OPEN by construction (see `CacheEntry.prs`), so on this path a branch
    // whose PR was closed or merged arrives as `pr === null` — and then
    // `prMerged` is false, `prClosed` is null, and the two arms below cannot
    // fire however correct their rules are.
    //
    // `prsByHead` was split out in August for exactly this reason and applied
    // to the LINK alone (see :6461). The classification is the same question
    // asked of the same absent record, and it was left behind. Measured
    // 2026-09-04: #363, #369, #527, #654 and eleven more sat in WAITING ON YOU
    // reading *"commits, no PR ever opened"* while the row itself linked the PR
    // number beside that sentence.
    const listed: PrWithTip | null = pr ?? prsByHeadMap?.get(branch) ?? null;
    // A RELEASE BRANCH IS REUSED: `changeset-release/<base>` carries every
    // release PR, so the name alone pairs a new head with the PR an earlier head
    // merged (#2841). The row reads a PR only where its head is the tip.
    const known = releaseKnown(branch, listed);
    const prMerged = known?.state === 'MERGED';
    // AND `CLOSED` REACHES IT TOO. `quietKind` answers `closed-pr` only when it
    // is TOLD the PR closed, and `rowQuietKind`'s first argument — the closed
    // flag — was hardcoded `null` on this path, so a rejected branch could never
    // reach the one kind `quietPlacement` releases.
    //
    // Measured 2026-09-04: #363, #369, #56 and eleven more sat in WAITING ON YOU
    // labelled `closed`. The label was right and the placement was not — the
    // board knew, and the rule was never asked.
    const prClosed: 'closed' | null = known?.state === 'CLOSED' ? 'closed' : null;
    // `claimed` WHERE THE BRANCH'S ONLY COMMITS ARE EMPTY CLAIM MARKERS, the
    // state the plan walk gives the same branch. A closed or merged PR outranks
    // it inside `quietKind`, so the word still follows the evidence order.
    const state: BranchState = claimOnly?.has(branch) ? 'claimed' : 'wip';
    const { group, note, startability } = classify(
      state, 'eligible', ageMinutes, NO_QUIET_WINDOW, null,
      // localDirty, localAhead, planPhase, worker, workerExit, workerPid,
      // localLocked, workerDirtyPaths, workerQuestion, held, localWorktree,
      // deferredReason — every default, spelled out because `hostUnasked` is
      // last and the list is positional.
      //
      // `prUnknown` IS NO LONGER A DEFAULT HERE. It was hardcoded `false` in
      // this list, which said *the origin answered* about a path that never
      // asked — the same absence-read-as-evidence the quiet readings made one
      // field over. It now carries the pulse's own answer.
      false, 0, '', 'elsewhere', '', '', false, [], '', false, '', hostUnasked, '',
      prMerged, hostUnasked, [], null,
      // THIS BRANCH'S TIP, and the PULSE'S FETCH TIME — #1240. The loose path
      // reaches the board through the refs, the population :6585 already
      // names as most exposed to an outage the plan-branch call site alone
      // would not fix.
      tipAt?.get(branch) ?? null, prAt ?? null);
    // Asked of the same facts the group came from. `elsewhere` is what this
    // loop knows about a worker: it reaches the branch through the REFS and
    // visits no worktree, so nothing here looked for a process.
    // THE GROUP MOVES WITH THE KIND, as it does at :5755 for a plan's branch:
    // `const group = closedPr ? 'quiet' : openGroup`. `classify` takes no closed
    // parameter — it is told about an OPEN pr or none — so the override belongs
    // here, on the one path that knows the PR closed.
    // A CLOSED PR IS DONE, NOT QUIET. Somebody reviewed this and decided
    // against it, which is an outcome — the branch is finished, whatever the
    // verdict was. Quiet means *nobody is on it and nobody need be*, which
    // reads as an invitation to go and look; the decision was already taken.
    // `quietPlacement` has said `closed-pr` needs nobody since the kind
    // existed; this is the section catching up with that answer.
    const placed: WaitingGroup = prClosed ? 'done' : group;
    // THE NOTE MOVES WITH THE KIND TOO. `classify` was handed no PR, so its
    // note says *commits, no PR ever opened* for a branch whose PR the host
    // closed; the closed reading states the sentence `quietKind` answers.
    const shownNote = prClosed ? closedPrNote(ageMinutes) : note;
    // `hostUnasked` REACHES THIS PATH TOO, and that is the asymmetry :6585
    // already records as measured once: a fix applied at the plan-branch call
    // site alone leaves every loose branch still reading *"commits, no PR ever
    // opened"* through an outage. Loose branches are the population most
    // exposed to it — they reach the board through the refs, so a failed fetch
    // is the only thing standing between the row and a PR it cannot see.
    const kind = rowQuietKind(
      prClosed, state, placed, 'elsewhere', null, prMerged, hostUnasked,
      // THIS BRANCH'S TIP, and the PULSE'S FETCH TIME — #1240, so the kind
      // agrees with the sentence `classify` just built from the same pair.
      tipAt?.get(branch) ?? null, prAt ?? null);
    rows.push({
      repo,
      // `branch` — and NOT a new `orphan` kind. `RowKindSchema` has seven kinds
      // and its docstring says adding one makes two tables a compile error until
      // both answer for it, deliberately. A branch with no PR *is* a `branch`,
      // which is exactly what that kind means.
      //
      // `false` for `hasPr` states what this row is built from rather than what
      // the host knows: this loop reaches a branch through the REFS, and a closed
      // or merged PR on it is not the row's subject. `false` for conflicts for
      // the reason the loop above gives — no conflict set was ever computed for
      // a branch outside the pulse, and *not looked at* is not *clean*.
      kind: rowKind(branch, false, false),
      // No plan names it. An idea branch is the loop above's case, not this
      // one — it carries an open draft PR by construction — so there is no slug
      // to claim here and inventing one would be worse than the empty cell.
      plan: '',
      planFile: '',
      sprint: '',
      // A release branch would be caught by the loop above through its PR. If
      // one reaches here it is a release branch nobody opened a PR for, and its
      // version is still the honest fact to show.
      version: versions?.get(branch) ?? '',
      releaseStage: '',
      wave: '',
      state,
      deferredReason: '',
      // NO PLAN TO READ A PHASE FROM, so null — the same rule the loop above
      // follows for every non-idea branch. `Discovery` on a branch nobody
      // planned is a confident wrong answer where nothing is the honest one.
      phase: null,
      planState: null,
      group: placed,
      ageMinutes,
      note: shownNote,
      // No worktree was read for this row.
      question: null,
      branch,
      // Encoded per path SEGMENT, matching every other row: a branch name
      // contains a slash, and encoding it whole yields `bug%2Ffix` — a link that
      // 404s on the host.
      branchUrl: urlBase
        ? `${urlBase}${branch.split('/').map(encodeURIComponent).join('/')}`
        : '',
      // THE LINK ONLY, and it is why `prsByHeadMap` exists as a second map. A
      // branch here may carry a MERGED PR whose commits are not in the default
      // branch — a squash-merge into a release train, or a merge the local ref
      // predates. `prs` is open-only and drops exactly that PR, which is the one
      // a reader most wants; this map keeps its number reachable while the group
      // and the note stay decided by git alone, above.
      pr: (() => {
        return known ? agentPr(known) : null;
      })(),
      waitingDays: null,
      // A branch built from the PR map or the refs exists, so it is not unbegun.
      unbegun: false,
      // NO WORKTREE WAS VISITED for this row — it is built from the refs, the
      // same as the PR loop above is built from the PR map. `false` and `0` mean
      // UNOBSERVED, never "nobody is working" and never "nothing unpushed": by
      // `ABSENT IS NOT FALSE` the row carries no activity marker rather than a
      // claim this machine never made.
      localDirty: false,
      changedAgo: null,
      changedAt: null,
      localLocked: false,
      localAhead: 0,
      // No plan, so no slice to be blocked by and no ordering to be waiting on —
      // the same answer `waitingOnFor` gives every row outside a plan.
      waitingOn: null,
      // A brief is written by `/plot-implement` FOR A BRANCH A PLAN NAMES, and
      // no plan names this one. Not `missing`: nothing is absent that anything
      // would ever write.
      brief: 'unknown',
      // And nothing asked for one — the ask follows the plan that names the
      // branch, and no plan names this one.
      briefAskedAt: null,
      // And so no writer to have failed — the ask follows the plan that names
      // the branch, and no plan names this one.
      briefFailed: null,
      // And so nothing writing either — same reason: no plan names this row.
      briefWriter: 'none',
      briefSpent: null,
      blockedBy: null,
      verdict: null,
      startability: startability ?? null,
      // `elsewhere` — NOWHERE TO LOOK, which is the exact truth. This row comes
      // from a ref, so the worktree scan never visited the branch and no question
      // about a worker was asked here. Reporting `none` would be the invented
      // observation: looking and finding nothing sends a reader into this
      // checkout, and nothing looked.
      //
      // If a worker IS running on the branch, the pulse names it and the plan
      // walk builds the row — `seen` then keeps this loop off it, and the worker
      // facts move it to WORKING through the same path every other row uses.
      worker: 'elsewhere',
      worker_activity: '',
      worker_basis: '',
      // NOTHING THE HOST SAID AND NOTHING THE SCAN COMPUTED. No conflict set
      // exists for a branch outside the pulse, and no open PR supplies checks —
      // so `stuckState` is given a `wip` branch with nothing wrong that anyone
      // measured, and answers accordingly. That is *no evidence of stuck*, not a
      // clean bill of health, and it is the only answer the inputs license.
      stuck: stuckState({
        state: 'wip',
        conflicts: [],
        conflictsKnown: false,
        localAhead: 0,
        prState: null,
        failingChecks: [],
        runHistory: runs?.get(branch) ?? [],
      }),
      // No worktree and no open PR, so neither entity this can report exists —
      // `elsewhere` says the local side was never looked at, and a null PR
      // supplies no pending check. An empty list is what both facts add up to.
      processes: machineProcesses('elsewhere', '', null),
      // NO DESK WAS READ — see the row above. This branch reached the board
      // from the ref list, not from a worktree, so nothing looked for a
      // monitor's log and [] claims nothing about one.
      findings: [],
      // ABANDONED, ONCE THE WINDOW HAS PASSED — this loop's whole population is
      // branches carrying commits with no open PR, which is the reading the
      // rule calls `abandoned`. This path passes `NO_QUIET_WINDOW`, so no tip counts
      // as recent and the row is QUIET at any age.
      quietKind: kind,
      // NO DESK WAS READ — see the row above. This branch reached the board from
      // the ref list, so nothing registered it and the tick judged nothing about
      // it. Emitted explicitly because the client CASTS the fleet rather than
      // parsing it: a Zod default never runs there, so a field the server omits
      // is `undefined` in the renderer.
      supervisionCause: null,
      // NO PLAN NAMES THIS BRANCH — see `plan: ''` above — so there is no
      // assignee, author or approver to read. Empty, not absent: the client
      // casts rather than parses, and an omitted field would read `undefined`
      // exactly as these three read `''`, but emitting it here keeps every row
      // this loop produces carrying the same shape as the ones above.
      assignee: '',
      author: '',
      approver: '',
    });
    // Guards the ONE-ROW-PER-BRANCH rule against the set itself: a duplicate ref
    // name cannot produce a second row. `unmerged` is a Set so this cannot fire
    // today, and it costs nothing to make the invariant hold locally rather than
    // depend on a caller's collection type.
    seen.add(branch);
  }

  rows.sort((a, b) => {
    // `rowsFromPulse` IS TOTAL and this sort proves it: every row it derives
    // carries one of the six groups. `null` exists only on the WIRE, applied by
    // `sectionUnderFailure` after this function has returned — so a row reaching
    // here without a group would be a defect, not an unplaced row.
    const g = SERVED_GROUP_ORDER.indexOf(a.group as WaitingGroup)
      - SERVED_GROUP_ORDER.indexOf(b.group as WaitingGroup);
    if (g !== 0) return g;
    return compareWithinGroup(a, b);
  });
  return rows;
}

const EMPTY_SUMMARY = {
  plans: 0, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0,
  waiting: 0, prereq_missing: 0,
  // A cold cache asked no host, so it reports no verdict — the same reasoning as
  // `partialSummary`. All-zero counters are also the healthy-fleet answer, and
  // `ready` is what separates the two; `host` must not add a second, wronger
  // claim on top of that collision.
  host: 'unknown' as const,
};

/**
 * The sprints under `<sprintDir>/active/` at `origin/<default branch>`.
 *
 * Reads the ref through {@link refSprintCards}, so a sprint change that only
 * `origin/<default branch>` holds shows while the checkout lags. Where the ref
 * does not resolve, it reads the checkout through {@link workingTreeSprints},
 * the fallback `collectPlanSources` reports as `resolved: false`. A ref that
 * resolves and lists no sprint answers none.
 *
 * @param opts - the board options, for the config, the refs and the checkout.
 * @param sprintDir - the configured sprint directory.
 * @returns the sprints, in listing order.
 */
const fleetSprintCards = async (opts: BuildBoardOptions, sprintDir: string): Promise<SprintCard[]> => {
  const refs = refsFor(opts);
  const ref = `origin/${await defaultBranchOf(opts, refs)}`;
  const resolved = await refs.resolve(`${ref}^{commit}`);
  return resolved.ok ? refSprintCards(refs, ref, sprintDir) : workingTreeSprints(opts.repoRoot, sprintDir);
};

/**
 * Which active sprint lists each plan, keyed by plan slug to sprint slug: the
 * join the fleet row's `sprint` field is set from. Read from the sprint files
 * at `origin/<default branch>` through {@link fleetSprintCards}, not from any
 * plan's `Sprint:` field: the `- [ ] [slug]` member lines are complete where
 * the back-reference is not.
 *
 * Only a sprint whose phase is `Active` claims a row, so a Closed sprint left
 * linked under `active/` claims none.
 *
 * The first Active sprint wins where two list one plan, matching the
 * first-wins dedup of the member list.
 */
export async function sprintMembership(opts: BuildBoardOptions): Promise<Map<string, string>> {
  const sprintDir = await readConfigAsync(opts, 'Sprint directory', 'docs/sprints/');
  const map = new Map<string, string>();
  for (const sprint of await fleetSprintCards(opts, sprintDir)) {
    if (sprint.phase !== 'Active') continue;
    for (const member of sprint.members) {
      // A BARE MEMBER NAMES NO PLAN, so it has no slug to map. Without this the
      // first one would claim the key `''` and every later lookup for "which
      // sprint owns this plan" would answer with that sprint.
      if (member.slug === '') continue;
      if (!map.has(member.slug)) map.set(member.slug, sprint.slug);
    }
  }
  return map;
}

/**
 * Each Active sprint with its target release and its three exhaustive counts —
 * the payload the Agents-tab sprint control renders. One entry per Active
 * sprint, because two teams may share one train and picking the newest would
 * hide a commitment; [] where none is Active.
 *
 * The counts are a TALLY of `plan.status`, never a second computation of it:
 * {@link planStatusBySlug} returns each plan's status from the ONE `planStatus`
 * function, and this joins the sprint's member slugs against that map.
 *
 * FOUR BUCKETS, NOT EIGHT STATUS VALUES:
 *
 * | bucket | PlanStatus values |
 * |---|---|
 * | open | draft, open, approved |
 * | wip | in-progress, deliverable |
 * | done | delivered |
 * | withdrawn | withdrawn — Phase Rejected or Superseded |
 *
 * Every member lands in exactly one bucket, and `total = open + wip + done +
 * withdrawn`. The old four buckets could silently drop a Draft member (counted
 * nowhere); these cannot — the arithmetic fails visibly when a member falls
 * through.
 *
 * `released` is counted in `done`: the work IS done, and a released member
 * under an Active sprint is drift worth seeing in `plot-reconcile-scan.sh`
 * section 9, not a case to absorb here.
 *
 * A DEFERRED member is not counted. Its slug sits under `### Deferred` in the
 * sprint file, which `parseSprintMembers` tags `tier: 'deferred'`; those are
 * not commitments, so a count that swallowed them would overstate the sprint.
 *
 * Same source as {@link sprintMembership}: the sprint files at
 * `origin/<default branch>`, read through {@link fleetSprintCards}, plus one
 * plan-meta parse per render, with no host call. A sprint change pushed to
 * the ref shows on the next poll, whether or not the checkout pulled it.
 */
export async function activeSprints(
  opts: BuildBoardOptions,
  pulse: FleetReading | null,
  complete: boolean,
  // The estate already read by the caller. Absent, this reads it.
  estate?: Map<string, PlanStatus>,
): Promise<FleetSprint[]> {
  const sprintDir = await readConfigAsync(opts, 'Sprint directory', 'docs/sprints/');
  const active = (await fleetSprintCards(opts, sprintDir)).filter((s) => s.phase === 'Active');
  if (active.length === 0) return [];
  const statusBySlug = estate ?? await planStatusBySlug(opts, pulse, complete);
  const today = new Date().toISOString().slice(0, 10);
  return active.map((sprint) => {
    const counts = { total: 0, open: 0, wip: 0, done: 0, withdrawn: 0 };
    for (const member of sprint.members) {
      if (member.tier === 'deferred') continue;
      // A BARE MEMBER IS SCORED ON ITS CHECKBOX, which is what the release gate
      // does: `scoreItem` returns `done` or `open` for `no-plan-named`, and
      // calls that a stated limit rather than a failed lookup. Falling through
      // to the `default` below would drop it from the total as if it were a
      // plan that could not be found — the distinction `known` draws on the
      // member itself.
      if (member.slug === '') {
        if (member.checked) counts.done += 1;
        else counts.open += 1;
        counts.total += 1;
        continue;
      }
      const status = statusBySlug.get(member.slug);
      switch (status) {
        // Open: committed, not started
        case 'draft':
        case 'open':
        case 'approved':
          counts.open += 1;
          break;
        // WIP: started, not delivered
        case 'in-progress':
        case 'deliverable':
        case 'proven':
          counts.wip += 1;
          break;
        // Done: delivered (or released, treated as done)
        case 'delivered':
        case 'released':
          counts.done += 1;
          break;
        // Withdrawn: rejected or superseded. DISTINCT FROM DEFERRED above — a
        // deferred member is not counted at all, because its slug sits under
        // `### Deferred` and was never a commitment. A withdrawn member WAS
        // committed to and then given up, so it stays in the total.
        case 'withdrawn':
          counts.withdrawn += 1;
          break;
        // Unknown slug (renamed/deleted plan): not counted. The member list
        // still carries it, so it remains visible; the count does not claim
        // progress on a plan that cannot be found.
        default:
          continue;
      }
      counts.total += 1;
    }
    // Invariant: total === open + wip + done. The plan requires this, and
    // keeping it true by construction is simpler than asserting it.
    // Stamped against ONE day for every sprint in this payload, the same way
    // `collectSprints` does it: a row deciding its own timebox in the browser
    // would compare each sprint against whenever it rendered.
    const readings = { start: sprint.start, end: sprint.end, today };
    return {
      slug: sprint.slug,
      title: sprint.title,
      release: sprint.release,
      start: sprint.start,
      end: sprint.end,
      ownerHandle: sprint.ownerHandle,
      counts,
      timebox: timeboxStanding(readings),
      timeboxLabel: timeboxLabel(readings),
      members: sprint.members,
    };
  });
}

/**
 * Estate-wide counts over ALL plans — the same three buckets the sprint counts
 * use. Shown in the sprint control when the filter is OFF, so a reader sees the
 * effect of turning it on: "21 members" versus "112 plans".
 *
 * Uses the SAME `planStatusBySlug` map as {@link activeSprints}, so the two
 * derivations cannot disagree about what a bucket means — one map, two
 * aggregation scopes. Calling `planStatusBySlug` twice is acceptable: it runs on
 * the render clock, reads only working-tree plans, and caches nothing internally,
 * so a second call on the same tick is just a repeated function call, not a
 * redundant scan.
 *
 * The returned counts carry `total`, `open`, `wip`, `done` exactly as
 * {@link SprintCountsSchema} specifies, and the invariant `total = open + wip +
 * done` is maintained by construction.
 */
export async function estateTotals(
  opts: BuildBoardOptions,
  pulse: FleetReading | null,
  complete: boolean,
  // The estate already read by the caller. Absent, this reads it.
  estate?: Map<string, PlanStatus>,
): Promise<SprintCounts> {
  const statusBySlug = estate ?? await planStatusBySlug(opts, pulse, complete);
  const counts: SprintCounts = { total: 0, open: 0, wip: 0, done: 0, withdrawn: 0 };
  for (const status of statusBySlug.values()) {
    switch (status) {
      // Open: committed, not started
      case 'draft':
      case 'open':
      case 'approved':
        counts.open += 1;
        break;
      // WIP: started, not delivered
      case 'in-progress':
      case 'deliverable':
      case 'proven':
        counts.wip += 1;
        break;
      // Done: delivered (the Testing column)
      case 'delivered':
      case 'released':
        counts.done += 1;
        break;
      // Withdrawn: rejected or superseded — work nobody intends to do. It
      // counted as `open` until 2026-09-17, which reported it as outstanding.
      case 'withdrawn':
        counts.withdrawn += 1;
        break;
      // Unknown status: not counted, same as activeSprints
      default:
        continue;
    }
    counts.total += 1;
  }
  return counts;
}

/** One desk file's text, or `null` where absent — the same read `withEndedDesks` defaults to. */
const readDeskFileSafe = (worktree: string, name: string): string | null => {
  try {
    return fs.readFileSync(path.join(worktree, name), 'utf8');
  } catch {
    return null;
  }
};

/**
 * Whether any entry's ending reads {@link freeWaitEnded} — the one case
 * `endedDeskPlacement` can answer `quiet` for, and so the only case the
 * `Worker bound` is worth paying a config read for.
 *
 * `read` is seamed exactly like `withEndedDesks`'s, so a test can prove the
 * answer with no filesystem.
 *
 * @param agents - the registry's entries.
 * @param read - returns one desk file's text, or `null` where absent.
 * @returns true where at least one entry's desk would need `boundSeconds`.
 */
export const anyFreeWaitEnded = (
  agents: readonly AgentEntry[],
  read: (worktree: string, name: string) => string | null = readDeskFileSafe,
): boolean =>
  agents.some((agent) => {
    if (agent.worktree === '' || !isBrokenState(agent.state)) return false;
    const ending = readEnding(read(agent.worktree, '.plot-worker.ending.json'));
    return freeWaitEnded(ending, read(agent.worktree, '.plot-worker.exit'));
  });

/**
 * `Worker bound` in seconds, or `null` where the key is absent or not a
 * positive whole number of seconds.
 *
 * `boundSecondsOf` (`@plot-pm/fleet/shared/fleet-run`) is deliberately not
 * used: it substitutes a default for an absent or `0` key, and
 * `endedDeskPlacement` must tell `0`, absent and unknown apart from a real
 * bound — each of the first three words the note "at the wait bound".
 */
const workerBoundSeconds = (opts: BuildBoardOptions): Promise<number | null> => workerBoundFor(opts);

/**
 * Attaches each PR's branch tip, read once from `refs/remotes/origin`.
 *
 * @param opts The board options naming the repository.
 * @param prs Open PRs keyed by head branch, or null where the PR fetch never landed.
 * @param prsByHead Every PR keyed by head branch, or null.
 * @returns The two maps with `tip` set on each record whose branch has a tip; the inputs are not mutated. A failed read returns both maps unchanged.
 */
export const withBranchTips = async (
  opts: BuildBoardOptions,
  prs: Map<string, PrRecord> | null,
  prsByHead: Map<string, PrRecord> | null,
): Promise<[Map<string, PrWithTip> | null, Map<string, PrWithTip> | null]> => {
  if (!prs && !prsByHead) return [prs, prsByHead];
  const tips = await refsFor(opts).branchTips(['refs/remotes/origin']);
  if (!tips.ok) return [prs, prsByHead];
  const bySha = new Map(tips.value.map((t) => [t.branch, t.sha]));
  const attach = (m: Map<string, PrRecord> | null): Map<string, PrWithTip> | null =>
    m && new Map([...m].map(([branch, pr]) => {
      const tip = bySha.get(branch);
      return [branch, tip ? { ...pr, tip } : pr];
    }));
  return [attach(prs), attach(prsByHead)];
};

/**
 * Read the cached pulse. Never runs the scan — that is the whole point.
 * `repoRoot` stays a parameter even while the UI shows one repo, so the second
 * one is an addition rather than a rebuild.
 */
/** Whether a pid answers; `EPERM` means it does, to another user. */
const pidAnswers = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

const planRunsRead = (
  running: readonly string[],
  stopped: readonly { plan: string; reason: string; restart: string; log: string }[],
  branchOf?: (plan: string) => string,
): PlanRunsRead => {
  if (branchOf === undefined) return { running, stopped };
  const branches: Record<string, string> = {};
  for (const plan of [...running, ...stopped.map((row) => row.plan)]) branches[plan] = branchOf(plan);
  return { running, stopped, branches };
};

const machineReaders = new Map<string, ReturnType<typeof machineReaderFor>>();

/** The payload's `machine` field: one throttled reader per repository root. */
const machineReadingOf = (repoRoot: string, connector: string | null) => {
  let reader = machineReaders.get(repoRoot);
  if (reader === undefined) {
    reader = machineReaderFor(repoRoot);
    machineReaders.set(repoRoot, reader);
  }
  return reader(connector);
};

/**
 * The reviewer, fixer, design and verify agents, each read once from its own state file.
 * Reviewer runs come from `review-in-flight.json` and from `plot-review`'s run locks
 * under `<common git dir>/plot/state/reviews/`; `roleRuns` merges the two.
 * A design run carries the branch its spec run claims (`designBranch`); a verify run
 * judges a delivery commit on the default branch and carries none.
 *
 * @param repoRoot - the repository the fleet serves.
 * @param now - epoch milliseconds.
 * @returns the runs; a source that cannot be read adds none and leaves the others whole.
 */
export const readRoleRuns = async (repoRoot: string, now: number): Promise<RoleRun[]> => {
  const design = readDesignStatus(repoRoot);
  const verify = readVerifyStatus(repoRoot);
  const inFlight = readReviewRuns(repoRoot, pidAnswers);
  const locks = readReviewLocks(reviewLocksDir(commonGitDir(repoRoot) ?? path.join(repoRoot, '.git')), pidAnswers);
  return roleRuns({
    reviews: inFlight === null && locks.length === 0 ? null : [...(inFlight ?? []), ...locks],
    fixers: await listFixerAttempts(repoRoot),
    design: design === null ? null : planRunsRead(design.running, design.rows.map((row) => ({ ...row, plan: row.plan })), designBranch),
    verify: verify === null ? null : planRunsRead(verify.running, verify.rows.map((row) => ({ ...row, plan: row.slug }))),
    reviewBoundMs: REVIEW_BOUND_MS,
    now,
  });
};

export async function buildFleet(
  opts: BuildBoardOptions,
  quietMinutes = DEFAULT_QUIET_MINUTES,
): Promise<Fleet> {
  const entry = ensureCache(opts);
  const repo = path.basename(opts.repoRoot);
  const now = Date.now();
  const readRefAge = serverPlanRefAgeSeconds(entry.fetchedAt, now);
  // `ageSeconds` is `readRefAge` with null read as 0, so both date the last
  // successful fetch, not the last scan; `readRefAge` carries the honest null.
  // `shrinkNote` takes `ageSeconds` as its window, so after a failed fetch its
  // "disappeared in the last Ns" counts from the last successful fetch.
  const ageSeconds = readRefAge ?? 0;
  // THE FIVE READS, ASKED TOGETHER and hoisted above the literal. The two
  // plan-status reads go through `planStatusBySlug`, which reads the plan estate
  // from the ref — an await, where until 2026-08-31 it was a synchronous spawn.
  // The other two became awaits on 2026-09-01 for the same reason: the main
  // checkout's branch now comes from the worktree listing through the `Trees`
  // port, and the sprint membership reads its directory from the config through
  // `plot-config.sh` off the loop. Awaiting them in sequence would serialise
  // five independent reads for nothing; they are asked concurrently and the
  // object below stays a literal.
  //
  // The fleet controls join them for the same reason. `readFleetSettings` seeds
  // its defaults from three `## Plot Config` keys, unconditionally, so the pulse
  // paid three synchronous forks per render whether or not a state file existed
  // to override them.
  //
  // THE PLAN ESTATE IS PARSED ONCE, and three answers read it: the sprint
  // counts, the estate totals and the Draft plans WAITING ON YOU names.
  const estate = planEstate(opts, entry.pulse, entry.pulseComplete);
  const [sprints, totals, masterAgentBranch, membership, settings, { draftPlans, approvedSpikes, fieldsBySlug }, supervision, phasesValue, planIndex] =
    await Promise.all([
      estate.then((e) => activeSprints(opts, entry.pulse, entry.pulseComplete, e.statusBySlug)),
      estate.then((e) => estateTotals(opts, entry.pulse, entry.pulseComplete, e.statusBySlug)),
      readMasterAgentBranch(opts),
      sprintMembership(opts),
      readFleetSettings(opts),
      estate,
      // WHAT THE SUPERVISOR'S LAST TICK DECIDED, joined to this group because it
      // is one file read and belongs on the RENDER clock rather than the
      // refresh's — the choice `briefState` and the sprint map already make, for
      // the reason they state: an answer taken at scan time is as stale as the
      // scan.
      //
      // IT MATTERS MORE HERE THAN THERE. The scan is 18.3 s and the tick is 60 s,
      // so a cause cached at refresh could be two cadences behind before anyone
      // read it — and a stale cause presented as current is exactly what
      // `branchIsWatched`'s persisted-verdict rule forbids. Reading here keeps
      // the cause as fresh as the row that carries it.
      //
      // `readSupervisor` STAYS ON THE REFRESH CLOCK and is a different cost: it
      // forks a script that walks every desk, 0.46-1.42 s measured. This is one
      // `readFile` over a cached path, in `existsSync`'s class.
      readSupervisionReport(opts),
      // The declared phases, read beside its siblings so no serial spawn is added.
      readConfigAsync(opts, 'Workflow phases', ''),
      // The plan index `/api/fleet` carries, read via the same `entry` already
      // in scope — one more concurrent read riding the group rather than a
      // second parse of the plan estate.
      fleetPlanIndexOf(opts, entry),
    ]);
  const { map: phaseMap } = declaredPhaseMap(phasesValue);
  const correctionBudgetValue = await readConfigAsync(opts, 'Correction budget', '');
  const correctionBudgetNumber = Number(correctionBudgetValue);
  // Each open PR's branch tip, read from the local remote-tracking refs the scan
  // already fetched: zero host calls. A failed read attaches no tip, and the
  // rows then answer exactly as they did before.
  const [prsWithTips, prsByHeadWithTips] = await withBranchTips(opts, entry.prs, entry.prsByHead);
  // THE ROWS READ THE SCAN, THEN THE HAND-OVER — see `withHandOver`. Applied to
  // the result rather than threaded into `rowsFromPulse`, because `entry.agents`
  // is in scope HERE (`refresh` fills it, and the sections and the live count
  // below read it) while that function takes the scan's readings only.
  const pulseRows = entry.pulse
    ? withHandOver(rowsFromPulse(entry.pulse, entry.ages, repo, quietMinutes, prsWithTips,
      entry.branchUrlBase, entry.approvedAt, now, entry.ideaPlans, entry.versions,
      entry.runs,
      // The root, so each row can be asked whether its brief exists. Read HERE
      // on the render clock rather than carried on the pulse: the check is one
      // `existsSync` and a brief written between two scans is visible on the
      // next pulse, where a scan-time answer would be as stale as the scan.
      entry.questions, prsByHeadWithTips, opts.repoRoot,
      // Which active sprint claims each plan — read on the render clock like the
      // brief above, and for the same reason: a sprint file edited between two
      // scans shows up on the next pulse. One dir read per pulse, no host call.
      // Awaited above rather than here, because `rowsFromPulse` is synchronous
      // and a Promise handed to it would read as a Map that holds nothing.
      membership,
      // WHICH BRANCHES STILL CARRY WORK. From the cache rather than read here:
      // this is a git question and the render path is synchronous, the same rule
      // the ages and versions above follow.
      entry.unmerged,
      // WHY EACH DESK HAS NO LIVE WORKER, from the daemon's per-tick report.
      // Awaited above rather than read here, because this function is synchronous
      // — the rule the sprint map above follows.
      supervision,
      // EACH BRANCH'S TIP, and THE PULSE'S OWN FETCH TIME — #1240. Both come
      // off the cache entry, on the two independent timers that created the
      // defect: the git refresh that fills `tipAt` and the PR-fetch timer that
      // stamps `prAt`.
      entry.tipAt, entry.prAt, phaseMap,
      // EACH DESIGN PLAN'S APPROVED SPIKE, from the plan estate parsed above.
      approvedSpikes,
      // EACH PLAN'S ASSIGNEE, AUTHOR AND APPROVER, from the same parse — so
      // `ownedFromRow` can answer whose a no-PR row is. See `PlanOwnerFields`.
      fieldsBySlug, entry.claimOnly,
      // EACH PLAN'S BASE HOLD, read on the scan's clock — see `planBaseHolds`.
      entry.baseHolds), entry.agents)
    : [];
  const rows = withDesks(await withTicketPlanRetry(await withRouteDecide(withNobody(await withFixerInFlight(pulseRows, opts.repoRoot), await runLogLinesFor(opts.repoRoot)), opts.repoRoot), ticketPlanRetryReadersFor(opts)), await treesFor(opts).list());

  // THE SECTIONS, REMEMBERED OR CARRIED FORWARD — the whole of this fix, in the
  // one place that has both the derived rows and the scan's outcome.
  //
  // A SUCCESSFUL SCAN RECORDS; A FAILED ONE READS. The two never run together,
  // so a failure can neither overwrite the memory nor be answered from the
  // pulse it has just been told not to trust. `entry.error` is the outcome —
  // set on the failure path and cleared on success, which is what the banner
  // already renders from.
  //
  // `rows` IS REPLACED RATHER THAN MUTATED, so the derived objects `rowsFromPulse`
  // returned are never edited in place: `deriveSlices` reads the same pulse
  // below and must not see a section this rule decided.
  const scanFailed = Boolean(entry.error);
  const placedRows = scanFailed
    ? rows.map((row) => {
      // A row with no group of its own cannot be re-derived either, so the
      // remembered answer is the only one there is.
      const kept = row.group === null
        ? (entry.sections.get(sectionKey(row)) ?? null)
        : sectionUnderFailure(true, entry.sections, row, row.group);
      // `null` is UNPLACED, and it must not become a group here. The row is
      // still returned — hiding work the board cannot classify would be its own
      // lie — carrying the honest absence for the client to render.
      return { ...row, group: kept };
    })
    : rows;
  if (!scanFailed) {
    // Rebuilt rather than merged, so a row that has left the estate leaves the
    // memory with it. A stale key would hand its section to a future row that
    // happened to reuse the name — the `repo/branch` collision one level down,
    // one pulse later.
    entry.sections = new Map(
      rows.flatMap((row) => (row.group === null ? [] : [[sectionKey(row), row.group] as const])),
    );
  }
  // HOW MANY AGENTS ARE RUNNING — one derivation, read twice. The stepper's
  // "N working" label and the supervisor badge's prominence both need it, and
  // two filters over the same list are two things that drift the first time a
  // state is added. A registry entry whose session has ended (`stalled`,
  // `finished`, `unknown`) is not a worker and is not counted.
  const liveAgents = entry.agents.filter((a) => isLiveState(a.state)).length;
  // `Worker bound` is read ONLY where at least one entry's ending reads
  // `freeWaitEnded` — the config read is an uncached subprocess (0.12-0.94 s
  // measured) and `/api/fleet` is polled every 4 s per viewer, so paying for
  // it on every refresh for a fleet with no ended free desk would be a cost
  // with no reader. `boundSecondsOf` is deliberately not used here: it
  // substitutes 28800 for an absent or `0` key, and a desk's note must read
  // "at the wait bound" rather than "after 0 h" for either.
  // READ ONCE PER BOARD PROCESS and again only when the config file's stat
  // changes (`workerBoundFor`), so the Time left column can use it on every
  // poll. The ended-desk note still takes it only where a free wait ended.
  const workerBound = await workerBoundSeconds(opts);
  const boundSeconds = anyFreeWaitEnded(entry.agents) ? workerBound : null;
  // THE SPEND RECORD, PARSED AT MOST ONCE PER BUILD and only when its stat
  // changed: the last finished run of every branch, asked per agent below.
  const spend = await spendFor(opts);
  const lastRuns = spend === null ? null : spend.index;
  // TODAY'S FINISHED-RUN FIGURE from the same parse: no second read of the record.
  const tokensToday = fleetTokensFigure(spend === null ? null : tokensOnDay(spend.runs, localDayBounds(now)), localDayLabel(now));
  // ONE READ OF EACH BROKEN DESK'S ENDING feeds both surfaces: the entry's
  // `ended` and the `failed` row's stop wording.
  const ended = endedDeskView(entry.agents, placedRows, boundSeconds, undefined, whereToLook);
  return {
    generatedAt: new Date().toISOString(),
    ageSeconds,
    // WHICH WORLD this answer is about, beside how old it is.
    //
    // `read_ref` is read when the scan sends it and NOT substituted when it does
    // not. An older scan emits only `head`, which is `git rev-parse HEAD` — the
    // local checkout, not the ref the scan read. Falling back to it here would
    // manufacture the exact false statement this field exists to prevent, and
    // would do it silently, on every consumer, until the scan caught up. Null
    // says "the scan did not tell me"; that is the honest answer and a consumer
    // can act on it.
    readRef: entry.pulse?.read_ref ?? null,
    // Dated by the last SUCCESSFUL fetch, not by the scan that produced this
    // pulse: a scan keeps running after a failed `git fetch`, so this and
    // `ageSeconds` above must read the ref's own age, not the scan's. Null
    // rather than 0 when no fetch has ever succeeded — 0 would assert a read
    // that just happened, which is the confident-absent-value shape this file
    // rejects.
    readRefAge,
    // `head` IS the local head — that is all it has ever carried, under a name
    // that implied more. So the fallback runs in this direction only: prefer the
    // scan's explicit `local_head`, else the legacy field that means the same
    // thing. Neither can mislead, because both are the same fact.
    localHead: entry.pulse?.local_head ?? entry.pulse?.head ?? null,
    ready: entry.pulse !== null,
    // Whether the pulse this answer is built from is every plan the scan found.
    // A cold cache reports `ready: false` and `complete: true` — nothing has
    // arrived, and nothing is outstanding either, which is the honest pair: the
    // partial state is *rows exist and more are coming*, and no rows exist yet.
    complete: entry.pulseComplete,
    error: entry.error,
    scanNote: entry.scanNote,
    shrink: entry.shrink,
    rows: ended.rows,
    // THE SLICES, derived once from the same pulse the rows came from — beside
    // `rows`, not left for the client to re-group. Emitted unconditionally: []
    // on a cold cache, because the client CASTS this payload and a Zod
    // `.default([])` never fires client-side. A field the server left off would
    // reach the renderer as `undefined`, the `fleetControls` lesson from
    // 2026-08-22.
    slices: entry.pulse ? deriveSlices(entry.pulse, await readMergedIndex(opts, entry)) : [],
    summary: entry.pulse?.summary ?? EMPTY_SUMMARY,
    tokensToday,
    // COUNTED FROM THE ROWS, never tallied beside the decision that made them.
    // A counter incremented in parallel with a classification is a second
    // implementation of it, and the two drift the first time a state is added.
    stuck: summarizeStuck(rows.map((r) => r.stuck)),
    prReader: entry.prReader,
    prAgeSeconds: entry.prAt === null ? null : Math.round((now - entry.prAt) / 1000),
    // The cadence `prAgeSeconds` is measured against — `entry.prIntervalMs`
    // rather than the module constant, because `scheduleNextPr` stretches it
    // per entry (`prRefreshMsFor` multiplies `PR_REFRESH_MS` by the backend's
    // per-refresh request cost, e.g. 180s on Bitbucket's three-request list).
    prIntervalMs: entry.prIntervalMs,
    // The server's own intention, backoff included — never the nominal 60 s.
    // `prNextAt` is the single gate the fetch obeys, so reporting it is
    // reporting the truth rather than a second copy of the cadence that could
    // drift from it. Clamped at 0 because a due-but-not-yet-fired fetch is "any
    // moment now", and a negative countdown is nothing at all.
    prNextInSeconds: Math.max(0, Math.round((entry.prNextAt - now) / 1000)),
    prOverdueSeconds: prOverdueSecondsFor(entry, now),
    // Same reasoning one interval down: the scan is a fixed-rate timer that
    // stamps `entry.at` when it lands, so the next one is due REFRESH_MS after
    // that. The client cannot derive this — its own poll runs at a different
    // rate, and subtracting one clock's age from the other's interval is what
    // pinned the countdown at zero. Null before the first scan, since "due in
    // 5 s" would be a guess about a scan that has not happened.
    scanNextInSeconds:
      entry.at === null ? null : Math.max(0, Math.round((entry.at + REFRESH_MS - now) / 1000)),
    scanIntervalMs: REFRESH_MS,
    prError: entry.prError,
    // HOW MANY SPENDERS THE RECORD ACCOUNTS FOR, computed here because this is
    // where both halves of the quotient live: the observed rate the cadence
    // already read, and the backend that decides what one refresh costs. A
    // client dividing for itself would need `PR_REFRESH_MS` and the cost table,
    // and would hold a second copy of arithmetic that must agree with the
    // cadence's.
    //
    // Null where the record could not be read — the banner then names the limit
    // and invents no population.
    prSpenders: localSpenders(
      entry.prSpendPerHour === null ? null : { perHour: entry.prSpendPerHour },
      PR_REFRESH_MS,
      prRequestsPerRefresh(entry.backend ?? ''),
    ),
    // THE CAP AND WHAT IS AGAINST IT, so the bound is visible rather than
    // merely quiet. Both null before the first refresh has read a limit, which
    // is *unbounded* rather than *zero*.
    prConcurrencyCap: prConcurrencyBound(entry),
    prSlotsHeld: entry.prSlotsHeld,
    // THE MACHINE LINE'S READING, measured at most once per 60 s per process and served to every poll.
    machine: await machineReadingOf(opts.repoRoot, entry.backend),
    // The inbox travels with its ANSWER, never alone: a consumer reading
    // `issues: []` without `issueAnswer` cannot tell an empty tracker from one
    // that was never reachable, and would render the second as the first.
    issues: entry.issues,
    issueAnswer: entry.issueAnswer,
    // `null` only where the read failed or the source is `nobody` — the same
    // cases `issues` holds its last good value or `[]` for.
    waiting: entry.waiting,
    // The index's `releases`, for the Delivery tab's release line: no second read.
    releaseTickets: releaseTicketsOf(entry.issueSets),
    // fleetd's `release unbooked` finding while its heartbeat is live; the board's own reading otherwise.
    releaseUnbooked: await releaseUnbookedFor(opts, await fleetdHeartbeatFor(opts), now),
    // The release tags of the versions the Active sprints name: a card a tag carries reads released.
    releaseTags: await releaseTagsFor(opts, sprints.map((s) => s.release ?? ''), now),
    // The scope groups' rows and plans, from the same sets and plan read: no second read.
    planTicketRows: planTicketRowsOf(entry.issueSets, entry.ticketPlans, entry.refutedIssues, now),
    ticketPlans: Object.fromEntries(entry.ticketPlans ?? []),
    // Beside `rows`, never derived from them: a row is a branch that mentions an
    // agent, this is an agent that mentions a branch. A running worker appears
    // in both and is not duplicated — the entities differ.
    agents: ended.agents.map((agent) => {
      const lastRun = lastRunTokens(lastRuns, agent.branch, (agent as { role?: AgentRole }).role ?? 'loop');
      return lastRun === null ? agent : { ...agent, lastRun };
    }),
    // Metadata about the registry read — directory, manifest count, synthesized
    // count. Makes a synthesized fleet legible: a reader seeing `0 manifests,
    // 12 synthesized` knows the drop menu is absent because the board is reading
    // an empty directory, not because nothing is broken.
    registry: entry.registry,
    // Every plan at the default branch, keyed by slug — see `fleetPlanIndexOf`.
    // `{}` where the read failed, matching `planIndexOf`'s own empty-source
    // handling rather than omitting the key the schema says this server emits
    // unconditionally.
    plans: planIndex ?? {},
    // WHETHER ANYTHING SUPERVISES THE FLEET, rendered on the WORKING header
    // beside the registry annotation. The verdict is derived HERE rather than
    // stored, because it combines the run — asked once per refresh — with the
    // live agent count, which this same render already computes for
    // `fleetControls.working`. One count, read twice, so the badge and the
    // stepper's label cannot disagree about how many agents are running.
    //
    // Omitted entirely before the first refresh: `undefined` means nothing was
    // asked, which the client renders as nothing. That is a different fact from
    // `unknown`, which means the board asked and got no answer.
    supervisor: entry.supervisor
      ? supervisorVerdict({ ...entry.supervisor, agentsRunning: liveAgents })
      : undefined,
    // BOTH LIVENESS FACTS, NEITHER CHOSEN: the heartbeat file and the channel
    // link can disagree, and a reader needs the disagreement.
    fleetd: fleetdFacts(entry.heartbeat, opts.channelLink?.() ?? 'unknown', now),
    // Where the last refresh took the view from; omitted before the first.
    viewSource: entry.viewSource ?? undefined,
    // The held view's note, naming the mismatch and the restart; null otherwise.
    heldNote: heldViewNote(entry.viewSource, opts.channelSnapshot?.().link),
    issueError: entry.issueError,
    issueAbsence: entry.issueAbsence,
    issueAbsenceKind: entry.issueAbsenceKind,
    autoReview: settings.autoReview,
    ...(correctionBudgetValue === '' || !Number.isFinite(correctionBudgetNumber)
      ? {}
      : { correctionBudget: correctionBudgetNumber }),
    // Set only where `entry.issues` came from `issues.json` rather than a live
    // read — null means the rows are either fresh or not aged at all (an
    // `unsupported` source, or no read has happened yet).
    issueAgeSeconds: entry.issueAt === null ? null : Math.round((now - entry.issueAt) / 1000),
    // The two fleet controls, read fresh from `.plot/state/` on this render
    // clock — NOT off the cached pulse — so a write through /api/fleet-controls
    // is visible on the very next poll. Read here, unconditionally, because the
    // client casts this payload rather than parsing it: a Zod `.default` never
    // fires client-side, so a field the server left off would reach the renderer
    // as `undefined`. It is emitted every time, cold cache included.
    //
    // `working` IS THE COUNT OF LIVE ENTRIES — exactly what WORKING renders.
    // The client produces one row per LIVE `agents` entry (`workingAgentRows`
    // filters on `isLiveState`), so the count applies the SAME predicate here:
    // one rule read twice, never two derivations that can disagree — the
    // property #403 established, preserved through the `working-lists-the-live-
    // agents` filter rather than undone by it. A registry entry for a session
    // that has ended (`stalled`, `finished`, `unknown`) is not a worker and is
    // not counted. It still does not depend on the pulse: the registry is read
    // from disk on every refresh, and absence means no dispatch has run — a
    // fact, not an unreachable host.
    fleetControls: {
      ...settings,
      working: liveAgents,
    },
    // The Active sprints, each with release and four `status` counts, aggregated
    // on THIS render clock from the same cached pulse the rows came from — so a
    // sprint file or a plan status edited between two scans shows on the next
    // poll. Emitted unconditionally (a cold cache passes `null`, which yields the
    // plan-only counts) because the client casts this payload and a Zod
    // `.default([])` never fires client-side.
    sprints,
    // Estate-wide counts over ALL plans, the same three buckets the sprint
    // counts use. Shown in the sprint control when the filter is OFF, so a
    // reader sees the effect of turning it on: "21 members" versus "112 plans".
    // Computed on the render clock for the same reason as `sprints`: a plan
    // whose status just moved shows on the next poll.
    estateTotals: totals,
    draftPlans,
    // The MAIN CHECKOUT's branch, read on the render clock with a TTL cache.
    // Not `server.branch`, which is the worktree the board server started in.
    // This is where the operator works — the first entry of `git worktree list`.
    // Emitted unconditionally ('', which means "show nothing", on any failure)
    // because the client casts this payload and a Zod `.default('')` never
    // fires client-side.
    masterAgentBranch,
    // The prefix for constructing the master agent row's branch URL. The
    // server already computes `branchUrl` for each row; this row is assembled
    // client-side, so the prefix must travel with it. Empty for any host the
    // board does not recognise — and empty renders as plain text.
    branchUrlBase: entry.branchUrlBase,
    // THE VERIFY PASS'S OWN WRITE, read on the render clock: one small file,
    // and the pass is its one writer.
    verification: verificationPayload(readVerifyStatus(opts.repoRoot)),
    // THE SPEC PASS'S OWN WRITE, read the same way beside `verification`.
    design: designPayload(readDesignStatus(opts.repoRoot)),
    // THE ROLE RUNS: reviewer, fixer, design and verify agents, each from its own state file.
    roleRuns: await readRoleRuns(opts.repoRoot, Date.now()),
    // THE BOUNDS Time left IS MEASURED AGAINST: `Worker bound` for loop, design
    // and verify; the reviewer's and the fixer's own constants. Idea and brief
    // runs have no bound and no entry here.
    bounds: { worker: workerBound, reviewer: REVIEW_BOUND_MS / 1000, fixer: FIXER_BOUND_SECONDS },
  };
}

/**
 * The payload's verification field from the status the verify pass wrote.
 *
 * @param status - the status, or `null` where the state file cannot be read.
 * @returns the field.
 */
export const verificationPayload = (status: VerifyStatus | null): VerificationStatus | null =>
  status === null
    ? null
    : { halted: status.halted, running: [...status.running], refusals: { ...status.refusals }, rows: status.rows.map((row) => ({ ...row })) };

/**
 * The payload's design field from the status the spec pass wrote.
 *
 * @param status - the status, or `null` where the state file cannot be read.
 * @returns the field.
 */
export const designPayload = (status: DesignStatus | null): DesignStatusPayload | null =>
  status === null
    ? null
    : { halted: status.halted, running: [...status.running], refusals: { ...status.refusals }, rows: status.rows.map((row) => ({ ...row })) };
