/**
 * `@plot-pm/domain` — Plot's entities, and nothing that reaches the world.
 *
 * The package boundary is the point. `contract/schema.ts` was already pure —
 * one import, no disk, no process, no network — so a `src/domain/` directory
 * inside the board would satisfy the same grep today. What it would not do is
 * make the dependency direction ENFORCEABLE: a directory can import
 * `../server/fleet.js`, and eventually something will. A package cannot — the
 * module resolver refuses, with no grep to run and no reviewer to notice.
 *
 * That is the difference between a gate and a rule.
 */
export * from './entities/fleet.ts';
export * from './port-result.ts';
export * from './entities/identity.ts';
export * from './entities/person.ts';
export * from './entities/machine.ts';
export * from './entities/worktree.ts';
export * from './entities/pr.ts';
export * from './entities/agent.ts';
export * from './entities/declaration.ts';
export * from './entities/charter.ts';
export * from './entities/ending.ts';
export * from './entities/release.ts';
export * from './entities/release-hold-person.ts';
export * from './entities/pr-hold-person.ts';
export * from './entities/route-decision.ts';
export * from './entities/edit-hold.ts';
export * from './entities/build.ts';
export * from './entities/story.ts';
export * from './entities/sprint.ts';
export * from './entities/issue.ts';
export * from './entities/limit.ts';
export * from './entities/budget.ts';
export * from './entities/slice-spend.ts';
export * from './entities/pr-index.ts';
export * from './entities/reader-state.ts';
export * from './entities/issue-index.ts';
export * from './entities/issue-write.ts';
export * from './entities/supervision-report.ts';
export * from './entities/wave.ts';
export * from './entities/finding.ts';
export * from './entities/subscription.ts';
export * from './entities/pulse.ts';
export * from './entities/channel-message.ts';
export * from './entities/workflow.ts';
export * from './entities/plan.ts';
export * from './entities/default-branch.ts';
export * from './entities/state-home.ts';
export * from './entities/snapshot.ts';
export * from './entities/fleetd-heartbeat.ts';
export * from './entities/fleet-stopped.ts';
export * from './entities/fixer-attempts.ts';
export * from './entities/ticket-record.ts';
export * from './entities/ticket-plan-record.ts';
export * from './entities/shape-round-record.ts';
export * from './entities/continue-refusal.ts';
export * from './rules/deliverable.ts';
export * from './rules/checked-review.ts';
export * from './rules/pending-reask.ts';
export * from './rules/mergeability-reask.ts';
export * from './rules/plan-walk-estate.ts';
export * from './workflows/plan-walk-estate.ts';
export * from './rules/story-date.ts';
export * from './rules/story-path.ts';
export * from './rules/reapable.ts';
export * from './rules/recorded-reap.ts';
export * from './rules/channel.ts';
export * from './rules/fleetd-live.ts';
export * from './rules/fleetd-supervisor.ts';
export * from './rules/event-window.ts';
export * from './rules/board-load-gate.ts';
export * from './rules/board-watch.ts';
export * from './rules/index-findings.ts';
export * from './rules/eligible.ts';
export * from './rules/spike.ts';
export * from './rules/spike-confirm.ts';
export * from './rules/draft-placement.ts';
export * from './rules/pr-row.ts';
export * from './rules/gates.ts';
export * from './rules/resume.ts';
export * from './rules/fresh-agent.ts';
export * from './rules/movable.ts';
export * from './rules/old-label-migration.ts';
export * from './rules/unit-name.ts';
export * from './rules/fleetctl-start.ts';
export * from './rules/process-candidates.ts';
export * from './rules/phase.ts';
export * from './rules/board-tab.ts';
export * from './rules/workflow-phases.ts';
export * from './rules/ticket-lane.ts';
export * from './rules/ticket-lanes.ts';
export * from './rules/ticket-phase.ts';
export * from './rules/ticket-card.ts';
export * from './rules/ticket-card-facts.ts';
export * from './rules/plan-card-facts.ts';
export * from './rules/unrecorded-slice-prs.ts';
export * from './rules/story-card-facts.ts';
export * from './rules/story-issue.ts';
export * from './rules/lanes-for-topic.ts';
export * from './rules/topic-set.ts';
export * from './rules/lanes-for-reader.ts';
export * from './rules/chip-row.ts';
export * from './rules/plan-status-counts.ts';
export * from './rules/sprint-line.ts';
export * from './rules/filtered-estate-totals.ts';
export * from './rules/discovery-groups.ts';
export * from './rules/create-from-issue.ts';
export * from './rules/story-lane.ts';
export * from './rules/story-status-edit.ts';
export * from './rules/story-plan-table.ts';
export * from './rules/card-controls.ts';
export * from './rules/plan-status-word.ts';
export * from './rules/plan-link-click.ts';
export * from './rules/plan-reference.ts';
export * from './rules/pulse.ts';
export * from './rules/clock-drift.ts';
export * from './rules/next-deadline.ts';
export * from './rules/missed-changes.ts';
export * from './rules/verdict.ts';
export * from './rules/restart-offer.ts';
export * from './rules/loose-delete.ts';
export * from './rules/plan-names-branch.ts';
export * from './rules/elide-middle.ts';
export * from './rules/attention.ts';
export * from './rules/monitor-log.ts';
export * from './rules/budget-record.ts';
export * from './rules/budget-estimate.ts';
export * from './rules/state-sync-trigger.ts';
export * from './rules/slice-spend-record.ts';
export * from './rules/pr-index.ts';
export * from './rules/reader-election.ts';
export * from './rules/plan-spend.ts';
export * from './rules/cadence.ts';
export * from './rules/reaction.ts';
export * from './rules/concurrency.ts';
export * from './rules/implement-lock.ts';
export * from './rules/continue-lock.ts';
export * from './rules/refusal.ts';
export * from './rules/pr-status.ts';
export * from './rules/sample.ts';
export * from './rules/acting.ts';
export * from './rules/free.ts';
export * from './rules/queue.ts';
export * from './rules/fleet-size.ts';
export * from './rules/parallel-agents-cap.ts';
export * from './rules/brief-budget.ts';
export * from './rules/sweepable.ts';
export * from './rules/prompt.ts';
export * from './rules/panel.ts';
export * from './rules/ended-desk.ts';
export * from './rules/quiet.ts';
export * from './rules/unworked-branch.ts';
export * from './rules/brief-writer.ts';
export * from './rules/supervisor-reading.ts';
export * from './rules/supervision-debt.ts';
export * from './rules/checks-reading.ts';
export * from './rules/default-branch.ts';
export * from './rules/main-hold-status.ts';
export * from './rules/state-home.ts';
export * from './rules/snapshot-record.ts';
export * from './rules/snapshot-change.ts';
export * from './rules/scan-trigger.ts';
export * from './rules/snapshot-stale.ts';
export * from './rules/fixer-attempts.ts';
export * from './rules/fixer-concurrency.ts';
export * from './rules/ticket.ts';
export * from './rules/fixer-start.ts';
export * from './rules/task.ts';
export * from './rules/landed.ts';
export * from './rules/stack.ts';
export * from './rules/node-pin.ts';
export * from './rules/adoption.ts';
export * from './rules/slice-pr.ts';
export * from './rules/ownership.ts';
export * from './rules/sprint-ownership.ts';
export * from './rules/mine-mode.ts';
export * from './rules/release-plan-shown.ts';
export * from './rules/waiting-tickets.ts';
export * from './rules/handed-to.ts';
export * from './rules/question-escalation.ts';
export * from './rules/escalation.ts';
export * from './rules/poll-refusal.ts';
export * from './rules/agent-run-env.ts';
export * from './rules/run-limit.ts';
export * from './rules/runner-choice.ts';
export * from './rules/fragment-model.ts';
export * from './rules/fragment-strict-mcp.ts';
export * from './rules/loop-restart.ts';
export {
  limitAnswer,
  type LimitVerdict,
  type ResetReading,
} from './rules/prompt-exit.ts';
export {
  sdkRunExit,
  type SdkRunReading,
  type SdkRunExit,
  type SdkHandBack,
} from './rules/sdk-run-exit.ts';
/**
 * The BranchState producer, beside the three rules that consume it.
 *
 * `rules/branch-state.ts` derives the eight states; `transitions/branch.ts`
 * judges a move between two already derived. The names are disambiguated here
 * because both files carry the word `branch` and both are right in their own
 * module: `BranchReadings` is what the derivation takes, `RefReadings` is what
 * the ref guard takes.
 */
