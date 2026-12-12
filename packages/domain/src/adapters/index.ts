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
export { shellContext, scriptPath, planParserPath, type ShellContext } from './scripts.js';

export { scriptsShell } from './scripts/scripts-shell.js';
export { scriptsConfigCached } from './scripts/config-cache.js';

export { planStoreShell } from './plan-store/plan-store-shell.js';
export { planStoreRef } from './plan-store/plan-store-ref.js';
export {
  planStoreFixture,
  planRecord,
  type PlanStoreFixture,
} from './plan-store/plan-store-fixture.js';

export { hostShell } from './host/host-shell.js';
export { hostReadsFor, hostWithListing, IN_PROCESS_BACKENDS, SHELL_CI, SHELL_RICH_CI, shellCiOf, type HostReads, type HostReadsBasis, type HostReadsOptions } from './host/host-reads.js';
export type { GithubApi } from './host/github-api.js';
export { BITBUCKET_PAGE_LENGTHS, BITBUCKET_REQUEST_PAGELEN, listingPagingFor, walkToLimit } from './host/listing-paging.js';
export { hostFixture, type HostFixture } from './host/host-fixture.js';

// THE TRACKER'S TWO CONNECTORS, and they are two rather than one with a branch:
// each holds its own account, its own token and its own window, and neither
// ever sees the other's. `trackerNone` beside them is not a fixture — it is the
// default configuration, a repository whose plans ARE the tracker.
export { trackerGithub } from './tracker/tracker-github.js';
export { trackerJira } from './tracker/tracker-jira.js';
export { trackerReadsFor, type TrackerReads, type TrackerReadsOptions } from './tracker/tracker-transport.js';
export type { JiraInProcess } from './tracker/tracker-jira.js';
export { trackerNone } from './tracker/tracker-none.js';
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
} from './tracker/tracker-resolve.js';
export { trackerFixture, type TrackerFixture } from './tracker/tracker-fixture.js';

// THE NOTIFIER'S ONE ADAPTER AND ITS `none`, following the tracker's shape:
// `notifierNone` is not a fixture, it is the default configuration a
// repository with no `Notify command` runs under.
export { notifierCommand, NOTIFY_MESSAGE_ENV } from './notifier/notifier-command.js';
export { notifierNone } from './notifier/notifier-none.js';
export { notifierFixture, type NotifierFixture } from './notifier/notifier-fixture.js';

// THE BUILD PIPELINE'S CONNECTORS, and the same rule holds: each owns its own
// account, token and window. `buildNone` beside them is not a fixture — it is a
// repository that declared no CI, and an unaskable CI is a different fact from
// an empty run list.
export { buildActions } from './build/build-actions.js';
export { buildNone } from './build/build-none.js';
export { buildFor, buildShell } from './build/build-resolve.js';
export { buildFixture, type BuildFixture } from './build/build-fixture.js';

// THE AGENT-RUN CONNECTOR'S FIXTURE. The SDK and `command` adapters arrive
// in slice 2; this slice ships the port and a fixture, with no SDK dependency.
export {
  agentRunFixture,
  type AgentRunFixture,
  type AgentRunAnswer,
} from './agent-run/agent-run-fixture.js';

export { budgetFile, BUDGET_HOME_ENV, CALLER_ENV, type BudgetFileOptions } from './budget/budget-file.js';
export { budgetAccount, type BudgetAccountOptions } from './budget/budget-account.js';

export {
  sliceSpendFile,
  transcriptDirFor,
  SLICE_SPEND_HOME_ENV,
  TRANSCRIPT_HOME_ENV,
  type SliceSpendFileOptions,
} from './slice-spend/slice-spend-file.js';
export { budgetFixture, type BudgetFixture } from './budget/budget-fixture.js';

export {
  refusedSlicesFile,
  REFUSED_SLICES_HOME_ENV,
  type RefusedSlicesFileOptions,
} from './refused-slices/refused-slices-file.js';
export { refusedSlicesFixture, type RefusedSlicesFixture } from './refused-slices/refused-slices-fixture.js';
export { refusedRetriesFile, type RefusedRetriesFileOptions } from './refused-retries/refused-retries-file.js';
export { refusedRetriesFixture, type RefusedRetriesFixture } from './refused-retries/refused-retries-fixture.js';

export { stateSyncFile, STATE_SYNC_HOME_ENV, type StateSyncFileOptions } from './state-sync-record/state-sync-file.js';

