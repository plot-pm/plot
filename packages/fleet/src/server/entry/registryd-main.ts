import { scanListingFile } from '@plot-pm/domain/adapters/scan-listing-index/scan-listing-file';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';

import { hostShell, refsGit, buildShell, baseBranchFile, baseBranchNames, defaultBranchFile, baseRepairFile, removeBaseBranch, removeBaseRepair, scriptsShell, scriptsConfigCached, stateHomeAt, treesGit, machineSystem, planStoreShell, planStoreRef, planParserPath, prIndexFile, readerLockFile, issueWriteSpoolOver, runLogFile, fleetStateIn, clockSystem, bindableChannelAddress, fleetdStartFile, fleetdHeartbeatIn, writeProbeShell, appKeyShell, budgetFile, CALLER_ENV, installObjectsReader, hostReadsFor, trackerReadsFor, type HostReads, type TrackerReads } from '@plot-pm/domain/adapters';
import { performerShell } from '@plot-pm/domain/adapters/performer/performer-shell';
import { processesShell } from '@plot-pm/domain/adapters/processes/processes-shell';
import { processesFiles } from '@plot-pm/domain/adapters/processes/processes-files';
import { foreignPrIndexFile } from '@plot-pm/domain/adapters/foreign-pr-index/foreign-pr-index-file';
import { issueIndexFile } from '@plot-pm/domain/adapters/issue-index/issue-index-file';
import { supervisionReportFile } from '@plot-pm/domain/adapters/supervision-report/supervision-report-file';
import { tempSweepShell } from '@plot-pm/domain/adapters/temp-sweep/temp-sweep-shell';
import { notifierCommand } from '@plot-pm/domain/adapters/notifier/notifier-command';
import { notifierNone } from '@plot-pm/domain/adapters/notifier/notifier-none';
import { freshAgentRecordFile } from '@plot-pm/domain/adapters/fresh-agent-record/fresh-agent-record-file';
import { endingAskRecordFile } from '@plot-pm/domain/adapters/ending-ask-record/ending-ask-record-file';
import { refusedSlicesFile } from '@plot-pm/domain/adapters/refused-slices/refused-slices-file';
import { refusedRetriesFile } from '@plot-pm/domain/adapters/refused-retries/refused-retries-file';
import { deskFs } from '@plot-pm/domain/adapters/desk/desk-fs';
import { agentsFs } from '@plot-pm/domain/adapters/agents/agents-fs';
import { watchFs } from '@plot-pm/domain/adapters/watch/watch-fs';
import { deskFingerprint, readWatchLayout } from '@plot-pm/domain/adapters/watch/watch-layout-fs';
import { startChannel, type RunningChannel } from '@plot-pm/domain/adapters/channel/channel-socket';
import { budgetAccount } from '@plot-pm/domain/adapters/budget/budget-account';
import { editHeldOnBranch, indexChange, type PrIndexRow, type ScanPlan } from '@plot-pm/domain';
import { composeJenkins, jenkinsReads, type JenkinsComposition } from '@plot-pm/domain/adapters/build/jenkins-api';
import { HOST_TRANSPORT_ENV, hostTransportLine } from '@plot-pm/domain/rules/host-transport';
import { trackerTransportLine } from '@plot-pm/domain/rules/tracker-transport';
import { probeAppKeysAtStart } from '@plot-pm/domain/workflows/app-key-start-probe';
import { removeStageDirsOnExit } from '@plot-pm/domain/adapters/stage-dirs';
import { unpushedAfterMerge } from '@plot-pm/domain/workflows/unpushed-after-merge';
import { FLEETD_START_VERSION, type FleetdStart } from '@plot-pm/domain/entities/fleetd-start';
import { SPAWN_CONTRACT } from '@plot-pm/domain/rules/spawn-contract';
import type { ProbePrompt, WriteProbe } from '@plot-pm/domain/ports/write-probe';
import {
  type WriteProbeHeld,
  type WriteProbeReading,
  writeProbeBackoff,
  writeProbeCombined,
  writeProbeNeeded,
  writeProbeNextAt,
  writeProbeOutcome,
  writeProbeResultReading,
  writeProbeRetryNote,
  writeProbeReusable,
} from '@plot-pm/domain/rules/write-probe';
import type { Notifier } from '@plot-pm/domain/ports/notifier';
import type { Clock } from '@plot-pm/domain/ports/clock';
import type { Watch } from '@plot-pm/domain/ports/watch';
import { processAnswers } from '@plot-pm/domain/adapters/git-dirs/git-dirs';
import { readRefSnapshot } from '@plot-pm/domain/workflows/plan-walk-cache';
import { readBrief } from '@plot-pm/domain/workflows/brief-ref';
import { readSliceBase } from '@plot-pm/domain/workflows/slice-base-reader';
import { briefPath } from '@plot-pm/domain/rules/brief-path';
import { startWatchSet, type RunningWatchSet } from '../../shared/watch-set.ts';
import { startSafetyNet } from '../../shared/safety-net.ts';
import { tickWake } from '../../shared/tick-wake.ts';
import type { SliceRefusal, RefusedSliceRecord } from '@plot-pm/domain/ports/refused-slices';
import type { RefusedRetryMarks } from '@plot-pm/domain/ports/refused-retries';
import { refusedRetryDue } from '@plot-pm/domain/rules/refused-retry';
import type { NotifyWrite, IdleNotifyWrite, UnblockWrite } from '@plot-pm/domain/workflows/decision';
import {
  parseQuestionEscalation,
  DEFAULT_QUESTION_ESCALATION,
} from '@plot-pm/domain/rules/question-escalation';
import {
  parseSliceIdleAfter,
  DEFAULT_SLICE_IDLE_AFTER,
  idleEpisodeKey,
  sliceIdle,
} from '@plot-pm/domain/rules/slice-idle';
import type { SliceIdleReading } from '@plot-pm/domain/rules/slice-idle';
import { MERGE_REASK_MS, mergeReadingReusable } from '@plot-pm/domain/rules/merge-reading';
import type { MergeHeld } from '@plot-pm/domain/rules/merge-reading';
import { encodeNotifiedOutcome } from '@plot-pm/domain/rules/notified-sent-at';
import type { TempSweep } from '@plot-pm/domain/ports/temp-sweep';
import { tempSweepDue } from '@plot-pm/domain/rules/temp-sweep';
import { headroomFor } from '@plot-pm/domain/entities/machine';
import type { FleetCap } from '@plot-pm/domain/workflows/assign';
import type { Performer } from '@plot-pm/domain/ports/performer';
import type { Host, MergedAnswer, PrListingRow } from '@plot-pm/domain/ports/host';
import { earliestDeadline, ISSUE_REFRESH_MS, nextDeadline, PR_READ_BEAT_MS, settledRed, type NextDeadline } from '@plot-pm/domain';
import type { FleetdLoop, HeldSlice, PortResult, StateHome, StateHomeAnswer } from '@plot-pm/domain';
import { stateHomeOfOpts } from '../../shared/action-log.ts';
import { editHoldReader, type EditHoldReader } from '../../shared/edit-hold-read.ts';
import { refusalReleaseHint } from '../../shared/dispatch-command.ts';
import { answered, failed } from '@plot-pm/domain';
import { agentFindingsOver } from '../../shared/agent-findings.ts';
import { startFleetdHeartbeat, supervisedFrom, trackBridgeWrites } from '../../shared/fleetd-heartbeat.ts';
import { deskDead, type DeskDeadAnswer } from '@plot-pm/domain/rules/desk-dead';
import type { Processes } from '@plot-pm/domain/ports/processes';
import { landed, type LandedAnswer } from '@plot-pm/domain/rules/landed';
import {
  indexMergedHeads,
  indexSettledMergedHeads,
  mergedSetWindowFor,
  reusedBranchNames,
  sinceWatermark,
  viewLanded,
} from '@plot-pm/domain/rules/known-pr';
import { checkNamesOf, checksWaitMsOf, defaultBranchRed, mainRepairBoundMsOf, workflowOfCheck } from '@plot-pm/domain/rules/default-branch';
import type { PrIndexStore } from '@plot-pm/domain/ports/pr-index';
import type { Refs } from '@plot-pm/domain/ports/refs';
import type { Trees } from '@plot-pm/domain/ports/trees';
import type { PlanRecord, PlanStore } from '@plot-pm/domain/ports/plan-store';
import { planningCloneGit, type PlanningCloneReader } from '@plot-pm/domain/adapters/plan-store/planning-clone-git';
import {
  chooseSprintPlans,
  sprintPlanReads,
  SPRINT_BRANCH_PREFIX,
  type BasedPlan,
} from '@plot-pm/domain/rules/slice-base';
import type { FreshAgentRecordStore } from '@plot-pm/domain/ports/fresh-agent-record';
import type { EndingAskRecordStore } from '@plot-pm/domain/ports/ending-ask-record';
import type { RunLog } from '@plot-pm/domain/ports/run-log';
import { ENDING_FILENAME } from '@plot-pm/domain/entities/ending';
import { answerRecordFile } from '@plot-pm/domain/adapters/answer-record/answer-record-file';
import { mergeSubjectForms } from '@plot-pm/domain/adapters/host/merge-subjects';
import { mergedBySubject } from '@plot-pm/domain/rules/merge-subject';
import { ownerOfRemote } from '@plot-pm/domain/rules/remote-owner';
import type { DeskMergeReading, PlanBranchLine } from '@plot-pm/domain/rules/gates';
import { agentRunCommand } from '@plot-pm/domain/adapters/agent-run/agent-run-command';
import { boundedRunProcess } from '@plot-pm/domain/adapters/bounded-run/bounded-run-process';
import { roleCommand, type RoleAgentRef } from '@plot-pm/domain/rules/role-command';
import { UNBLOCKER_BOUND_SECONDS } from '@plot-pm/domain/rules/unblocker-due';
import type { AgentRun } from '@plot-pm/domain/ports/agent-run';

import { parseManifest, AGENT_MANIFEST_DIR, AGENT_MANIFEST_DIR_KEY, type AgentEntry } from '../../shared/registry.ts';
import { fleetPrs, fleetScan, startFleetClock } from '../../shared/fleet-clock.ts';
import { foreignPrWorld } from '../../shared/foreign-pr-refresh.ts';
import { foreignMergedOf, namedForeignPrsOf, prIndexRowsOf, recordedPrNumbersOf, storeReadTimesOf, type NamedForeignPrsPorts } from '../../shared/walk-index.ts';
import { recordedPrWorld } from '../../shared/recorded-pr-refresh.ts';
import { repoOfRemote } from '@plot-pm/domain/rules/slice-foreign-repo';
import { stateSyncStampOf, stateSyncTick } from '../../shared/state-sync-tick.ts';
import { escalationPostWorldFor, postEscalation } from '../../shared/escalation-post.ts';
import { fleetAutoWrites } from '../../shared/auto-writes.ts';
import { heldPlanNames, planLinesFor, readPlanLines } from '../../shared/plan-lines.ts';
import type { ConversationHolds, NotOpenHolds } from '../../shared/auto-merge.ts';
import { verifyingCount } from '../../shared/auto-verify.ts';
import { specRunningCount } from '../../shared/auto-design.ts';
import { boundSecondsOf, boundSecondsOfKey, pidAlive } from '../../shared/fleet-run.ts';
import { readAutoReview, REVIEW_BOUND_MS } from '../../shared/auto-review.ts';
import { releaseLine, releaseTick } from '../../shared/release-tick.ts';
import { repairStartWorldOf } from '../../shared/repair-start-world.ts';
import { repairStartTick } from '../../shared/repair-start.ts';
import { repairRevertTick } from '../../shared/revert-start.ts';
import { revertWorldOf } from '../../shared/revert-start-world.ts';
import { releasePortsFor } from '../../shared/release-world.ts';
import { detachedNode } from '@plot-pm/domain/adapters/detached/detached-node';
import { runDeskRelay } from '../../shared/desk-relay.ts';
import { runIndexMonitor, sliceBranchesAtTip, sliceBranchesOf } from '../../shared/index-monitor.ts';
import { fleetIssues, fleetIssueWrites, freshIssueState, issueGateOf } from '../../shared/issue-refresh.ts';
import { freshPrState, withHostSlot } from '../../shared/pr-refresh.ts';
import { refreshOnChange, refreshWithBases } from '../../shared/default-branch-refresh.ts';
import { defaultBranchWorldFor, tipMovedFor } from '../../shared/default-branch-world.ts';
import { createSnapshotHolder, failUnread, readOf, registryEntryOf, type RecordReading, type SnapshotHolder } from '../../shared/snapshot-fill.ts';
import type { RegistryEntry, RepoSnapshot } from '@plot-pm/domain/entities/snapshot';
import { freshScanState, planDirectory } from '../../shared/fleet-scan.ts';
import { budgetSpendReader, type SpendReader } from '../../shared/spend-reader.ts';
import { readFleetSettings } from '../../shared/fleet-settings-store.ts';
import { readConfigAsync } from '../../shared/config-reader.ts';
import { sliceAgentOf } from '../../shared/slice-agent.ts';
import { startPromptOf, type StartPromptReadings } from '../../shared/probe-prompt.ts';
import { answer as promptAnswer } from './prompt.ts';
import { markerReading, markerText } from '../../shared/worker-question.ts';
import { mainCheckout } from '../../shared/main-checkout.ts';
import { deskDeadFromWorkerState } from '../../shared/auto-fixer.ts';
import { roleFilesAt } from '../../shared/role-files.ts';
import {
  appendEscalation,
  escalationMemory,
  escalationsPath,
  readEscalations,
  recordedRungsFor,
  rememberEscalation,
  type EscalationMemory,
} from '../../shared/escalations.ts';
import {
  fileOrNull,
  worldFrom,
  type SupervisorWorld,
  type TreeReading,
} from '../../shared/supervisor.ts';
import type { QueueWorld, HandOverWorld, MergedListing } from '../../shared/queue-reading.ts';
import {
  tick,
  tickLine,
  unclaimedLines,
  freshAgentCandidateTrees,
  killedWorkerEndings,
  type KilledWorkerReads,
  readFreshAgentCandidates,
  freshAgentDecisions,
  applyFreshAgentDecisions,
  freshAgentLines,
  nothingDoneCandidateTrees,
  readNothingDoneCandidates,
  nothingDoneDecisions,
  prOpenReading,
  prMergedReading,
  applyNothingDoneDecisions,
  nothingDoneLines,
  type FreshAgentPorts,
  type FreshAgentAskReads,
  type PathChangedAt,
  type FreshAgentApplied,
  type NothingDoneApplied,
  TICK_INTERVAL_MS,
  type TickReport,
  type TickSpend,
  type EscalationWorld,
  type SliceIdleReader,
  type UnblockWorld,
  type UnblockPorts,
  type applyUnblockDecisions,
  unblockApplier,
  unblockLines,
} from './registryd.ts';
import { gatherReadingsAndRelease } from '../../shared/release-claim-reader.ts';
import type { CommitReading } from '@plot-pm/domain/rules/sample';
import type { PrOpenReading } from '@plot-pm/domain/rules/ending-action';
import { loopSpendPerHour, type LoopSpend } from '@plot-pm/domain/rules/cadence';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import type { Scripts } from '@plot-pm/domain/ports/scripts';
import {
  QUEUE_HOLDS,
  handOverCheck,
  HAND_OVER_MAX_AGE_MS,
  type MergedSetPlainReason,
  type QueueHold,
} from '@plot-pm/domain/rules/queue';
import {
  SUPERVISION_REPORT_VERSION,
  type SupervisionReport,
} from '@plot-pm/domain/entities/supervision-report';
import type { SupervisionReportStore } from '@plot-pm/domain/ports/supervision-report';
import { logDir, processLog, truncateInherited } from '../../shared/process-log.ts';
import { readConfig } from '../../shared/config-reader.ts';
import { continueOnDesk, deskTranscriptHandles, type DeskContinuation, type DeskContinuationInput } from '../../shared/continuation.ts';
import { recordRoleSessions } from '../../shared/role-sessions.ts';
import { readDeskLoop } from '../../shared/desk-loop.ts';
import { warnOncePerPass } from '../../shared/warn-once.ts';
import type { Desk } from '@plot-pm/domain/ports/desk';
import { randomUUID } from 'node:crypto';
import type { Agents } from '@plot-pm/domain/ports/agents';
import { readChangesetsUse } from '@plot-pm/domain/workflows/agent-findings';

/**
 * `plot-fleetd` — the supervisor, one per repository.
 *
 * ```
 * node skills/plot/scripts/board/plot-fleetd.mjs           # loop
 * node skills/plot/scripts/board/plot-fleetd.mjs --once    # one tick
 * node skills/plot/scripts/board/plot-fleetd.mjs --dry-run # decide, write nothing
 * node skills/plot/scripts/board/plot-fleetd.mjs --start-agents  # and start them
 * node skills/plot/scripts/board/plot-fleetd.mjs --sweep-temp    # and sweep temp paths hourly
 * ```
 *
 * **A FIFTH artifact rather than a flag on the board's.** `index.ts` binds a
 * port at import time, so a daemon flag on it would mean a supervisor that also
 * serves a web page — and the two have different lifetimes, different failure
 * modes and different owners. `launchd`/`systemd` keeps this one alive; nothing
 * keeps the board alive.
 *
 * **It supervises the agents THIS repository registered, and only those.**
 * Settled in the plan: a daemon can act only on desks it can reach, because a
 * local `kill` reaches a local pid and reaping a worktree requires the worktree.
 * An agent dispatched from another machine dies unsupervised by this daemon, and
 * that cost is stated rather than hidden. Where several checkouts share one
 * `Agent registry` directory, sharing widens what is SEEN and never what can be
 * DONE.
 *
 * **DECIDING IS THE DEFAULT AND PERFORMING IS OPT-IN.** The tick names every
 * write and makes none; applying them is the performer's job, and this artifact
 * owns exactly one of them. `--start-agents` lets it start free agents for a
 * queue nothing can take — the last link in *dispatch queues, registry matches,
 * an agent takes it*, which had no starter at all until 2026-09-05. Every other
 * write the tick names is still decided and not performed, and a run without the
 * flag changes nothing on the machine.
 *
 * ```
 * node skills/plot/scripts/board/plot-fleetd.mjs --once --start-agents
 * ```
 */

/**
 * How many forks the headroom reading times.
 *
 * The same five `machine-reading.ts` takes. The board and the daemon ask one
 * machine on overlapping cadences, and two sample counts would let them reach
 * different verdicts about it in the same second.
 */
const MACHINE_SAMPLES = 5;

/**
 * The absolute path of the artifact this process runs: `plot-fleetd.mjs` in the
 * directory the entry point resolved as its own. A plugin-installed repository
 * holds no `skills/plot/`, so a path relative to the repository root names no
 * file there.
 *
 * @param here - the directory of the running artifact.
 * @returns the artifact's absolute path.
 */
export const fleetdBundlePath = (here: string): string => join(here, 'plot-fleetd.mjs');

/**
 * Chooses the Jenkins transport for a repository, once, at start.
 *
 * A repository whose `CI` is not `jenkins` has none and answers null. With
 * `PLOT_HOST_TRANSPORT=shell` the shell stays and the reason is logged. Any
 * other repository composes the in-process client, which logs the credential
 * source or the reason the shell stays.
 *
 * @param declaredCi - the `CI` config value.
 * @param env - reads the transport switch.
 * @param instance - reads the Jenkins instance.
 * @param warn - receives the log lines, each ending in a newline.
 * @param compose - builds the composition; defaults to {@link composeJenkins}.
 * @returns the composition, or null where the repository does not use Jenkins.
 */
export const jenkinsTransportOf = async (
  declaredCi: string,
  env: Readonly<Record<string, string | undefined>>,
  instance: () => Promise<string>,
  warn: (line: string) => void,
  compose: typeof composeJenkins = composeJenkins,
): Promise<JenkinsComposition | null> => {
  if (declaredCi.trim().toLowerCase() !== 'jenkins') return null;
  if (env[HOST_TRANSPORT_ENV] === 'shell') {
    const reason = `${HOST_TRANSPORT_ENV}=shell`;
    warn(`plot-fleetd: Jenkins reads stay on the shell: ${reason}\n`);
    return { kind: 'shell', reason };
  }
  return compose({ instance: await instance() }, (line) => warn(`plot-fleetd: ${line}\n`))();
};

/**
 * Appends the Jenkins transport to the host transport's reason, so the start line and the status line name both.
 *
 * @param choice - the host transport choice.
 * @param jenkins - the Jenkins composition, or null where the repository does not use Jenkins.
 * @returns the choice, with its reason extended where Jenkins is in use.
 */
export const withJenkinsTransport = <C extends { readonly reason: string }>(choice: C, jenkins: JenkinsComposition | null): C =>
  jenkins === null
    ? choice
    : {
        ...choice,
        reason: `${choice.reason}; Jenkins reads: ${
          jenkins.kind === 'in-process' ? `in-process (credentials from ${jenkins.dir ?? 'the environment'})` : `shell (${jenkins.reason})`
        }`,
      };

/**
 * The record {@link run} writes to `fleetd-start.json` at its own start, or null
 * where the running artifact cannot be hashed.
 *
 * @param repoRoot - the checkout supervised; `git` runs there.
 * @param here - the directory of the running artifact.
 * @param scriptsDir - where the plot helper scripts sit.
 * @param pid - this process's id.
 * @param now - the start time, epoch milliseconds.
 * @returns the start record, or null when `git hash-object` fails on the artifact.
 */
export const fleetdStartRecord = (
  repoRoot: string,
  here: string,
  scriptsDir: string,
  pid: number,
  now: number,
): FleetdStart | null => {
  const bundlePath = fleetdBundlePath(here);
  const hashed = refsGit({ repoRoot, scriptDir: scriptsDir }).hashFilesSync([bundlePath]);
  const bundleHash = hashed.ok ? hashed.value.get(bundlePath) ?? null : null;
  return bundleHash === null
    ? null
    : { v: FLEETD_START_VERSION, pid, startedAt: now, spawnContract: SPAWN_CONTRACT, bundlePath, bundleHash };
};

/** Where the plot helper scripts sit, relative to this artifact. */
const scriptsDirFor = (here: string): string =>
  process.env.PLOT_SCRIPTS_DIR ?? join(here, '..');

/** What this process was asked to do. */
export interface DaemonArgs {
  /** Run one tick and exit, rather than looping. */
  once: boolean;
  /** How many agents one tick may act on; 0 for no bound. */
  max: number;
  /** How long to wait between ticks. */
  intervalMs: number;
  /**
   * Whether this daemon may START agents, rather than only deciding to.
   *
   * **OFF BY DEFAULT, AND THAT IS THE WHOLE FLAG.** Every other write this tick
   * names is still the performer's to apply and this artifact applies none; this
   * one starts detached processes that outlive the daemon, so it is the first
   * thing here that changes a machine. Making it opt-in keeps the documented
   * property — *the tick decides and performs nothing* — true of every run that
   * did not ask for the exception, including a `--once` an operator types to see
   * what the supervisor thinks.
   */
  startAgents: boolean;
  /**
   * Whether this daemon may run the temp sweep, at most once an hour.
   *
   * Off by default, like `startAgents`: it removes files, so a run that did
   * not ask for it still decides and performs nothing.
   */
  sweepTemp: boolean;
}

/**
 * Parses the daemon's arguments.
 *
 * `--dry-run` is ACCEPTED AND IGNORED rather than rejected: the tick performs
 * nothing, so a dry run is what every run already is. Refusing the flag would
 * make an operator think it changed something; refusing to name it would make
 * them think it was not considered.
 *
 * **IT STAYS ACCEPTED-AND-IGNORED NOW THAT `--start-agents` EXISTS**, because
 * the two are not opposites: `--dry-run` describes a run that writes nothing,
 * which is still what a run without `--start-agents` is. Making it refuse the
 * pair would be a third state to reason about for no behaviour nobody can
 * already express by leaving the other flag off.
 *
 * @param argv - the arguments after the script name.
 * @returns what to do, or null when an argument is not one this takes.
 */
export const argsFrom = (argv: readonly string[]): DaemonArgs | null => {
  const args: DaemonArgs = {
    once: false,
    max: 0,
    intervalMs: TICK_INTERVAL_MS,
    startAgents: false,
    sweepTemp: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--once') args.once = true;
    else if (arg === '--start-agents') args.startAgents = true;
    else if (arg === '--sweep-temp') args.sweepTemp = true;
    else if (arg === '--dry-run') continue;
    else if (arg === '--max') {
      const value = Number(argv[++i]);
      if (!Number.isInteger(value) || value < 0) return null;
      args.max = value;
    } else if (arg === '--interval') {
      const value = Number(argv[++i]);
      if (!Number.isFinite(value) || value <= 0) return null;
      args.intervalMs = value * 1000;
    } else return null;
  }
  return args;
};

/**
 * Where this repository's registry is.
 *
 * Read from the `Agent registry` config key rather than assumed, because the key
 * exists precisely so several checkouts may share one directory — and on this
 * estate they do. A daemon reading `.plot/agents` inside a worktree finds it
 * empty while every manifest sits in the configured one, which would make a
 * supervisor that supervises nothing look like a supervisor with nothing to do.
 *
 * @param repoRoot - the repository root.
 * @param scriptsDir - where the helper scripts are.
 * @returns the registry directory, absolute.
 */
export const registryDirFor = (repoRoot: string, scriptsDir: string): string => {
  const answer = scriptsShell({ repoRoot, scriptDir: scriptsDir }).configSync(
    AGENT_MANIFEST_DIR_KEY,
    AGENT_MANIFEST_DIR,
  );
  const configured = (answer.ok ? answer.value : AGENT_MANIFEST_DIR).trim() || AGENT_MANIFEST_DIR;
  return isAbsolute(configured) ? configured : join(repoRoot, configured);
};

/**
 * How many unparseable manifests a looping tick names before it counts the
 * rest.
 *
 * **THIS EMITTER IS PROPORTIONAL TO THE REGISTRY, NOT THE ESTATE**, and it
 * wrote zero bytes of the 69 MB log that prompted the cap — no manifest was
 * unparseable. It was found by enumerating every emitter rather than by
 * measuring output, and one malformed file in the registry makes it a
 * permanent per-tick line for as long as the file sits there.
 */
const NAMED_BAD_MANIFESTS = 3;

/**
 * Reads every manifest in the registry.
 *
 * A manifest that does not parse is SKIPPED rather than refusing the tick: one
 * unreadable file must not stop a supervisor from picking up every other agent,
 * and the file is reported so it is not silently ignored.
 *
 * **A LOOPING TICK CAPS THE REPORT RATHER THAN DROPPING IT.** The held and
 * unclaimed blocks may go quiet on the loop because their counts survive on the
 * summary line; this line has no count anywhere else, and a broken manifest
 * that reports nothing is the silent skip the paragraph above refuses. So the
 * loop names three files and counts the rest, which follows the registry no
 * further however many break.
 *
 * @param dir - the registry directory.
 * @param warn - where to report a manifest that did not parse.
 * @param looping - whether this is the looping daemon rather than `--once`.
 *   Defaults to `--once`'s full report, so a caller that says nothing gets
 *   every name.
 * @param record - records the `registry` reading: the manifests read, or none
 *   where the directory is absent. A manifest that does not parse is left
 *   out, as it is from the result. It adds no read.
 * @returns the agents the registry declares, in directory order.
 */
export const readRegistry = async (
  dir: string,
  warn: (s: string) => void = (s) => process.stderr.write(s),
  looping = false,
  record?: RecordReading,
): Promise<readonly AgentEntry[]> => {
  let names: string[];
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith('.json')).sort();
  } catch {
    // NO REGISTRY IS NOT AN ERROR. A repository that has dispatched nothing has
    // no directory, and a supervisor over no agents is a supervisor with
    // nothing to do rather than a broken one.
    record?.('registry', readOf([]));
    return [];
  }
  const entries: AgentEntry[] = [];
  const declared: RegistryEntry[] = [];
  let skipped = 0;
  for (const name of names) {
    const text = await readFile(join(dir, name), 'utf8').catch(() => null);
    const entry = text === null ? null : parseManifest(text);
    if (entry === null) {
      skipped += 1;
      if (!looping || skipped <= NAMED_BAD_MANIFESTS) {
        warn(`plot-fleetd: ${name} is not a manifest this parse understands — skipped\n`);
      }
      continue;
    }
    entries.push(entry);
    declared.push(registryEntryOf(entry, text ?? ""));
  }
  record?.('registry', readOf(declared));
  const unnamed = skipped - NAMED_BAD_MANIFESTS;
  if (looping && unnamed > 0) {
    warn(`plot-fleetd: … and ${unnamed} more manifests this parse does not understand\n`);
  }
  return entries;
};

/**
 * How many host calls the current tick has made.
 *
 * It counts the host calls the two worlds, the fresh-agent step's ports and
 * the nothing-done step's `prOpen` port make in the fleetd process, one per
 * call, including the readings a release either step triggers through
 * `releaseClaimOf` gathers in this process. The `plot-dispatch.sh --release`
 * that release runs is a child process, and its own host calls (`pr-state`,
 * `pr-merged`) reach no tally. The loop reads it for `spendForTick`
 * directly after that reading, then zeroes it — NOT at the top of the tick,
 * because the fresh-agent and nothing-done steps run after the spend reading
 * and would otherwise add calls a reset-at-top wipes before the next tick's
 * own reading sees them. A tick whose `runTick` throws resets it in the
 * catch instead, so its partial calls do not carry into the tick that
 * follows. It carries nothing into the next tick and no decision reads it:
 * it exists to put this tick's own spend on the tick line.
 */