export { branchState, REPLACEABLE_BY_PREREQUISITE, withPlanLandings } from './rules/branch-state.ts';
export type {
  BranchReadings,
  HostReach,
  PrReading,
  WaitsReading,
} from './rules/branch-state.ts';
export * from './rules/spend.ts';
export * from './rules/slice-tokens.ts';
export * from './rules/issue-status.ts';
export * from './rules/issue-source.ts';
export * from './rules/issue-offline-fallback.ts';
export * from './rules/fold-issue-rows.ts';
export * from './rules/release-of.ts';
export * from './rules/release-tickets.ts';
export * from './rules/issue-write-through.ts';
export * from './rules/listing-page.ts';
export * from './rules/listing-spend.ts';
export * from './rules/listing-backoff.ts';
export * from './rules/timebox.ts';
/**
 * The per-agent half of the tick, disambiguated for the same reason the phase
 * transitions are: `rules/supervision.ts` and `workflows/supervise.ts` both
 * answer to the word `supervise`, and both spellings are right in their own
 * module. The RULE decides about ONE agent; the WORKFLOW runs it over every
 * registered agent and orders the writes.
 *
 * The workflow keeps the plain name because it is what a daemon calling one
 * tick means. The rule takes the qualified one.
 */
export { supervise as superviseAgent, boundRefusal, missingDeclarationFailure, MAX_ATTEMPTS } from './rules/supervision.ts';
export type {
  Supervision,
  SupervisionReadings,
  SupervisionVerdict,
  SupervisionCause,
} from './rules/supervision.ts';
/**
 * The phase transitions — `plan -> phase + record`, the NARROW question of
 * which `## Status` line a lifecycle step writes.
 *
 * Six names are shared with `workflows/` and disambiguated here, the way
 * `MachinePort` is: a transition answers *what phase does this plan become?*
 * while a workflow answers *what would the whole operation write?*, and the
 * workflow uses the transition to answer its phase half. Both spellings are
 * right in their own module, so neither file is renamed and the barrel — the
 * one place both are in scope — carries the disambiguation.
 *
 * The workflow keeps the plain name because it is what `/plot-approve` means
 * to a caller. An alias in the other direction is what this repo already has
 * one of, and one is enough.
 *
 * `reject`, `supersede` and `undeliver` keep their plain names, and the rule is
 * the same
 * one: `scripts/count-domain-aliases.sh` counts a rename whose original name is
 * exported from exactly one module, and both are. Nothing collides with either,
 * so a `…Transition` suffix on them would buy no clarity and would be residue —
 * the three above are suffixed because two live functions genuinely collide.
 * There are no rejection or supersession workflows to collide with, because
 * that slice deliberately makes neither verb reachable from a script.
 *
 * `undeliver` is the third, and it collides with nothing for a different
 * reason: it is the one lifecycle move that runs backwards, so no forward
 * workflow shares its name. It is NOT `reject` — that verb writes the terminal
 * `rejected` state and refuses a delivered plan, while this returns a Delivered
 * plan to Approved. The two are exported side by side precisely so a caller
 * reaching for the wrong one is refused by the other rather than served.
 */