export {
  freshAgentRecordFile,
  decodeFreshAgentRow,
  FRESH_AGENT_RECORD_HOME_ENV,
  type FreshAgentRecordFileOptions,
} from './fresh-agent-record/fresh-agent-record-file.js';

export {
  runLogFile,
  decodeRunLogLine,
  RUN_LOG_HOME_ENV,
  type RunLogFileOptions,
} from './run-log/run-log-file.js';
export { runLogFixture, type RunLogFixture } from './run-log/run-log-fixture.js';

export {
  endingAskRecordFile,
  decodeEndingAskRow,
  ENDING_ASK_RECORD_HOME_ENV,
  type EndingAskRecordFileOptions,
} from './ending-ask-record/ending-ask-record-file.js';

export {
  answerRecordFile,
  decodeAnswerRow,
  ANSWER_RECORD_HOME_ENV,
  type AnswerRecordFileOptions,
} from './answer-record/answer-record-file.js';

export { slotsFile, SLOTS_HOME_ENV, type SlotsFileOptions } from './slots/slots-file.js';

// THE PR STORE'S FILE ADAPTER. One file per connector under the COMMON git
// dir's `.plot/state/index/`, so every dispatch worktree of one repository
// reads the store the reaper cannot delete.
export {
  prIndexFile,
  connectorFile,
  PR_INDEX_HOME_ENV,
  type PrIndexFileOptions,
} from './pr-index/pr-index-file.js';

// THE FOREIGN PR STORE'S FILE ADAPTER. One file beside the PR store, holding
// the MERGED answers of PRs in other repositories that live plans name.
export {
  foreignPrIndexFile,
  type ForeignPrIndexFileOptions,
} from './foreign-pr-index/foreign-pr-index-file.js';

// THE READER LOCK'S FILE ADAPTER. One generation-numbered claim file per
// connector, beside the PR store under the same COMMON git dir's
// `.plot/state/index/`, so the lock and the file it protects share one
// resolution and one symlink-collision fix.
export {
  readerLockFile,
  readerLockIndexDir,
  READER_LOCK_HOME_ENV,
  type ReaderLockFileOptions,
} from './reader-lock/reader-lock-file.js';
export {
  readerLockFixture,
  type ReaderLockFixtureOptions,
} from './reader-lock/reader-lock-fixture.js';

// THE ISSUE STORE'S FILE ADAPTER. One file under the COMMON git dir's
// `.plot/state/index/`, so every dispatch worktree of one repository reads
// the store the reaper cannot delete.
export {
  issueIndexFile,
  ISSUE_INDEX_HOME_ENV,
  type IssueIndexFileOptions,
} from './issue-index/issue-index-file.js';
export { handOffIssueWrite } from './issue-write-spool/hand-off-issue-write.js';
export {
  issueWriteSpoolFile,
  issueWriteSpoolOver,
  ISSUE_WRITE_SPOOL_BYTES,
} from './issue-write-spool/issue-write-spool-file.js';

// THE DEFAULT-BRANCH READING'S FILE ADAPTER. One file under `.plot/state/`,
// written by `plot-fleetd` only.
export {
  baseBranchFile,
  baseBranchNames,
  defaultBranchFile,
  defaultBranchPath,
  removeBaseBranch,
  removeBaseRepair,
} from './default-branch/default-branch-file.js';
export { mainRunBlockingFile, mainRunBlockingPath } from './default-branch/main-run-blocking-file.js';
export { fixerAttemptsFile, fixerAttemptsPath } from './fixer-attempts/fixer-attempts-file.js';
export { ticketRecordFile, ticketRecordPath } from './ticket-record/ticket-record-file.js';
export { ticketPlanRecordFile, ticketPlanRecordPath, ticketPlanRecordStem } from './ticket-plan-record/ticket-plan-record-file.js';
export { shapeRoundRecordFile, shapeRoundRecordPath } from './shape-round-record/shape-round-record-file.js';

// THE REPAIR RECORD'S FILE ADAPTER. One file under `.plot/state/`, local to
// the machine, written by `plot-fleetd` only.
export { baseRepairFile, repairRecordFile, repairRecordPath } from './repair-record/repair-record-file.js';

// THE RELEASE-FINISH RECORD'S FILE ADAPTER. One file per version under
// `.plot/state/release-finish/`, local to the machine, written by the finish.
export { releaseFinishRecordFile, releaseFinishRecordPath } from './release-finish-record/release-finish-record-file.js';

