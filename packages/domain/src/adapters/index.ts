/**
 * `@plot-pm/domain/adapters` — the implementations that reach the world, and
 * the fixtures that stand in for it.
 *
 * A SECOND entry point rather than more of the first. `src/index.ts` is what a
 * pure consumer imports, and it excludes this directory on purpose: an
 * `export *` from here would put `node:child_process` on the import graph of
 * every module that reads an entity, making the package's purity boundary
 * depend on tree-shaking rather than on the module graph.
 *
 * That reasoning bounds who may import THIS barrel. It is for a composition
 * root — the one place in a program that chooses which world the ports answer
 * from. Everything above the ports takes the adapters it was given and cannot
 * tell which of these it holds, which is the entire substitution the ports
 * exist for.
 */
export { shellContext, scriptPath, planParserPath, type ShellContext } from './scripts.ts';

export { scriptsShell } from './scripts/scripts-shell.ts';
export { scriptsConfigCached } from './scripts/config-cache.ts';

export { planStoreShell } from './plan-store/plan-store-shell.ts';
export { planStoreRef } from './plan-store/plan-store-ref.ts';
export {
  planStoreFixture,
  planRecord,
  type PlanStoreFixture,
} from './plan-store/plan-store-fixture.ts';

export { hostShell } from './host/host-shell.ts';
export { hostReadsFor, hostWithListing, IN_PROCESS_BACKENDS, SHELL_CI, SHELL_RICH_CI, shellCiOf, type HostReads, type HostReadsBasis, type HostReadsOptions } from './host/host-reads.ts';
export type { GithubApi } from './host/github-api.ts';
export { BITBUCKET_PAGE_LENGTHS, BITBUCKET_REQUEST_PAGELEN, listingPagingFor, walkToLimit } from './host/listing-paging.ts';
export { hostFixture, type HostFixture } from './host/host-fixture.ts';

// THE TRACKER'S TWO CONNECTORS, and they are two rather than one with a branch:
// each holds its own account, its own token and its own window, and neither
// ever sees the other's. `trackerNone` beside them is not a fixture — it is the
// default configuration, a repository whose plans ARE the tracker.
export { trackerGithub } from './tracker/tracker-github.ts';
export { trackerJira } from './tracker/tracker-jira.ts';
export { trackerReadsFor, type TrackerReads, type TrackerReadsOptions } from './tracker/tracker-transport.ts';
export type { JiraInProcess } from './tracker/tracker-jira.ts';
export { trackerNone } from './tracker/tracker-none.ts';
export {
  HOST_ISSUE_LISTERS,
  TICKET_SOURCES,
  TRACKER_LISTERS,
  TRACKER_PROJECT_KEY_SCHEMES,
  TRACKER_VERSION_SCHEMES,
  trackerFor,
  trackerShell,
  trackerForIssues,
  trackerGitHost,
  trackerOfSource,
} from './tracker/tracker-resolve.ts';
export { trackerFixture, type TrackerFixture } from './tracker/tracker-fixture.ts';

export { buildFor, buildShell } from './build/build-resolve.ts';

export { budgetFile, BUDGET_HOME_ENV, CALLER_ENV, type BudgetFileOptions } from './budget/budget-file.ts';

export {
  sliceSpendFile,
  transcriptDirFor,
  SLICE_SPEND_HOME_ENV,
  TRANSCRIPT_HOME_ENV,
  type SliceSpendFileOptions,
} from './slice-spend/slice-spend-file.ts';

export { stateSyncFile, STATE_SYNC_HOME_ENV, type StateSyncFileOptions } from './state-sync-record/state-sync-file.ts';

export {
  runLogFile,
  decodeRunLogLine,
  RUN_LOG_HOME_ENV,
  type RunLogFileOptions,
} from './run-log/run-log-file.ts';

// THE PR STORE'S FILE ADAPTER. One file per connector under the COMMON git
// dir's `.plot/state/index/`, so every dispatch worktree of one repository
// reads the store the reaper cannot delete.
export {
  prIndexFile,
  connectorFile,
  PR_INDEX_HOME_ENV,
  type PrIndexFileOptions,
} from './pr-index/pr-index-file.ts';

// THE READER LOCK'S FILE ADAPTER. One generation-numbered claim file per
// connector, beside the PR store under the same COMMON git dir's
// `.plot/state/index/`, so the lock and the file it protects share one
// resolution and one symlink-collision fix.
export {
  readerLockFile,
  readerLockIndexDir,
  READER_LOCK_HOME_ENV,
  type ReaderLockFileOptions,
} from './reader-lock/reader-lock-file.ts';

export { handOffIssueWrite } from './issue-write-spool/hand-off-issue-write.ts';
export {
  issueWriteSpoolFile,
  issueWriteSpoolOver,
  ISSUE_WRITE_SPOOL_BYTES,
} from './issue-write-spool/issue-write-spool-file.ts';

// THE DEFAULT-BRANCH READING'S FILE ADAPTER. One file under `.plot/state/`,
// written by `plot-fleetd` only.
export {
  baseBranchFile,
  baseBranchNames,
  defaultBranchFile,
  defaultBranchPath,
  removeBaseBranch,
  removeBaseRepair,
} from './default-branch/default-branch-file.ts';
export { mainRunBlockingFile, mainRunBlockingPath } from './default-branch/main-run-blocking-file.ts';
export { ticketPlanRecordFile, ticketPlanRecordPath, ticketPlanRecordStem } from './ticket-plan-record/ticket-plan-record-file.ts';
export { shapeRoundRecordFile, shapeRoundRecordPath } from './shape-round-record/shape-round-record-file.ts';