export {
  approve as approveTransition,
  needsDesign,
  approveSpike as approveSpikeTransition,
  deliver as deliverTransition,
  release as releaseTransition,
  reject,
  supersede,
  undeliver,
  approvable,
  deliverable,
  releasable,
  rejectable,
  supersedable,
  undeliverable,
  isDecision,
  isRefusal,
} from './transitions/plan.ts';
export type {
  PlanState,
  ReviewChannel,
  TransitionPlan,
  Precondition,
  RefusalReason,
  TransitionResult,
  Decision as PhaseDecision,
  Refusal as PhaseRefusal,
  ApproveInput as ApproveTransitionInput,
  NeedsDesignInput,
  ApproveSpikeInput as ApproveSpikeTransitionInput,
  SpikeDecision,
  SpikeResult,
  DeliverInput as DeliverTransitionInput,
  ReleaseInput as ReleaseTransitionInput,
  RejectInput,
  SupersedeInput,
  UndeliverInput,
  BranchReading,
} from './transitions/plan.ts';

/**
 * The story's transitions, disambiguated the way the plan's are and for the
 * same reason: both files carry a `Decision`, a `Refusal` and a `Precondition`,
 * and both spellings are right in their own module.
 *
 * The SHAPES diverge on purpose. `DESIGN-plan.md:810` says Plan and Story are
 * the two entities whose state is a stated fact, so both decide a write — but a
 * plan writes a `## Status` line and a story writes a frontmatter key plus an
 * `archived:` date, and one `Decision` serving both would abstract over the
 * distinction that gives each its fields.
 *
 * The VERBS are not aliased here: they are declared `setStoryStatus` and
 * `archiveStory` in their own module, because nothing collides with `setStatus`
 * or `archive` today and an alias on an uncollided name is the residue
 * `scripts/count-domain-aliases.sh` holds at zero. The four types below DO
 * collide with `transitions/plan.ts`, which is why they are aliased and the
 * verbs are not.
 */