export interface HostTally {
  calls: number;
}

/**
 * The account's observed request rate, read from the budget record.
 *
 * Asked of `plot-host.sh spend-rate` through the scripts adapter. That op
 * reads a file every spender appends to and asks no host, so reading it
 * costs no request.
 *
 * @param scripts - the adapter that runs `plot-host.sh`.
 * @returns requests per hour, or null for no evidence: a failed or unaskable
 *   call, unparseable output, or a record with no span to divide by.
 */
export const accountRate = async (scripts: Pick<Scripts, 'hostSaid'>): Promise<number | null> => {
  try {
    const said = await scripts.hostSaid(['spend-rate']);
    if (said.answer !== 'answered') return null;
    const parsed: unknown = JSON.parse(said.stdout);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const perHour = (parsed as { perHour?: unknown }).perHour;
    return typeof perHour === 'number' && Number.isFinite(perHour) ? perHour : null;
  } catch {
    return null;
  }
};

/**
 * What the account spends beside what each fleetd loop spent, for the tick line.
 *
 * @param scripts - the adapter that runs `plot-host.sh`.
 * @param loops - each loop's own call count and interval — the tick, the
 *   scan, the PR reader, and the issue reader, each on its own cadence.
 * @param spend - reads the account's spend in process; absent, `plot-host.sh spend-rate` is asked.
 * @returns the account's rate and each loop's own rate at its own calls.
 */
export const spendForTick = async (
  scripts: Pick<Scripts, 'hostSaid'>,
  loops: readonly LoopSpend[],
  spend?: SpendReader,
): Promise<TickSpend> => ({
  accountPerHour: spend === undefined ? await accountRate(scripts) : ((await spend())?.perHour ?? null),
  perLoop: loopSpendPerHour(loops),
});

/** The host calls each loop made since its tally was last reset. */
export interface LoopCalls {
  tick: number;
  scan: number;
  prReader: number;
  issueReader: number;
}

/**
 * Each loop's calls with the window they accrued over.
 *
 * @param calls - the calls each loop made since its tally was last reset.
 * @param tickWindowMs - the time since the tick's tally was last reset.
 * @param backgroundWindowMs - the time since the last spend reading, for the three background loops.
 * @returns one {@link LoopSpend} per loop: `tick`, `scan`, `pr-reader`, `issue-reader`.
 */
export const loopSpends = (calls: LoopCalls, tickWindowMs: number, backgroundWindowMs: number): readonly LoopSpend[] => [
  { name: 'tick', calls: calls.tick, intervalMs: tickWindowMs },
  { name: 'scan', calls: calls.scan, intervalMs: backgroundWindowMs },
  { name: 'pr-reader', calls: calls.prReader, intervalMs: backgroundWindowMs },
  { name: 'issue-reader', calls: calls.issueReader, intervalMs: backgroundWindowMs },
];

/**
 * The host's merge answer for a branch, asked at most once per tick and held
 * across ticks.
 *
 * The supervisor world and the queue world ask the same question about the
 * same branch: `merge` for every registered agent, and `sliceHasMerged` for
 * every agent with a branch. Both read through one memo, so a busy agent costs
 * one host call per tick rather than two. A branch the PR index settles as
 * merged ({@link indexSettledMergedHeads}) is answered `merged` with no host
 * call. Every other branch answers from the reading the memo holds where
 * {@link mergeReadingReusable} reuses it, and otherwise asks the host.
 */
export interface MergeMemo {
  /**
   * The raw port answer for `branch`. The first call in a tick reads the index,
   * then the held reading, then the host; every later call in the same tick
   * shares that call's Promise.
   */
  ask(branch: string): Promise<PortResult<MergedAnswer>>;
  /**
   * Forgets the tick's answers and the index read, so the next tick reads the
   * index again. The held readings survive.
   */
  clear(): void;
}

/**
 * Builds a {@link MergeMemo} over a host.
 *
 * The memo holds the PROMISE within a tick, so two concurrent readers share one
 * call, and the RAW `PortResult`, so each consumer still derives its own word
 * from a failed call. Across ticks it holds one {@link MergeHeld} reading per
 * branch: a `merged` reading at any age, a `not-merged` or unanswered one for
 * {@link MERGE_REASK_MS}. A held unanswered reading is answered as a `failed`
 * result, so no consumer reads it as `not-merged`. A branch the index settles
 * as merged is answered `merged` with no call and leaves no held reading. The
 * name is settled by its merged PR because a slice claim refuses a name that
 * already has a merged PR (`branch-merged-before`), so a merged name is never
 * claimed again.
 *
 * A reused name holds: where a slice of a Draft, Design or Approved plan names
 * a branch that another plan's slice also names (`reusedBranchNames`), a
 * merged answer may be the other plan's PR. The memo answers such a branch as
 * a `failed` result named `held: branch-name-reused` where the index settles
 * it, with no host call, and turns a host's `merged` answer into the same
 * result. Every consumer reads a failed result as no answer, so the reaper
 * keeps the desk.
 *
 * @param host - the host to ask.
 * @param settled - reads the heads the PR index settles as merged; read once
 *   per tick, on the first `ask` after a `clear`. A failed read answers the
 *   empty set, so every branch goes to the held reading or the host.
 * @param now - the wall clock, epoch milliseconds, that dates each held
 *   reading and that {@link mergeReadingReusable} reads.
 * @param reused - reads the branch names two plans' slices share; read once
 *   per tick, on the first `ask` after a `clear`. A failed read answers the
 *   empty set.
 * @returns a memo that holds nothing until its first `ask`.
 */
export const mergeMemoOver = (
  host: Pick<Host, 'prMerged'>,
  settled: () => Promise<ReadonlySet<string>> = async () => new Set(),
  now: () => number = Date.now,
  reused: () => Promise<ReadonlySet<string>> = async () => new Set(),
): MergeMemo => {
  let asked = new Map<string, Promise<PortResult<MergedAnswer>>>();
  let heads: Promise<ReadonlySet<string>> | undefined;
  let shared: Promise<ReadonlySet<string>> | undefined;
  const heldReused = failed<MergedAnswer>('held: branch-name-reused');
  const held = new Map<string, MergeHeld>();
  const fromHeld = (reading: MergeHeld['reading']): PortResult<MergedAnswer> =>
    reading === 'unanswerable' ? failed<MergedAnswer>('held: the host gave no answer') : answered<MergedAnswer>(reading);
  const readingOf = async (branch: string): Promise<PortResult<MergedAnswer>> => {
    const at = now();
    const kept = held.get(branch);
    if (kept !== undefined && mergeReadingReusable(kept, at)) return fromHeld(kept.reading);
    const answer = await host.prMerged(branch);
    held.set(branch, { reading: prMergedReading(answer), at });
    return answer;
  };
  return {
    ask: (branch) => {
      const known = asked.get(branch);
      if (known !== undefined) return known;
      heads ??= settled().catch(() => new Set<string>());
      shared ??= reused().catch(() => new Set<string>());
      const answer = Promise.all([heads, shared]).then(async ([set, names]) => {
        if (!names.has(branch)) return set.has(branch) ? answered<MergedAnswer>('merged') : readingOf(branch);
        if (set.has(branch)) return heldReused;
        const read = await readingOf(branch);
        return read.ok && read.value === 'merged' ? heldReused : read;
      });
      asked.set(branch, answer);
      return answer;
    },
    clear: () => {
      asked = new Map();
      heads = undefined;
      shared = undefined;
    },
  };
};

/**
 * Reads the heads the PR index settles as merged, for {@link mergeMemoOver}.
 *
 * @param host - answers the backend word the store is keyed by.
 * @param index - the PR index store.
 * @returns the settled heads; empty where the backend, the store or its rows
 *   cannot be read.
 */
export const settledMergedHeadsFrom = (host: Pick<Host, 'backend'>, index: PrIndexStore) => async (): Promise<ReadonlySet<string>> => {
  const backend = await host.backend();
  if (!backend.ok) return new Set();
  const held = await index.read(backend.value);
  return held.ok && held.value !== null ? indexSettledMergedHeads(held.value.rows) : new Set();
};

/**
 * Reads the branch names two plans' slices share, for {@link mergeMemoOver}.
 *
 * Parses the default branch's plans at most once per `ttlMs` and answers the
 * last parsed set in between. A failed read answers the last parsed set, and
 * the empty set before the first read answers.
 *
 * @param plans - the plan store that reads `origin/<default>`.
 * @param now - the wall clock, epoch milliseconds.
 * @param ttlMs - how long one parse answers; {@link MERGE_REASK_MS} by default.
 * @returns the names {@link reusedBranchNames} answers.
 */
export const reusedBranchNamesFrom = (
  plans: Pick<PlanStore, 'listPlans' | 'readPlans'>,
  now: () => number = Date.now,
  ttlMs: number = MERGE_REASK_MS,
) => {
  let last: { names: ReadonlySet<string>; at: number } | null = null;
  return async (): Promise<ReadonlySet<string>> => {
    const at = now();
    if (last !== null && at - last.at < ttlMs) return last.names;
    const files = await plans.listPlans();
    const records = files.ok ? await plans.readPlans(files.value) : null;
    if (records === null || !records.ok) return last?.names ?? new Set();
    last = { names: reusedBranchNames(records.value), at };
    return last.names;
  };
};

/**
 * Builds the world this daemon reads the estate through.
 *
 * Every reading goes through a port-backed adapter, and the adapters are the
 * only things here that reach the machine. A wrong answer in this function is a
 * wrong JOIN rather than a second implementation of a reading — which is the
 * property that lets `supervisor.ts` be tested with no repository at all.
 *
 * @param repoRoot - the repository root.
 * @param scriptsDir - where the helper scripts are.
 * @param merges - the merge memo; `beginTick` clears its tick answers and
 *   keeps its held readings. Pass the same memo to {@link queueWorldForRepo}
 *   so both worlds share one answer.
 * @returns the world the tick reads through.
 */
export const worldForRepo = (
  repoRoot: string,
  scriptsDir: string,
  tally: HostTally = { calls: 0 },
  merges: MergeMemo = mergeMemoOver(hostShell({ repoRoot, scriptDir: scriptsDir })),
): SupervisorWorld => {
  const context = { repoRoot, scriptDir: scriptsDir };
  const processes = processesShell(context);
  const trees = treesGit(context);
  const machine = machineSystem(context);
  const refs = refsGit(context);
  const plans = fleetPlanStore(context, refs);

  // THE MEMO'S LIFETIME IS ONE TICK, and `readTick` is what ends it: the world
  // is built once and `beginTick` clears the memo at the top of each pass, so a
  // branch asked about twice in one tick costs one walk and a branch asked
  // about next tick costs a fresh one.
  let memo: Promise<ReadonlyMap<string, PlanBranchLine & { plan: string }>> | null = null;
  const planLinesThisTick = () => (memo ??= planLinesFor(plans));

  return worldFrom({
    repoRoot,
    beginTick: () => {
      memo = null;
      merges.clear();
    },
    isAlive: async (pid) => {
      const answer = await processes.isAlive(pid);
      // AN UNANSWERABLE LIVENESS QUESTION READS AS ALIVE. Every other verdict
      // acts on the desk, and acting on a desk whose worker may be running is
      // the one mistake this daemon must never make.
      return answer.ok ? answer.value : true;
    },
    prMerged: async (branch): Promise<DeskMergeReading> => {
      // A FREE AGENT HOLDS NO BRANCH: there is no question to ask, so none is
      // spent. Guarded before the call, as `queue-reading.ts` guards.
      if (branch === '') return 'not-asked';
      tally.calls += 1;
      const answer = await merges.ask(branch);
      if (!answer.ok) return 'unreachable';
      return answer.value === 'merged'
        ? 'merged'
        : answer.value === 'not-merged'
          ? 'not-merged'
          : 'unreachable';
    },
    dirtyPaths: async (worktree) => {
      const answer = await trees.dirtyPaths(worktree);
      return answer.ok ? answer.value : [];
    },
    markers: async (worktree, prefix) => {
      const answer = await trees.markers(worktree, prefix);
      return answer.ok ? answer.value : [];
    },
    // ONE WALK PER TICK, HELD FOR THE LENGTH OF THAT TICK ONLY. The daemon
    // holds nothing between ticks by construction, so this cache is created and
    // dropped inside `readTick`'s pass — a `deferred:` annotation added while
    // the daemon runs reaches the next tick, not the next restart.
    planLine: async (branch) => (await planLinesThisTick()).get(branch) ?? null,
    workspacePackages: async () => workspacePackagesIn(repoRoot),
    usesChangesets: () => readChangesetsUse(refs),
    madeProgress: async (worktree) => {
      // COMMITS THE BRANCH HOLDS THAT THE DEFAULT BRANCH DOES NOT — the whole
      // of them, pushed or not. The bound separates *ran out of time* from *was
      // never going to finish*, and the three workers this plan came from had
      // all committed AND pushed: a reading of unpushed commits would have
      // called every one of them no-progress and refused them a second chance.
      //
      // AN UNREADABLE ANSWER IS NO PROGRESS. It defers rather than stops, so a
      // git that could not be asked costs a tick and never a relaunch nobody
      // has evidence for.
      const base = await refs.defaultBranch();
      if (!base.ok) return false;
      const commits = refs.commitsSync(worktree, `${base.value}..HEAD`, 1);
      return commits.ok && commits.value.length > 0;
    },
    spawnCostMs: async () => {
      // FIVE SAMPLES, the number `machine-reading.ts` already uses. A second
      // sample count would make the board and the daemon disagree about the
      // same machine at the same moment.
      const answer = await machine.measure(MACHINE_SAMPLES);
      return answer.ok ? answer.value.spawnCostMs : null;
    },
    recordedPid: (worktree) => {
      const text = fileOrNull(join(worktree, '.plot-worker.pid'));
      if (text === null) return null;
      const pid = Number(text.trim());
      return Number.isInteger(pid) && pid > 0 ? pid : null;
    },
    worktrees: async () => {
      const listed = await trees.list();
      // AN UNREADABLE LIST REPORTS NOTHING, never an empty estate. Every other
      // reading here fails toward the answer that acts least, and this one's
      // least action is to name no leftover — a git that could not be asked
      // must not produce a report telling a person to remove directories.
      if (!listed.ok) return [];
      const lines = await planLinesThisTick();
      // AN EMPTY PLAN MAP REPORTS NOTHING, and this is the one caller that
      // needs the guard. `planLinesFor` returns an empty map both for *the
      // plans could not be read* and for *no plan names a branch*, and the
      // supervision gate reads the pair harmlessly — a missing line drops one
      // gate. Here the same emptiness would make EVERY tree read `planNamed:
      // false`, so a plan store that failed to answer would print a list of
      // removal commands for the whole estate.
      if (lines.size === 0) return [];
      const readings: TreeReading[] = [];
      for (const tree of listed.value) {
        readings.push(await treeReadingOf(tree, lines, (path, prunable) => dirtyCountOf(trees, path, prunable)));
      }
      return readings;
    },
  });
};

/**
 * How many merges the subject walk reads — the fleet scan's own cap.
 */
export const MERGE_WALK_LIMIT = 20000;

/**
 * The refless branches a merge subject proves landed, per plan.
 *
 * The same readings the fleet scan takes: the commit that first added each
 * plan file and the merges on `origin/<main>`, both read once, and one
 * ancestry test per pair the rule matched. A plan absent from the additions
 * gets no subjects. A branch is proven when any of its merges is NOT contained
 * in the plan's adding commit; `yes` and `unknown` prove nothing.
 *
 * @param refs - the refs port.
 * @param backend - the host's backend word, which selects the subject forms.
 * @param plans - the plans to answer for.
 * @param claimed - branch names to leave out.
 * @returns each plan's file to its proven branches, or `null` where a walk failed.
 */
export const subjectProvenOf = async (
  refs: Refs,
  backend: string,
  plans: readonly PlanRecord[],
  claimed: ReadonlySet<string>,
): Promise<ReadonlyMap<string, ReadonlySet<string>> | null> => {
  const forms = mergeSubjectForms(backend);
  if (forms.length === 0) return new Map();
  const base = await refs.defaultBranch();
  if (!base.ok) return null;
  const ref = `origin/${base.value}`;
  const dirs = [...new Set(plans.map((plan) => dirname(plan.file)))];
  const [merges, url, ...walks] = await Promise.all([
    refs.mergeSubjects(ref, MERGE_WALK_LIMIT),
    refs.remoteUrl('origin'),
    ...dirs.map((dir) => refs.planAdditions(ref, dir)),
  ]);
  if (!merges.ok) return null;
  const additions = new Map<string, string>();
  for (const walk of walks) {
    if (!walk.ok) return null;
    for (const [path, sha] of walk.value) additions.set(path, sha);
  }
  // A local-path origin, or none read, names no owner, and any owner counts.
  const owner = url.ok ? ownerOfRemote(url.value) : null;
  const proven = new Map<string, ReadonlySet<string>>();
  for (const plan of plans) {
    const added = additions.get(plan.file);
    if (added === undefined) continue;
    const branches = plan.slices
      .flatMap((slice) => slice.branches)
      .filter((line) => !line.deferred && !claimed.has(line.branch))
      .map((line) => line.branch);
    if (branches.length === 0) continue;
    const found = new Set<string>();
    for (const match of mergedBySubject({ subjects: merges.value, branches, forms, owner })) {
      if (found.has(match.branch)) continue;
      const contained = await refs.contains(match.sha, added);
      if (contained.ok && contained.value === 'no') found.add(match.branch);
    }
    if (found.size > 0) proven.set(plan.file, found);
  }
  return proven;
};

/**
 * The plan store of a declared `Plan source` that answers `unknown`: every
 * read fails, so no caller reads it as an empty estate.
 */
const unreadPlans: Pick<PlanStore, 'listPlans' | 'readPlans' | 'readPlansAt'> = {
  listPlans: async () => failed(),
  readPlans: async () => failed(),
  readPlansAt: async () => failed(),
};

/** One planning-clone reader per repository, so every read sees the fetch the scan beat made. */
const planningClones = new Map<string, PlanningCloneReader>();

/**
 * The declared `Plan source` of a repository: the one resolver the scan, the
 * queue, the pulse and the foreign PR pass read their plans through.
 *
 * @param context - where the scripts live and which repository declares the key.
 * @returns the reader, the same one on every call for that repository.
 */
export const planningCloneFor = (context: { repoRoot: string; scriptDir: string }): PlanningCloneReader => {
  const held = planningClones.get(context.repoRoot);
  if (held !== undefined) return held;
  const reader = planningCloneGit(context);
  planningClones.set(context.repoRoot, reader);
  return reader;
};

/**
 * The plans only a sprint branch holds, each with that branch as its base.
 *
 * Lists `refs/remotes/origin/sprint/*`, lists each tip's plan files, and
 * parses only the files the default branch does not hold. A tip that
 * `origin/<default>` already contains reads no plan. `sprintPlanReads`
 * decides which files to read and `chooseSprintPlans` which branch a file
 * belongs to. A ref list that fails, or a branch whose tree cannot be listed
 * or parsed, contributes no plan; the default branch's plans are unaffected.
 *
 * @param refs - the ref reader.
 * @param context - where the scripts live and which repository to parse in.
 * @param mainFiles - the plan paths `origin/<default>` holds.
 * @returns the sprint-only plans, one per file.
 */
export const sprintPlansOf = async (
  refs: Refs,
  context: { repoRoot: string; scriptDir: string },
  mainFiles: readonly string[],
  declaredPlanDir?: string,
): Promise<readonly BasedPlan[]> => {
  const tips = await refs.branchTips([`refs/remotes/origin/${SPRINT_BRANCH_PREFIX}*`]);
  if (!tips.ok || tips.value.length === 0) return [];
  const planDir = declaredPlanDir ?? await planDirectory(scriptsShell(context));
  const base = await refs.defaultBranch();
  if (!base.ok) return [];
  const sorted = [...tips.value].sort((a, b) => (a.branch < b.branch ? -1 : 1));
  const stores = new Map(sorted.map((tip) => [tip.branch, planStoreRef(refs, context, `origin/${tip.branch}`, planDir)]));
  const listings = await Promise.all(
    sorted.map(async (tip) => {
      // plot-ancestry: prefilter — a contained tip only SKIPS reading its plans.
      // Every file it holds is in the default branch's history, so skipping it
      // hides no plan the default branch lacks; an unknown answer reads it.
      const contained = await refs.contains(tip.sha, `origin/${base.value}`);
      const files = await stores.get(tip.branch)!.listPlans();
      return {
        branch: tip.branch,
        files: files.ok ? files.value : [],
        inDefault: contained.ok && contained.value === 'yes',
      };
    }),
  );
  const candidates: BasedPlan[] = [];
  for (const read of sprintPlanReads(mainFiles, listings)) {
    const records = await stores.get(read.branch)!.readPlans(read.files);
    if (!records.ok) continue;
    for (const record of records.value) candidates.push({ record, base: read.branch });
  }
  return chooseSprintPlans(candidates).map((plan) => ({ ...plan, home: plan.base }));
};

/**
 * Whether the host merged any PR for a QUEUED branch — the join
 * {@link QueueWorld.queuedHasLanded} and the hand-over check both need.
 *
 * **EXTRACTED SO THE HAND-OVER CHECK ASKS THE SAME QUESTION QUEUING DOES.** A
 * second copy of the `LookupReading` mapping is exactly the drift the comment
 * below used to warn about alone; this function is now the one place that
 * turns `askMerged`'s answer into the domain's {@link LandedAnswer}.
 *
 * @param askMerged - asks the host (or a tick's memo) whether a branch merged.
 * @param tally - the host-call counter this pass increments.
 * @param branch - the branch to ask about.
 * @returns the domain's landed answer, never a re-tested `=== 'merged'`.
 */
const queuedHasLandedOf = async (
  askMerged: (branch: string) => ReturnType<Host['prMerged']>,
  tally: HostTally,
  branch: string,
): Promise<LandedAnswer> => {
  tally.calls += 1;
  const answer = await askMerged(branch);
  // THE DOMAIN DECIDES THE WORD, from a `LookupReading` this join takes.
  // `landed` is the ONE answer to *did this land* — it reads the merge
  // timestamp, never a PR's `state` and never ancestry — and consuming it
  // here rather than re-testing `=== 'merged'` is what keeps the queue and
  // the reaper from drifting to two answers about one branch.
  //
  // SILENCE REACHES THE RULE AS SILENCE. The subject here is work nobody
  // holds, so an unreachable host must not be collapsed into *not merged* —
  // that would offer every finished branch to a free agent the moment the
  // host went quiet.
  return landed({
    merged:
      !answer.ok || answer.value === 'unknown'
        ? 'unaskable'
        : answer.value === 'merged'
          ? 'found'
          : 'none',
    // NOT READ BY `landed`, and named rather than guessed. `PrReadings`
    // carries both questions because `mayRemove` couples them; this caller
    // asks only whether the work landed, so the open lookup was never run.
    open: 'unaskable',
  });
};

/**
 * The queue's `refused` reading, which also retries a desk-reset refusal once.
 *
 * Answers whether the record holds the branch. An unreadable record reads as
 * nothing refused, as a missing one does. Where the record holds the branch
 * and {@link refusedRetryDue} answers `due` for its refusal and its retry
 * mark, marks the branch, releases its line, and answers `false`, so the
 * same tick offers the slice to a free agent. The mark is written before the
 * release, so a failed release keeps the hold and never retries twice.
 *
 * A retry mark that cannot be read or written keeps the hold and is named
 * through `warn`, never read as a spent retry in silence.
 *
 * @param record - the refused-slice record.
 * @param marks - the retry marks.
 * @param clock - the current time, epoch milliseconds.
 * @param warn - where the retry, and a failed read or write of the marks or the release, is named.
 * @returns the reading, by branch.
 */
export const refusedHoldWithRetry =
  (
    record: RefusedSliceRecord,
    marks: RefusedRetryMarks,
    clock: () => number,
    warn: (line: string) => void,
  ) =>
  async (branch: string): Promise<boolean> => {
    const held = await record.has(branch);
    if (!held.ok || !held.value) return false;
    const read = await record.refusal(branch);
    if (!read.ok || read.value === null) return true;
    const { at, reason } = read.value;
    if (refusedRetryDue(at, reason, 0, clock()) !== 'due') return true;
    const retries = await marks.retries(branch);
    if (!retries.ok) {
      warn(`plot-fleetd: refused ${branch} — the retry marks (refused-retries.tsv) are unreadable; the hold stays\n`);
      return true;
    }
    if (refusedRetryDue(at, reason, retries.value, clock()) !== 'due') return true;
    const marked = await marks.mark(branch);
    if (!marked.ok) {
      warn(`plot-fleetd: refused ${branch} — the retry mark could not be written; the hold stays\n`);
      return true;
    }
    const released = await record.release(branch);
    if (!released.ok) {
      warn(`plot-fleetd: refused ${branch} — the retry could not release the hold; it stays\n`);
      return true;
    }
    warn(`plot-fleetd: refused ${branch} — released once for a retry (${reason}); a second refusal stays held\n`);
    return false;
  };

/**
 * Builds the world the QUEUE is read through.
 *
 * A SECOND WORLD RATHER THAN MORE MEMBERS ON THE SUPERVISOR'S, because the two
 * ask about different things: the supervisor reads what each registered agent
 * left behind, and the queue reads what the plans have waiting. A tick that
 * cannot reach the plans still supervises every desk.
 *
 * Every reading is a thin join over a port, the same property `worldForRepo`
 * has and for the same reason: a wrong answer here is a wrong join rather than
 * a second implementation of a reading.
 *
 * @param repoRoot - the repository root.
 * @param scriptsDir - where the helper scripts are.
 * @param merges - the per-tick merge memo {@link worldForRepo} clears; when
 *   absent, every merge question goes to the host.
 * @param index - the PR index this world reads; the repository's own store
 *   when absent. It is read and never written.
 * @param checksWaitMs - resolves `Checks wait`, in milliseconds. One
 *   `readConfigAsync` call per tick, shared with {@link run}'s own
 *   `defaultBranchWorld`, when the caller passes a cached thunk; a fresh read
 *   every call when absent.
 * @param host - the `Host` the merged listing and the merge answers go through;
 *   `hostShell` when absent, the composed host reads in fleetd.
 * @param clock - the current time, epoch milliseconds, that the merged set's
 *   hourly plain listing is measured against; `Date.now` when absent.
 * @param storeMaxAgeMs - how old the PR index's `at` may be, in milliseconds,
 *   for the merged set to answer from the store with no host call: the PR
 *   pass's current interval, read on every tick. Absent, it answers 0 and the
 *   store never answers alone.
 * @param retryMarks - the retry marks {@link refusedHoldWithRetry} reads and
 *   writes; the file beside the refused-slice record when absent.
 * @param warn - where a retry's failed read or write is named; nowhere when absent.
 * @param stateBranch - resolves `State branch`, `''` where absent; one
 *   `readConfigAsync` call per tick when the caller passes a cached thunk, a
 *   fresh read every call when absent.
 * @returns the world the queue is read through.
 */
