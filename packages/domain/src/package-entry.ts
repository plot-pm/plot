/**
 * The `@plot-pm/domain` package entry: the public barrel `index.ts` plus every
 * name the move set of `public-plot-narrows-to-planning` still exports.
 *
 * `index.ts` exports no removed module; this file holds the rest, so the board
 * and the fleet package keep their imports until the removal slices delete them.
 * It belongs to the move set (`scripts/planning-core-removals.txt`), and
 * `infra/remove-the-autonomous-rules` deletes it and points the package's `.`
 * export at `index.ts` again.
 */
export * from './index.ts';
// Five names a removed module shares with a public one; the public binding wins.
export type { BranchReading, BranchRefusal, RefReadings, RefRefusal, SliceRefusal } from './index.ts';
export * from './entities/identity.ts';
export * from './entities/machine.ts';
export * from './entities/agent.ts';
export * from './entities/charter.ts';
export * from './entities/ending.ts';
export * from './entities/release-hold-person.ts';
export * from './entities/route-decision.ts';
export * from './entities/edit-hold.ts';
export * from './entities/build.ts';
export * from './entities/budget.ts';
export * from './entities/slice-spend.ts';
export * from './entities/pr-index.ts';
export * from './entities/reader-state.ts';
export * from './entities/issue-index.ts';
export * from './entities/issue-write.ts';
export * from './entities/supervision-report.ts';
export * from './entities/wave.ts';
export * from './entities/subscription.ts';
export * from './entities/pulse.ts';
export * from './entities/channel-message.ts';
export * from './entities/default-branch.ts';
export * from './entities/snapshot.ts';
export * from './entities/fleetd-heartbeat.ts';
export * from './entities/fleet-stopped.ts';
export * from './entities/fixer-attempts.ts';
export * from './entities/ticket-record.ts';
export * from './entities/ticket-plan-record.ts';
export * from './rules/pending-reask.ts';
export * from './rules/mergeability-reask.ts';
export * from './rules/reapable.ts';
export * from './rules/recorded-reap.ts';
export * from './rules/channel.ts';
export * from './rules/fleetd-live.ts';
export * from './rules/fleetd-supervisor.ts';
export * from './rules/event-window.ts';
export * from './rules/index-findings.ts';
export * from './rules/resume.ts';
export * from './rules/fresh-agent.ts';
export * from './rules/movable.ts';
export * from './rules/fleetctl-start.ts';
export * from './rules/process-candidates.ts';
export * from './rules/pulse.ts';
export * from './rules/clock-drift.ts';
export * from './rules/next-deadline.ts';
export * from './rules/missed-changes.ts';
export * from './rules/restart-offer.ts';
export * from './rules/loose-delete.ts';
export * from './rules/monitor-log.ts';
export * from './rules/budget-record.ts';
export * from './rules/budget-estimate.ts';
export * from './rules/slice-spend-record.ts';
export * from './rules/pr-index.ts';
export * from './rules/reader-election.ts';
export * from './rules/cadence.ts';
export * from './rules/reaction.ts';
export * from './rules/concurrency.ts';
export * from './rules/continue-lock.ts';
export * from './rules/acting.ts';
export * from './rules/queue.ts';
export * from './rules/fleet-size.ts';
export * from './rules/parallel-agents-cap.ts';
export * from './rules/brief-budget.ts';
export * from './rules/sweepable.ts';
export * from './rules/ended-desk.ts';
export * from './rules/unworked-branch.ts';
export * from './rules/brief-writer.ts';
export * from './rules/supervisor-reading.ts';
export * from './rules/supervision-debt.ts';
export * from './rules/checks-reading.ts';
export * from './rules/default-branch.ts';
export * from './rules/main-hold-status.ts';
export * from './rules/snapshot-record.ts';
export * from './rules/snapshot-change.ts';
export * from './rules/scan-trigger.ts';
export * from './rules/snapshot-stale.ts';
export * from './rules/fixer-attempts.ts';
export * from './rules/fixer-concurrency.ts';
export * from './rules/fixer-start.ts';
export * from './rules/handed-to.ts';
export * from './rules/question-escalation.ts';
export * from './rules/escalation.ts';
export * from './rules/agent-run-env.ts';
export * from './rules/run-limit.ts';
export * from './rules/runner-choice.ts';
export * from './rules/fragment-model.ts';
export * from './rules/fragment-strict-mcp.ts';
export * from './rules/loop-restart.ts';
export {
  sdkRunExit,
  type SdkRunReading,
  type SdkRunExit,
  type SdkHandBack,
} from './rules/sdk-run-exit.ts';
export * from './rules/spend.ts';
export * from './rules/slice-tokens.ts';
export * from './rules/listing-spend.ts';
export * from './rules/listing-backoff.ts';
export { supervise as superviseAgent, boundRefusal, missingDeclarationFailure, MAX_ATTEMPTS } from './rules/supervision.ts';
export type {
  Supervision,
  SupervisionReadings,
  SupervisionVerdict,
  SupervisionCause,
} from './rules/supervision.ts';
export {
  observeAgentState,
  agentStateObservable,
  endingIsAttributable,
  manifestIsRegistryWritten,
  elsewhereIsHonest,
  STATE_SOURCE,
  ENDING_ACTORS,
  isDecision as isAgentDecision,
  isRefusal as isAgentRefusal,
} from './transitions/agent.ts';
export type {
  StateSource,
  ManifestWriter,
  ObserveStateInput,
  EndingAttributionInput,
  ManifestWriterInput,
  ElsewhereInput,
  Precondition as AgentPrecondition,
  RefusalReason as AgentRefusalReason,
  TransitionResult as AgentTransitionResult,
  Decision as AgentDecision,
  Refusal as AgentRefusal,
} from './transitions/agent.ts';
export {
  observeWorktreeState,
  worktreeStateObservable,
  removalIsRecreatable,
  REMOVAL_IS_RECREATABLE,
  isDecision as isWorktreeDecision,
  isRefusal as isWorktreeRefusal,
} from './transitions/worktree.ts';
export type {
  RemovalTarget,
  ObserveStateInput as WorktreeObserveStateInput,
  RemovalInput,
  Precondition as WorktreePrecondition,
  RefusalReason as WorktreeRefusalReason,
  TransitionResult as WorktreeTransitionResult,
  Decision as WorktreeDecision,
  Refusal as WorktreeRefusal,
} from './transitions/worktree.ts';
export {
  readWorkerState,
  workerStateReadable,
  workerStateSource,
  WORKER_LIFECYCLE,
  isDecision as isWorkerStateDecision,
  isRefusal as isWorkerStateRefusal,
} from './transitions/worker.ts';
export type {
  WorkerStateReading,
  Precondition as WorkerStatePrecondition,
  RefusalReason as WorkerStateRefusalReason,
  TransitionResult as WorkerStateTransitionResult,
  Decision as WorkerStateDecision,
  Refusal as WorkerStateRefusal,
} from './transitions/worker.ts';
export {
  observeBuildState,
  buildStateObservable,
  BUILD_LIFECYCLE,
  isDecision as isBuildDecision,
  isRefusal as isBuildRefusal,
} from './transitions/build.ts';
export type {
  ObserveBuildInput,
  Precondition as BuildPrecondition,
  RefusalReason as BuildRefusalReason,
  TransitionResult as BuildTransitionResult,
  Decision as BuildDecision,
  Refusal as BuildRefusal,
} from './transitions/build.ts';
export type * from './ports/issue-write-spool.ts';
export type * from './ports/notifier.ts';
export type * from './ports/build.ts';
export type * from './ports/budget.ts';
export type * from './ports/slice-spend.ts';
export type * from './ports/worker-records.ts';
export type * from './ports/release-hold-person.ts';
export type * from './ports/route-decision.ts';
export type * from './ports/edit-hold.ts';
export type * from './ports/fresh-agent-record.ts';
export * from './ports/run-log.ts';
export type * from './ports/ending-ask-record.ts';
export type * from './ports/refused-slices.ts';
export type * from './ports/refused-retries.ts';
export type * from './ports/pinned-tips.ts';
export type * from './ports/reap-record.ts';
export type * from './ports/supervision-report.ts';
export type * from './ports/fleetd-heartbeat.ts';
export type * from './ports/slots.ts';
export type * from './ports/processes.ts';
export type * from './ports/performer.ts';
export type * from './ports/agents.ts';
export type * from './ports/watch.ts';
export type * from './ports/bounded-run.ts';
export type * from './ports/verify-run.ts';
export type * from './ports/desk.ts';
export type * from './ports/desk-monitors.ts';
export type * from './ports/claim-release.ts';
export type * from './ports/agent-run.ts';
export type { MachineReading } from './ports/machine.ts';
export type { Machine as MachinePort } from './ports/machine.ts';
export type * from './ports/agent-capabilities.ts';
export type * from './ports/reexec.ts';
export type * from './ports/fleet-state.ts';
export type * from './ports/fixer-attempts.ts';
export type * from './ports/ticket-record.ts';
export type * from './ports/ticket-plan-record.ts';
export * from './rules/auto-dispatch.ts';
export * from './rules/auto-deliver.ts';
export * from './rules/claim-only-slice.ts';
export * from './rules/restart-kept.ts';
export * from './rules/merge-stopped.ts';
export * from './rules/fleet-run.ts';
export * from './rules/auto-verify.ts';
export * from './rules/release-hold-person.ts';
export * from './rules/route-decision.ts';
export * from './rules/route-decide-action.ts';
export * from './rules/ticket-plan-retry.ts';
export * from './rules/ticket-plan-retry-action.ts';
export * from './rules/edit-hold.ts';
export * from './rules/amend-target.ts';
export * from './rules/amend-action.ts';
export * from './rules/release-section-shown.ts';
export * from './rules/desk-dead.ts';
export * from './rules/review-run.ts';
export * from './rules/merge-identity.ts';
export * from './rules/slice-pr-next.ts';
export * from './rules/conflict-action.ts';
export * from './rules/fleet-scope.ts';
export * from './rules/pulse-branch.ts';
export * from './rules/log-miss.ts';
export * from './rules/agent-roles.ts';
export * from './rules/agent-acts-on-branch.ts';
export * from './rules/agent-time-left.ts';
export * from './rules/agent-run-tokens.ts';
export * from './rules/delivery-row-form.ts';
export * from './rules/delivery-work-columns.ts';
export * from './rules/fleet-section.ts';
export * from './rules/you-header.ts';
export * from './rules/delivery-header.ts';
export * from './rules/section-summary.ts';
export * from './rules/fleet-not-working.ts';
export * from './rules/checkout-restore.ts';
export * from './rules/live-review.ts';
export * from './rules/pr-index-failure.ts';
export * from './rules/stopped-entry.ts';
export * from './workflows/assign.ts';
export * from './workflows/dispatch.ts';
export * from './workflows/dispatch-verbs.ts';
export * from './workflows/reap.ts';
export * from './workflows/slice-spend.ts';
export * from './workflows/supervise.ts';
export * from './workflows/agent-loop.ts';
export * from './workflows/merge.ts';
// `merge.ts` still exports its own release approval; the root names the hand-merge one.
export { releaseApproveAt, type ReleaseApproveResult } from './workflows/release-approve.ts';
export * from './workflows/repair-pr.ts';
export * from './workflows/spend-rate.ts';