/**
 * The round a plan's interrogation completes.
 *
 * `recordRound` is not aliased: nothing collides with it, and an alias on an
 * uncollided name is the residue `scripts/count-domain-aliases.sh` holds at
 * zero. The four names below DO collide with `transitions/plan.ts`, for the
 * same reason `transitions/story.ts`'s do.
 */
export { recordRound, isDecision as isRoundDecision, isRefusal as isRoundRefusal } from './transitions/round.ts';
export type {
  RecordRoundInput,
  Decision as RoundDecision,
  Refusal as RoundRefusal,
  Precondition as RoundPrecondition,
  RefusalReason as RoundRefusalReason,
  TransitionResult as RoundTransitionResult,
} from './transitions/round.ts';

export {
  setStoryStatus,
  archiveStory,
  storyStatusSettable,
  storyArchivable,
  derivedStanding,
  statusDrift,
  statusBehind,
  STORY_LIFECYCLE,
  isDecision as isStoryDecision,
  isRefusal as isStoryRefusal,
} from './transitions/story.ts';
export type {
  StoryStanding,
  StoryPlanReading,
  SetStoryStatusInput,
  ArchiveStoryInput,
  Precondition as StoryPrecondition,
  RefusalReason as StoryRefusalReason,
  TransitionResult as StoryTransitionResult,
  Decision as StoryDecision,
  Refusal as StoryRefusal,
} from './transitions/story.ts';

/**
 * The agent's transitions, disambiguated the way the plan's and the story's
 * are — the same four type names collide, for the third time.
 *
 * The SHAPE diverges further than the story's did, and the spec says why.
 * `DESIGN-plan.md:810` splits stated state from observed state: a plan and a
 * story state their own, so both decide a WRITE. An agent's is observed, so
 * this `Decision` carries a verdict — `from`, `to` and the component that read
 * it — and nothing to persist. Nothing anywhere writes an `AgentState`.
 *
 * The VERBS are not aliased, for the reason `transitions/story.ts` gives:
 * `observeAgentState`, `endingIsAttributable`, `manifestIsRegistryWritten` and
 * `elsewhereIsHonest` collide with nothing, and an alias on an uncollided name
 * is the residue `scripts/count-domain-aliases.sh` holds at zero.
 */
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