// THE REPAIR RECORD'S FILE ADAPTER. One file under `.plot/state/`, local to
// the machine, written by `plot-fleetd` only.
export { baseRepairFile, repairRecordFile, repairRecordPath } from './repair-record/repair-record-file.ts';

// THE RELEASE-FINISH RECORD'S FILE ADAPTER. One file per version under
// `.plot/state/release-finish/`, local to the machine, written by the finish.
export { releaseFinishRecordFile, releaseFinishRecordPath } from './release-finish-record/release-finish-record-file.ts';

// THE PASSKEY'S FILE ADAPTER. One file under `.plot/state/`, written by the
// board's registration route; the signature check is `node:crypto`.
export { passkeyFile, passkeyPath } from './passkey/passkey-file.ts';

// THE FLEET BRIDGE'S FILE ADAPTER. One file per repository under
// `.plot/state/last-pulse.json`, written by `plot-fleetd` on the scan's
// success path and read by the board — the same shape `pulse-bridge.ts`
// (`packages/board`) defined before this port existed.
export {
  fleetStateFile,
  fleetStateIn,
  fleetStateVouched,
  bridgePath,
  BRIDGE_MAX_AGE_MS,
  type FleetStateFileOptions,
} from './fleet-state/fleet-state-file.ts';

// FLEETD'S OWN START RECORD. One file under the COMMON git dir's
// `.plot/state/`, written once at the top of the daemon's `run()` and read by
// `plot-ask.mjs spawner` — the same shape `supervisionReportFile` carries.
export {
  fleetdStartFile,
  FLEETD_START_HOME_ENV,
  type FleetdStartFileOptions,
} from './fleetd-start/fleetd-start-file.ts';

// FLEETD'S HEARTBEAT. One file under the repository's `.plot/state/`, replaced
// every `HEARTBEAT_MS` by the daemon's `run()` and read by whoever asks whether
// fleetd is alive.
export { stateHomeAtSync } from './main-checkout.ts';
export { stateHomeAt } from './state-home/state-home-git.ts';
export { fleetdHeartbeatFile, fleetdHeartbeatIn, fleetdHeartbeatPath, readFleetdHeartbeatSync } from './fleetd-heartbeat/fleetd-heartbeat-file.ts';

// THE GATE-NUMBER READER. Resolves which gate a Claude Code session would
// load for a repository and reads its `--spawn-contract` answer; used by both
// the board's status payload and `plot-ask.mjs spawner`.
export { gateContractFile, type GateContractFileOptions } from './gate-contract/gate-contract-file.ts';

// THE PLUGIN REGISTRY. Reads Claude Code's `installed_plugins.json` for the
// gate reader above and the plugin-install bundles.
export {
  pluginRegistryFile,
  pluginRootOf,
  type PluginRegistryFileOptions,
} from './plugin-registry/plugin-registry-file.ts';

export { refsGit } from './refs/refs-git.ts';
export { refFilesFs, type RefFiles } from './refs/ref-files-fs.ts';
// THE OBJECT READER. fleetd and the board server install one per repository at
// start; `refsGit` reads blobs and trees through it where one is held.
export {
  installObjectsReader,
  objectReaders,
  processObjects,
  type InstallObjectsOptions,
  type ObjectReaders,
  type ObjectsInstall,
} from './refs/object-readers.ts';
export { refsRemoteGit, type RunCommand } from './refs/refs-remote-git.ts';
export { refsFixture, type RefsFixture } from './refs/refs-fixture.ts';

export { treesGit } from './trees/trees-git.ts';
export { treesFixture, type TreesFixture } from './trees/trees-fixture.ts';

export {
  bindableChannelAddress,
  channelAddressFor,
  type ChannelAddressOptions,
} from './channel/channel-address.ts';

export { clockSystem, clockFixed, clockManual } from './clock/clock-system.ts';

export {
  machineSystem,
  DEFAULT_SAMPLE_BUDGET_MS,
  type MachineSystemOptions,
} from './machine/machine-system.ts';

export { appKeyShell } from './merger-app/app-key-shell.ts';

export { writeProbeShell, type WriteProbeShellOptions } from './write-probe/write-probe-shell.ts';

// THE PERSON HOLD'S FILE ADAPTER. One file under `.plot/state/`, local to the
// machine, written by the release-hold and release-hold-lift controllers only.
export { releaseHoldPersonAt, releaseHoldPersonFile, releaseHoldPersonPath } from './release-hold-person/release-hold-person-file.ts';

// THE PR HOLD'S FILE ADAPTER. One file per PR under `.plot/state/pr-hold/`, local
// to the machine, written by the pr-hold and pr-hold-lift controllers only.
export { prHoldPersonAt, prHoldPersonDir, prHoldPersonFile } from './pr-hold-person/pr-hold-person-file.ts';

// THE ROUTE DECISION'S FILE ADAPTER. One file per PR under `.plot/state/route-decision/`,
// written by the route-decide controller only; fleetd reads it.
export { reviewVerdictFilesAt, routeDecisionAt, routeDecisionDir, routeDecisionFile } from './route-decision/route-decision-file.ts';

// THE EDIT HOLD'S FILE ADAPTER. Two files per branch under `.plot/state/edit-hold/`,
// local to the machine. The edit-hold controllers write the person record;
// fleetd reads both and writes neither.
export { editHoldAt, editHoldDir, editHoldFile } from './edit-hold/edit-hold-file.ts';