// THE PASSKEY'S FILE ADAPTER. One file under `.plot/state/`, written by the
// board's registration route; the signature check is `node:crypto`.
export { passkeyFile, passkeyPath } from './passkey/passkey-file.js';

// THE FLEET-STOPPED RECORD'S FILE ADAPTER. One file under `.plot/state/`,
// written by `plot-fleetctl.sh --stop` and cleared by `--start`.
export { fleetStoppedFile, fleetStoppedPath } from './fleet-stopped/fleet-stopped-file.js';

// THE WORKER WRAPPER'S RECORDS. The desk files `plot-worker-wrapper.mjs`
// writes about the agent it starts, and the agent start itself.
export { agentStartShell, workerRecordsFile } from './worker-records/worker-records-file.js';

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
} from './fleet-state/fleet-state-file.js';

// THE SUPERVISION REPORT'S FILE ADAPTER. One file under the COMMON git dir's
// `.plot/state/`, written by the daemon each tick and read by the board on
// refresh — the one channel between two processes that shared none.
export {
  supervisionReportFile,
  SUPERVISION_REPORT_HOME_ENV,
  type SupervisionReportFileOptions,
} from './supervision-report/supervision-report-file.js';
export { slotsFixture, type SlotsFixture } from './slots/slots-fixture.js';

// FLEETD'S OWN START RECORD. One file under the COMMON git dir's
// `.plot/state/`, written once at the top of the daemon's `run()` and read by
// `plot-ask.mjs spawner` — the same shape `supervisionReportFile` carries.
export {
  fleetdStartFile,
  FLEETD_START_HOME_ENV,
  type FleetdStartFileOptions,
} from './fleetd-start/fleetd-start-file.js';

// FLEETD'S HEARTBEAT. One file under the repository's `.plot/state/`, replaced
// every `HEARTBEAT_MS` by the daemon's `run()` and read by whoever asks whether
// fleetd is alive.
export { stateHomeAtSync } from './main-checkout.js';
export { stateHomeAt } from './state-home/state-home-git.js';
export { fleetdHeartbeatFile, fleetdHeartbeatIn, fleetdHeartbeatPath, readFleetdHeartbeatSync } from './fleetd-heartbeat/fleetd-heartbeat-file.js';

// THE GATE-NUMBER READER. Resolves which gate a Claude Code session would
// load for a repository and reads its `--spawn-contract` answer; used by both
// the board's status payload and `plot-ask.mjs spawner`.
export { gateContractFile, type GateContractFileOptions } from './gate-contract/gate-contract-file.js';

// THE PLUGIN REGISTRY. Reads Claude Code's `installed_plugins.json` for the
// gate reader above and the plugin-install bundles.
export {
  pluginRegistryFile,
  pluginRootOf,
  type PluginRegistryFileOptions,
} from './plugin-registry/plugin-registry-file.js';

// THE TEMP SWEEP. `plot-reap.sh --sweep-temp --yes`, with the time of the last
// run kept as a marker file's modification time under `.plot/state/`.
export { tempSweepShell, TEMP_SWEEP_MARKER } from './temp-sweep/temp-sweep-shell.js';

export { refsGit } from './refs/refs-git.js';
export { refFilesFs, type RefFiles } from './refs/ref-files-fs.js';
// THE OBJECT READER. fleetd and the board server install one per repository at
// start; `refsGit` reads blobs and trees through it where one is held.
export {
  installObjectsReader,
  objectReaders,
  processObjects,
  type InstallObjectsOptions,
  type ObjectReaders,
  type ObjectsInstall,
} from './refs/object-readers.js';
export { refsRemoteGit, type RunCommand } from './refs/refs-remote-git.js';
export { refsFixture, type RefsFixture } from './refs/refs-fixture.js';

export {
  agentsFs,
  parseManifest,
  firstMarkerLine,
  QUESTION_MAX,
  type AgentsFsOptions,
} from './agents/agents-fs.js';
export {
  agentsFixture,
  agentManifest,
  agentDesk,
  type AgentsFixture,
} from './agents/agents-fixture.js';

export { revertGit } from './revert/revert-git.js';
export { treesGit } from './trees/trees-git.js';
export { treesFixture, type TreesFixture } from './trees/trees-fixture.js';