/**
 * The worktree's transitions, disambiguated the way the other three are — the
 * same four type names collide, for the fourth time.
 *
 * A desk's state is OBSERVED, like an agent's, so this `Decision` carries a
 * verdict rather than a write. It adds one field the agent's has no use for:
 * `destroys`, naming what a move costs. Only `reapable -> gone` costs anything,
 * and what it costs is the slice's whole assertion — a checkout, which
 * `git worktree add` restores, and never a ref, which nothing does.
 *
 * The VERBS are not aliased, for the reason the other three give:
 * `observeWorktreeState` and `removalIsRecreatable` collide with nothing, and
 * an alias on an uncollided name is the residue
 * `scripts/count-domain-aliases.sh` holds at zero.
 */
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

/**
 * The slice's transitions, disambiguated the way the other four are — the same
 * four type names collide, for the fifth time.
 *
 * A slice's verdict is DERIVED, like an agent's state and a desk's, so this
 * `Decision` carries a verdict rather than a write. `DESIGN-slice.md` §9:
 * *"no writer, no cache, no record."* Its one added field is `dispatchable`,
 * naming what the destination permits — `eligible` is the only verdict that
 * promises a dispatch would agree.
 *
 * The VERBS are not aliased, for the reason the other four give:
 * `observeSliceVerdict`, `prerequisiteCleared` and `sliceId` collide with
 * nothing, and an alias on an uncollided name is the residue
 * `scripts/count-domain-aliases.sh` holds at zero.
 */
export {
  observeSliceVerdict,
  sliceVerdictObservable,
  prerequisiteCleared,
  sliceId,
  SLICE_LIFECYCLE,
  isDecision as isSliceDecision,
  isRefusal as isSliceRefusal,
} from './transitions/slice.ts';
export type {
  PrerequisiteReading,
  ObserveVerdictInput,
  Precondition as SlicePrecondition,
  RefusalReason as SliceRefusalReason,
  TransitionResult as SliceTransitionResult,
  Decision as SliceDecision,
  Refusal as SliceRefusal,
} from './transitions/slice.ts';

/**
 * The six the state-declaration gate found the day it shipped, each now
 * carrying the rule its declaration promised.
 *
 * The four shared shapes are aliased per entity for the reason the five above
 * give: `Precondition`, `RefusalReason`, `Decision` and `Refusal` are declared
 * in every transitions file and collide in the one module where all are in
 * scope. The VERBS are not aliased — `observeBranchState`, `setSprintState` and
 * the rest collide with nothing, and an alias on an uncollided name is the
 * residue `scripts/count-domain-aliases.sh` holds at zero.
 *
 * `transitions/worker.ts` exports no move graph. `entities/fleet.ts:122`
 * already states that the scan's eight are the Agent's eight and that the rule
 * they want is `transitions/agent.ts`; `workerStateSource` reads that file's
 * `STATE_SOURCE` rather than restating it.
 */
export {
  observeBranchState,
  branchStateObservable,
  refProblems,
  refReleasable,
  BRANCH_LIFECYCLE,
  isDecision as isBranchDecision,
  isRefusal as isBranchRefusal,
} from './transitions/branch.ts';
export type {
  ObserveBranchInput,
  RefReadings,
  RefRefusal,
  Precondition as BranchPrecondition,
  RefusalReason as BranchRefusalReason,
  TransitionResult as BranchTransitionResult,
  Decision as BranchDecision,
  Refusal as BranchRefusal,
} from './transitions/branch.ts';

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
  setSprintState,
  sprintStateSettable,
  openPromises,
  SPRINT_LIFECYCLE,
  isDecision as isSprintDecision,
  isRefusal as isSprintRefusal,
} from './transitions/sprint.ts';
export type {
  SetSprintStateInput,
  Precondition as SprintPrecondition,
  RefusalReason as SprintRefusalReason,
  TransitionResult as SprintTransitionResult,
  Decision as SprintDecision,
  Refusal as SprintRefusal,
} from './transitions/sprint.ts';