export const queueWorldForRepo = (
  repoRoot: string,
  scriptsDir: string,
  tally: HostTally = { calls: 0 },
  merges?: MergeMemo,
  index: PrIndexStore = prIndexFile({ cwd: repoRoot }),
  refusedSlices: RefusedSliceRecord = refusedSlicesFile({ cwd: repoRoot }),
  checksWaitMs: () => Promise<number> = async () =>
    checksWaitMsOf(await readConfigAsync({ repoRoot, scriptsDir }, 'Checks wait', '3600')),
  host: Host = hostShell({ repoRoot, scriptDir: scriptsDir }),
  clock: () => number = Date.now,
  storeMaxAgeMs: () => number = () => 0,
  retryMarks: RefusedRetryMarks = refusedRetriesFile({ cwd: repoRoot }),
  warn: (line: string) => void = () => {},
  stateBranch: () => Promise<string> = () => readConfigAsync({ repoRoot, scriptsDir }, 'State branch', ''),
): QueueWorld => {
  const context = { repoRoot, scriptDir: scriptsDir };
  const refusedHold = refusedHoldWithRetry(refusedSlices, retryMarks, clock, warn);
  const refs = refsGit(context);
  const plans = fleetPlanStore(context, refs);
  // THE MERGED SET'S MEMORY, HELD FOR THE LIFE OF THIS WORLD AND NOWHERE ELSE.
  // `lastWholeAt` is the later of the last whole plain listing and the last
  // aged attempt; `carriedHeads` are the merged heads of the last whole plain
  // listing, unioned into every delta tick until the next one replaces them.
  // A merged answer is terminal, so carrying it cannot go stale. A start reads
  // null, so the first tick asks the plain listing.
  let lastWholeAt: number | null = null;
  let carriedHeads: ReadonlySet<string> = new Set<string>();
  // NO MEMO GIVEN, NO MEMO BUILT. This world has no `beginTick`, so a memo it
  // built for itself would never be cleared and would freeze every merge answer
  // for the life of the daemon. Without one, each question goes to the host.
  const askMerged = (branch: string) =>
    merges === undefined ? host.prMerged(branch) : merges.ask(branch);
  const processes = processesShell(context);
  const trees = treesGit(context);
  // THE REF EACH BRIEF READ USED, so the `no-brief` hold names the ref the
  // answer came from rather than one read again.
  const briefReads = new Map<string, string>();

  return {
    plans: async () => {
      const files = await plans.listPlans();
      if (!files.ok) return [];
      const records = await plans.readPlans(files.value);
      return records.ok ? records.value : [];
    },
    // A DEFAULT BRANCH THAT CANNOT BE LISTED READS NO SPRINT PLAN: without its
    // file list, a default-branch plan could be read from a sprint branch.
    sprintPlans: async () => {
      const files = await plans.listPlans();
      if (!files.ok) return [];
      const source = await planningCloneFor(context).read();
      if (source.kind === 'unknown') return [];
      return source.kind === 'source'
        ? sprintPlansOf(source.refs, source.context, files.value, source.planDir)
        : sprintPlansOf(refs, context, files.value);
    },
    // THE PLAN'S `Base:` IS READ FROM ITS FILE ON `origin/<home>` through the
    // shared reader. A plan read through a planning clone keeps the base it was
    // read from: its `Base:` names a branch of another repository.
    sliceBase: async (plan) => {
      const home = plan.home ?? plan.base;
      const kept = { kind: 'based', home, base: plan.base } as const;
      const source = await planningCloneFor(context).read();
      if (source.kind !== 'own') return kept;
      const base = await refs.defaultBranch();
      if (!base.ok) return { kind: 'held', home, reason: 'base-unreadable', declared: null };
      return readSliceBase(refs, {
        record: plan.record,
        onDefault: home === '',
        carriers: home === '' ? [] : [home],
        defaultBranch: base.value,
      });
    },
    claimedBranches: async () => {
      const answer = await refs.listBranches(true);
      // AN UNREADABLE REF LIST QUEUES NOTHING, and that direction is the safe
      // one. Reading it as *no branch is claimed* would put every branch on the
      // estate into the queue at once, and the first free agent would be handed
      // a slice somebody is already working.
      if (!answer.ok) return new Set(['*']);
      return new Set(answer.value.map((name) => name.replace(/^origin\//, '')));
    },
    // THE REF `plot-dispatch.sh`'s `brief_present` READS, through `briefRefOf`:
    // `origin/<home>` for a plan a sprint branch holds (`plot-brief-book.mjs --branch` books
    // it there), else the `State branch` ref where it holds the brief, else
    // `origin/<default>`. This asks whether the blob
    // exists, not whether it is non-empty; the shell's gate at the hand-over
    // refuses a zero-byte brief.
    briefPresent: async (branch, home) => {
      const base = await refs.defaultBranch();
      if (!base.ok) {
        briefReads.delete(`${branch}\u0000${home}`);
        return false;
      }
      const reading = await readBrief(refs, { stateBranch: await stateBranch(), defaultBranch: base.value }, branch, home);
      briefReads.set(`${branch}\u0000${home}`, `${reading.ref}:${reading.path}`);
      return reading.present;
    },
    // A BRIEF THIS WORLD DID NOT READ, or read with no default branch, names
    // no ref: the hold says the default branch went unread.
    briefAt: async (branch, home) =>
      briefReads.get(`${branch}\u0000${home}`) ?? `(default branch unread):${briefPath(branch)}`,
    mergedBranches: async () => {
      // ONE CALL, JOINED BY HEAD BRANCH. `prList` bundles what `prMerged`
      // answers per branch, and the queue needs the whole set rather than one
      // answer — asked per branch it took a tick from 25 s to 357 s.
      // THE LIMIT IS EXPLICIT AND LARGE ON GITHUB, because the join is
      // against the WHOLE history rather than the recent page. `pr-list`
      // defaults to 30 and warns that "a join against this page may read
      // older branches as 'no PR'" — measured 2026-09-06, #707 and #710 are
      // hundreds of merges back and a default page missed both, leaving
      // their plans blocked exactly as before.
      //
      // CHOSEN BY BACKEND, FOR THE SAME REASON NARROWER ON BITBUCKET. GitHub
      // keeps the 500 the #707/#710 fix needed. Bitbucket now pages up to its
      // own limit (`bb_state_listing`'s row-limit mode), so asking 500 there
      // would cost 10 requests per tick; 50 keeps this call at the same
      // 3-request budget `PR_REQUESTS_PER_REFRESH.bitbucket` already assumes.
      // THE READ'S COST IS THE TALLY'S GROWTH ACROSS IT, so `req=` on the tick
      // line counts the host calls this read made and no new counter exists.
      const before = tally.calls;
      const backend = await host.backend();
      const limit = backend.ok && backend.value === 'bitbucket' ? 50 : 500;
      /** The heads of the listed rows the host reports as `MERGED`. */
      const mergedHeads = (rows: readonly PrListingRow[]): string[] =>
        rows.flatMap((row) => (row.state === 'MERGED' && typeof row.head === 'string' ? [row.head] : []));
      // THE STORE'S FLAG, READ ONCE BELOW; `none` until a store reads.
      let storeComplete: boolean | 'none' = 'none';
      /** The listing with the read's store flag and request count added. */
      const done = (listing: Omit<MergedListing, 'storeComplete' | 'requests'>): MergedListing => ({
        ...listing,
        storeComplete,
        requests: tally.calls - before,
      });
      /** How a plain listing names its path: the hourly one, or a plain one and its reason. */
      type PlainPath = { path: 'aged' } | { path: 'plain'; plainReason: MergedSetPlainReason };
      const full = async (how: PlainPath): Promise<Omit<MergedListing, 'storeComplete' | 'requests'>> => {
        tally.calls += 1;
        const answer = await host.prListing({ state: 'merged', limit });
        // A FAILED LISTING NAMES ITS OWN REFUSAL. `whole: false` says the set is
        // incomplete and cannot say why; the tick line prints the kind, so an
        // operator reads `unaskable(throttled)` rather than inferring a rate
        // limit from a count of held slices (#1094).
        if (answer.answer === 'failed' || answer.answer === 'unaskable')
          return {
            merged: new Set<string>(),
            whole: false,
            kind: answer.refusal?.kind ?? 'failed',
            failed: true,
            ...how,
          };
        // A PARTIAL ANSWER KEEPS ITS ROWS AND IS NOT WHOLE. `prListing` answers
        // the rows that arrived beside its refusal, so a branch missing from
        // them may still have merged.
        const refusal = answer.refusal;
        const whole = refusal === null;
        // `state`, NOT `mergedAt`, AND ONLY BECAUSE THE HOST ALREADY FILTERED.
        // The repo's rule is that `mergedAt` decides *did this land* — a merged
        // PR reports CLOSED when asked about one PR. Here `--state merged` made
        // that distinction host-side, and `pr-list` does not carry `mergedAt` at
        // all (`host-shell.ts:94` fills it from a field the shell never emits),
        // so filtering on it would reject every row. Ask `prMerged` for a single
        // branch; this is the bundle.
        const merged = new Set(mergedHeads(answer.rows));
        // A WHOLE PLAIN LISTING REPLACES THE CARRIED HEADS AND RESETS THE HOUR.
        if (whole) {
          carriedHeads = merged;
          lastWholeAt = clock();
        }
        return { merged, whole, kind: refusal?.kind ?? null, failed: false, ...how };
      };
      /** The listing with the carried heads unioned into its set. */
      const withCarried = (
        listing: Omit<MergedListing, 'storeComplete' | 'requests'>,
      ): Omit<MergedListing, 'storeComplete' | 'requests'> => ({
        ...listing,
        merged: new Set([...listing.merged, ...carriedHeads]),
      });
      // A DELTA NARROWS THE CALL; IT NEVER REPLACES THE STORE'S OWN ANSWER.
      // `mergedSetWindowFor` reads the SAME store `prIndexRows` already
      // exposes, by the same backend word, so a store this tick's earlier
      // `prIndexRows()` read as empty (missing/incomplete/wrong-version) also
      // decides `full` here — the two readings cannot disagree.
      if (!backend.ok) return done(await full({ path: 'plain', plainReason: 'no-store' }));
      const held = await index.read(backend.value);
      const store = held.ok ? held.value : null;
      storeComplete = store === null ? 'none' : store.complete;
      // A TRUNCATED STORE NARROWS ONCE IT HOLDS AS MANY MERGED ROWS AS THE PLAIN
      // LISTING IT REPLACES ASKS, so the plain listing's own `limit` is the bound.
      const window = mergedSetWindowFor(store, lastWholeAt, clock(), storeMaxAgeMs(), limit);
      // THE REASON A PLAIN LISTING WAS ASKED, in the order the window rule refuses.
      const plainReason: MergedSetPlainReason = store === null ? 'no-store' : !store.complete ? 'incomplete' : 'no-watermark';
      if (window.kind === 'full' && window.aged !== true) return done(await full({ path: 'plain', plainReason }));
      // A STORE THE PR PASS WROTE WITHIN ITS OWN INTERVAL ANSWERS ALONE. The
      // pass folded the same delta this tick would ask, so the store's MERGED
      // rows plus the carried heads are the set, and no host call is made. A
      // branch absent from both reads not merged per this read, never `none`.
      if (window.kind === 'store')
        return done({
          merged: new Set([...indexMergedHeads(store?.rows ?? []), ...carriedHeads]),
          whole: true,
          kind: 'store',
          failed: false,
          path: 'store',
        });
      // AN AGED PLAIN LISTING CATCHES A MERGE THE DELTA MISSED. The host's
      // search index updates late, so a merged PR whose `updatedAt` lies below
      // the next watermark is never in a delta. The attempt is stamped before
      // the call, so a failed or throwing call also waits an hour.
      let aged: Omit<MergedListing, 'storeComplete' | 'requests'> | null = null;
      if (window.kind === 'full') {
        lastWholeAt = clock();
        aged = await full({ path: 'aged' });
        if (aged.whole) return done({ ...aged, kind: 'aged' });
      }
      // A FAILED AGED LISTING IS NOT AN EMPTY SET: the same tick asks the
      // delta, against the same watermark the store would have answered.
      const since = window.kind === 'delta' ? window.since : sinceWatermark(store?.watermark ?? null);
      if (since === null) return done(withCarried(aged ?? (await full({ path: 'plain', plainReason: 'no-watermark' }))));
      tally.calls += 1;
      const answer = await host.prListing({ state: 'merged', limit, since });
      // ANY DELTA TROUBLE FALLS THROUGH TO THE FULL CALL IN THE SAME TICK.
      // A failed call, a left-behind refusal, or exactly `limit` rows (the
      // page may have been truncated) are each a reason not to trust this
      // answer — none of them are unioned with the stored rows. After a failed
      // aged listing, the tick asks no second plain listing: it answers the
      // failed one, with the carried heads kept.
      if (answer.answer !== 'answered' || answer.rows.length === limit) {
        const reason: MergedSetPlainReason = answer.answer !== 'answered' ? 'delta-failed' : 'delta-full';
        return done({ ...withCarried(aged ?? (await full({ path: 'plain', plainReason: reason }))), since });
      }
      const deltaHeads = mergedHeads(answer.rows);
      const merged = new Set([...deltaHeads, ...indexMergedHeads(store?.rows ?? []), ...carriedHeads]);
      return done({ merged, whole: true, kind: 'delta', failed: false, path: 'delta', since });
    },
    // A GOING VERIFY RUN HOLDS AN AGENT SLOT, so `scaleUp` counts it.
    verifying: () => verifyingCount(repoRoot),
    // A GOING SPEC RUN HOLDS AN AGENT SLOT TOO.
    specRunning: () => specRunningCount(repoRoot),
    // HOW LONG A JUST-LAUNCHED AGENT WITH NO RECORDED PID STILL COUNTS AS
    // RUNNING (#2409) — a short grace against the wrapper's own fork-and-stamp
    // delay, never `Worker bound`'s working day (#2486).
    launchGraceMs: () => 30 * 1000,
    // HOW LONG A LAUNCH WITH A STAMPED, LIVE PID STILL COUNTS AS RUNNING
    // (#2486) — its own `Launched pid bound` key, not `Worker bound`: that key
    // bounds a hung agent's own run, this one bounds how long a stale pid may
    // age in a manifest nobody cleared.
    pidLivenessBoundMs: () => boundSecondsOfKey({ repoRoot, scriptsDir }, 'Launched pid bound', 28800) * 1000,
    alive: (pid) => pidAlive(Number(pid)),
    // READS THE FILE FLEETD WRITES AND NEVER THE HOST. A missing, unparseable
    // or other-version file is no reading, and no reading holds nothing.
    defaultBranchRed: async () => {
      // AN UNREAD STATE HOME HOLDS NOTHING, as a failed read does.
      const home = stateHomeOfOpts({ repoRoot });
      if (home === null) return false;
      const held = await defaultBranchFile(home).read();
      if (!held.ok) return false;
      return defaultBranchRed(held.value, Date.now(), await checksWaitMs());
    },
    // THE STORE IS KEYED BY THE BACKEND WORD, as the board writes it. Reading
    // it costs a file read and no host request.
    prIndexRows: prIndexRowsOf(host, index),
    // THE WALK'S FOREIGN VERDICT (#3805): the origin URL places a slice line,
    // and the foreign PR store the walk reads settles a merged foreign slice.
    thisRepo: async () => {
      const origin = await refs.remoteUrl('origin');
      return origin.ok ? repoOfRemote(origin.value) : null;
    },
    // A PLANNING CLONE'S LINE THAT PLACES NO REPOSITORY places the planning
    // repository, so it is foreign here and never claimed.
    homeRepo: async () => {
      const source = await planningCloneFor(context).read();
      return source.kind === 'source' ? source.repo : undefined;
    },
    foreignMerged: foreignMergedOf(host, foreignPrIndexFile({ cwd: repoRoot })),
    viewLanded: async (number) => {
      tally.calls += 1;
      const answer = await host.prState(number);
      return viewLanded(answer.ok ? answer.value : 'unanswered');
    },
    sliceHasMerged: async (branch) => {
      tally.calls += 1;
      const answer = await askMerged(branch);
      // SILENCE IS NOT LANDED. An unreachable host answers *not merged*, so an
      // agent stays holding its branch rather than being handed a second one.
      return answer.ok && answer.value === 'merged';
    },
    queuedHasLanded: (branch) => queuedHasLandedOf(askMerged, tally, branch),
    subjectProven: async (planList, claimed) => {
      // The backend word is a local read and costs no host request.
      const backend = await host.backend();
      if (!backend.ok) return null;
      return subjectProvenOf(refs, backend.value, planList, claimed);
    },
    workerAlive: async (worktree) => {
      const text = fileOrNull(join(worktree, '.plot-worker.pid'));
      if (text === null) return false;
      const pid = Number(text.trim());
      if (!Number.isInteger(pid) || pid <= 0) return false;
      const answer = await processes.isAlive(pid);
      // AN UNANSWERABLE LIVENESS QUESTION READS AS ALIVE, the reading
      // `worldForRepo` takes — but here it WITHHOLDS work rather than
      // authorising a write, because an agent that may be running is an agent
      // that may already hold a slice.
      return answer.ok ? answer.value : true;
    },
    blocked: async (worktree) => {
      const answer = await trees.markers(worktree, 'PLOT-BLOCKED');
      // AN UNREADABLE DESK READS AS BLOCKED. It withholds work from one agent
      // for one tick, which is the cheap direction; the other hands a slice to
      // an agent waiting on a person who has not answered.
      return !answer.ok || answer.value.length > 0;
    },
    refused: refusedHold,
    refusal: async (branch) => {
      // UNREADABLE READS AS NO DETAIL: the hold itself comes from `refused`.
      const answer = await refusedSlices.refusal(branch);
      return answer.ok ? answer.value : null;
    },
    remoteHead: async (branch) => {
      const answer = await refs.remoteHead(branch);
      return answer.ok ? answer.value : 'unknown';
    },
    commitSubjects: (range) => refs.commitSubjects(range),
    now: () => Date.now(),
    defaultBranch: async () => {
      const answer = await refs.defaultBranch();
      return answer.ok ? answer.value : 'main';
    },
  };
};

/**
 * Builds the world a hand-over is checked against, immediately before it is
 * made.
 *
 * **ASKS THE HOST DIRECTLY, NEVER THROUGH THE TICK'S MEMO.** `queueWorldForRepo`
 * reads `queuedHasLanded` once per queued branch while the tick derives the
 * queue, and that answer is what `mergeMemoOver` caches for the rest of the
 * pass. A hand-over's whole point is a SECOND, fresher reading of the same
 * branch — sharing the memo would hand this check back the tick-start answer
 * it exists to outdate. Only the `LookupReading` → {@link LandedAnswer}
 * mapping is shared, through {@link queuedHasLandedOf}; the host call itself
 * is not.
 *
 * @param repoRoot - the repository root.
 * @param scriptsDir - where the helper scripts are.
 * @param tally - the host-call counter this pass increments.
 * @returns the world {@link startAgents} checks a hand-over against.
 */
export const handOverWorldForRepo = (
  repoRoot: string,
  scriptsDir: string,
  tally: HostTally = { calls: 0 },
): HandOverWorld => {
  const context = { repoRoot, scriptDir: scriptsDir };
  const refs = refsGit(context);
  const host = hostShell(context);

  return {
    remoteHead: async (branch) => {
      const answer = await refs.remoteHead(branch);
      return answer.ok ? answer.value : 'unknown';
    },
    queuedHasLanded: (branch) => queuedHasLandedOf((b) => host.prMerged(b), tally, branch),
    now: () => Date.now(),
  };
};

/** The `## Plot Config` key naming the comma-separated escalation ages. */
export const QUESTION_ESCALATION_KEY = 'Question escalation';
/** The `## Plot Config` key naming the command a `notify` write runs. */
export const NOTIFY_COMMAND_KEY = 'Notify command';
/** The `## Plot Config` key naming the idle-slice bound. */
export const SLICE_IDLE_AFTER_KEY = 'Slice idle after';

/**
 * The `Notifier` a repository's `Notify command` configures — {@link notifierNone}
 * for an absent or empty value, same as a tracker nobody declared.
 *
 * @param configured - the `Notify command` value, as `plot-config.sh` hands it back.
 * @returns the notifier to send through.
 */
export const notifierFor = (configured: string): Notifier => {
  const trimmed = configured.trim();
  return trimmed === '' ? notifierNone() : notifierCommand(trimmed);
};

/**
 * What the tick reads to decide a desk's question escalation: the marker, the
 * configured ages, the rungs already recorded for the desk and its marker's
 * modification time (in `.plot/state/escalations.tsv` or in this daemon's
 * {@link EscalationMemory}), the answer record's own latest outcome for that
 * key (`.plot/state/answers.tsv`, via `answerRecordFile`), and whether the
 * desk's branch merged.
 *
 * @param repoRoot - the repository root.
 * @param scriptsDir - where the helper scripts are.
 * @param memory - the rungs this daemon process applied.
 * @param askMerged - asks the host whether a branch merged; defaults to
 *   asking with no memo, so a caller that wants the tick's own memoized
 *   answer passes `(branch) => merges.ask(branch)` — the same function
 *   {@link freshAgentDeskReads} is given, so the two share one call per
 *   branch per tick rather than each buying its own.
 * @param tally - the host-call counter this pass increments; a no-op tally
 *   where the caller does not track one.
 * @returns the world the tick's escalation pass reads through.
 */
export const escalationWorldForRepo = (
  repoRoot: string,
  scriptsDir: string,
  memory: EscalationMemory = escalationMemory(),
  askMerged: (branch: string) => ReturnType<Host['prMerged']> = (branch) =>
    hostShell({ repoRoot, scriptDir: scriptsDir }).prMerged(branch),
  tally: HostTally = { calls: 0 },
): EscalationWorld => ({
  marker: (worktree) => markerReading(worktree),
  // `plot-config.sh` answers the fallback for an empty value; `none` turns
  // notification off (`parseQuestionEscalation`).
  ages: async () =>
    parseQuestionEscalation(
      await readConfigAsync({ repoRoot, scriptsDir }, QUESTION_ESCALATION_KEY, DEFAULT_QUESTION_ESCALATION),
    ),
  recordedRungs: async (worktree, askedAt) =>
    recordedRungsFor([...readEscalations(repoRoot), ...memory.records], worktree, askedAt),
  recordedOutcome: async (worktree, askedAt) => {
    const rows = await answerRecordFile({ cwd: repoRoot }).rowsFor(worktree, askedAt);
    return rows.ok && rows.value.length > 0 ? rows.value[rows.value.length - 1].outcome : null;
  },
  merged: async (branch) => {
    // A FREE AGENT HOLDS NO BRANCH: there is no question to ask, so none is
    // spent — the same guard `prMerged` above takes.
    if (branch === '') return false;
    tally.calls += 1;
    return prMergedReading(await askMerged(branch)) === 'merged';
  },
});

/**
 * What the tick reads to decide which slices have gone idle: every desk
 * {@link escalationDesks} would name with a non-empty branch and no merged
 * PR, its run-log lines, its `PLOT-BLOCKED` marker state, fleetd's own
 * start, and the configured bound.
 *
 * **`SlicePr.createdAt` IS ALWAYS `''` HERE, AND THAT IS A NAMED GAP RATHER
 * THAN AN OVERSIGHT.** No port this estate owns reads a PR's creation time:
 * `Pr` (`entities/pr.ts`) carries no `createdAt` field, `Host.prState`
 * answers a `PrLookup` typed from it, and neither `gh pr-list`'s `--rich`
 * fields nor Bitbucket's REST object (`plot-host.sh`) include one. Adding it
 * would touch the `Host` port, its shell adapter and `plot-host.sh` — a
 * larger change than this slice's write kind and rule. `sliceIdle` treats an
 * unparseable `createdAt` as absent from its clocks. The idle clock then
 * starts at `max(fleetdStartedAt, last moved line)`, so a brand-new slice with
 * no run-log line yet floors at fleetd's own start rather than at the moment
 * its PR opened. The episode key excludes fleetd's start, so a slice with no
 * `moved` line keeps one key across restarts.
 *
 * @param repoRoot - the repository root.
 * @param scriptsDir - where the helper scripts are.
 * @param fleetdStartedAt - when the current fleetd process started, epoch milliseconds.
 * @param desksNow - every desk to judge this tick; read fresh on every call,
 *   like {@link escalationDesks} is re-derived every tick rather than held.
 * @param askMerged - asks whether a branch merged. The daemon passes the
 *   merge memo, which answers a branch the PR index settles as merged with no
 *   host call and holds every other branch's reading under
 *   {@link mergeReadingReusable}. It has no default, because `desksNow` names
 *   every worktree with a branch and each unmemoized ask starts a `pr-merged`
 *   process.
 * @param tally - the host-call counter this pass increments, once per merge question asked.
 * @returns the reader the tick's idle pass reads through. It holds no merge
 *   reading of its own: the memo behind `askMerged` holds them, so a
 *   `not-merged` reading is reused for {@link MERGE_REASK_MS} and not longer.
 */
export const idleWorldForRepo = (
  repoRoot: string,
  scriptsDir: string,
  fleetdStartedAt: number,
  desksNow: () => Promise<readonly { worktree: string; branch: string }[]>,
  askMerged: (branch: string) => ReturnType<Host['prMerged']>,
  tally: HostTally = { calls: 0 },
): SliceIdleReader => {
  const mergeReading = async (branch: string): Promise<MergeHeld['reading']> => {
    tally.calls += 1;
    return prMergedReading(await askMerged(branch));
  };
  return {
    readings: async (): Promise<readonly SliceIdleReading[]> => {
      const desks = await desksNow();
      const lines = await runLogFile({ cwd: repoRoot }).read();
      const allLines = lines.ok ? lines.value : [];
      const open: SliceIdleReading[] = [];
      for (const desk of desks) {
        if (desk.branch === '') continue;
        if ((await mergeReading(desk.branch)) === 'merged') continue;
        const marker = await markerReading(desk.worktree);
        open.push({
          pr: { branch: desk.branch, createdAt: '' },
          lines: allLines
            .filter((line) => line.branch === desk.branch)
            .map((line) => ({ branch: line.branch, step: line.step, outcome: line.outcome, at: line.at })),
          blocked: marker !== null,
        });
      }
      return open;
    },
    fleetdStartedAt: async () => fleetdStartedAt,
    boundMs: async () =>
      parseSliceIdleAfter(await readConfigAsync({ repoRoot, scriptsDir }, SLICE_IDLE_AFTER_KEY, DEFAULT_SLICE_IDLE_AFTER)),
    recordedEpisodes: async () => {
      const lines = await runLogFile({ cwd: repoRoot }).read();
      if (!lines.ok) return new Set();
      return new Set(
        lines.value
          .filter((line) => line.step === 'notified')
          .map((line) => idleEpisodeKey(line.branch, line.at)),
      );
    },
  };
};

/**
 * The earliest wall time an open, unblocked slice goes idle.
 *
 * @param slices - the slices the last idle pass judged.
 * @param fleetdStartedAt - when this fleetd process started, epoch milliseconds.
 * @param boundMs - the `Slice idle after` bound; `null` disables the rule.
 * @param now - the wall clock, epoch milliseconds.
 * @returns the deadline, or `null` where no slice can go idle later.
 */
export const sliceIdleDeadline = (
  slices: readonly SliceIdleReading[],
  fleetdStartedAt: number,
  boundMs: number | null,
  now: number,
): NextDeadline | null => {
  if (boundMs === null || slices.length === 0) return null;
  const verdicts = sliceIdle({ slices, fleetdStartedAt, boundMs, recordedEpisodes: new Set(), now: () => now });
  const since = slices.flatMap((slice, i) => (slice.blocked ? [] : [Date.parse(verdicts[i]!.clockStart)])).filter((at) => !Number.isNaN(at));
  return nextDeadline({ sliceIdleSince: since }, { sliceIdleMs: boundMs }, now);
};

/** The `## Plot Config` key naming the most `started` answer rows a desk may ever reach. */
export const CORRECTION_BUDGET_KEY = 'Correction budget';

/**
 * What the tick reads to decide whether fleetd should answer a desk's own
 * question: the marker, the desk's liveness (through `Processes.workerState`,
 * the same reading {@link deskDeadFromWorkerState} translates for the fixer),
 * the answer record's outcomes and `started` count for that desk, and the
 * configured `Correction budget`.
 *
 * The desk is read with no PR assumed (`hasPr` false): this world holds no PR
 * fact, and a dead agent's `PLOT-BLOCKED` marker is read from the tree only
 * where no PR is claimed.
 *
 * `liveFixer` answers `liveRun()` for every desk: in production that is the
 * {@link unblockApplier}'s `live`, which is true while a batch of role runs
 * started by an earlier tick has not ended.
 *
 * A failed answer-record read gives `null` for the outcomes and the `started`
 * count, which `unblockerDue` refuses as `record-unread`. A missing record
 * file reads as empty, not failed.
 *
 * @param repoRoot - the repository root.
 * @param scriptsDir - where the helper scripts are.
 * @param liveRun - whether an unblocker batch is live; `false` by default.
 * @param processes - the worker-state reader; {@link processesFiles} by default.
 * @returns the world the tick's unblock pass reads through.
 */
export const unblockWorldForRepo = (
  repoRoot: string,
  scriptsDir: string,
  liveRun: () => boolean = () => false,
  processes: Pick<Processes, 'workerState'> = processesFiles({ repoRoot, scriptDir: scriptsDir }),
): UnblockWorld => {
  const record = answerRecordFile({ cwd: repoRoot });
  return {
    marker: (worktree) => markerReading(worktree),
    deskDead: async (worktree) => {
      const state = await processes.workerState(worktree, false);
      return state.ok ? deskDeadFromWorkerState(state.value.state) : { dead: false, why: 'unread' };
    },
    liveFixer: async () => liveRun(),
    recordedOutcomes: async (worktree, askedAt) => {
      const rows = await record.rowsFor(worktree, askedAt);
      return rows.ok ? rows.value.map((row) => row.outcome) : null;
    },
    startedCount: async (worktree) => {
      const rows = await record.rowsForDesk(worktree);
      return rows.ok ? rows.value.filter((row) => row.outcome === 'started').length : null;
    },
    answerCap: async () => {
      const value = Number(await readConfigAsync({ repoRoot, scriptsDir }, CORRECTION_BUDGET_KEY, '2'));
      return Number.isInteger(value) && value >= 0 ? value : 2;
    },
  };
};

/**
 * Builds the {@link UnblockPorts} {@link applyUnblockDecisions} acts through
 * in production.
 *
 * Extracted from `run()`, matching {@link freshAgentPortsFor} and
 * {@link unblockWorldForRepo}, so a test can call this factory directly
 * rather than asserting on the daemon's whole process wiring — the first
 * "Done when" assertion in the plan's wave: a test that injects the
 * dependency cannot prove the production wiring; a test that calls this
 * builder can.
 *
 * `question` reads the marker's full text through `markerText`, never the
 * board note's clipped `firstLine`, so the role's prompt and every record row
 * carry the whole question.
 *
 * `run` awaits the role to its end and hands back the run's `finalText`
 * unparsed; `applyUnblockDecisions` parses it with `unblockOutcome`. The run
 * is bounded to {@link UNBLOCKER_BOUND_SECONDS}. A run whose end is not `ran`
 * (bound, turn limit, unstarted, and the rest of `AgentRunEnd`) answers
 * `{ ok: false }` with `run ended <answer>`, and its output is never parsed.
 * The command carries `.plot/agent-settings.json` from the main checkout as a
 * second `--settings` where that file exists, as the fixer's does. fleetd's
 * tick loop does not await this run: it hands the writes to
 * {@link unblockApplier}.
 *
 * @param deps.repoRoot - the repository root.
 * @param deps.scriptsDir - where the helper scripts are.
 * @param deps.boardOpts - `{ repoRoot, scriptsDir }`, read for `Worker command`.
 * @param deps.trees - the `Trees` port the default branch is fetched through;
 *   the git adapter by default.
 * @param deps.refs - the `Refs` port the role's files are read from
 *   `origin/<default>` through; the git adapter by default.
 * @param deps.agentSettingsFile - the main checkout's `.plot/agent-settings.json`,
 *   or `null` where it does not exist; real `fs` by default.
 * @param deps.agentRun - builds the runner for a command fragment;
 *   `agentRunCommand` over `boundedRunProcess` by default.
 * @returns the ports {@link applyUnblockDecisions} acts through.
 */
export const unblockPortsFor = (deps: {
  repoRoot: string;
  scriptsDir: string;
  boardOpts: { repoRoot: string; scriptsDir: string };
  trees?: Pick<Trees, 'fetch'>;
  refs?: Pick<Refs, 'defaultBranch' | 'showFile'>;
  agentSettingsFile?: (main: string) => string | null;
  agentRun?: (fragment: string) => AgentRun;
}): UnblockPorts => {
  const record = answerRecordFile({ cwd: deps.repoRoot });
  const roleTrees = deps.trees ?? treesGit({ repoRoot: deps.repoRoot, scriptDir: deps.scriptsDir });
  const roleRefs = deps.refs ?? refsGit({ repoRoot: deps.repoRoot, scriptDir: deps.scriptsDir });
  const agentSettingsFile =
    deps.agentSettingsFile ??
    ((main: string) => {
      const file = join(main, '.plot', 'agent-settings.json');
      return existsSync(file) ? file : null;
    });
  const agentRun =
    deps.agentRun ??
    ((fragment: string) =>
      agentRunCommand({
        boundedRun: boundedRunProcess(processesShell({ repoRoot: deps.repoRoot, scriptDir: deps.scriptsDir })),
        fragment,
        limitPatterns: undefined,
        now: () => Date.now(),
      }));
  return {
    record,
    now: () => new Date(),
    question: (worktree) => markerText(worktree),
    run: async ({ worktree, branch, question }) => {
      const main = mainCheckout(deps.repoRoot);
      const files = await roleFilesAt(
        { repoRoot: deps.repoRoot, trees: roleTrees, refs: roleRefs },
        { role: 'unblocker', outDir: join(deps.repoRoot, '.plot', 'state', 'unblocker'), settings: true },
      );
      if (files.read === 'refused') return { ok: false, detail: files.why };
      const roleAgent: RoleAgentRef = { name: 'unblocker', agentsFile: files.agentsFile, settingsFile: files.settingsFile };
      const command = roleCommand(roleAgent, files.maxTurns, files.tools);
      if (command.read === 'refused') return { ok: false, detail: command.why };
      const logFile = join(deps.repoRoot, '.plot', 'state', 'unblocker.log');
      const settings = agentSettingsFile(main);
      const fragment =
        settings === null ? command.command : `${command.command} --settings '${settings.replace(/'/g, `'\\''`)}'`;
      // The run starts its own transcript in the desk's transcript directory,
      // and the record keeps a later continuation from resuming it.
      const before = deskTranscriptHandles(worktree);
      const result = await agentRun(fragment).run({
        worktree,
        prompt: question,
        resumeId: '',
        role: 'unblocker',
        roleAgent,
        harness: '',
        model: '',
        effort: '',
        maxTurns: 0,
        maxSpendUsd: 0,
        boundSeconds: UNBLOCKER_BOUND_SECONDS,
        contextWindow: 0,
        capabilities: [],
        env: { PLOT_ROLE_GATE: join(main, 'skills', 'plot', 'scripts', 'board', 'plot-work-gate.mjs'), PLOT_ROLE_BRANCH: branch },
        logFile,
      });
      recordRoleSessions(worktree, [...deskTranscriptHandles(worktree)].filter((handle) => !before.has(handle)));
      if (!result.ok) return { ok: false, detail: result.why };
      if (result.value.end.answer !== 'ran') return { ok: false, detail: `run ended ${result.value.end.answer}` };
      return { ok: true, output: result.value.finalText ?? '' };
    },
    start: async ({ branch, worktree, answer, expectedAskedAt, beforeStart }) => {
      const base = await refsGit({ repoRoot: deps.repoRoot, scriptDir: deps.scriptsDir }).defaultBranch();
      return continueOnDesk({
        opts: deps.boardOpts,
        caller: 'fleetd',
        branch,
        worktree,
        main: base.ok ? base.value : '',
        previousPid: '',
        answer,
        expectedAskedAt,
        author: 'unblocker',
        beforeStart,
      });
    },
  };
};

/**
 * How many desks one tick is willing to cut.
 *
 * **THREE.** A tick's whole job is to keep the fleet moving, and a tick that
 * cut ten desks would spend minutes of `git worktree add` inside a pass measured
 * at 3.5 s — and would do it again 60 seconds later if the queue had not
 * drained. Three per tick reaches a cap of nine in three minutes, which is
 * faster than any queue this daemon has been measured against drains.
 *
 * It is a rate limit on the tick and NOT the fleet's size: the size is the
 * operator's `Parallel agents`, and `fleetSize` is what applies it.
 */
const DESKS_PER_TICK = 3;

/**
 * The cap, the machine reading, and the desks this tick offers.
 *
 * **THE CAP IS THE BOARD'S OWN `Parallel agents` CONTROL**, read fresh every
 * tick from the same file the board writes. A second number for *how many
 * agents may run at once* is exactly the drift the control exists to prevent —
 * an operator lowering the stepper and watching the daemon start a fourth agent
 * would be reading two answers to one question.
 *
 * **THE DESK PATHS ARE NAMED HERE BECAUSE THE DOMAIN MUST NOT INVENT ONE.**
 * Where a worktree goes depends on the `Worktree root` config key, which is an
 * adapter's reading; the decision takes the paths and starts at most that many.
 *
 * **THE MACHINE IS SAMPLED, AND AN UNSAMPLED ONE IS NOT A STARVED ONE.** A
 * measurement that fails answers `unmeasured`, which `fleetSize` treats as
 * clear: an absent veto is not a refusal.
 *
 * @param repoRoot - the repository root.
 * @param scriptsDir - where the helper scripts are.
 * @returns what the fleet may grow to this tick.
 */
export const fleetCapForRepo = async (
  repoRoot: string,
  scriptsDir: string,
): Promise<FleetCap> => {
  const context = { repoRoot, scriptDir: scriptsDir };
  const settings = await readFleetSettings({ repoRoot, scriptsDir });
  const reading = await machineSystem(context).measure(MACHINE_SAMPLES);
  const spawnCostMs = reading.ok ? reading.value.spawnCostMs : null;

  // THE NAMING IS THE SCRIPT'S AND THE PATHS ARE EMPTY, deliberately.
  //
  // `plot-dispatch.sh --start` already names a desk from its own `Worktree
  // root` and a fresh session id, and that convention is the one every other
  // desk on the estate follows. A daemon that rebuilt the path here would be
  // this file's own second naming convention — precisely what
  // `resolve_wt_root`'s comment refuses, since a second convention gives
  // path-guessing a second way to be wrong.
  //
  // So the LIST'S LENGTH is what the decision reads — it is this tick's rate
  // limit, and it is the only thing the domain needs to bound a start — while
  // its contents are the performer's `PLOT_START_DESK`, which the script reads
  // as *name it yourself* when empty. The port still takes a desk, because a
  // caller that HAS one must be able to say so; this caller does not.
  return {
    size: settings.parallelAgents,
    headroom: headroomFor(spawnCostMs),
    spawnCostMs,
    desks: Array.from({ length: DESKS_PER_TICK }, () => ''),
  };
};

/**
 * How many uncommitted paths one worktree carries.
 *
 * **UNREADABLE DIRT COUNTS AS DIRT.** A tree that could not be measured may
 * hold work, and the finding for that tree is *a person reads it* rather than
 * *here is the removal command* — so a refused reading answers one, not zero.
 *
 * **A PRUNABLE ENTRY IS NOT ASKED AND CARRIES NO DIRT.** There is nothing at
 * the path to read, and `git status` there would answer about whatever now
 * occupies it. Zero is honest of a directory that is gone; the disposition is
 * `prune` whatever this returns, so the number is only ever what the report
 * prints.
 *
 * @param trees - the trees port.
 * @param path - the worktree's absolute path.
 * @param prunable - git's own view that the directory is gone.
 * @returns the count, or 1 where the reading was refused.
 */
const dirtyCountOf = async (
  trees: ReturnType<typeof treesGit>,
  path: string,
  prunable: boolean,
): Promise<number> => {
  if (prunable) return 0;
  const answer = await trees.dirtyPaths(path);
  return answer.ok ? answer.value.length : 1;
};

/**
 * One worktree as the tick's unclaimed-tree finding reads it.
 *
 * A tree that is the main checkout or holds a branch a plan names carries a
 * `dirtyCount` of 0 and is not asked: `isUnclaimedTree` excludes both before
 * any rule reads the count. Every other tree is asked through `dirtOf`; a
 * prunable one answers 0 there because its directory is gone.
 *
 * @param tree - the entry as `git worktree list` reported it.
 * @param lines - the plan lines this tick read, keyed by branch.
 * @param dirtOf - counts a tree's uncommitted paths.
 * @returns the tree reading, without `registered`.
 */
export const treeReadingOf = async (
  tree: { path: string; branch: string; isMain: boolean; prunable: boolean },
  lines: ReadonlyMap<string, { plan: string }>,
  dirtOf: (path: string, prunable: boolean) => Promise<number>,
): Promise<TreeReading> => {
  // A DETACHED TREE NAMES NO BRANCH, so no plan can name it. The empty string
  // is the reading rather than a lookup that would match the plan line of
  // whatever branch sorts first.
  const planNamed = tree.branch !== '' && lines.has(tree.branch);
  return {
    path: tree.path,
    branch: tree.branch,
    isMain: tree.isMain,
    prunable: tree.prunable,
    planNamed,
    plan: lines.get(tree.branch)?.plan ?? '',
    dirtyCount: tree.isMain || planNamed ? 0 : await dirtOf(tree.path, tree.prunable),
  };
};

/**
 * The queue, supervisor and index monitor's own plan store: `origin/<default>`,
 * never the checkout's working tree.
 *
 * A plan approved on the host moves `origin/<default>` and nothing else — the
 * daemon's checkout is not fast-forwarded by anything but an operator's own
 * `git fetch` + merge, so a store reading the working tree could stay behind a
 * host-side approval indefinitely (measured 2026-10-26: a 17-minute gap between
 * approval and the queue noticing). `refs.defaultBranch()` is asked fresh on
 * every call rather than once at construction, so a ref that starts resolvable
 * and later is not (a detached fixture, a deleted remote) answers the empty
 * list the brief requires instead of the ref this function resolved at
 * start-up.
 *
 * Every OTHER `PlanStore` operation on the adapters this function builds
 * (`config`, `listDir`, `readText`, `writeText`) still reads the working
 * tree — unrelated callers (`approve.ts`, `deliver.ts`, …) read the checkout
 * they are about to act on, and this function's callers only ever reach
 * `listPlans`/`readPlans`.
 *
 * @param context - where the scripts live and which repository to parse in.
 * @param refs - the ref reader, already constructed by the caller.
 * @returns a `PlanStore` whose `listPlans`/`readPlans` read `origin/<default>`.
 */
const fleetPlanStore = (context: { repoRoot: string; scriptDir: string }, refs: Refs): PlanStore => {
  const scripts = scriptsShell(context);
  const storeFor = async (): Promise<Pick<PlanStore, 'listPlans' | 'readPlans' | 'readPlansAt'> | null> => {
    const source = await planningCloneFor(context).read();
    if (source.kind === 'unknown') return unreadPlans;
    if (source.kind === 'source') return source.plans(`origin/${source.mainBranch}`);
    const base = await refs.defaultBranch();
    if (!base.ok) return null;
    const planDir = await planDirectory(scripts);
    return planStoreRef(refs, context, `origin/${base.value}`, planDir);
  };
  const shell = planStoreShell(context);
  return {
    listPlans: async () => {
      const store = await storeFor();
      return store === null ? answered([]) : store.listPlans();
    },
    readPlans: async (files) => {
      const store = await storeFor();
      return store === null ? answered([]) : store.readPlans(files);
    },
    readPlansAt: async (blobs, prefixes) => {
      const store = await storeFor();
      return store === null ? failed<readonly PlanRecord[]>() : store.readPlansAt(blobs, prefixes);
    },
    readPlan: shell.readPlan,
    config: shell.config,
    listDir: shell.listDir,
    readText: shell.readText,
    writeText: shell.writeText,
  };
};

/**
 * The plan store auto-deliver reads a candidate's `Rejected:` record from: the
 * source the pulse read its plans from.
 *
 * `plot-fleet-scan.sh` reads plans from `origin/<default>` when that ref
 * resolves to a commit, and from the working tree when it does not. This store
 * applies the same rule on every call, so a plan the pulse names is read from
 * the tree the pulse read it in — never from a checkout that lags the ref.
 *
 * @param context - where the scripts live and which repository to read.
 * @param refs - the ref reader, already constructed by the caller.
 * @returns a `PlanStore` whose `listPlans`, `readPlans` and `readPlan` read the
 *   pulse's plan source; every other operation reads the working tree.
 */
export const pulsePlanStore = (context: { repoRoot: string; scriptDir: string }, refs: Refs): PlanStore => {
  const scripts = scriptsShell(context);
  const shell = planStoreShell(context);
  const storeFor = async (): Promise<PlanStore> => {
    const source = await planningCloneFor(context).read();
    if (source.kind === 'unknown') return { ...shell, ...unreadPlans, readPlan: async () => failed() };
    if (source.kind === 'source') return source.plans(`origin/${source.mainBranch}`);
    const base = await refs.defaultBranch();
    if (!base.ok) return shell;
    const ref = `origin/${base.value}`;
    const resolved = await refs.resolve(`${ref}^{commit}`);
    if (!resolved.ok) return shell;
    return planStoreRef(refs, context, ref, await planDirectory(scripts));
  };
  return {
    ...shell,
    listPlans: async () => (await storeFor()).listPlans(),
    readPlans: async (files) => (await storeFor()).readPlans(files),
    readPlan: async (file) => (await storeFor()).readPlan(file),
  };
};

/**
 * The workspace's package names, for the changeset gate.
 *
 * Read from `pnpm-workspace.yaml`'s packages by way of each `package.json`,
 * because that is what `check-changeset-packages.sh` reads and a second source
 * would let the gate and the script disagree about what a valid package is.
 *
 * @param repoRoot - the repository root.
 * @returns the package names; empty when they cannot be read.
 */
const workspacePackagesIn = async (repoRoot: string): Promise<readonly string[]> => {
  const names: string[] = [];
  const root = fileOrNull(join(repoRoot, 'package.json'));
  if (root !== null) {
    try {
      const parsed = JSON.parse(root) as { name?: string };
      if (typeof parsed.name === 'string') names.push(parsed.name);
    } catch {
      // A root package.json that does not parse leaves the list shorter rather
      // than refusing: the gate reports an unknown package, which is legible.
    }
  }
  const dirs = await readdir(join(repoRoot, 'packages')).catch(() => [] as string[]);
  for (const dir of dirs) {
    const text = fileOrNull(join(repoRoot, 'packages', dir, 'package.json'));
    if (text === null) continue;
    try {
      const parsed = JSON.parse(text) as { name?: string };
      if (typeof parsed.name === 'string') names.push(parsed.name);
    } catch {
      continue;
    }
  }
  return names;
};

/**
 * Proves the configured `Worker command` can write before `startAgents` hands
 * any `worker-start` write over to it.
 *
 * **EACH STARTED AGENT'S PROMPT IS PROBED**: `promptsOf` resolves one prompt
 * per `worker-start` write, and the probe tests each distinct file once. A
 * refused write here means a dispatched agent would meet the same refusal, so
 * nothing in this tick's `worker-start` writes is handed over.
 *
 * **A TICK WITH NOTHING TO START SPENDS NOTHING.** `report.handOver?.writes`
 * is read before `Worker command` is, so a tick whose queue is empty, or
 * whose free agents are all already assigned, never reaches the probe — the
 * same reasoning that keeps `--once` free when no agent needs starting.
 *
 * **ABSENT IS NOT FALSE.** An empty, unconfigured or `none` `Worker command`
 * is not probed (`writeProbeNeeded`) and is left to `startFreeAgent`'s own
 * answer; this only refuses an OBSERVED failure to write. A stale print
 * proceeds and reports its fix (`writeProbeOutcome`).
 *
 * **ONE PROBE PER COMMAND AND PROMPT FILE, THEN A BACKOFF.** `memo` holds
 * each file's last answer under the command and the hash of the file's
 * content. `writeProbeReusable` decides whether it is reused; a reused `no`
 * still refuses, and a reused `unanswerable` still proceeds. A refused charter
 * and a file that cannot be read are probed every time.
 *
 * @param report - what the tick decided.
 * @param probe - what runs the prompt files once, in a scratch desk.
 * @param readWorkerCommand - reads the configured `Worker command`.
 * @param warn - where a refusal is reported.
 * @param promptsOf - resolves the prompt of each `worker-start` write, in order.
 * @param memory - the held answers, the file hash reader and the clock; a call
 *   without `memo` holds nothing across calls.
 * @returns `true` to let `startAgents` proceed, `false` to skip it entirely.
 */
export const probeBeforeStarting = async (
  report: TickReport,
  probe: WriteProbe,
  readWorkerCommand: () => Promise<string>,
  warn: (s: string) => void,
  promptsOf: (writes: readonly { readonly branch: string; readonly worktree: string }[]) => Promise<readonly ProbePrompt[]>,
  memory: WriteProbeMemory = {},
): Promise<boolean> => {
  const starts = (report.handOver?.writes ?? []).flatMap((item) => (item.kind === 'worker-start' ? [item] : []));
  if (starts.length === 0) return true;

  const command = await readWorkerCommand();
  if (!writeProbeNeeded(command)) return true;

  const prompts = await promptsOf(starts);
  if (prompts.length === 0) {
    const outcome = writeProbeOutcome(await probe.check(command, prompts));
    if (outcome.message !== undefined) warn(`plot-fleetd: ${outcome.message}\n`);
    return outcome.answer === 'proceed';
  }

  const memo = memory.memo ?? new Map<string, WriteProbeMemoEntry>();
  const hashOf = memory.hashOf ?? promptFileHash;
  const now = (memory.now ?? Date.now)();
  const results: { result: PortResult<WriteProbeReading>; nextAt: number | undefined }[] = [];
  const probed = new Set<string>();
  for (const prompt of prompts) {
    if ('refused' in prompt) {
      results.push({ result: await probe.check(command, [prompt]), nextAt: undefined });
      continue;
    }
    if (probed.has(prompt.file)) continue;
    probed.add(prompt.file);
    const key = `${command}\0${prompt.file}`;
    const hash = await hashOf(prompt.file);
    const held = memo.get(key);
    if (held !== undefined && writeProbeReusable(held.held, hash, now)) {
      results.push({ result: held.result, nextAt: writeProbeNextAt(held.held) });
      continue;
    }
    const result = await probe.check(command, [prompt]);
    if (hash === undefined) {
      memo.delete(key);
      results.push({ result, nextAt: undefined });
      continue;
    }
    const reading = writeProbeResultReading(result);
    const next: WriteProbeHeld = { reading, hash, at: now, backoffMs: writeProbeBackoff(held?.held, hash, reading) };
    memo.set(key, { held: next, result });
    results.push({ result, nextAt: writeProbeNextAt(next) });
  }

  const combined = writeProbeCombined(results.map((r) => r.result));
  const outcome = writeProbeOutcome(combined);
  if (outcome.message !== undefined) {
    const note =
      outcome.answer === 'refuse'
        ? ` ${writeProbeRetryNote(results.find((r) => r.result === combined)?.nextAt, now)}`
        : '';
    warn(`plot-fleetd: ${outcome.message}${note}\n`);
  }
  return outcome.answer === 'proceed';
};

/** One held probe answer and the port result it came from, so a reused answer reports what the probe reported. */
export interface WriteProbeMemoEntry {
  readonly held: WriteProbeHeld;
  readonly result: PortResult<WriteProbeReading>;
}

/** What `probeBeforeStarting` reads to reuse an earlier probe answer. */
export interface WriteProbeMemory {
  /** Held answers keyed by `Worker command` and prompt file; fleetd keeps one for its lifetime. */
  readonly memo?: Map<string, WriteProbeMemoEntry>;
  /** The hash of a prompt file's content, or `undefined` where it cannot be read. */
  readonly hashOf?: (file: string) => Promise<string | undefined>;
  /** The wall clock, epoch milliseconds. */
  readonly now?: () => number;
}

/**
 * The SHA-256 of a prompt file's content.
 *
 * @param file - the absolute path of the prompt file.
 * @returns the hex digest, or `undefined` where the file cannot be read.
 */
export const promptFileHash = async (file: string): Promise<string | undefined> => {
  try {
    return createHash('sha256').update(await readFile(file)).digest('hex');
  } catch {
    return undefined;
  }
};

/**
 * The cause a failed `assignSlice` names in the supervisor's log.
 *
 * @param answer - the performer's answer, not answered.
 * @returns the reason the performer gave, or what a `failed` answer means.
 */
export const handOverFailure = (answer: { ok: false; why: 'failed' } | { ok: false; why: 'unaskable'; reason?: string }): string =>
  answer.why === 'unaskable'
    ? (answer.reason ?? 'the agent has no manifest to write')
    : 'its manifest could not be read or written';

/**
 * Applies the tick's `agent-assign` and `worker-start` writes — what this
 * daemon performs.
 *
 * **IT APPLIES TWO KINDS AND SKIPS EVERY OTHER.** The tick names reaps, blocked
 * markers and corrections too, and none of them is performed here, so a write
 * it does not own is left for whoever does. Naming the kind rather than falling
 * through a default is `perform-fs.ts`'s discipline — *skipped on purpose* and
 * *a kind the author forgot* look identical from inside a loop.
 *
 * **`agent-assign` WAS THE SECOND KIND AND IT WAS MISSING.** Measured
 * 2026-09-06: a tick reported `handed=8` while all eight agents stayed
 * `branch: ""`, because this loop filtered to `worker-start` alone. Six were
 * written into their manifests by hand, twice in one day. A summary naming a
 * write nobody makes is worse than no summary.
 *
 * **THE ASSIGNMENT GOES FIRST**, so an agent started by this same pass is not
 * handed a slice in the pass that created it. `matchQueue` read the fleet as it
 * was; a new desk was not in that reading and must wait for the next one.
 *
 * **A START THAT FAILS COSTS ONE TICK.** The next tick re-derives the queue and
 * the fleet from disk and reaches the same decision if the shortage is still
 * there, which is the same recovery a `kill -9` gets. So a failure is reported
 * and the loop continues; there is nothing to retry and nothing to remember.
 *
 * **A HAND-OVER IS CHECKED AGAIN, IMMEDIATELY BEFORE IT IS MADE.** #1149
 * measured a 78-minute-old tick reading that handed a merged, refless branch
 * to an agent. `handOverCheck` reads the reading's age plus a fresh
 * `remoteHead` and `queuedHasLanded`, asked only for a branch about to be
 * handed over — at most this tick's free agents. Every answer but
 * `hand-over` withholds the write and reports why; nothing is retried or
 * remembered, the same recovery a failed `assignSlice` call already gets.
 *
 * @param report - what the tick decided.
 * @param performer - what starts an agent on this machine.
 * @param world - what a hand-over is checked against, asked fresh per branch.
 * @param write - where the started agents are reported.
 * @param warn - where a start that could not be made is reported.
 * @returns how many agents were actually started.
 */
export const startAgents = async (
  report: TickReport,
  performer: Performer,
  world: HandOverWorld,
  write: (s: string) => void,
  warn: (s: string) => void,
): Promise<number> => {
  let started = 0;
  const startedAt = report.startedAt;

  for (const item of report.handOver?.writes ?? []) {
    if (item.kind !== 'agent-assign') continue;

    // THE AGE IS TESTED BEFORE EITHER FRESH READING IS ASKED FOR. A stale
    // reading withholds the hand-over whatever `remoteHead` and
    // `queuedHasLanded` would answer, so a stale tick spends neither a git
    // call nor a host call on a branch it is about to withhold anyway.
    const ageMs = world.now() - startedAt;
    if (ageMs > HAND_OVER_MAX_AGE_MS) {
      write(`  ${item.branch}: not handed — stale\n`);
      continue;
    }

    const [refNow, landedNow] = await Promise.all([
      world.remoteHead(item.branch),
      world.queuedHasLanded(item.branch),
    ]);
    const check = handOverCheck({ ageMs, refNow, landedNow });
    if (check !== 'hand-over') {
      write(`  ${item.branch}: not handed — ${check}\n`);
      continue;
    }

    const answer = await performer.assignSlice(item.session, item.branch, item.slug, item.base);
    if (!answer.ok) {
      warn(`plot-fleetd: ${item.branch} could not be handed over to ${item.session}: ${handOverFailure(answer)}; the next tick re-derives the queue\n`);
      continue;
    }
    // A REFUSAL IS REPORTED, NOT SWALLOWED. `false` means the agent had taken
    // other work between the tick's reading and this write — nothing is wrong,
    // but a hand-over the summary counted did not happen, and a reader
    // comparing `handed=` against the fleet must be able to see why.
    write(
      answer.value
        ? `  ${item.branch}: handed to ${item.session}\n`
        : `  ${item.branch}: not handed — ${item.session} had already taken work\n`,
    );
  }

  for (const item of report.handOver?.writes ?? []) {
    if (item.kind !== 'worker-start') continue;
    const answer = await performer.startFreeAgent(item.worktree);
    if (!answer.ok) {
      // `unaskable` IS A FIRST-CLASS ANSWER AND NOT A FAILURE. It means the
      // repository has no `Worker command`, or `none` — asked, and answered
      // *we start them by hand* — or a command that does not run
      // `plot-worker-loop.sh`, which a free agent needs to wait (#1124). The
      // line says what to configure rather than reading as an error to chase
      // every sixty seconds.
      warn(
        answer.why === 'unaskable'
          ? 'plot-fleetd: nothing starts free agents in this repository — set `Worker command` in Plot Config to `PLOT_UNATTENDED=1 plot-worker-loop.sh`; `/plot-fleet --start 1` names what is configured now\n'
          : 'plot-fleetd: an agent could not be started; the next tick re-derives the queue and tries again\n',
      );
      continue;
    }
    started += answer.value;
  }
  if (started > 0) write(`  started ${started} free agent(s) for the queue\n`);
  return started;
};

/**
 * Applies the tick's `notify` writes. Each message is sent through the
 * `Notifier`, all of them concurrently, so the slowest command bounds the
 * pass. Each rung is then appended to `.plot/state/escalations.tsv` and held
 * in `memory`, with the status `sent`, `unaskable` or `failed <code>`.
 *
 * The notifier is asked for only where the tick holds at least one `notify`
 * write. A failed append is reported on `warn` once per memory.
 *
 * @param report - what the tick decided.
 * @param repoRoot - the repository root the TSV lives under.
 * @param notifier - answers the `Notifier` to send through.
 * @param memory - the rungs this daemon process applied; each applied rung is added.
 * @param write - where a sent notification is reported.
 * @param warn - where a failed append is reported.
 */
export const notifyEscalations = async (
  report: TickReport,
  repoRoot: string,
  notifier: () => Promise<Notifier>,
  memory: EscalationMemory,
  write: (s: string) => void,
  warn: (s: string) => void,
): Promise<void> => {
  const items = report.decision.writes.filter((item): item is NotifyWrite => item.kind === 'notify');
  if (items.length === 0) return;
  const sender = await notifier();
  const results = await Promise.all(items.map((item) => sender.notify(item.message)));
  items.forEach((item, i) => {
    const result = results[i];
    const status = result.ok ? 'sent' : result.why === 'unaskable' ? 'unaskable' : `failed ${result.code}`;
    const record = {
      worktree: item.worktree,
      askedAt: item.askedAt,
      rung: item.rung,
      at: new Date().toISOString(),
      status,
    };
    rememberEscalation(memory, record);
    if (!appendEscalation(repoRoot, record) && !memory.appendFailureReported) {
      memory.appendFailureReported = true;
      warn(
        `plot-fleetd: could not append to ${escalationsPath(repoRoot)}; ` +
          'escalated rungs are held in memory until the daemon restarts\n',
      );
    }
    if (result.ok) write(`  ${item.worktree}: notified at ${item.rung}\n`);
  });
};

/**
 * Applies the tick's `idle-notify` writes. Each message is sent through the
 * `Notifier`, all of them concurrently, so the slowest command bounds the
 * pass; each result then appends one `notified` run-log line whose outcome is
 * the status `sent`, `unaskable` or `failed <code>`, then `: ` and the send
 * time ({@link import('@plot-pm/domain/rules/notified-sent-at').encodeNotifiedOutcome}).
 *
 * **THE LINE'S `at` IS THE EPISODE'S START, NOT THE SEND TIME.** The
 * idle rule's episode key is `(branch, episodeStart)`
 * ({@link import('@plot-pm/domain/rules/slice-idle').idleEpisodeKey}), and
 * the `notified` lines already in the run log ARE the recorded set — no
 * second ledger. Stamping `at` with the real send time would make every
 * later tick's `recordedEpisodes()` read a key this line can never match,
 * so the same stall would notify again every tick rather than once.
 *
 * **DELIVERY IS AT LEAST ONCE.** A crash between the send and the append
 * repeats the message after a restart — the plan's stated, accepted trade.
 *
 * @param report - what the tick decided.
 * @param repoRoot - the repository root the run log lives under.
 * @param notifier - answers the `Notifier` to send through.
 * @param planOf - the plan file name (without `.md`) naming a branch; `''` where none does.
 * @param write - where a sent notification is reported.
 * @param warn - where a failed append is reported.
 * @param now - the clock the send time is read from, epoch milliseconds.
 */
export const notifyIdleSlices = async (
  report: TickReport,
  repoRoot: string,
  notifier: () => Promise<Notifier>,
  planOf: (branch: string) => Promise<string>,
  write: (s: string) => void,
  warn: (s: string) => void,
  now: () => number = Date.now,
): Promise<void> => {
  const items = report.decision.writes.filter((item): item is IdleNotifyWrite => item.kind === 'idle-notify');
  if (items.length === 0) return;
  const sender = await notifier();
  const results = await Promise.all(items.map((item) => sender.notify(item.message)));
  const sentAt = new Date(now()).toISOString();
  const log = runLogFile({ cwd: repoRoot });
  for (const [i, item] of items.entries()) {
    const result = results[i];
    const status = result.ok ? 'sent' : result.why === 'unaskable' ? 'unaskable' : `failed ${result.code}`;
    // THE DECODER DROPS A LINE WITH NO PLAN, so an empty one would never read
    // back as a recorded episode and the stall would notify every tick. A branch
    // no plan names falls back to the branch itself.
    const plan = (await planOf(item.branch)) || item.branch;
    const appended = await log.append({
      plan,
      branch: item.branch,
      pr: '',
      head: '',
      step: 'notified',
      outcome: encodeNotifiedOutcome(status, sentAt),
      at: item.episodeStart,
    });
    if (!appended.ok) warn(`plot-fleetd: could not append to the run log for ${item.branch}\n`);
    if (result.ok) write(`  ${item.branch}: idle notification sent\n`);
  }
};

/**
 * Runs the daemon.
 *
 * **THE INTERVAL IS WAITED AFTER A TICK, NOT BETWEEN STARTS.** A slow tick
 * delays the next one rather than overlapping it, so two ticks never run at
 * once on one registry — which is the cheapest answer to the plan's open
 * question about whether the daemon needs a lock.
 *
 * **A TICK THAT CANNOT COMPLETE DOES NOT END THE LOOP.** `tick` reports the
 * reason rather than throwing, so a git that would not fork or a registry
 * removed mid-pass costs one tick's readings and nothing else. The reason goes
 * to {@link warn} and the loop takes its next tick, which re-reads everything
 * from disk. That is the same recovery a restart performs, which is why the
 * daemon needs no journal and the OS supervisor needs no help.
 *
 * @param argv - the arguments after the script name.
 * @param here - the directory this artifact sits in.
 * @param write - where the tick lines go.
 * @param sleep - how to wait; a test supplies its own.
 * @param stop - asked before each tick; true ends the loop.
 * @param warn - where an incomplete tick and an unparsable manifest are reported.
 * @returns the process exit code.
 */
/**
 * This tick's judgement of every desk, as the report holds it.
 *
 * **A PROJECTION, NEVER A SECOND COMPUTATION.** Every field is read off the
 * report the tick already produced — no gate is re-run and `supervise()` is not
 * called again. That is the whole constraint of the plan this implements: the
 * cause exists and carrying it is the work.
 *
 * **EVERY JUDGED DESK, INCLUDING THE LIVE ONES.** `reportTick` drops
 * `verdict === 'leave'` before printing, because a log of a quiet estate should
 * be quiet. A reader asking *what does this desk owe* needs the opposite: an
 * absent row must mean only *the tick did not judge this desk*, and filtering
 * the live ones out here would give that absence a second meaning.
 *
 * **AN INCOMPLETE TICK JUDGED NOTHING, AND THE ROWS SAY SO.** Such a tick
 * carries an empty decision by contract, so this writes an empty `rows` with a
 * current `at` — which reads as *the supervisor ran and placed no desk*, not as
 * a stale report. The alternative, leaving the previous tick's file in place,
 * would let a report the estate has moved past keep answering.
 *
 * @param report - what the tick decided.
 * @returns the report to write.
 */
const reportFor = (report: TickReport): SupervisionReport => ({
  v: SUPERVISION_REPORT_VERSION,
  at: report.startedAt,
  rows: report.decision.detail.agents.map((row) => ({
    branch: row.branch,
    worktree: row.worktree,
    verdict: row.supervision.verdict,
    cause: row.supervision.cause,
  })),
});

/**
 * Writes this tick's report, and says nothing when it cannot.
 *
 * **IT IS NOT GUARDED BY `--dry-run`, AND THAT IS THE POINT.** `--dry-run`
 * suppresses the writes that change what an agent DOES — corrections, markers,
 * reaps. This changes no desk: it is the tick's observation, the same kind of
 * output as the stdout line a dry run already prints. Suppressing it would leave
 * the board showing a cause the estate has moved past, which is the failure this
 * whole channel removes.
 *
 * **A FAILED WRITE COSTS A FIELD, NEVER A TICK.** The daemon's job is to
 * supervise. A read-only filesystem, a full disk or a missing git dir leaves the
 * board with no cause — which it already renders as *the tick did not judge this
 * desk* — and the warning goes to stderr, where an incomplete tick's line goes,
 * because it is the stream a person reads when the supervisor is misbehaving.
 *
 * @param report - what the tick decided.
 * @param store - where the report goes.
 * @param warn - where a failed write is named.
 */
export const writeSupervisionReport = async (
  report: TickReport,
  store: SupervisionReportStore,
  warn: (s: string) => void,
): Promise<void> => {
  try {
    const written = await store.write(reportFor(report));
    if (!written.ok) warn('plot-fleetd: could not write the supervision report\n');
  } catch (err) {
    // A THROWN WRITE IS THE SAME FACT AS A FAILED ONE: the board gets no cause.
    // Caught here rather than at the loop, so a filesystem that rejects cannot
    // take the tick's own recovery path with it.
    warn(
      `plot-fleetd: could not write the supervision report: ${err instanceof Error ? err.message : String(err)}\n`,
    );
  }
};

/**
 * Starts the fresh session for a spent desk: registers a new agent for it, then
 * continues the desk.
 *
 * **THE DESK HAS NO MANIFEST, SO ONE IS WRITTEN FIRST.** The loop's exit trap
 * removed the spent agent's manifest, and `continueOnDesk` refuses a desk no
 * manifest names. The fresh agent is a new agent: a new session id, which is
 * also its `resumeId`, so the loop finds no transcript and creates a session.
 *
 * **THE ORDER IS REGISTER, THEN CONTINUE'S CHECKS, THEN `beforeStart`, THEN THE
 * SPAWN.** The caller's record row is written in `beforeStart`, after continue
 * accepted the desk and before it spawned, so a crash never starts two
 * sessions. A crash between the registration and the row leaves a manifest and
 * no process, which the next tick's supervision reads as a dead agent.
 *
 * **A MANIFEST THAT STARTED NOTHING IS REMOVED.** A refusal, a failure or a
 * throw after the registration deregisters the agent, so no ghost registration
 * stays.
 *
 * @param input - the desk, the answer, and the caller's `beforeStart`.
 * @param deps - the registry port, the `Worker command`, an id source, and the
 *   continue workflow.
 * @returns what continue answered, or `failed` where the registration failed.
 */
export const startFreshSession = async (
  input: {
    branch: string;
    worktree: string;
    answer: string;
    main: string;
    beforeStart: () => Promise<boolean>;
  },
  deps: {
    agents: Pick<Agents, 'register' | 'deregister'>;
    command: string;
    newSession: () => string;
    continueDesk: (input: DeskContinuationInput) => Promise<DeskContinuation>;
    opts: DeskContinuationInput['opts'];
  },
): Promise<DeskContinuation> => {
  const session = deps.newSession();
  const registered = await deps.agents.register({
    session,
    branch: input.branch,
    worktree: input.worktree,
    command: deps.command,
  });
  if (!registered.ok) {
    return { kind: 'failed', error: 'the fresh agent could not be registered' };
  }
  try {
    const result = await deps.continueDesk({
      opts: deps.opts,
      // registryd is the master agent's own in-process recovery daemon — not a
      // person, and not `PLOT_UNATTENDED` either, since nothing here reads it.
      caller: 'fleetd',
      branch: input.branch,
      worktree: input.worktree,
      main: input.main,
      previousPid: '',
      answer: input.answer,
      fresh: true,
      beforeStart: input.beforeStart,
    });
    if (result.kind !== 'started') await deps.agents.deregister(session);
    return result;
  } catch (error) {
    await deps.agents.deregister(session);
    throw error;
  }
};

/**
 * When one dirty path of a desk last changed, in epoch milliseconds.
 *
 * Takes one entry `Trees.dirtyPaths` listed: a rename reads its new path,
 * and a quoted path is unquoted. A missing path reads through its nearest
 * existing parent directory, whose time moves when the path is removed.
 * The desk root's own time is never read, because the loop writes its
 * records there after the ending.
 *
 * @param worktree - the desk.
 * @param entry - one dirty path, relative to the desk.
 * @returns the time; `'no-time'` where the nearest existing parent is the
 *   desk root; `'unreadable'` where a stat failed for a reason other than a
 *   missing path.
 */
export const pathChangedAt = async (worktree: string, entry: string): Promise<PathChangedAt> => {
  const arrow = entry.indexOf(' -> ');
  let path = arrow >= 0 ? entry.slice(arrow + 4) : entry;
  if (path.length >= 2 && path.startsWith('"') && path.endsWith('"')) path = path.slice(1, -1);
  path = path.replace(/\/+$/, '');
  while (path !== '' && path !== '.' && path !== '/') {
    try {
      return (await stat(join(worktree, path))).mtimeMs;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') return 'unreadable';
    }
    path = dirname(path);
  }
  return 'no-time';
};

/**
 * The desk reads {@link startFreshAgents} takes in production.
 *
 * `asks.asked` is memoized for the lifetime of this call — one call per
 * tick, per {@link startFreshAgents}'s production call site — keyed by
 * plan, branch and ending time, so a tick with several candidates on the
 * same branch and ending reads `.plot/state/ending-asks.tsv` once rather
 * than once per candidate.
 *
 * @param context - the repository and its scripts directory.
 * @param asks - the `.plot/state/ending-asks.tsv` store.
 * @param askMerged - asks the host (or a tick's memo) whether a PR for a
 *   branch merged.
 * @param tally - the host-call counter this step adds to, one per question
 *   actually asked — a memo hit still counts, as {@link worldForRepo}'s own
 *   `prMerged` counts a shared `merges` answer.
 * @param askMergedHeads - asks the host for the head shas of a branch's
 *   merged PRs; the host shell's `pr-merged-heads` by default.
 * @returns the desk-file, held-files, marker and ask reads.
 */
export const freshAgentDeskReads = (
  context: { repoRoot: string; scriptDir: string },
  asks: Pick<EndingAskRecordStore, 'asked'>,
  askMerged: (branch: string) => ReturnType<Host['prMerged']>,
  tally: HostTally = { calls: 0 },
  askMergedHeads: (branch: string) => ReturnType<Host['prMergedHeads']> = (branch) =>
    hostShell(context).prMergedHeads(branch),
  editHolds: EditHoldReader = editHoldReader(stateHomeOfOpts({ repoRoot: context.repoRoot })),
  indexRows: () => Promise<readonly PrIndexRow[]> = prIndexRowsOf(hostShell(context), prIndexFile({ cwd: context.repoRoot })),
): {
  deskFile: (worktree: string, name: string) => string | null;
  loopAlive: (worktree: string) => boolean;
  heldFiles: (worktree: string) => Promise<readonly string[] | null>;
  hasMarker: (worktree: string) => Promise<boolean>;
  asks: FreshAgentAskReads;
} => {
  let rows: Promise<readonly PrIndexRow[]> | undefined;
  const askedMemo = new Map<string, ReturnType<EndingAskRecordStore['asked']>>();
  const askedOnce: Pick<EndingAskRecordStore, 'asked'> = {
    asked: (plan, branch, endingAt) => {
      const key = `${plan}\t${branch}\t${endingAt}`;
      const cached = askedMemo.get(key);
      if (cached !== undefined) return cached;
      const result = asks.asked(plan, branch, endingAt);
      askedMemo.set(key, result);
      return result;
    },
  };
  return {
    deskFile: (worktree, name) => fileOrNull(join(worktree, name)),
    // A CANDIDATE HAS NO MANIFEST, so the desk's `.plot-worker.pid` is the one
    // pid source `deskLoopAlive` reads here.
    loopAlive: (worktree) => readDeskLoop(worktree, { kind: 'unnamed' }).loop.kind === 'alive',
    // A DEDICATED READ, NOT `world`'s `dirtyPaths` OR `dirtyCountOf`. Both
    // collapse a failed read into a lossy value (`[]` or a count of `1`) for
    // their own consumers; `holdingWorkAnswer` needs `null` preserved so it can
    // say the files could not be listed rather than claiming none are held.
    heldFiles: async (worktree) => {
      const answer = await treesGit(context).dirtyPaths(worktree);
      return answer.ok ? answer.value : null;
    },
    // A MARKER, NOT A DECLARATION: a marker written on a prior tick stops a
    // second write, whatever the declaration file holds.
    hasMarker: async (worktree) => (await markerReading(worktree)) !== null,
    asks: {
      endingAt: async (worktree) => {
        try {
          return (await stat(join(worktree, ENDING_FILENAME))).mtime.toISOString();
        } catch {
          return null;
        }
      },
      record: askedOnce,
      prMerged: async (branch) => {
        tally.calls += 1;
        return prMergedReading(await askMerged(branch));
      },
      // THE SAME READ `startNothingDoneReleases` MAKES OF THE SAME PORT — one
      // implementation of `Trees.commitBeyondClaim`/`hostShell(...).prState`
      // asked from two pipelines, matching `nothingDoneDecisions`'s own doc
      // comment on the duplicate `commitBeyondClaim` call.
      commitBeyondClaim: async (worktree) => {
        const commits = await treesGit(context).commitBeyondClaim(worktree);
        return commits.ok ? commits.value : 'unanswerable';
      },
      prOpen: async (branch) => {
        tally.calls += 1;
        return prOpenReading(await hostShell(context).prState(branch));
      },
      // THE REAPER'S MERGED-AWARE READING, NOT THE PLAIN RANGE. A squash or
      // rebase merge rewrites the desk's commits, the host deletes the branch,
      // and `fetch --prune` removes the one remote ref that held them; a
      // commit a merged PR head holds therefore counts as pushed. Asked only
      // for a merged branch. A failed read is `unanswerable`, never `none`:
      // an unreadable range is not an empty one.
      unpushedCommits: async (worktree, branch) => {
        const trees = treesGit(context);
        const head = await trees.originHead(worktree);
        const commits = await unpushedAfterMerge(
          {
            trees,
            host: {
              prMergedHeads: async (name) => {
                tally.calls += 1;
                return askMergedHeads(name);
              },
            },
            holdsCommit: async (tree, sha) =>
              (await refsGit({ repoRoot: tree, scriptDir: context.scriptDir }).resolve(`${sha}^{commit}`)).ok,
          },
          worktree,
          branch,
          true,
          head.ok ? head.value : 'main',
        );
        return commits === 'unknown' ? 'unanswerable' : commits.length > 0 ? 'some' : 'none';
      },
      pathChangedAt: (worktree, path) => pathChangedAt(worktree, path),
      // The index rows are read only where an amendment record names a PR, once per call.
      editHeld: async (branch) => {
        const reading = await editHolds(branch);
        const needsRows = reading !== 'unaskable' && reading.amend.kind === 'record';
        rows ??= needsRows ? indexRows() : undefined;
        return editHeldOnBranch(reading, branch, needsRows && rows !== undefined ? await rows : []);
      },
    },
  };
};

/**
 * The dead-desk, git and host asks {@link killedWorkerEndings} takes in production.
 *
 * `deskDead` reads the desk's own files: the launch record's pid through
 * `readDeskLoop` for liveness, and the `PLOT-BLOCKED*` marker. The desk is on
 * this machine, since the candidate list holds only local trees.
 *
 * @param context - the repository and its scripts directory.
 * @param hasPr - launches the host already answered with a pull request; the caller keeps it across ticks.
 * @param tally - the host-call counter this step adds to, one per `prState` asked.
 * @returns the asks.
 */
export const killedWorkerReads = (
  context: { repoRoot: string; scriptDir: string },
  hasPr: Set<string>,
  tally: HostTally = { calls: 0 },
): KilledWorkerReads => ({
  deskDead: async (worktree): Promise<DeskDeadAnswer> => {
    const pid = Number((fileOrNull(join(worktree, '.plot-worker.pid')) ?? '').trim());
    return deskDead({
      read: 'desk',
      worktreeHere: true,
      pidRecorded: Number.isInteger(pid) && pid > 0,
      liveness: readDeskLoop(worktree, { kind: 'unnamed' }).loop.kind === 'alive' ? 'live' : 'dead',
      exit: fileOrNull(join(worktree, '.plot-worker.exit')),
      task: { hasPr: false, blocked: (await markerReading(worktree)) !== null, dirty: false, unpushed: null },
    });
  },
  commitBeyondClaim: async (worktree) => {
    const commits = await treesGit(context).commitBeyondClaim(worktree);
    return commits.ok ? commits.value : 'unanswerable';
  },
  prState: async (branch) => {
    tally.calls += 1;
    return hostShell(context).prState(branch);
  },
  hasPr,
});

/**
 * Reads, decides and applies the fresh-agent step for one completed tick.
 *
 * First, a desk whose worker exited non-zero, wrote no ending and holds no
 * live loop gets an `unreadable` ending from {@link killedWorkerEndings},
 * written to the desk; a failed write is reported and the desk is read as it
 * stands. Then desks whose worker ended `corrections-spent`, `turn-limit`,
 * `bound`, `unreadable`, `quiet`, or an after-prompt `holding-work` with no
 * manifest left get one fresh session through the continue workflow, or a
 * claim release where a `bound`/`unreadable`/`quiet` branch holds nothing
 * beyond its claim. A second such ending for the same slice, and a
 * `blocked`, `spend-limit`, `unstarted`, `run-limit` or `checks-unanswered`
 * ending, gets a `PLOT-BLOCKED.md` marker and one row in
 * `.plot/state/ending-asks.tsv`, once per ending. A failure anywhere in the
 * step is reported on stderr and never ends the daemon: the next tick reads
 * the same desks and the records again.
 *
 * @param report - the completed tick, whose `trees` name the candidates.
 * @param deps - how to read a desk file and its live loop, how to write an
 *   ending, the record, a desk's held files and marker, the ask reads, the
 *   ports to act through, and the repository's `Correction budget`.
 * @param write - where a started session or an escalation is reported.
 * @param warn - where a refusal or a failure is reported.
 * @returns what was applied, in desk order.
 */
export const startFreshAgents = async (
  report: TickReport,
  deps: {
    deskFile: (worktree: string, name: string) => string | null;
    loopAlive: (worktree: string) => boolean;
    killedReads: KilledWorkerReads;
    writeEnding: Desk['writeEnding'];
    record: Pick<FreshAgentRecordStore, 'rowsFor'>;
    heldFiles: (worktree: string) => Promise<readonly string[] | null>;
    hasMarker: (worktree: string) => Promise<boolean>;
    asks: FreshAgentAskReads;
    ports: FreshAgentPorts;
    budget: number;
  },
  write: (s: string) => void,
  warn: (s: string) => void,
): Promise<readonly FreshAgentApplied[]> => {
  try {
    const candidates = freshAgentCandidateTrees(report.trees ?? []);
    if (candidates.length === 0) return [];
    for (const { worktree, ending } of await killedWorkerEndings(candidates, deps.deskFile, deps.loopAlive, deps.killedReads)) {
      const written = await deps.writeEnding(worktree, ending);
      if (written.ok) {
        write(`plot-fleetd fresh-agent ${ending.branch}: recorded — ${ending.detail}; wrote an unreadable ending\n`);
      } else {
        warn(`plot-fleetd fresh-agent ${ending.branch}: unrecorded — ${ending.detail}; the ending could not be written\n`);
      }
    }
    const readings = await readFreshAgentCandidates(
      candidates,
      deps.deskFile,
      deps.record,
      deps.heldFiles,
      deps.hasMarker,
      deps.asks,
    );
    const applied = await applyFreshAgentDecisions(
      freshAgentDecisions(readings, deps.budget),
      deps.ports,
    );
    for (const { line, error } of freshAgentLines(applied)) (error ? warn : write)(`${line}\n`);
    return applied;
  } catch (err) {
    warn(`plot-fleetd: the fresh-agent step failed: ${err instanceof Error ? err.message : String(err)}\n`);
    return [];
  }
};

/**
 * Builds the {@link FreshAgentPorts} {@link startFreshAgents} acts through in
 * production.
 *
 * Extracted from `run()` so the `args.startAgents && report.incomplete === ''`
 * gate can be tested by asserting this factory is never called, rather than
 * by asserting on the daemon's whole process wiring.
 *
 * @param deps.repoRoot - the repository root.
 * @param deps.scriptsDir - where the helper scripts are.
 * @param deps.registryDir - where agent manifests live.
 * @param deps.boardOpts - `{ repoRoot, scriptsDir }`, read for `Worker command`.
 * @param deps.record - the `.plot/state/fresh-agents.tsv` store.
 * @param deps.asks - the `.plot/state/ending-asks.tsv` store.
 * @param deps.desk - writes the `PLOT-BLOCKED.md` marker.
 * @param deps.release - decides and, where releasable, releases a branch's claim.
 * @param deps.runLog - the run log, appended once per fresh session actually started.
 * @returns the ports {@link applyFreshAgentDecisions} acts through.
 */
export const freshAgentPortsFor = (deps: {
  repoRoot: string;
  scriptsDir: string;
  registryDir: string;
  boardOpts: { repoRoot: string; scriptsDir: string };
  record: Pick<FreshAgentRecordStore, 'append'>;
  asks: Pick<EndingAskRecordStore, 'append'>;
  desk: Pick<Desk, 'writeBlockedMarker'>;
  release: (branch: string) => Promise<{ released: boolean; detail: string }>;
  runLog: Pick<RunLog, 'append'>;
}): FreshAgentPorts => ({
  record: deps.record,
  asks: deps.asks,
  desk: deps.desk,
  runLog: deps.runLog,
  now: () => new Date(),
  start: async ({ branch, worktree, answer, beforeStart }) => {
    const base = await refsGit({ repoRoot: deps.repoRoot, scriptDir: deps.scriptsDir }).defaultBranch();
    return startFreshSession(
      { branch, worktree, answer, main: base.ok ? base.value : '', beforeStart },
      {
        agents: agentsFs(
          { repoRoot: deps.repoRoot, scriptDir: deps.scriptsDir },
          { manifestDir: deps.registryDir },
        ),
        command: readConfig(deps.boardOpts, 'Worker command', ''),
        newSession: () => randomUUID(),
        continueDesk: continueOnDesk,
        opts: deps.boardOpts,
      },
    );
  },
  release: deps.release,
});

/**
 * Builds the {@link NothingDoneReleasePorts} {@link startNothingDoneReleases}
 * acts through in production.
 *
 * Extracted from `run()` so the tick's host spend is counted the same way
 * {@link freshAgentDeskReads} already counts its own `prOpen`/`prMerged`
 * calls: one `tally`, shared across both steps.
 *
 * @param context - the repository and its scripts directory.
 * @param record - the `.plot/state/fresh-agents.tsv` store, read for
 *   `priorFreshSessions` — the same store {@link freshAgentDeskReads} reads.
 * @param release - decides and, where releasable, releases a branch's claim.
 * @param tally - the host-call counter this step's `prOpen` port adds to, one
 *   per call actually made.
 * @returns the ports {@link applyNothingDoneDecisions} acts through.
 */
export const nothingDonePortsFor = (
  context: { repoRoot: string; scriptDir: string },
  record: Pick<FreshAgentRecordStore, 'rowsFor'>,
  release: (branch: string, localEvidence?: true) => Promise<{ released: boolean; detail: string }>,
  tally: HostTally = { calls: 0 },
): NothingDoneReleasePorts => ({
  commitBeyondClaim: async (worktree) => {
    const commits = await treesGit(context).commitBeyondClaim(worktree);
    return commits.ok ? commits.value : 'unanswerable';
  },
  prOpen: async (branch) => {
    tally.calls += 1;
    return prOpenReading(await hostShell(context).prState(branch));
  },
  // THE SAME STORE `startFreshAgents` READS, so a slice's one fresh session
  // is shared regardless of which pipeline asks about it first.
  priorFreshSessions: async (plan, branch) => {
    const rows = await record.rowsFor(plan, branch);
    return rows.ok ? rows.value.length : 0;
  },
  release,
});

/** The reads and the one write {@link startNothingDoneReleases} performs, injected so a test needs no git or host. */
export interface NothingDoneReleasePorts {
  /** Reads whether a desk's branch holds a commit beyond its claim, through `Trees.commitBeyondClaim`. */
  commitBeyondClaim: (worktree: string) => Promise<CommitReading>;
  /** Reads whether an open PR still carries the branch; `'unanswerable'` where the host could not be asked. */
  prOpen: (branch: string) => Promise<PrOpenReading>;
  /**
   * How many fresh sessions this slice already had, keyed by plan and branch
   * — the same store {@link startFreshAgents} reads, so the allowance is
   * shared whichever pipeline asks first.
   */
  priorFreshSessions: (plan: string, branch: string) => Promise<number>;
  /** Decides and, where releasable, releases the branch's claim; `localEvidence` licenses it where the host cannot answer. */
  release: (branch: string, localEvidence?: true) => Promise<{ released: boolean; detail: string }>;
}

/**
 * Releases the claim on every desk this tick decided `release-claim` for.
 *
 * Mirrors {@link startFreshAgents}'s shape: a pure filter and a pure decision
 * from `registryd.js`, an apply step that reaches a port, and one warn/write
 * line per outcome. {@link NothingDoneReleasePorts.release} is expected to be
 * backed by {@link gatherReadingsAndRelease} — the same
 * readings-gather-then-decide-then-release sequence the board's own release
 * route uses — so this tick and a person releasing a claim by hand reach one
 * decision about releasability rather than two.
 *
 * @param report - this tick's report; `report.trees` names every registered
 *   desk.
 * @param deps.deskFile - reads one file from a desk, or null where absent.
 * @param deps.ports - the reads and the release write.
 * @param write - the normal log sink.
 * @param warn - the error log sink.
 * @returns what was applied, in decision order.
 */
export const startNothingDoneReleases = async (
  report: TickReport,
  deps: {
    deskFile: (worktree: string, name: string) => string | null;
    ports: NothingDoneReleasePorts;
  },
  write: (s: string) => void,
  warn: (s: string) => void,
): Promise<readonly NothingDoneApplied[]> => {
  try {
    const candidates = nothingDoneCandidateTrees(report.trees ?? []);
    if (candidates.length === 0) return [];
    const readings = readNothingDoneCandidates(candidates, deps.deskFile);
    const decisions = await nothingDoneDecisions(
      readings,
      deps.ports.commitBeyondClaim,
      deps.ports.prOpen,
      deps.ports.priorFreshSessions,
    );
    const applied = await applyNothingDoneDecisions(decisions, deps.ports.release);
    for (const { line, error } of nothingDoneLines(applied)) (error ? warn : write)(`${line}\n`);
    return applied;
  } catch (err) {
    warn(`plot-fleetd: the nothing-done step failed: ${err instanceof Error ? err.message : String(err)}\n`);
    return [];
  }
};

/**
 * Opens the channel on the checkout's socket path, or reports why it did not.
 *
 * The path is `<repoRoot>/.plot/fleet.sock` where it fits a unix socket path,
 * else a short path in a per-user directory (`rules/channel-address.ts`).
 * A start that rejects costs the channel and nothing else: the daemon warns
 * once and runs without it. `startChannel` rejects when a live process holds
 * the path, which it leaves to that process, and when the bind fails, such as
 * for a socket path past the platform's limit. A per-user directory that is a
 * symbolic link, another user's, or open to others refuses the start the same way.
 *
 * @param repoRoot - the checkout the socket belongs to.
 * @param warn - where the failure is reported.
 * @param start - opens the channel; the real transport unless a test gives one.
 * @param snapshot - the daemon's snapshot, served to a `snapshot` subscriber; the channel refuses that purpose where absent.
 * @param locate - names the socket path and makes its directory; `bindableChannelAddress` unless a test gives one.
 * @returns the running channel, or `null` where it could not be opened.
 */
export const startFleetChannel = async (
  repoRoot: string,
  warn: (s: string) => void,
  start: typeof startChannel = startChannel,
  snapshot?: () => RepoSnapshot,
  locate: (root: string) => string = bindableChannelAddress,
): Promise<RunningChannel | null> => {
  try {
    return await start({ address: locate(repoRoot), ...(snapshot === undefined ? {} : { snapshot }) });
  } catch (err) {
    warn(
      `plot-fleetd: the channel could not start, running without it: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    return null;
  }
};

/** The channel and the two runs built over it; all `null` while no channel is bound. */
export interface ChannelSlot {
  channel: RunningChannel | null;
  indexMonitor: (() => Promise<void>) | null;
  deskRelay: (() => Promise<void>) | null;
}

/**
 * Binds the slot to a channel and builds the runs over it.
 *
 * Where `stopped` reads true once `open` resolves, the bind is discarded
 * rather than written: the slot's own stop path has already run by then and
 * will never see this channel, so writing it would leave it running past the
 * point the daemon meant to have stopped everything. The channel this call
 * opened is stopped immediately instead.
 *
 * @param slot - the slot to fill; left untouched where it already holds a channel.
 * @param open - one attempt to open the channel.
 * @param over - builds the monitor and the relay over an opened channel.
 * @param onBound - called once the slot newly holds a channel; not called where it already did or where discarded.
 * @param stopped - reads true where a stop was read while `open` was in flight; discards the bind. Defaults to never.
 * @returns true where the slot holds a channel after the call.
 */
export const bindChannelSlot = async (
  slot: ChannelSlot,
  open: () => Promise<RunningChannel | null>,
  over: (channel: RunningChannel) => Pick<ChannelSlot, 'indexMonitor' | 'deskRelay'>,
  onBound?: () => void,
  stopped: () => boolean = () => false,
): Promise<boolean> => {
  if (slot.channel !== null) return true;
  const channel = await open();
  if (channel === null) return false;
  if (stopped()) {
    await channel.stop();
    return false;
  }
  Object.assign(slot, { channel }, over(channel));
  onBound?.();
  return true;
};

/**
 * Builds the `prs` beat: the PR read, the default-branch read, a bind retry
 * where the slot has no channel, then the IndexMonitor.
 *
 * The order is load-bearing: the monitor reads the default-branch file that
 * `readDefaultBranch` has just refreshed. The monitor and the retry are read
 * from the slot on each beat, so a channel bound by the retry serves the same
 * beat.
 *
 * @param reads - the two reads that precede the monitor.
 * @param slot - the channel and its runs.
 * @param retry - one more bind attempt; absent where the daemon opens no channel.
 * @returns the function to hand to `startFleetClock` as `prs`.
 */
export const prsBeat = (
  reads: { readPrs: () => Promise<void>; readDefaultBranch: () => Promise<void> },
  slot: ChannelSlot,
  retry?: () => Promise<unknown>,
): (() => Promise<void>) => async () => {
  await reads.readPrs();
  await reads.readDefaultBranch();
  if (slot.channel === null) await retry?.();
  await slot.indexMonitor?.();
};

/**
 * Runs the desk relay once, outside the tick's own failure path.
 *
 * @param slot - the channel and its runs; no relay runs where it has none.
 * @param warn - receives the reason where the relay throws.
 */
export const relayBeat = async (slot: Pick<ChannelSlot, 'deskRelay'>, warn: (s: string) => void): Promise<void> => {
  try {
    await slot.deskRelay?.();
  } catch (e) {
    warn(`plot-fleetd: desk relay failed: ${e instanceof Error ? e.message : String(e)}\n`);
  }
};

/**
 * A stop flag `run` asks at the top of each loop pass, with an optional
 * promise that settles when the stop is requested.
 *
 * `run` races its wait between ticks against `requested`, so a stop that
 * arrives during the wait ends the wait at once. A flag with no `requested`
 * is read only between waits.
 */
export type StopFlag = (() => boolean) & { readonly requested?: Promise<void> };

/** The exit code for a second signal: 128 plus the signal's number. */
const SIGNAL_EXIT: Record<'SIGTERM' | 'SIGINT', number> = { SIGTERM: 143, SIGINT: 130 };

/**
 * Makes a stop flag that SIGTERM and SIGINT set.
 *
 * The first signal sets the flag and settles `requested`, so `run` ends its
 * wait, stops the clock and the channel, and returns. A second signal exits
 * the process at once with 128 plus the signal's number.
 *
 * @param proc - the signal source and the exit; `process` unless a test gives one.
 * @returns the flag to hand to `run` as `stop`.
 */
export const stopOnSignals = (proc: Pick<NodeJS.Process, 'on' | 'exit'> = process): StopFlag => {
  let stopped = false;
  let settle: () => void = () => undefined;
  const requested = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const on = (signal: 'SIGTERM' | 'SIGINT') => (): void => {
    if (stopped) proc.exit(SIGNAL_EXIT[signal]);
    stopped = true;
    settle();
  };
  proc.on('SIGTERM', on('SIGTERM'));
  proc.on('SIGINT', on('SIGINT'));
  return Object.assign(() => stopped, { requested });
};

/**
 * What `run` builds for itself unless a caller gives it: the seams a test
 * replaces to drive the loop without a host, a scan or a socket.
 */
export interface RunSeams {
  /** One supervision tick; `tick` by default. */
  tick?: typeof tick;
  /** The fleet clock's beat source; the system clock by default. */
  clock?: Clock;
  /** Arms the directories fleetd watches; `watchFs` by default. */
  watch?: Watch;
  /** Opens the channel transport; `startChannel` by default. */
  openChannel?: typeof startChannel;
  /** The earliest deadline the tick's wait ends on; the idle pass's slices by default. */
  tickDeadline?: () => Promise<NextDeadline | null>;
  /** Builds the monitor and the relay over an opened channel. */
  overChannel?: (channel: RunningChannel) => Pick<ChannelSlot, 'indexMonitor' | 'deskRelay'>;
  /** The scan the clock runs on every beat. */
  scan?: () => Promise<void>;
  /** The PR read on the PR beat. */
  readPrs?: () => Promise<void>;
  /** The default-branch read on the PR beat. */
  readDefaultBranch?: () => Promise<void>;
  /** The issue read on the issue beat. */
  readIssues?: () => Promise<void>;
  /** The composed GitHub reads; tests only, so no test resolves a real token. */
  hostReads?: HostReads;
  /** The composed Jira reads; tests only, so no test resolves a real credential. */
  trackerReads?: TrackerReads;
  /** Replaces the drain of the tracker writes Plot made; tests only. */
  readIssueWrites?: () => Promise<void>;
  /** Replaces the state-sync pass; tests only. */
  stateSync?: () => Promise<void>;
  /** The escalation `Notifier`; the configured `Notify command` by default. Tests only. */
  notifier?: () => Promise<Notifier>;
  /**
   * The snapshot the loops fill. A fresh one by default; a test passes its own
   * to read what the run recorded.
   */
  snapshot?: SnapshotHolder;
  /** The generation of the `RepoSnapshot` fleetd holds, written to the heartbeat; the held snapshot's generation by default. */
  snapshotGeneration?: () => number;
  /** The App key probe at start; reads every declared key through the adapter by default. */
  probeAppKeys?: (repoRoot: string, scriptsDir: string, write: (line: string) => void) => void;
  /** The state home fleetd reads and writes its state files under; resolved from the repo root by default. */
  stateHome?: StateHomeAnswer;
}

/**
 * Arms fleetd's watch set over the repository's refs, desks, registry and `CLAUDE.md`.
 *
 * @param repoRoot - the main checkout.
 * @param registryDir - the `Agent registry` directory.
 * @param scriptsDir - where the helper scripts live.
 * @param watch - arms one directory.
 * @param clock - stamps `lastEventAt`.
 * @returns the running set, or `null` where git names no common directory.
 */
const armWatchSet = async (
  repoRoot: string,
  registryDir: string,
  scriptsDir: string,
  watch: Watch,
  clock: Clock,
): Promise<RunningWatchSet | null> => {
  const common = await processAnswers.absoluteCommonDir(repoRoot, repoRoot);
  const commonDir = common.code === 0 ? common.stdout.trim() : '';
  if (commonDir === '') return null;
  const refs = refsGit({ repoRoot, scriptDir: scriptsDir });
  const set = startWatchSet({
    watch,
    layout: () => readWatchLayout({ repoRoot, commonDir, registryDir }),
    exists: existsSync,
    now: () => {
      const at = clock.now();
      return at.ok ? at.value : Date.now();
    },
    refsDigest: async () => {
      const snapshot = await readRefSnapshot(refs);
      return snapshot.ok ? snapshot.value.digest : null;
    },
    deskFingerprint,
  });
  await set.sync();
  return set;
};

/**
 * Reads each declared App key once through the adapter and writes one line per
 * key that is missing or unreadable.
 *
 * @param repoRoot - the checkout whose `## Plot Config` declares the keys.
 * @param scriptsDir - the directory holding the helper scripts.
 * @param write - receives each line.
 */
const probeAppKeysFor = (repoRoot: string, scriptsDir: string, write: (line: string) => void): void => {
  const context = { repoRoot, scriptDir: scriptsDir };
  probeAppKeysAtStart((configKey) => appKeyShell(context, configKey), write);
};

/**
 * Builds the IndexMonitor's run over the files fleetd writes and the plans it
 * reads.
 *
 * Reads the stored PR index and the default-branch file, never the host. The
 * slice branches are the branches every plan names, read from the plan store
 * the queue reads: an empty set where no plan names a branch, and `null` where
 * the plan store cannot be listed or read.
 *
 * @param context - the checkout and its scripts directory.
 * @param channel - the channel to publish on.
 * @param write - receives one log line per publish and per clear.
 * @param home - the state home the default-branch file lives under; `null`
 *   reads no default-branch reading. Resolved from `context.repoRoot` when omitted.
 * @returns one run of the monitor.
 */
export const indexMonitorOver = (
  context: { repoRoot: string; scriptDir: string },
  channel: Pick<RunningChannel, 'findings' | 'publish' | 'seen'>,
  write: (s: string) => void,
  home: StateHome | null = stateHomeOfOpts(context),
): (() => Promise<void>) => {
  const host = hostShell(context);
  const refs = refsGit(context);
  const plans = fleetPlanStore(context, refs);
  const index = prIndexFile({ cwd: context.repoRoot });
  const defaultBranch = home === null ? null : defaultBranchFile(home);
  // THE PLANS ARE PARSED WHERE THEIR COMMIT MOVED: `origin/<default>` is read
  // from the ref files, so an idle beat starts no `plot-config.sh` and no
  // `plot-plan-meta.sh`.
  const sliceBranches = sliceBranchesAtTip(async () => {
    const base = await refs.defaultBranch();
    if (!base.ok) return null;
    const tip = await refs.resolve(`origin/${base.value}`);
    return tip.ok ? tip.value : null;
  }, () => sliceBranchesOf(plans));
  return () =>
    runIndexMonitor({
      index: async () => {
        const backend = await host.backend();
        if (!backend.ok) return null;
        const held = await index.read(backend.value);
        return held.ok ? held.value : null;
      },
      defaultBranch: async () => {
        if (defaultBranch === null) return null;
        const held = await defaultBranch.read();
        return held.ok ? held.value : null;
      },
      sliceBranches,
      channel,
      now: () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      log: write,
    });
};

/**
 * Builds the desk relay's run over the trees and the desks' monitor logs.
 *
 * @param context - the checkout and its scripts directory.
 * @param channel - the channel to publish on.
 * @param write - receives one log line per publish and per clear.
 * @returns one run of the relay.
 */
export const deskRelayOver = (
  context: { repoRoot: string; scriptDir: string },
  channel: Pick<RunningChannel, 'findings' | 'relay'>,
  write: (s: string) => void,
): (() => Promise<void>) => {
  const trees = treesGit(context);
  return () =>
    runDeskRelay({
      trees,
      desk: deskFs(trees),
      channel,
      now: () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      log: write,
    });
};

/**
 * Runs the temp sweep when an hour has passed since the last one.
 *
 * A failed sweep is reported on stderr and never ends the daemon: the sweep is
 * a backstop for temp paths a SIGKILL left, and the next hour asks again.
 *
 * @param sweep - the temp sweep port.
 * @param now - the current time, in epoch ms.
 * @param write - where the summary line goes.
 * @param warn - where a failure goes.
 * @returns true when a sweep ran.
 */
export const sweepTempIfDue = async (
  sweep: TempSweep,
  now: number,
  write: (s: string) => void,
  warn: (s: string) => void,
): Promise<boolean> => {
  if (!tempSweepDue(await sweep.lastAt(), now)) return false;
  const result = await sweep.sweep();
  if (result.ok) write(`plot-fleetd: ${result.value}\n`);
  else warn('plot-fleetd: the temp sweep did not run (plot-reap.sh --sweep-temp)\n');
  return true;
};

/**
 * Runs the supervisor: one tick under `--once`, otherwise the loop with its
 * scan clock and its channel on the checkout's socket path (`bindableChannelAddress`).
 *
 * @param argv - the command-line arguments.
 * @param here - the directory of the running bundle; the scripts resolve from it.
 * @param write - where the report lines go.
 * @param sleep - waits between ticks.
 * @param stop - asked at the top of each loop pass; true ends the loop.
 * @param warn - where failures go.
 * @param repoRoot - the checkout supervised; `PLOT_REPO_ROOT`, else the working directory.
 * @param seams - replacements for what `run` builds itself; see {@link RunSeams}.
 * @returns the exit code: 0 for a stopped loop, 1 for a git older than 2.42, 2 for a bad argument.
 */
export const run = async (
  argv: readonly string[],
  here: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms)),
  stop: StopFlag = () => false,
  warn: (s: string) => void = (s) => process.stderr.write(s),
  repoRoot: string = process.env.PLOT_REPO_ROOT ?? process.cwd(),
  seams: RunSeams = {},
): Promise<number> => {
  const args = argsFrom(argv);
  if (args === null) {
    process.stderr.write(
      'usage: plot-fleetd.mjs [--once] [--dry-run] [--start-agents] [--sweep-temp] [--max N] [--interval SECONDS]\n',
    );
    return 2;
  }

  // ONE OBJECT READER FOR THE DAEMON'S WHOLE LIFE: every `refsGit` built below
  // reads blobs and trees through it. A git older than 2.42 refuses the start.
  const objects = await installObjectsReader(repoRoot);
  if (!objects.installed && objects.why === 'git-version') {
    warn(`plot-fleetd: ${objects.refusal}\n`);
    return 1;
  }

  const scriptsDir = scriptsDirFor(here);
  const registryDir = registryDirFor(repoRoot, scriptsDir);
  // THE STATE HOME, ONCE PER START: the repair record and the default-branch and
  // base readings live under the main checkout, also from a linked worktree.
  // Where it cannot be told, no arm that reads or writes those files runs.
  const stateHome = seams.stateHome ?? await stateHomeAt(repoRoot);
  const home = 'home' in stateHome ? stateHome.home : null;
  if (home === null) warn(`plot-fleetd: the state home of ${repoRoot} is unread — the default-branch, merge, review, fixer, repair and revert arms do not run\n`);

  // WRITTEN ONCE, HERE, AT THE TOP OF THIS PROCESS'S LIFE — never again this
  // run, and never read back by the daemon itself (#2728, `docs/plans/
  // 2026-10-26-a-board-or-fleetd-older-than.md`). `plot-fleetctl.sh --status`,
  // through `plot-ask.mjs spawner`, is the reader; `registryd-main.ts`'s
  // `run()` is the ONLY writer, the same one-writer contract
  // `one-issue-index-writer.test.ts` holds for `issues.json`. A failed write
  // is reported and never stops the daemon from starting — report only.
  const fleetdStartedAt = Date.now();
  const record = fleetdStartRecord(repoRoot, here, scriptsDir, process.pid, fleetdStartedAt);
  if (record !== null) {
    const written = await fleetdStartFile({ cwd: repoRoot }).write(record);
    if (!written.ok) warn(`plot-fleetd: could not write fleetd-start.json — spawner status will read unknown\n`);
  } else {
    warn(`plot-fleetd: could not hash ${fleetdBundlePath(here)} — spawner status will read unknown\n`);
  }

  // ONCE PER START, AFTER THE START RECORD: a missing or unreadable App key
  // logs one line each. It holds nothing and never stops the start.
  try {
    (seams.probeAppKeys ?? probeAppKeysFor)(repoRoot, scriptsDir, (line) => warn(`plot-fleetd: ${line}\n`));
  } catch (error) {
    warn(`plot-fleetd: the App key probe failed — ${error instanceof Error ? error.message : String(error)}\n`);
  }

  // ONE SNAPSHOT FOR THE DAEMON'S WHOLE LIFE. Every loop below records a value
  // it already holds through `record`; nothing here reads for the snapshot.
  const snapshot = seams.snapshot ?? createSnapshotHolder();
  // THE CHANNEL IS BOUND LATER AND MAY BE ABSENT; `slot` is read at each record.
  // A record that changed the snapshot sends one `delta` to every `snapshot`
  // subscriber, and sends no byte where nothing changed.
  const slot: ChannelSlot = { channel: null, indexMonitor: null, deskRelay: null };
  const recordSnapshot: RecordReading = (key, reading) => {
    const before = snapshot.current();
    snapshot.record(key, reading);
    const after = snapshot.current();
    if (after !== before) slot.channel?.snapshotChanged(before, after, [key]);
  };
  const tally: HostTally = { calls: 0 };
  // ONE `Checks wait` READ PER TICK, SHARED BY BOTH CONSUMERS. `queue`'s own
  // `defaultBranchRed` and `defaultBranchWorld` below each used to call
  // `readConfigAsync` independently — two `plot-config.sh` spawns for one
  // value. `checksWaitCache` is cleared at the top of each tick (beside
  // `tally.calls`), so the first read of a tick spawns once and the second
  // reuses it; a config edit still takes effect on the NEXT tick.
  let checksWaitCache: Promise<number> | null = null;
  const checksWaitMs = (): Promise<number> => {
    checksWaitCache ??= (async () =>
      checksWaitMsOf(await readConfigAsync({ repoRoot, scriptsDir }, 'Checks wait', '3600')))();
    return checksWaitCache;
  };
  // ONE `State branch` READ PER TICK, cleared beside `checksWaitCache`: the
  // queue's brief reads ask it once per claimable slice.
  let stateBranchCache: Promise<string> | null = null;
  const stateBranchOnce = (): Promise<string> => {
    stateBranchCache ??= readConfigAsync({ repoRoot, scriptsDir }, 'State branch', '');
    return stateBranchCache;
  };
  const probedHost = await (async (): Promise<string | null> => {
    const answer = await hostShell({ repoRoot, scriptDir: scriptsDir }).backend();
    if (answer.ok) return answer.value;
    const reason = answer.why === 'unaskable' && answer.reason !== undefined ? answer.reason : answer.why;
    warn(`plot-fleetd: the git host probe did not answer (${reason}) — assuming github\n`);
    return null;
  })();
  // THE TRANSPORT IS CHOSEN ONCE, AT START: the PR listings, the issue reads
  // and the default-branch runs read in-process on GitHub with a token, and
  // through `plot-host.sh` otherwise. The line names the transport, its reason
  // and the token source, never the token.
  const declaredCi = await readConfigAsync({ repoRoot, scriptsDir }, 'CI', '');
  // THE JENKINS TRANSPORT IS CHOSEN ONCE, AT START, under the same switch: a
  // repository whose `CI` is `jenkins` reads the colours and builds in-process
  // where a credential resolves, and through `jen` otherwise. The composition
  // logs the credential source or the reason the shell stays, never a token.
  const jenkinsComposition = await jenkinsTransportOf(
    declaredCi,
    process.env,
    async () =>
      (await readConfigAsync({ repoRoot, scriptsDir }, 'Jenkins instance', '')) || process.env.JENKINS_INSTANCE || '',
    warn,
  );
  const jenkinsApi = jenkinsComposition?.kind === 'in-process' ? jenkinsComposition.api : undefined;
  const readsOnly =
    seams.hostReads ??
    (await hostReadsFor(
      { repoRoot, scriptDir: scriptsDir },
      { backend: probedHost, ci: declaredCi },
      {
        // The held config answers: a PR refresh starts no `plot-config.sh`
        // while CLAUDE.md and AGENTS.md are unchanged.
        config: (key) => readConfigAsync({ repoRoot, scriptsDir }, key, ''),
        ...(jenkinsApi === undefined ? {} : { jenkins: jenkinsReads(jenkinsApi) }),
      },
    ));
  // The status line and the start line carry the Jenkins transport beside the
  // host's, so `--status` names both.
  const hostReads: HostReads = { ...readsOnly, choice: withJenkinsTransport(readsOnly.choice, jenkinsComposition) };
  warn(`plot-fleetd: ${hostTransportLine(hostReads.choice)}\n`);
  const readsApi = hostReads.api ?? undefined;
  // THE TRACKER'S TRANSPORT IS CHOSEN ONCE, AT START, under the same switch as
  // the git host's: the idle issue pass reads Jira in-process with credentials
  // and through `plot-host.sh` otherwise. The line names the reason and the
  // credential source, never the credential.
  const declaredTracker = await readConfigAsync({ repoRoot, scriptsDir }, 'Tracker', '');
  const trackerReads =
    seams.trackerReads ??
    trackerReadsFor(
      { repoRoot, scriptDir: scriptsDir },
      declaredTracker,
      await readConfigAsync({ repoRoot, scriptsDir }, 'Ticket prefixes', ''),
    );
  if (trackerReads.choice !== null) warn(`plot-fleetd: ${trackerTransportLine(trackerReads.choice)}\n`);
  // ONE MEMO FOR BOTH WORLDS. `tick` reads the supervisor world first, and its
  // `beginTick` clears the memo, so the queue read that follows shares the
  // tick's answers and the next tick asks again.
  const memoHost = hostShell({ repoRoot, scriptDir: scriptsDir });
  const memoContext = { repoRoot, scriptDir: scriptsDir };
  const merges = mergeMemoOver(
    memoHost,
    settledMergedHeadsFrom(memoHost, prIndexFile({ cwd: repoRoot })),
    Date.now,
    reusedBranchNamesFrom(fleetPlanStore(memoContext, refsGit(memoContext))),
  );
  const world = worldForRepo(repoRoot, scriptsDir, tally, merges);
  // THE MERGED SET'S STORE BOUND IS THE PR PASS'S OWN CURRENT INTERVAL, which
  // `prRefreshMsFor` stretches by the backend's cost and under rate pressure.
  // Read at tick time: `prState` is declared below and the tick runs later.
  const queue = queueWorldForRepo(
    repoRoot, scriptsDir, tally, merges, undefined, undefined, checksWaitMs, hostReads.host, Date.now,
    () => prState.prIntervalMs, undefined, warn, stateBranchOnce,
  );
  // SHARES `tally` WITH `queue` ABOVE so a hand-over's fresh `queuedHasLanded`
  // call still counts toward the tick's host tally — but NOT `merges`: a
  // hand-over asks the host again on purpose, and the tick's memo would hand
  // back the very reading this check exists to outdate.
  const handOverWorld = handOverWorldForRepo(repoRoot, scriptsDir, tally);
  const scripts = scriptsShell({ repoRoot, scriptDir: scriptsDir });
  // BUILT WHETHER OR NOT IT IS USED, because building it reaches nothing: the
  // adapter is a closure over two paths and spawns only when it is called.
  // THE REGISTRY THE TICK READ IS THE ONE THE HAND-OVER WRITES. Measured
  // 2026-11-12: with `Agent registry` pointing outside the checkout, the write
  // went to `<repo>/.plot/agents`, found no manifest, and every hand-over failed.
  const performer = performerShell({ repoRoot, scriptDir: scriptsDir }, { manifestDir: registryDir });
  // SAME REASON: the probe cuts and removes its own scratch desk only when
  // `startAgents` below actually calls it, ahead of the first `worker-start`.
  const probe = writeProbeShell({ repoRoot, scriptDir: scriptsDir });
  // fleetd's probe answers, held for its lifetime; a restart probes once more.
  const writeProbeMemo = new Map<string, WriteProbeMemoEntry>();
  // ONE STORE FOR THE DAEMON'S WHOLE LIFE, so the `--git-common-dir` lookup is
  // forked once rather than every tick — the adapter caches it per instance, and
  // a store rebuilt per tick would throw that away 1,440 times a day.
  //
  // THE DAEMON IS THE ONLY WRITER. The board reads this file and never writes
  // it; the `rename` is atomic but the decide-then-write sequence around it is
  // not, so a second writer would race.
  const reportStore = supervisionReportFile({ cwd: repoRoot });
  const tempSweep = tempSweepShell({ repoRoot, scriptDir: scriptsDir });
  const escalated = escalationMemory();
  // SHARES `merges` AND `tally` WITH `worldForRepo` ABOVE, so a branch this
  // pass and the supervisor's own `prMerged` both ask about in the same tick
  // costs one host call, memoized by `beginTick`'s clear — not two.
  const escalation = escalationWorldForRepo(repoRoot, scriptsDir, escalated, (branch) => merges.ask(branch), tally);
  // `--once` BUILDS NO IDLE READER, so a one-shot tick appends no run-log
  // line and sends no notification for this pass — matching `freshAgentRunLog`
  // above. `trees.list()` is this reader's own desk source, deliberately not
  // `escalationDesks`' reading of `supervised.detail.agents` (`registryd.ts`'s
  // own comment on `idleNotifyWrites`'s call site says why): the idle pass
  // judges open slice PRs, a population the registry does not enumerate.
  const idleTrees = treesGit({ repoRoot, scriptDir: scriptsDir });
  const idleHeld: { slices: readonly SliceIdleReading[] } = { slices: [] };
  const idleBase = args.once
    ? undefined
    : idleWorldForRepo(
        repoRoot,
        scriptsDir,
        fleetdStartedAt,
        async () => {
          const listed = await idleTrees.list();
          if (!listed.ok) return [];
          return listed.value
            .filter((tree) => !tree.isMain && tree.branch !== '')
            .map((tree) => ({ worktree: tree.path, branch: tree.branch }));
        },
        (branch) => merges.ask(branch),
        tally,
      );
  // THE SLICES THE LAST IDLE PASS JUDGED, kept so the wait can name when the first of them goes idle.
  const idle: SliceIdleReader | undefined =
    idleBase === undefined
      ? undefined
      : {
          ...idleBase,
          readings: async () => {
            const read = await idleBase.readings();
            idleHeld.slices = read;
            return read;
          },
        };
  // READ WHEN A TICK HOLDS A `notify` WRITE, so a `Notify command` added
  // while the daemon runs takes effect at the next escalation.
  const notifier =
    seams.notifier ??
    (async (): Promise<Notifier> =>
      notifierFor(await readConfigAsync({ repoRoot, scriptsDir }, NOTIFY_COMMAND_KEY, '')));
  // THE DAEMON IS THE ONLY WRITER OF THE FRESH-AGENT RECORD, for the reason
  // `reportStore` above gives, and the store lives for the daemon's whole life
  // so the `--git-common-dir` lookup is forked once.
  const freshAgentRecord = freshAgentRecordFile({ cwd: repoRoot });
  const boardOpts = { repoRoot, scriptsDir };
  // THE DAEMON IS THE ONLY WRITER OF THE ASK RECORD, for the same reason.
  const endingAsks = endingAskRecordFile({ cwd: repoRoot });
  // Launches the host answered with a pull request; emptied by a fleetd restart.
  const launchesWithPr = new Set<string>();
  // ONE RELEASE PATH FOR BOTH STEPS: the fresh-agent step releases a
  // `bound`/`unreadable`/`quiet` desk, the nothing-done step every other
  // `release-claim`. SHARES `tally` with both steps, so a release either one
  // triggers counts toward the tick's own host spend.
  const releaseContext = { repoRoot, scriptDir: scriptsDir };
  const releaseClaimOf = async (branch: string, localEvidence?: true) => {
    const { result } = await gatherReadingsAndRelease(
      branch,
      releaseContext,
      tally,
      localEvidence ? 'claim-only' : 'unknown',
    );
    return { released: result.released, detail: result.detail };
  };
  const freshAgentDesk = deskFs(treesGit({ repoRoot, scriptDir: scriptsDir }));
  // `--once` APPENDS NO RUN-LOG LINE, EVEN IF `--start-agents` WERE EVER PASSED
  // WITH IT. No known caller combines the two flags today, but a fresh-agent
  // start is gated by `args.startAgents` alone (`:2807`), not by `!args.once` —
  // so the one-shot contract is held HERE, at the port, rather than assumed
  // from how the CLI happens to be invoked.
  const freshAgentRunLog = args.once ? { append: async () => answered(undefined) } : runLogFile({ cwd: repoRoot });
  const freshAgentPorts: FreshAgentPorts = freshAgentPortsFor({
    repoRoot,
    scriptsDir,
    registryDir,
    boardOpts,
    record: freshAgentRecord,
    asks: endingAsks,
    desk: freshAgentDesk,
    release: releaseClaimOf,
    runLog: freshAgentRunLog,
  });

  // `--once` BUILDS NO UNBLOCK WORLD either, matching `idle` above: a one-shot
  // tick answers nothing a person is waiting on.
  // THE UNBLOCKER RUNS OFF THE TICK LOOP, as the fixer does: a role run takes
  // up to `UNBLOCKER_BOUND_SECONDS`, and an awaited one would hold every tick
  // behind it. The world's `liveFixer` reads the applier, so no tick starts a
  // second run while one is live.
  const unblockPorts: UnblockPorts = unblockPortsFor({ repoRoot, scriptsDir, boardOpts });
  const escalationWorld = escalationPostWorldFor(repoRoot, scriptsDir);
  const unblockRuns = unblockApplier(
    unblockPorts,
    (applied) => {
      for (const { line, error } of unblockLines(applied)) (error ? warn : write)(`${line}\n`);
      // THE POST RUNS AFTER THE ROW AND OFF THE BATCH: the `escalated` row is
      // already written, a slow tracker must not hold the next batch, and a
      // failed post is logged once and not retried.
      for (const entry of applied) {
        if (entry.outcome !== 'escalated' || entry.escalation === undefined) continue;
        void postEscalation(escalationWorld, {
          branch: entry.branch,
          askedAt: entry.escalation.askedAt,
          question: entry.escalation.question,
          reason: entry.detail,
        }).then((posted) => {
          if (!posted.posted) warn(`plot-fleetd escalation ${entry.branch}: not posted — ${posted.why}\n`);
        });
      }
    },
    (error) => warn(`plot-fleetd unblock: ${error instanceof Error ? error.message : String(error)}\n`),
  );
  const unblock = args.once ? undefined : unblockWorldForRepo(repoRoot, scriptsDir, unblockRuns.live);

  // THE SCAN HAS ITS OWN CLOCK, apart from `tick`: a scan runs up to 90 s and
  // must neither delay a supervision tick nor start a second scan. `--once`
  // runs one tick and no scan.
  //
  // HELD IN ITS OWN VARIABLE, like `prState`/`issueState` below, so the tick
  // can read `scanState.calls` for the tick line — not constructed inline as
  // `fleetScan`'s argument, which would leave no reference to read back.
  const scanState = freshScanState();
  const prState = freshPrState();
  // THE ISSUE GATE RUNS ON ITS OWN BEAT, every `ISSUE_REFRESH_MS`
  // (`fleet-clock.ts`). It reads the PR state's backoff and never writes it;
  // the PR pass reads the issue gate's cadence fields from `issues.json`
  // through `issueGateOf` and never writes that file.
  const issueState = freshIssueState();
  const issueStore = issueIndexFile({ cwd: repoRoot });
  const issueWorld = {
    context: { repoRoot, scriptDir: scriptsDir },
    declaredTracker,
    gitHost: probedHost ?? 'github',
    api: readsApi,
    ...(trackerReads.jira === null ? {} : { jira: trackerReads.jira }),
    issueStore,
    record: recordSnapshot,
    issueWrites: issueWriteSpoolOver(issueStore),
    prBackoff: () => ({
      connector: prState.backend,
      account: prState.prAccount,
      until: prState.prNextIsBackoff ? prState.prNextAt : null,
    }),
  };
  const readIssues = fleetIssues(
    issueWorld,
    issueState,
    warn,
  );
  const prReaderLock = readerLockFile({ cwd: repoRoot });
  // THE SPEND IS READ IN PROCESS, through the `Budget` port: the record and
  // `hosts.yml` are files, so the scan, the PR reader and the tick line start
  // no `plot-host.sh spend-rate`.
  const spend = budgetSpendReader(budgetFile(), budgetAccount({ repoRoot }), async () => {
    const answer = await hostShell({ repoRoot, scriptDir: scriptsDir }).backend();
    return answer.ok ? answer.value : null;
  });
  // SHARED BY THE MERGE PASS (WRITER) AND THE PR PASS (READER), for the daemon's life.
  const conversationHolds: ConversationHolds = new Map();
  // THE MERGE PASS'S pr-not-open HOLDS, for the daemon's life.
  const notOpenHolds: NotOpenHolds = new Map();
  const planReadPorts: NamedForeignPrsPorts = {
    // HELD CONFIG ANSWERS: the pass reads its keys from the cache, not from a `plot-config.sh` start.
    scripts: scriptsConfigCached(scripts, repoRoot),
    refs: refsGit({ repoRoot, scriptDir: scriptsDir }),
    plans: (ref, planDir) => planStoreRef(refsGit({ repoRoot, scriptDir: scriptsDir }), { repoRoot, scriptDir: scriptsDir }, ref, planDir),
    planningClone: planningCloneFor({ repoRoot, scriptDir: scriptsDir }),
  };
  const readPrs = fleetPrs(
    {
      conversationHolds: () => conversationHolds,
      scripts,
      spend,
      host: hostReads.host,
      // Both transports claim their own slot per request: `plot-host.sh` in its `gh`/`bb` wrappers.
      hostClaimsSlot: true,
      store: prIndexFile({ cwd: repoRoot }),
      issueGate: issueGateOf(issueStore),
      record: recordSnapshot,
      // THE FOREIGN PR STORE'S ONE WRITER runs in this pass, under the reader lock.
      foreign: foreignPrWorld(foreignPrIndexFile({ cwd: repoRoot }), namedForeignPrsOf(planReadPorts)),
      // A PR A PLAN RECORDS is asked on the next beat the lock is won, not at the next listing.
      recorded: recordedPrWorld(recordedPrNumbersOf(planReadPorts), { openSweep: true }),
      // THE SCAN'S OPEN ROWS SERVE THE DELTA'S RE-ASK, in this process only.
      openMemo: () => scanState.openMemo ?? null,
    },
    prState,
    { lock: prReaderLock },
    warn,
  );
  // FLEETD COMPOSES THE LOCAL AND THE REMOTE REFS READER, as `worker-loop.ts`
  // does: `refsGit` answers `remoteSha` as `unaskable`, `refsRemoteGit` reads
  // `git ls-remote`. It rides the PR reader's beat: the head is read on a beat
  // where `tipMoved` changed or the re-ask rule is due, and the runs only when
  // the SHA moved or the re-ask rule is due.
  const ci = await buildShell({ repoRoot, scriptDir: scriptsDir }, readsApi, jenkinsApi);
  // THE WORLD IS COMPOSED IN `default-branch-world.ts`, WHICH THE BOARD'S PR
  // READER ALSO USES. It SHARES THE TICK LOOP'S `checksWaitMs` CACHE above,
  // read once before the first tick. One `ls-remote` serves the default
  // branch's tip and every `sprint/*` tip, which `takeTips` hands to the
  // per-base pass.
  const composedDefault = args.once || home === null
    ? null
    : defaultBranchWorldFor({
        context: { repoRoot, scriptDir: scriptsDir },
        home,
        build: ci,
        inProcess: hostReads.api !== null,
        prState,
        checksWaitMs: await checksWaitMs(),
        checks: checkNamesOf(await readConfigAsync({ repoRoot, scriptsDir }, 'Default branch checks', '')),
        record: recordSnapshot,
      });
  const defaultBranchWorld = composedDefault?.world ?? null;
  // WARNS ONCE WHILE A CAUSE REPEATS: `refreshDefaultBranch` is asked every
  // tick. A line prints where the previous pass did not hold it, so a lasting
  // failure prints once, a pass with no failure clears every line, and a
  // default line and a `[base <name>]` line in one pass each print once.
  // `endPass` runs after each `readDefaultBranch` call.
  const defaultBranchWarnings = warnOncePerPass(warn);
  const endingPass = (read: () => Promise<void>): (() => Promise<void>) => async () => {
    try {
      await read();
    } finally {
      defaultBranchWarnings.endPass();
    }
  };
  // THE TIP IS READ WHERE IT MAY HAVE MOVED (`tipMovedFor`). A push that
  // neither a fetch nor a merge shows is read when the held reading is next due.
  const tipMoved = tipMovedFor({ repoRoot, scriptDir: scriptsDir });
  const refreshDefault = defaultBranchWorld === null
    ? null
    : refreshOnChange(defaultBranchWorld, tipMoved, defaultBranchWarnings.warn);
  // EACH `sprint/*` BASE IS READ WHERE THE DEFAULT BRANCH READ ITS TIP: a pass
  // that asked nothing starts no process. A sprint tip that moves while
  // `origin/<default>` does not is read when the default branch's reading is
  // next due, at most once per half `Checks wait`.
  const readDefaultBranch = seams.readDefaultBranch !== undefined
    ? endingPass(seams.readDefaultBranch)
    : refreshDefault === null || defaultBranchWorld === null || home === null
      ? async (): Promise<void> => undefined
      : endingPass(refreshWithBases(
          refreshDefault,
          () => composedDefault?.takeTips() ?? null,
          {
            shared: defaultBranchWorld,
            storeFor: (base) => baseBranchFile(home, base),
            repairFor: (base) => baseRepairFile(home, base),
            held: async () => {
              const names = await baseBranchNames(home);
              return names.ok ? names.value : null;
            },
            remove: async (base) => {
              const reading = await removeBaseBranch(home, base);
              const record = await removeBaseRepair(home, base);
              return reading.ok && record.ok;
            },
          },
          defaultBranchWarnings.warn,
        ));
  // THE CHANNEL IS THE LOOP'S ALONE: `--once` opens no socket, which would
  // leave a stale file behind. A bind that fails at start is one warning; the
  // daemon runs without the channel until a later PR beat binds it. The PR
  // index and the default-branch file are written whether or not anyone
  // listens.
  // THE HEARTBEAT BELONGS TO THE LOOP: `--once` writes none. The beat comes from
  // the clock and not from a loop's work, so it runs with no git host and with
  // nothing changing. `generation` is the held snapshot's, 0 before the first reading.
  // Every loop a daemon runs registers at start with no pass, so a first pass that
  // hangs reads late from `startedAt`; `--once` runs no heartbeat and no loops.
  const passes: Partial<Record<FleetdLoop, number | null>> = args.once
    ? {}
    : { tick: null, scan: null, 'pr-reader': null, 'issue-reader': null };
  const passed = <T,>(loop: FleetdLoop, read: () => Promise<T>): (() => Promise<T>) => async () => {
    const value = await read();
    passes[loop] = Date.now();
    return value;
  };
  const bridge = trackBridgeWrites(fleetStateIn(stateHome));
  // A scan passes only when it landed a bridge: `fleetScan` contains its own failures and
  // returns, so a failing scan would otherwise read as a loop that keeps up.
  const scanPassed = (scan: (plan: ScanPlan) => Promise<void>): ((plan: ScanPlan) => Promise<boolean>) => async (plan) => {
    const before = bridge.writes();
    await scan(plan);
    const landed = bridge.writes() > before;
    if (landed) passes.scan = Date.now();
    return landed;
  };
  const fleetLabel =
    process.env.PLOT_FLEET_LABEL ||
    (args.once ? '' : await readConfigAsync({ repoRoot, scriptsDir }, 'Fleet label', 'com.plot-pm.fleetd')) ||
    'com.plot-pm.fleetd';
  // THE WATCH SET ARMS ONLY FOR THE LOOP, and only where git names a common
  // directory: a root that is no repository watches nothing and reports 0 of 0.
  // THE TICK WAITS ON A TRIGGER, NOT ON A CADENCE: a scan that drained a non-empty pending set,
  // a wake, and the next deadline end the wait. A registry, desk-files or worker-gone change enters
  // the pending set, so the scan on the next beat drains it and starts the tick once, over readings
  // that already hold the change.
  const wake = tickWake(seams.clock ?? clockSystem(), sleep);
  const watchSet: RunningWatchSet | null = args.once
    ? null
    : await armWatchSet(repoRoot, registryDir, scriptsDir, seams.watch ?? watchFs(), seams.clock ?? clockSystem());
  // EVERY SCAN IS A FULL READ, SO THE SAFETY NET COMPARES AFTER EVERY ONE: one
  // line per reading that changed while no trigger named it.
  const safetyNet = startSafetyNet({
    held: snapshot.current,
    record: recordSnapshot,
    now: () => {
      const at = (seams.clock ?? clockSystem()).now();
      return at.ok ? at.value : Date.now();
    },
    write,
    drained: wake.trigger,
    beat: wake.recheck,
  });
  const stopWatchHeartbeat: () => Promise<void> = args.once
    ? async () => undefined
    : startFleetdHeartbeat(
        seams.clock ?? clockSystem(),
        fleetdHeartbeatIn(stateHome),
        {
          pid: process.pid,
          startedAt: fleetdStartedAt,
          supervised: supervisedFrom(process.env, fleetLabel),
          passes: () => ({ ...passes }),
          bridgeAt: bridge.bridgeAt,
          generation: seams.snapshotGeneration ?? (() => snapshot.current().generation),
          hostTransport: hostReads.choice,
          ...(trackerReads.choice === null ? {} : { trackerTransport: trackerReads.choice }),
          observer: () => ({
            watchesWanted: watchSet?.wanted() ?? 0,
            watchesArmed: watchSet?.armed() ?? 0,
            lastEventAt: watchSet?.lastEventAt() ?? null,
          }),
          safetyNet: () => ({ lastSafetyNetAt: safetyNet.lastAt(), missedChanges: safetyNet.missed() }),
        },
        warn,
      );
  const stopHeartbeat = async (): Promise<void> => {
    watchSet?.stop();
    await stopWatchHeartbeat();
  };
  const overChannel =
    seams.overChannel ??
    ((channel: RunningChannel) => ({
      indexMonitor: indexMonitorOver({ repoRoot, scriptDir: scriptsDir }, channel, write, home),
      deskRelay: deskRelayOver({ repoRoot, scriptDir: scriptsDir }, channel, write),
    }));
  const openChannel = seams.openChannel ?? startChannel;
  if (!args.once) await bindChannelSlot(slot, () => startFleetChannel(repoRoot, warn, openChannel, snapshot.current), overChannel);
  // A LATER BEAT RETRIES A FAILED BIND, silently: the start warned once, and a
  // live process holding the path would otherwise warn on every beat.
  // THE QUEUE'S LAST HOLDS, for the verify pass on the scan clock. `null`
  // until a tick completes, and after one that did not: no reading holds nothing back.
  const queueHolds: { held: readonly HeldSlice[] | null } = { held: null };
  const retryBind = args.once
    ? undefined
    : () =>
        bindChannelSlot(
          slot,
          () => startFleetChannel(repoRoot, () => undefined, openChannel, snapshot.current),
          overChannel,
          () => warn('plot-fleetd: channel bound\n'),
          stop,
        );
  // A PR BEAT THAT MOVED A REF OR A CI ANSWER names it to the watch set: the index rows
  // before and after the beat decide, so an idle beat raises nothing.
  /** The stored index's rows, or `null` where no store is held: a first read has nothing to compare against. */
  const indexRows = async (): Promise<readonly PrIndexRow[] | null> => {
    const backend = await hostShell({ repoRoot, scriptDir: scriptsDir }).backend();
    if (!backend.ok) return null;
    const held = await prIndexFile({ cwd: repoRoot }).read(backend.value);
    return held.ok && held.value !== null ? held.value.rows : null;
  };
  const raisingPrs = (read: () => Promise<void>): (() => Promise<void>) => async () => {
    if (watchSet === null) return read();
    const before = await indexRows();
    await read();
    const moved = indexChange(before, await indexRows());
    if (moved.remote) watchSet.raise({ kind: 'remote' });
    else if (moved.prs) watchSet.raise({ kind: 'host-answer', reading: 'prs' });
  };
  const scanClock = args.once
    ? null
    : startFleetClock(seams.clock ?? clockSystem(), {
        scan: safetyNet.scan(watchSet, seams.scan ? async () => { await passed('scan', seams.scan!)(); return true; } : scanPassed(fleetScan(
          {
            repoRoot,
            scripts,
            record: safetyNet.record,
            // A LISTING THAT MOVED A REF names `remote` to the watch set.
            raise: (change) => watchSet?.raise(change),
            refs: refsGit({ repoRoot, scriptDir: scriptsDir }),
            backend: async () => {
              const answer = await hostShell({ repoRoot, scriptDir: scriptsDir }).backend();
              return answer.ok ? answer.value : 'github';
            },
            spend,
            // fleetd's carried listing file: read at a cold start, written after each adopted host read.
            listingFile: scanListingFile({ cwd: repoRoot }),
            // THE AGENTMONITOR'S FINDINGS, from the walk's own readings; one
            // host `pr-state` per agent end.
            findings: agentFindingsOver({ repoRoot, scriptDir: scriptsDir }, warn),
            walk: {
              host: hostReads.host,
              plans: (ref, planDir) => planStoreRef(refsGit({ repoRoot, scriptDir: scriptsDir }), { repoRoot, scriptDir: scriptsDir }, ref, planDir),
              planningClone: planningCloneFor({ repoRoot, scriptDir: scriptsDir }),
              worktree: planStoreShell({ repoRoot, scriptDir: scriptsDir }),
              trees: treesGit({ repoRoot, scriptDir: scriptsDir }),
              agents: agentsFs({ repoRoot, scriptDir: scriptsDir }),
              processes: processesFiles(
                { repoRoot, scriptDir: scriptsDir },
                // fleetd's pass writes the line for a token released with no exit record.
                { log: (line) => warn(`plot-fleetd: ${line}\n`), recordRelease: true },
              ),
              parser: planParserPath({ repoRoot, scriptDir: scriptsDir }),
              // THE STORES ARE KEYED BY THE BACKEND WORD; file reads, no host request.
              prIndexRows: prIndexRowsOf(hostShell({ repoRoot, scriptDir: scriptsDir }), prIndexFile({ cwd: repoRoot })),
              foreignMerged: foreignMergedOf(hostShell({ repoRoot, scriptDir: scriptsDir }), foreignPrIndexFile({ cwd: repoRoot })),
              storeReadTimes: storeReadTimesOf(hostShell({ repoRoot, scriptDir: scriptsDir }), prIndexFile({ cwd: repoRoot }), foreignPrIndexFile({ cwd: repoRoot })),
            },
          },
          bridge.state,
          scanState,
          () => Date.now(),
          warn,
          // THE PR READER'S LAST FAILURE still rides the bridge beside the
          // pulse, for a board reading `elect` with no other reader to
          // publish a reader-lock state yet. A board reading `follow`
          // reads `ReaderLock.readerState` instead, since fleetd is no
          // longer the only process that can hold this lock
          // (`the-boards-share-one-pr-reader`).
          () => prState.prError,
          // THE AUTOMATIC WRITES RUN HERE, on the pulse this scan just wrote
          // and never inside `tick`: a scan that failed calls nothing.
          fleetAutoWrites(
            {
              repoRoot,
              scriptsDir,
              stateHome,
              scripts,
              // THE PULSE'S PLAN SOURCE, so the rejection hold reads the plan
              // the pulse named rather than the daemon's lagging checkout.
              planStore: pulsePlanStore(
                { repoRoot, scriptDir: scriptsDir },
                refsGit({ repoRoot, scriptDir: scriptsDir }),
              ),
              // THE SCAN'S PLANNING CLONE, so the brief gate reads briefs where the plan lives.
              planningClone: planningCloneFor({ repoRoot, scriptDir: scriptsDir }),
              // THE PLAN EACH RUN-LOG LINE NAMES, from the plan lines the idle notify reads.
              planOf: heldPlanNames(() =>
                readPlanLines(fleetPlanStore({ repoRoot, scriptDir: scriptsDir }, refsGit({ repoRoot, scriptDir: scriptsDir }))),
              ),
              // THE NOTIFIER THE IDLE NOTIFY SENDS THROUGH, for the fixer pass's `nobody` notification.
              notifier,
            },
            warn,
            () => queueHolds.held,
            stop,
            conversationHolds,
            notOpenHolds,
            // THE PR PASS REPLACES ITS OWED MAP EVERY PASS, so the merge pass reads the current one.
            () => prState.prMergeabilityOwed,
          ),
        ))),
        prs: passed('pr-reader', prsBeat({ readPrs: raisingPrs(seams.readPrs ?? readPrs), readDefaultBranch }, slot, retryBind)),
        issues: passed('issue-reader', seams.readIssues ?? readIssues),
        issueWrites: seams.readIssueWrites ?? fleetIssueWrites(issueWorld, issueState, warn),
        // STATE SYNC FOLLOWS THE REFS: a beat whose state and default-branch
        // tips have not moved since the last settled run starts no process.
        stateSync: seams.stateSync ?? stateSyncTick(
          scripts,
          warn,
          stateSyncStampOf(refsGit({ repoRoot, scriptDir: scriptsDir }), () => readConfigAsync({ repoRoot, scriptsDir }, 'State branch', '')),
        ),
        woke: (drift) => {
          write(`plot-fleetd: clock moved ${Math.round(drift.driftMs / 1000)}s against the monotonic clock; full read\n`);
          safetyNet.woke();
          wake.trigger();
        },
      }, warn);
  const runTick = seams.tick ?? tick;
  // THE WAIT BETWEEN TICKS ENDS ON A STOP. A stop read before the wait skips
  // it; one that arrives during it settles `stop.requested` and ends it, so a
  // SIGTERM ends the daemon within the current tick rather than after the
  // interval.
  const requested = stop.requested ?? new Promise<void>(() => undefined);
  // A TICK THAT THREW OR DID NOT COMPLETE IS RETRIED: the wait after it ends `--interval` later at the latest.
  const pause = async (last: TickReport | null): Promise<void> => {
    if (stop()) return;
    const clock = seams.clock ?? clockSystem();
    const failed = last === null || last.incomplete !== '';
    const deadline = await tickDeadlineOf(last);
    const at = clock.now();
    const retryAt = failed ? (at.ok ? at.value : Date.now()) + args.intervalMs : null;
    const ends = [deadline?.at ?? null, retryAt].filter((when): when is number => when !== null);
    await wake.wait({
      deadlineAt: ends.length === 0 ? null : Math.min(...ends),
      // A WATCH THAT IS ABSENT OR DEGRADED LEAVES THE CADENCE: `--interval` ends the wait,
      // read again on every scan beat, so a watch that degrades during the wait counts too.
      degraded: () => watchSet === null || watchSet.armed() < watchSet.wanted(),
      intervalMs: args.intervalMs,
      requested,
    });
  };

  // THE DEADLINES THE TICK OWNS: the tick's own (a question's next rung, a worker's
  // `Worker bound`, an unheld claim's age, a launch's grace), a slice going idle, and a red
  // default-branch hold that ends `Checks wait` after the last answer. The PR, issue and
  // default-branch reads run on their own beats, so their deadlines never start a tick.
  const tickDeadlineOf = async (last: TickReport | null): Promise<NextDeadline | null> => {
    if (seams.tickDeadline !== undefined) return seams.tickDeadline();
    const boundMs = idle === undefined ? null : await idle.boundMs();
    const clock = (seams.clock ?? clockSystem()).now();
    const now = clock.ok ? clock.value : Date.now();
    const held = home === null ? null : await defaultBranchFile(home).read();
    const reading = held !== null && held.ok ? held.value : null;
    const redAskedAt = reading !== null && settledRed(reading) ? Date.parse(reading.askedAt) : Number.NaN;
    return earliestDeadline([
      last?.deadline,
      sliceIdleDeadline(idleHeld.slices, fleetdStartedAt, boundMs, now),
      Number.isNaN(redAskedAt) ? null : nextDeadline({ defaultBranchRedAskedAt: redAskedAt }, { checksWaitMs: await checksWaitMs() }, now),
    ]);
  };

  // THE EARLIEST DEADLINE FLEETD HOLDS READINGS FOR: the tick's own, and the PR and
  // issue reads' next beats and the default-branch re-ask.
  const nextDeadlineOf = async (last: TickReport): Promise<NextDeadline | null> => {
    const held = home === null ? null : await defaultBranchFile(home).read();
    const askedAt = held !== null && held.ok && held.value !== null ? Date.parse(held.value.askedAt) : Number.NaN;
    return earliestDeadline([
      await tickDeadlineOf(last),
      nextDeadline(
        {
          defaultBranchAskedAt: Number.isNaN(askedAt) ? null : askedAt,
          issueReadAt: issueState.issueNextAt > 0 ? issueState.issueNextAt - ISSUE_REFRESH_MS : null,
          prReadAt: prState.prAt,
        },
        { checksWaitMs: await checksWaitMs(), issueRefreshMs: ISSUE_REFRESH_MS, prBeatMs: PR_READ_BEAT_MS },
        Date.now(),
      ),
    ]);
  };

  write(`plot-fleetd: supervising ${registryDir}\n`);

  let lastReadAt = Date.now();
  // THE TICK'S CALLS ACCRUE FROM THE LAST RESET, so its rate is priced over that window: ticks are irregular.
  let tickWindowAt = Date.now();
  for (;;) {
    // TRIGGERS NAMED BEFORE THIS TICK are read by it; one that arrives during it ends the next wait at once.
    wake.clear();
    if (stop()) {
      // THE CLOCK'S RUNS END BEFORE THE DAEMON DOES. `stop()` cancels the next
      // beat only; a scan already started still runs its automatic writes, and
      // they write `.plot/state/` after `run` returned.
      await stopHeartbeat();
      scanClock?.stop();
      await scanClock?.idle();
      await slot.channel?.stop();
      // A released claim reads as no holder, so a board elects at once rather
      // than following a lock this stopped daemon no longer refreshes.
      if (prState.backend !== null) await prReaderLock.release(prState.backend, process.pid);
      return 0;
    }
    // A THROWN TICK IS A REPORTED TICK, NOT A DEAD DAEMON.
    //
    // The paragraph below — *the loop continues whatever the tick reported* —
    // was written about a tick that REPORTS a failure, and there was nothing
    // here to catch one that THROWS. `tick` reaches git, the host and the
    // filesystem through the world; any of them can reject, and an unhandled
    // rejection ends the process before the recovery below is reached.
    //
    // WHAT THIS CLOSES, CORRECTED 2026-09-23 after a delivery panel refuted
    // the original claim. `tick` CARRIES ITS OWN CATCH — `entry/registryd.ts`
    // — so the class this guard closes is a throw that escapes that catch, or
    // one raised by this loop's own code around it. On today's production
    // path that class is empty, and this guard is defence in depth rather
    // than a fix for an observed death.
    //
    // THE SUPERVISOR'S DEATHS ON 2026-09-22 WERE NOT THIS. `fleetctl.test.ts`
    // was unloading the production launchd label; `a-test-must-not-stop-the-fleet`
    // measured and fixed it. The `runs = 1` reading cited in the original plan
    // was re-measured as `38 -> 39 -> 40` in forty seconds — `KeepAlive` was
    // restarting it, and the label was being taken away underneath.
    //
    // THE CATCH IS INSIDE THE LOOP, which is what makes the recovery the one
    // the contract already promises: the next iteration re-reads the registry
    // and the desks from disk, exactly as it does after a restart.
    let report: TickReport;
    // CLEARED HERE, AT THE TOP OF THE TICK: a tick reads `Checks wait` at most
    // once (`checksWaitMs` above), and a config edit on `main` takes effect
    // on the NEXT tick rather than never. `tally.calls` is reset separately,
    // after the spend reading below — see the comment there.
    checksWaitCache = null;
    stateBranchCache = null;
    try {
      // THE REGISTRY IS RE-READ HERE, at the top of every tick. That is the
      // whole of the daemon's state: there is nothing else to lose, so
      // `kill -9` costs one tick.
      report = await runTick({
        registry: () => readRegistry(registryDir, warn, !args.once, recordSnapshot),
        world,
        queue,
        // THE CAP IS ASKED ONLY WHERE THE DAEMON MAY ACT ON IT. A tick that
        // read the cap and started nothing would print `started=0` beside a
        // queue it was never allowed to serve, which reads as *the fleet is
        // the right size* rather than as *nobody asked me to grow it*.
        fleet: args.startAgents ? () => fleetCapForRepo(repoRoot, scriptsDir) : undefined,
        max: args.max,
        // ESCALATION RUNS EVERY TICK, REGARDLESS OF `--start-agents`. It is not
        // an agent-starting decision — a desk's question ages whether or not
        // this daemon is allowed to grow the fleet.
        escalation,
        // ABSENT UNDER `--once` (see where `idle` is built above), so a
        // one-shot tick decides nothing about idle slices either.
        idle,
        // ABSENT UNDER `--once`, same as `idle`: a one-shot tick answers no
        // desk's own question.
        unblock,
        // THE BOUND A STRAY-HOLDER DESK IS JUDGED BY, `PLOT_WORKER_BOUND` first, as the desk reading takes it.
        workerBoundMs: async () => {
          const given = process.env.PLOT_WORKER_BOUND ?? '';
          return (/^\d+$/.test(given) ? Number(given) : boundSecondsOf({ repoRoot, scriptsDir }, 28_800)) * 1000;
        },
      });
    } catch (err) {
      // STDERR, AND THE ERROR'S OWN TEXT. `registryd.err` being empty on both
      // measured deaths is why this cannot go to the tick log: a failure
      // written where the ticks go is as invisible as the crash was.
      warn(`plot-fleetd tick failed: ${err instanceof Error ? err.message : String(err)}\n`);
      // `--once` IS A GATE AND MUST STILL FAIL. An operator installing a
      // supervisor runs it to learn whether the daemon works; swallowing the
      // failure would report a healthy daemon and hand them a crash loop with
      // a restart policy.
      if (args.once) return 1;
      // NOTHING IS REPORTED FOR THIS TICK, and that is deliberate: a tick that
      // threw halfway decided nothing, and the contract says the decision is
      // empty rather than truncated. The next wait ends `--interval` later at
      // the latest, so the tick is retried and a failure that repeats cannot spin.
      //
      // THE RELAY RUNS ON THIS PATH TOO: reading the desks' monitor logs needs
      // no host call, so a failing tick does not stop desk findings reaching
      // the channel.
      await relayBeat(slot, warn);
      // RESET HERE, NOT ONLY AFTER THE SPEND READING BELOW: this `continue`
      // skips that reading entirely, and the NEXT tick's own spend reading
      // must not inherit whatever calls this tick made before it threw. The
      // other three loops run on their own clocks and are read (and reset)
      // only at the completion path below, so a throw here leaves them alone.
      tally.calls = 0;
      tickWindowAt = Date.now();
      await pause(null);
      continue;
    }

    // `!args.once` IS THE LOOP, and this is the only place that knows. The
    // `if (args.once) return code` below is what separates them, so until that
    // line both paths run here and the distinction is passed rather than
    // inferred downstream.
    // THE SPEND IS READ ONLY FOR A TICK THAT COMPLETED. An incomplete tick
    // keeps its own line, and a spend reading that fails leaves `account=unread`
    // on a complete one: neither reading can change which kind of tick it was.
    // Reported, never acted on — `args.intervalMs` below does not read it.
    // THE BACKGROUND LOOPS ACCRUE BETWEEN READINGS, so each one's count is
    // priced over the time since the last reading, not over its own cadence:
    // the scan makes about twelve calls in one 60 s tick, and twelve calls
    // over a 5 s cadence would print 8,640/hr for a loop spending 720.
    if (report.incomplete === '') passes.tick = Date.now();
    const backgroundWindowMs = Math.max(1, Date.now() - lastReadAt);
    if (report.incomplete === '') {
      report = {
        ...report,
        spend: await spendForTick(
          scripts,
          loopSpends(
            { tick: tally.calls, scan: scanState.calls, prReader: prState.calls, issueReader: issueState.calls },
            Math.max(1, Date.now() - tickWindowAt),
            backgroundWindowMs,
          ),
          spend,
        ),
      };
      lastReadAt = Date.now();
    }
    // RESET HERE, NOT AT THE TOP OF THE TICK: the fresh-agent and nothing-done
    // steps below run AFTER this reading and add to `tally.calls` themselves
    // — a reset at the top cleared their calls before `spendForTick` next
    // read them, so a tick's own host spend from those two steps was never
    // reported. A tick that throws (the `continue` above) or is incomplete
    // takes no spend reading, so it carries no calls forward either way; the
    // next tick's own reset still runs here, once that tick completes. The
    // scan, PR reader and issue reader tallies are reset the same way and for
    // the same reason — each runs on its own clock and keeps accruing calls
    // between ticks, so only the reading that just printed them may zero them.
    if (report.incomplete === '') report = { ...report, nextDeadline: await nextDeadlineOf(report) };
    tally.calls = 0;
    tickWindowAt = Date.now();
    scanState.calls = 0;
    prState.calls = 0;
    issueState.calls = 0;
    queueHolds.held = report.incomplete === '' && report.handOver !== null ? report.handOver.detail.held : null;
    const code = reportTick(report, write, warn, !args.once);
    // THE ONE CHANNEL TO THE BOARD, written beside the log and for the same
    // reason: the tick's judgement is worth nothing to an operator that cannot
    // read it. Until this, the cause reached stdout and stopped there, and a
    // board asking for it would have had to run `supervise()` itself — doubling
    // the per-agent host call this tick already made.
    //
    // AFTER `reportTick`, so a tick whose report cannot be written still logs.
    await writeSupervisionReport(report, reportStore, warn);
    if (
      args.startAgents &&
      (await probeBeforeStarting(
        report,
        probe,
        () => readConfigAsync({ repoRoot, scriptsDir }, 'Worker command', ''),
        warn,
        async (writes) => {
          const planDir = writes.some((w) => w.branch !== '')
            ? resolvePath(repoRoot, await readConfigAsync({ repoRoot, scriptsDir }, 'Plan directory', 'docs/plans/'))
            : '';
          const readings: StartPromptReadings = {
            repoRoot,
            sliceAgent: (branch) => sliceAgentOf(repoRoot, scriptsDir, planDir, branch),
            resolvePrompt: promptAnswer,
            exists: existsSync,
          };
          return writes.map((write) => startPromptOf(write, readings));
        },
        { memo: writeProbeMemo },
      ))
    ) {
      await startAgents(report, performer, handOverWorld, write, warn);
    }
    // UNGATED BY `args.startAgents`, the same reasoning the tick's own
    // `escalation` world follows: a question ages whether or not this daemon
    // may grow the fleet.
    //
    // GUARDED LIKE `relayBeat` BELOW: this runs after `runTick`'s own
    // try/catch (`:2252-2292`) has already closed, so a rejection here — a
    // notifier whose command throws rather than resolving `{ok: false}` —
    // would otherwise be an unhandled rejection the loop-level guard cannot
    // catch, because it already ran and returned.
    try {
      await notifyEscalations(report, repoRoot, notifier, escalated, write, warn);
    } catch (e) {
      warn(`plot-fleetd: escalation notify failed: ${e instanceof Error ? e.message : String(e)}\n`);
    }
    // SAME GUARD, BESIDE THE ESCALATION NOTIFY ABOVE: a notifier that throws
    // must not end the tick's loop pass.
    try {
      // LAZY: the plan walk is paid only by a tick that holds an idle-notify write.
      const context = { repoRoot, scriptDir: scriptsDir };
      let planLines: ReturnType<typeof planLinesFor> | null = null;
      const planOf = async (branch: string): Promise<string> =>
        (await (planLines ??= planLinesFor(fleetPlanStore(context, refsGit(context))))).get(branch)?.plan ?? '';
      await notifyIdleSlices(report, repoRoot, notifier, planOf, write, warn);
    } catch (e) {
      warn(`plot-fleetd: idle notify failed: ${e instanceof Error ? e.message : String(e)}\n`);
    }
    // THE RELEASE ARM, beside the idle notify and guarded the same way. A
    // `--once` pass reads and acts on nothing; a review start also needs
    // `Auto-review: true`, so a repository that never switched review on gets
    // the notice and no agent.
    if (!args.once) {
      try {
        const context = { repoRoot, scriptDir: scriptsDir };
        const refs = refsGit(context);
        const reviewOn = readAutoReview(boardOpts).autoReview;
        const defaultBranch = await refs.defaultBranch();
        const checksWait = checksWaitMsOf(await readConfigAsync(boardOpts, 'Checks wait', '3600'));
        const outcome = await releaseTick(
          releasePortsFor({
            refs,
            scripts,
            plans: fleetPlanStore(context, refs),
            host: hostShell(context),
            index: prIndexFile({ cwd: repoRoot }),
            build: ci,
            log: runLogFile({ cwd: repoRoot }),
            notifier: await notifier(),
            ref: `origin/${defaultBranch.ok ? defaultBranch.value : 'main'}`,
            sprintDir: await readConfigAsync(boardOpts, 'Sprint directory', 'docs/sprints/'),
            channel: slot.channel,
            say: (l) => write(`${l}\n`),
          }),
          {
            requiredWorkflow: workflowOfCheck(checkNamesOf(await readConfigAsync(boardOpts, 'Default branch checks', ''))[0] ?? 'CI', ci.system() === 'github-actions'),
            reviewBoundMs: checksWait,
            startBudget: 0,
          },
          {
            repoRoot,
            script: join(scriptsDir, 'board', 'plot-review.mjs'),
            cwd: repoRoot,
            logFile: join(repoRoot, '.plot', 'state', 'release-review.log'),
            detached: detachedNode(),
            pidAlive: (pid) => pidAlive(pid),
            limit: 1,
            boundMs: REVIEW_BOUND_MS,
          },
          Date.now(),
          reviewOn,
        );
        const printed = releaseLine(outcome);
        if (printed !== null) write(`${printed}\n`);
      } catch (e) {
        warn(`plot-fleetd: release tick failed: ${e instanceof Error ? e.message : String(e)}\n`);
      }
    }
    // THE REPAIR-START ARM drives the red-main re-run, claim and role start, and
    // records the fix PR; the auto-review pass reviews the PR the record names. It starts an agent, so `--start-agents` gates it as it gates
    // every other start; a `--once` pass acts on nothing.
    if (args.startAgents && !args.once && home !== null) {
      try {
        const outcome = await repairStartTick(
          repairStartWorldOf({
            repoRoot,
            scriptsDir,
            stateHome: home,
            build: ci,
            slot: <T,>(call: () => Promise<T>): Promise<T> =>
              ci.system() === 'github-actions' ? withHostSlot(prState, call) : call(),
            worktreeRoot: readConfig(boardOpts, 'Worktree root', ''),
            checksWaitMs: checksWaitMsOf(await readConfigAsync(boardOpts, 'Checks wait', '3600')),
            mainRepairBoundMs: mainRepairBoundMsOf(await readConfigAsync(boardOpts, 'Main repair bound', '3600')),
            checks: checkNamesOf(await readConfigAsync(boardOpts, 'Default branch checks', '')),
            warn,
          }),
          warn,
        );
        if (outcome !== 'none') write(`plot-fleetd: repair ${outcome}\n`);
      } catch (e) {
        warn(`plot-fleetd: repair start failed: ${e instanceof Error ? e.message : String(e)}\n`);
      }
    }
    // THE REVERT ARM takes the half of the repair arc the repair-start arm
    // leaves: the last green re-run, the revert PR, and closing the episode's
    // PRs. Gated as the repair-start arm is.
    if (args.startAgents && !args.once && home !== null) {
      try {
        const outcome = await repairRevertTick(
          revertWorldOf({
            repoRoot,
            scriptsDir,
            stateHome: home,
            build: ci,
            release: releaseClaimOf,
            slot: <T,>(call: () => Promise<T>): Promise<T> =>
              ci.system() === 'github-actions' ? withHostSlot(prState, call) : call(),
            notify: async (message) => {
              await (await notifier()).notify(message);
            },
            worktreeRoot: readConfig(boardOpts, 'Worktree root', ''),
            checksWaitMs: checksWaitMsOf(await readConfigAsync(boardOpts, 'Checks wait', '3600')),
            mainRepairBoundMs: mainRepairBoundMsOf(await readConfigAsync(boardOpts, 'Main repair bound', '3600')),
            checks: checkNamesOf(await readConfigAsync(boardOpts, 'Default branch checks', '')),
            jobForm: ci.system() === 'github-actions',
          }),
          warn,
        );
        if (outcome !== 'none') write(`plot-fleetd: revert ${outcome}\n`);
      } catch (e) {
        warn(`plot-fleetd: revert tick failed: ${e instanceof Error ? e.message : String(e)}\n`);
      }
    }
    await relayBeat(slot, warn);
    // A FRESH SESSION IS A START, so it is gated by `--start-agents` like the
    // starts above. A tick that was not allowed to start reports and acts on
    // nothing.
    if (args.startAgents && report.incomplete === '') {
      const budget = Number(readConfig(boardOpts, 'Correction budget', '2'));
      await startFreshAgents(
        report,
        {
          ...freshAgentDeskReads({ repoRoot, scriptDir: scriptsDir }, endingAsks, (branch) => merges.ask(branch), tally),
          killedReads: killedWorkerReads({ repoRoot, scriptDir: scriptsDir }, launchesWithPr, tally),
          writeEnding: freshAgentDesk.writeEnding,
          record: freshAgentRecord,
          ports: freshAgentPorts,
          budget: Number.isInteger(budget) && budget >= 0 ? budget : 2,
        },
        write,
        warn,
      );
      // GATED THE SAME WAY: A TICK THAT MAY NOT START AN AGENT MAY NOT RELEASE
      // A CLAIM EITHER, and an incomplete tick's `report.trees` cannot be
      // trusted to name every desk.
      const nothingDoneContext = { repoRoot, scriptDir: scriptsDir };
      await startNothingDoneReleases(
        report,
        {
          deskFile: (worktree, name) => fileOrNull(join(worktree, name)),
          ports: nothingDonePortsFor(nothingDoneContext, freshAgentRecord, releaseClaimOf, tally),
        },
        write,
        warn,
      );
      // GATED THE SAME WAY: THE UNBLOCKER'S `run` STARTS A ROLE PROCESS, the
      // same kind of act `startFreshAgents` and `startNothingDoneReleases`
      // gate on `--start-agents`, and an incomplete tick's `unblock` writes
      // are built from the same untrusted `report.trees`.
      const unblockWritesThisTick = report.decision.writes.filter(
        (item): item is UnblockWrite => item.kind === 'unblock',
      );
      // NOT AWAITED: `unblockRuns` writes its lines when the batch ends.
      unblockRuns.apply(unblockWritesThisTick);
    }
    if (args.sweepTemp) await sweepTempIfDue(tempSweep, Date.now(), write, warn);

    // THE LOOP CONTINUES WHATEVER THE TICK REPORTED, and that is the recovery.
    // There is nothing to resume: the next tick re-reads the registry and the
    // desks from disk, exactly as it does after a restart, so an incomplete
    // tick costs one interval and no state. Exiting instead would hand the OS
    // supervisor a restart it does not need for a reading that will be taken
    // again in a minute.
    if (args.once) {
      failUnread(snapshot, 'not read: --once runs the tick alone');
      return code;
    }
    await pause(report);
  }
};

/**
 * What a hold is proportional to, which is what decides whether a looping
 * daemon may name its branches.
 *
 * **A HOLD OVER THE ESTATE GROWS WITH THE BACKLOG; A HOLD OVER THE QUEUE DOES
 * NOT.** `not-claimable` is every branch no plan makes claimable — 165 on this
 * estate, re-enumerated 7,333 times in seven days, and the bulk of a 69 MB
 * log. Every other hold is a refusal about a slice that was actually queued:
 * small, churning, and what a debugger reads at 3am.
 *
 * **IT IS A TOTAL RECORD RATHER THAN A STRING TEST**, because a hold added
 * later must not default into silence. `hold === 'not-claimable'` compiles forever
 * and re-opens this hole the day an estate-wide hold is added; a missing key
 * here fails the build.
 */
const HOLD_SCOPE: Record<QueueHold, 'estate' | 'queue'> = {
  'already-merged': 'queue',
  // QUEUE-SCOPED: it fires only on a slice whose name two plans share, and the
  // branch is what a person renames to lift it.
  'branch-name-reused': 'queue',
  'merge-unknown': 'queue',
  // QUEUE-SCOPED BECAUSE IT IS PASS-LEVEL: it fires at most once per queued
  // slice and is counted every pass, never over the estate's backlog.
  'default-branch-red': 'queue',
  // QUEUE-SCOPED FOR THE SAME REASON AS `slice-unnamed` AND `refused`: it only
  // ever fires on a slice a live manifest actually names, never on the
  // estate's backlog.
  'assigned': 'queue',
  waits: 'queue',
  // Asked only of a claimable slice, like `slice-unnamed`.
  'base-unreadable': 'queue',
  // QUEUE-SCOPED BECAUSE THE HOLD IS ONLY EVER ASKED OF A CLAIMABLE SLICE. It
  // is proportional to the plans an operator is actually waiting on a branch
  // for, never to the backlog, and the branch is the whole of the repair: the
  // reader needs its name to write the heading.
  'slice-unnamed': 'queue',
  // QUEUE-SCOPED FOR THE SAME REASON AS `slice-unnamed`: it only ever fires on
  // a slice an agent was actually handed, never on the estate's backlog.
  'refused': 'queue',
  'no-brief': 'queue',
  // QUEUE-SCOPED, SO A LOOPING TICK NAMES ITS BRANCHES. It is proportional to
  // the slices one outage left unanswered rather than to the backlog, and it is
  // the hold an operator is waiting on a branch for — the case `not-claimable`
  // below made invisible by being a count only (#1094).
  'prior-unknown': 'queue',
  'not-claimable': 'estate',
  'no-free-agent': 'queue',
};

/**
 * How many branches a kept hold names on a looping tick before it counts the
 * rest.
 *
 * **A KEPT CLASS IS CAPPED, NOT EXEMPTED.** `whyNotReady` tests
 * `merge-unknown` second, before the claimable split, and `landed` answers
 * `unknown` for every slice when the host cannot be asked — so ONE host outage
 * moves the entire queue into a class this file preserves. Measured peak here:
 * 574 slices. Twelve names say which branches and that there are many more; 574
 * names are the volume this file exists to remove, arriving by another door.
 */
const KEPT_HOLD_NAMES = 12;

/** The plan slug a `refused` line's release command names: a held slice carries no slug. */
const PLAN_SLUG_PLACEHOLDER = '<plan-slug>';

/**
 * The tail of a `refused` hold's line: who refused, why and when.
 *
 * @param refusal - the record's detail, absent where it names none.
 * @returns `''` where no field is set, else ` — refused by <session>: <reason> (<at>)` with only the set fields.
 */
export const refusalText = (refusal: SliceRefusal | undefined): string => {
  if (refusal === undefined) return '';
  const who = refusal.session !== '' ? ` by ${refusal.session}` : '';
  const why = refusal.reason !== '' ? `: ${refusal.reason}` : '';
  const when = refusal.at !== '' ? ` (${refusal.at})` : '';
  return who + why + when === '' ? '' : ` — refused${who}${why}${when}`;
};

/**
 * Writes one tick's report, and says what a one-shot run would exit with.
 *
 * **AN INCOMPLETE TICK GOES TO STDERR, A COMPLETED ONE TO STDOUT.** Both units
 * route the two streams separately, so watching the error stream alone shows
 * exactly the ticks that could not be taken — which is what a person looks at
 * when the supervisor is not supervising.
 *
 * The exit code is for `--once` only. An operator and a `systemd`
 * `Type=oneshot` unit read it; the looping daemon's failure signal is the log,
 * and it never exits on a tick it could not take.
 *
 * **THE TWO CALLERS PRINT DIFFERENT AMOUNTS, AND THE CALLER SAYS WHICH.** A
 * person runs `--once` and reads the tick they asked for; the loop writes to a
 * file nobody is watching at the time, 1,440 times a day. `looping` is a
 * parameter rather than module state because every test calls this function
 * directly, and a distinction the tests cannot set is one they cannot pin.
 *
 * @param report - what the tick decided, or why it could not.
 * @param write - where a completed tick's lines go.
 * @param warn - where an incomplete tick's line goes.
 * @param looping - whether this is the looping daemon rather than `--once`.
 *   Defaults to `--once`'s full output, so a caller that says nothing gets
 *   everything.
 * @returns 0 when the tick completed, 1 when it could not.
 */
export const reportTick = (
  report: TickReport,
  write: (s: string) => void,
  warn: (s: string) => void,
  looping = false,
): number => {
  if (report.incomplete !== '') {
    warn(`${tickLine(report)}\n`);
    return 1;
  }
  write(`${tickLine(report)}\n`);
  for (const row of report.decision.detail.agents) {
    if (row.supervision.verdict === 'leave') continue;
    write(`  ${row.branch}: ${row.supervision.verdict} (${row.supervision.cause})\n`);
  }
  // NAMED ON `--once` AND COUNTED ON THE LOOP, like the held slices below.
  //
  // This comment used to justify naming them on every tick — *"the unclaimed
  // trees were twelve at their worst … so a looping daemon can name each one
  // without ever writing a line nobody wants."* **Measured 2026-09-15, that
  // was false by 7.1 MB**: this block was 38,174 lines and 10.26% of the log,
  // with `/private/tmp/plot-baseline` named 2,539 times and one worktree path
  // 6,413 times. The count is on the summary line, where it costs one field.
  if (!looping) for (const line of unclaimedLines(report)) write(`${line}\n`);
  // THE HAND-OVER IS NAMED PER SLICE, where supervision is named per agent.
  // A tick that handed nothing over prints its counts and no rows, the same
  // way a quiet estate prints `left=3` and nothing else.
  //
  // IT IS NOT GATED: an assignment is an EVENT, not a re-emission. It is
  // bounded by the free agents a tick had, it says something that happened
  // once, and a log of what the fleet actually did is what this file is for.
  for (const assignment of report.handOver?.detail?.assignments ?? []) {
    write(`  ${assignment.branch}: hand over to ${assignment.session}\n`);
  }
  // THE HELD SLICES ARE NAMED HERE AND NOWHERE ELSE. `--once` is the
  // operator's inspection path; the looping daemon prints the counts on its
  // summary line and stops there, because a tick every 60 s must not write 480
  // branch names to a log nobody is reading at the time.
  //
  // GROUPED BY HOLD RATHER THAN LISTED PER SLICE, so a reader sees the shape
  // of the refusal before its extent — 480 slices under one hold is a
  // different problem from 480 spread over five.
  if (report.handOver !== null) {
    const held = report.handOver.detail.held;
    for (const hold of QUEUE_HOLDS) {
      const branches = held.filter((slice) => slice.hold === hold);
      if (branches.length === 0) continue;
      write(`  held on ${hold} (${branches.length}):\n`);
      // ON THE LOOP, THE ESTATE-WIDE CLASS IS COUNTED AND THE QUEUE'S ARE
      // CAPPED. The header above already carries the count for both, so a
      // reader of either learns how many were held and why.
      if (looping && HOLD_SCOPE[hold] === 'estate') continue;
      const named = looping ? branches.slice(0, KEPT_HOLD_NAMES) : branches;
      // THE `waits` HOLD NAMES EVERY STILL-UNMERGED PREREQUISITE, IN THIS EXACT
      // FORM — IT IS GREPPED. Every other hold but `refused` prints the branch
      // alone; `waits` carries the facts a reader needs to act, which are not
      // the branch itself. ONE `waitHeld` WORD FOR THE WHOLE LIST:
      // `prerequisiteAnswer` answers `unmerged` or `unreachable` from the single
      // flag `listingWhole`, so it reads the same for every prerequisite this
      // branch still holds on. THE `refused` HOLD PRINTS ITS REASON TOO, through
      // `refusalText` — who refused, why and when, where the record names them —
      // then `refusalReleaseHint`, which names the dispatch that ends the hold.
      // THE `no-brief` HOLD NAMES THE `<ref>:<path>` IT READ, in the words
      // `plot-dispatch.sh` prints: `no brief at <ref>:<path>`.
      for (const slice of named) {
        write(
          hold === 'waits'
            ? `    ${slice.branch} — waits on ${slice.waitsOn.join(', ')} (${slice.waitHeld})\n`
            : hold === 'assigned'
              ? `    ${slice.branch}: assigned to ${slice.assignedTo}\n`
              : hold === 'refused'
                ? `    ${slice.branch}${refusalText(slice.refusal) || ' — refused'}; ${refusalReleaseHint(PLAN_SLUG_PLACEHOLDER, slice.branch)}\n`
                : hold === 'no-brief' && slice.briefAt !== undefined
                  ? `    ${slice.branch} — no brief at ${slice.briefAt}\n`
                  : `    ${slice.branch}\n`,
        );
      }
      const rest = branches.length - named.length;
      if (rest > 0) write(`    … and ${rest} more\n`);
    }
  }
  // AN ORPHANED CLAIM IS NAMED ON EVERY TICK, NOT CAPPED LIKE THE HELD SLICES
  // ABOVE. It answers a DIFFERENT question — a branch nobody is working, not a
  // slice waiting its turn — and the population it is proportional to is
  // whatever a dead agent or a lost push left behind, which this file exists to
  // surface rather than to drain.
  //
  // IT NAMES, AND NEVER RELEASES: the command is the repair a PERSON runs.
  //
  // `deadClaims` IS NOT PRINTED: it names the same branches as `orphanedClaims`
  // on the same readings, so this one line per branch is the whole report.
  for (const branch of report.handOver?.detail?.orphanedClaims ?? []) {
    write(`  ${branch}: claim with no agent — plot-dispatch.sh --release ${branch}\n`);
  }
  return 0;
};

/**
 * Runs the daemon for a process: its arguments, its repo root, and a stop on
 * SIGTERM and SIGINT.
 *
 * @param proc - the process whose arguments, environment and signals are read.
 * @param here - the directory of the running bundle; the scripts resolve from it.
 * @param out - where the report lines go.
 * @param err - where failures go.
 * @param seams - replacements for what `run` builds itself; see {@link RunSeams}.
 * @returns what `run` returns.
 */
export const startDaemon = (
  proc: Pick<NodeJS.Process, 'argv' | 'env' | 'cwd' | 'on' | 'exit'>,
  here: string,
  out: (s: string) => void,
  err: (s: string) => void,
  seams: RunSeams = {},
): Promise<number> =>
  run(
    proc.argv.slice(2),
    here,
    out,
    undefined,
    stopOnSignals(proc),
    err,
    proc.env.PLOT_REPO_ROOT ?? proc.cwd(),
    seams,
  );

/** The pair of writers the daemon's report lines reach. */
export interface DaemonWriters {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}

/**
 * Chooses where the report lines go. `--once` is an operator's command, so its
 * tick reaches the terminal: stdout and stderr. The looping daemon opens its own
 * rotating log pair, because only the opener can rotate it.
 *
 * @param argv - the arguments after the script name.
 * @param logs - the directory the looping daemon's log pair lives in.
 * @param stdio - the terminal streams `--once` writes to.
 * @param open - opens a rotating log at a path.
 * @returns the writer pair for these arguments.
 */
export const writersFor = (
  argv: readonly string[],
  logs: string,
  stdio: { readonly stdout: { write: (text: string) => unknown }; readonly stderr: { write: (text: string) => unknown } } = process,
  open: (path: string) => { write: (text: string) => unknown } = processLog,
): DaemonWriters => {
  if (argsFrom(argv)?.once) {
    return { out: (text) => void stdio.stdout.write(text), err: (text) => void stdio.stderr.write(text) };
  }
  const out = open(join(logs, 'fleetd.log'));
  const err = open(join(logs, 'fleetd.err'));
  return { out: (text) => void out.write(text), err: (text) => void err.write(text) };
};

/**
 * Settles the process after the daemon's own run, through `endEntry` so a
 * write still in flight on a `--once` pipe drains before the process ends.
 *
 * The failure path reports and ends with code 1: it covers what throws
 * before the loop is reached — an unreadable argument, a missing registry
 * directory — and is itself the second half of error reporting, not a
 * substitute for the loop's own `catch`. Without it such a failure is an
 * unhandled rejection, which ends the process with an empty error log.
 *
 * @param daemon - the daemon's own run, resolving to its exit code.
 * @param end - ends the process; `endEntry` unless a test gives one.
 * @param err - where a start failure is reported.
 */
export const settleOnce = async (
  daemon: Promise<number>,
  end: (code: number) => Promise<never>,
  err: (s: string) => void,
): Promise<void> => {
  try {
    const code = await daemon;
    void end(code);
  } catch (e: unknown) {
    err(`plot-fleetd failed to start: ${e instanceof Error ? e.message : String(e)}\n`);
    void end(1);
  }
};

// Only when RUN, never when imported — a test importing `run` must not have the
// process loop under it.
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  // THE DAEMON OPENS ITS OWN LOG, because only the opener can rotate it. launchd
  // opens `fleetd.log` through the unit's `StandardOutPath`, and a writer that
  // inherited that descriptor follows the inode across a rename and never
  // creates the new name — so external rotation cannot work, which is how
  // `registryd.log` reached 131 MB in 13 days.
  //
  // THE INHERITED PAIR IS TRUNCATED AT START where it has passed the bound. It
  // still catches what is printed before this line and any crash trace, so the
  // unit keeps both paths; what it must not do is grow without one.
  truncateInherited(1);
  truncateInherited(2);
  // Every ledger line fleetd and its children write names `fleetd`.
  process.env[CALLER_ENV] = 'fleetd';
  // Exit-only: `stopOnSignals` owns SIGTERM, and a re-raising installer would
  // end the process before its graceful stop.
  removeStageDirsOnExit();
  const logs = logDir(process.env.PLOT_REPO_ROOT ?? process.cwd());
  const writers = writersFor(process.argv.slice(2), logs);
  void settleOnce(
    startDaemon(process, dirname(fileURLToPath(import.meta.url)), writers.out, writers.err),
    endEntry,
    (s) => process.stderr.write(s),
  );
}