export { transcriptFs, type TranscriptFsOptions } from './transcript/transcript-fs.js';
export { transcriptFixture, type TranscriptFixture } from './transcript/transcript-fixture.js';

export {
  bindableChannelAddress,
  channelAddressFor,
  type ChannelAddressOptions,
} from './channel/channel-address.js';

export {
  startChannel,
  type ChannelOptions,
  type RunningChannel,
} from './channel/channel-socket.js';

export {
  subscribe,
  subscribeSnapshot,
  findingsIn,
  type SnapshotStateListener,
  type SubscribeSnapshotOptions,
  type SubscribeOptions,
  type Subscribed,
} from './channel/channel-client.js';

export { clockSystem, clockFixed, clockManual } from './clock/clock-system.js';

export { watchFs } from './watch/watch-fs.js';
export { deskFingerprint, readWatchLayout, type WatchLayoutPaths } from './watch/watch-layout-fs.js';

export {
  machineSystem,
  DEFAULT_SAMPLE_BUDGET_MS,
  type MachineSystemOptions,
} from './machine/machine-system.js';

export { processesShell, parseEtime, type ProcessProbes } from './processes/processes-shell.js';
export { processesFiles, readWorkerReadings, readingsLine, processReadingOf } from './processes/processes-files.js';
export { processesTable, parseTable } from './processes/processes-table.js';

// THE PRODUCTION PERFORMER, beside the sandbox one and never replacing it.
// `perform-fs.ts` skips `worker-start`; this reaches the process table, and the
// composition root chooses which world it is in. Exporting both from one barrel
// is the whole substitution the ports exist for.
export { performerShell } from './performer/performer-shell.js';

export { deskMonitorsShell } from './desk-monitors/desk-monitors-shell.js';

export { mergerAppShell } from './merger-app/merger-app-shell.js';
export { mergerAppHeld, mergerKeyStamp, type MergerAppReader } from './merger-app/merger-app-held.js';
export { appKeyShell } from './merger-app/app-key-shell.js';

export { claimReleaseShell } from './claim-release/claim-release-shell.js';

export { writeProbeShell, type WriteProbeShellOptions } from './write-probe/write-probe-shell.js';

export { boundedRunProcess } from './bounded-run/bounded-run-process.js';
export { boundedRunFixture, type BoundedRunFixture } from './bounded-run/bounded-run-fixture.js';

export { verifyRunProcess, type VerifyRunSettings } from './verify-run/verify-run-process.js';
export { verifyRunFixture, type VerifyRunCall, type VerifyRunFixture } from './verify-run/verify-run-fixture.js';

export { deskFs } from './desk/desk-fs.js';
export { deskFixture, deskFixtureCalls, type DeskFixture, type DeskFixtureCalls } from './desk/desk-fixture.js';

export { processExec, type ExecveHost } from './reexec/process-exec.js';

// THE PERSON HOLD'S FILE ADAPTER. One file under `.plot/state/`, local to the
// machine, written by the release-hold and release-hold-lift controllers only.
export { releaseHoldPersonAt, releaseHoldPersonFile, releaseHoldPersonPath } from './release-hold-person/release-hold-person-file.js';

// THE PR HOLD'S FILE ADAPTER. One file per PR under `.plot/state/pr-hold/`, local
// to the machine, written by the pr-hold and pr-hold-lift controllers only.
export { prHoldPersonAt, prHoldPersonDir, prHoldPersonFile } from './pr-hold-person/pr-hold-person-file.js';

// THE ROUTE DECISION'S FILE ADAPTER. One file per PR under `.plot/state/route-decision/`,
// written by the route-decide controller only; fleetd reads it.
export { reviewVerdictFilesAt, routeDecisionAt, routeDecisionDir, routeDecisionFile } from './route-decision/route-decision-file.js';

// THE EDIT HOLD'S FILE ADAPTER. Two files per branch under `.plot/state/edit-hold/`,
// local to the machine. The edit-hold controllers write the person record;
// fleetd reads both and writes neither.
export { editHoldAt, editHoldDir, editHoldFile } from './edit-hold/edit-hold-file.js';

// THE AUTOMATIC RELEASE HOLD'S FILE ADAPTER. One file under `.plot/state/`,
// local to the machine, written by fleetd's merge pass only.
export { releaseHoldAt, releaseHoldFile, releaseHoldPath } from './release-hold/release-hold-file.js';