export {
  addSprintMember,
  deferSprintMember,
  removeSprintMember,
} from './transitions/sprint-member.ts';
export type {
  SprintMemberTier,
  SprintMemberRefusalReason,
  SprintMemberRefusal,
  SprintMemberNoop,
  SprintMemberWrite,
  SprintMemberResult,
  SprintMemberContext,
} from './transitions/sprint-member.ts';

export {
  observeReleaseState,
  releaseStateObservable,
  RELEASE_LIFECYCLE,
  isDecision as isReleaseDecision,
  isRefusal as isReleaseRefusal,
} from './transitions/release.ts';
export type {
  ObserveReleaseInput,
  Precondition as ReleasePrecondition,
  RefusalReason as ReleaseRefusalReason,
  TransitionResult as ReleaseTransitionResult,
  Decision as ReleaseDecision,
  Refusal as ReleaseRefusal,
} from './transitions/release.ts';

export {
  observePrState,
  prStateObservable,
  prId,
  PR_LIFECYCLE,
  isDecision as isPrDecision,
  isRefusal as isPrRefusal,
} from './transitions/pr.ts';
export type {
  ObservePrInput,
  Precondition as PrPrecondition,
  RefusalReason as PrRefusalReason,
  TransitionResult as PrTransitionResult,
  Decision as PrDecision,
  Refusal as PrRefusal,
} from './transitions/pr.ts';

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

/**
 * The lifecycle workflows — `readings -> Decision | Refusal`, deciding and
 * performing nothing. Exported from the pure barrel because they are pure:
 * every rule is reachable from a plain call with no adapter in scope.
 */
export * from './workflows/index.ts';

/**
 * The ports — the interfaces the domain owns, and the only shapes through
 * which anything outside it may answer.
 *
 * The adapters are deliberately NOT re-exported here. This barrel is what a
 * pure consumer imports, and an `export *` from `adapters/` would put
 * `node:child_process` on the import graph of every module that reads an
 * entity — making the package's own purity boundary depend on tree-shaking
 * rather than on the module graph. An adapter is imported by its path, by the
 * one composition root that chooses it.
 *
 * `Machine` is exported as `MachinePort`, and only here. The entity and the
 * port genuinely share the name: DESIGN-ports.md §2b says a port is a noun
 * named for what it is asked ABOUT, and the thing being asked about is the
 * Machine entity. Renaming either file would break one of the two specs, so
 * the disambiguation sits at the barrel — the one place both names are in
 * scope — and each module keeps the name its own spec gives it.
 */
export type * from './ports/plan-store.ts';
export type * from './ports/refs.ts';
export type * from './ports/host.ts';
export type * from './ports/tracker.ts';
export type * from './ports/issue-write-spool.ts';
export type * from './ports/notifier.ts';
export type * from './ports/build.ts';
export type * from './ports/budget.ts';
export type * from './ports/slice-spend.ts';
export type * from './ports/worker-records.ts';
export type * from './ports/release-hold-person.ts';
export type * from './ports/pr-hold-person.ts';
export type * from './ports/route-decision.ts';
export type * from './ports/edit-hold.ts';
export type * from './ports/fresh-agent-record.ts';
export * from './ports/run-log.ts';
export * from './rules/route-outcome.ts';
export * from './rules/shape-route.ts';
export * from './rules/person-outcome.ts';
export * from './rules/sprint-findings.ts';
export type * from './ports/ending-ask-record.ts';
export type * from './ports/refused-slices.ts';
export type * from './ports/refused-retries.ts';
export * from './rules/refused-retry.ts';
export type * from './ports/pinned-tips.ts';
export type * from './ports/reap-record.ts';
export type * from './ports/supervision-report.ts';
export type * from './ports/fleetd-heartbeat.ts';
export type * from './ports/slots.ts';
export type * from './ports/processes.ts';
export type * from './ports/performer.ts';
export type * from './ports/agents.ts';
export type * from './ports/trees.ts';
export type * from './ports/clock.ts';
export type * from './ports/watch.ts';
export type * from './ports/scripts.ts';
export type * from './ports/bounded-run.ts';
export type * from './ports/verify-run.ts';
export type * from './ports/desk.ts';
export type * from './ports/desk-monitors.ts';
export type * from './ports/claim-release.ts';
export type * from './ports/agent-run.ts';
export type { MachineReading } from './ports/machine.ts';
export type { Machine as MachinePort } from './ports/machine.ts';
export type * from './ports/detached.ts';
export type * from './ports/process-probe.ts';
export type * from './ports/agent-capabilities.ts';
export type * from './ports/reexec.ts';
export type * from './ports/fleet-state.ts';
export type * from './ports/fixer-attempts.ts';
export type * from './ports/ticket-record.ts';
export type * from './ports/ticket-plan-record.ts';
export type * from './ports/shape-round-record.ts';
export * from './rules/auto-dispatch.ts';
export * from './rules/auto-deliver.ts';
export * from './rules/claim-only-slice.ts';
export * from './rules/branch-given-up.ts';
export * from './rules/restart-kept.ts';
export * from './rules/merge-stopped.ts';
export * from './rules/fleet-run.ts';
export * from './rules/auto-verify.ts';
export * from './rules/design-work.ts';
export * from './rules/sprint-selection.ts';
export * from './rules/plan-ref-age.ts';
export * from './rules/sprint-item-destination.ts';
export * from './rules/release-branch.ts';
export * from './rules/release-version.ts';
export * from './rules/release-row-pr.ts';
export * from './rules/release-head.ts';
export * from './rules/release-prepare.ts';
export * from './rules/release-hold-person.ts';
export * from './rules/pr-hold-person.ts';
export * from './rules/route-decision.ts';
export * from './rules/route-decide-action.ts';
export * from './rules/ticket-plan-retry.ts';
export * from './rules/ticket-plan-retry-action.ts';
export * from './rules/edit-hold.ts';
export * from './rules/amend-target.ts';
export * from './rules/amend-action.ts';
export * from './rules/release-unbooked.ts';
export * from './rules/sprint-scope.ts';
export * from './rules/sprint-membership.ts';
export * from './rules/sprint-member-gate.ts';
export * from './rules/desk-dead.ts';
export * from './rules/review-run.ts';
export * from './rules/merge-identity.ts';
export * from './rules/slice-pr-next.ts';
export * from './rules/conflict-action.ts';
export * from './rules/fleet-scope.ts';
export * from './rules/pulse-branch.ts';
export * from './rules/log-miss.ts';
export * from './rules/delivery-placement.ts';
export * from './rules/release-plan-rows.ts';
export * from './rules/plan-owner.ts';
export * from './rules/release-person-cards.ts';
export * from './rules/slice-states.ts';
export * from './rules/sprint-card.ts';
export * from './rules/release-card.ts';
export * from './rules/release-group.ts';
export * from './rules/release-approve-button.ts';
export * from './rules/delivery-scope.ts';
export * from './rules/sprint-delivery.ts';
export * from './rules/tickets-section.ts';
export * from './rules/agent-roles.ts';
export * from './rules/agent-acts-on-branch.ts';
export * from './rules/agent-time-left.ts';
export * from './rules/agent-run-tokens.ts';
export * from './rules/delivery-row-form.ts';
export * from './rules/plan-head-lines.ts';
export * from './rules/plan-head-fold.ts';
export * from './rules/delivery-work-columns.ts';
export * from './rules/status-pill.ts';
export * from './rules/fleet-section.ts';
export * from './rules/host-transport.ts';
export * from './rules/tracker-transport.ts';
export * from './rules/plan-open-questions.ts';
export * from './rules/you-header.ts';
export * from './rules/delivery-header.ts';
export * from './rules/section-summary.ts';
export * from './rules/todo-list.ts';
export * from './rules/link-icon.ts';
export * from './rules/fleet-not-working.ts';
export * from './rules/scope-tickets.ts';
export * from './rules/checkout-restore.ts';
export * from './rules/live-review.ts';
export * from './rules/pr-index-failure.ts';
export * from './rules/stream-reopen-delay.ts';
export * from './rules/stopped-entry.ts';
