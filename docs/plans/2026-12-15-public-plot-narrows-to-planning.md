# Public Plot narrows to planning

> Public Plot keeps the plan model, the planning skills, the board's Discovery and Planning tabs, the release side and the host and tracker connectors, and works on its own; the parts that run work autonomously are removed from this repository behind three seams and one gate that keeps them out.

## Status

- **State:** Draft
- **Type:** infra
- **Sprint:**
- **Issue:** #4257
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Shape:** A — module boundaries and the bundle build; a technology expert
- **Rounds:** 1

## Changelog

- Public Plot is a planning tool: the plan model and its lifecycle (Draft, Design, Approved, Delivered, Released), stories, sprints, the planning skills, the board's Discovery and Planning tabs, the release view and the host and tracker connectors.
- The board shows a Release view: passkey release approval, Book as Released (`release-finish`) and the hand merge command (`plot-ask.mjs merge`).
- The board loads extra tabs through one extension point. With none installed it shows Discovery and Planning.
- Removed: `packages/fleet`, the board's Delivery tab, the skills `plot-dispatch`, `plot-fleet`, `plot-pulse`, `plot-merge-queue`, `plot-reslice` and `ralph-plot-sprint`, the `plot-follow` mod, and the domain rules that decide an autonomous action (review, merge, fixer, repair, release hold, auto-admit, auto-dispatch, cycle approval, ticket-plan runs, routing, escalation, the PR and issue index, the rate-limit budget and the CI readings).
- Public delivery, reconcile and release read the host directly, with no PR index, rate-limit budget or backoff.
- Major release: a skill, a board tab and a set of `plot-ask.mjs` subcommands that existed in 3.x are gone.

<!-- Board impact: high. The Delivery tab leaves the board; a tab extension point and a Release view are added; `board-tab.ts` gains extension tabs; the board payload loses its fleet half; the plan format, the template and the `docs/plans` layout are unchanged. Helper scripts in `skills/plot/scripts/` lose the rows listed in the move set, and `skills/plot/scripts/README.md` loses their rows in the same slice. -->

## Motivation

Issue #4257, decided 2026-12-15 with jwloka: public Plot narrows to planning, and the parts that run work autonomously leave this repository. Published history and tags stay as they are (no history rewrite, no force-push, no retired tag). From the cut forward, no public release and no public bundle carries one of those parts.

Measured on `origin/main` at `f55c290a6` on 2026-12-15:

- `packages/domain` holds 453 rule files, 47 workflows, 71 ports, 56 entities, 14 transitions and 88 adapter entries. `packages/fleet` holds 316 files (89 in `src/shared`, 18 in `src/server`, 202 tests) and depends on `@plot-pm/domain` only. `packages/board` holds 923 files.
- 46 rule files that answer a plan-lifecycle question import a rule that decides an autonomous action (the seam table under `### Seam files`). This number is the measure of how far the domain is from a clean cut.
- The release approval, the unbooked release and the person cards render inside the Delivery tab (`AgentList.tsx:1639`, `:1891`, `:1995`) and read the fleet payload (`fleet.releaseUnbooked`). Removing the Delivery tab today removes public release approval.
- One PreToolUse hook (`hooks/hooks.json` → `plot-gates.sh` → `board/plot-gate.mjs`) answers nine gates in `packages/board/src/server/entry/gate.ts`: `bundle-commit`, `brief-name`, `state`, `sprint-member`, `phase`, `main-checkout`, `brief-push`, `controller` and `role-deny`.
- Eight public `SKILL.md` files name a skill that leaves: `plot`, `plot-board`, `plot-board-setup`, `plot-deliver`, `plot-implement`, `plot-init`, `plot-reconcile` and `feature-shapes`.
- Two shell consumers read the PR index (`plot-impl-status.sh`, `plot-reconcile-scan.sh`, CLAUDE.md "A Decision Reads The Index"), and `release-approvable.ts` and `release-prepare.ts` import `pr-index.ts`.

## Design

### Approach

- **`[decision-cut-rule]` One rule decides each file.** A rule, workflow, port, entity, record or adapter that answers a plan-lifecycle question stays public: what a plan is, which phase it is in, whether its slices merged, whether it may be approved, delivered or released, what a sprint or story holds, and how to reach the host and the tracker. A file that decides an autonomous action is removed: starting, stopping or steering an agent, reviewing, merging, fixing, repairing, holding, admitting, dispatching, approving on a panel's verdict, routing, escalating, or buying and caching host answers for those decisions. A port that both sides use stays public; a record and its port leave with the code that writes them.
- **`[decision-move-set]` The move set, measured by name on `f55c290a6`.** Each removal slice fixes the exact file list of its group under the gate below; the counts are the starting measure.

  | Directory | Removed | Of | Named files or globs |
  |---|---|---|---|
  | `packages/fleet/**` | 316 | 316 | the whole package |
  | `packages/domain/src/rules/` | 241 | 453 | `admission-*`, `admit-*`, `agent-*`, `amend-*`, `app-key-*`, `auto-*`, `background-drop`, `bb-ledger`, `bitbucket-budget-account`, `bitbucket-mergeable`, `board-agent-models`, `brief-*`, `budget-*`, `cadence`, `checked-review`, `checkout-*`, `checks-reading`, `checks-verdict`, `ci-build-*`, `ci-reuse`, `ci-sha-runs`, `claim-only-slice`, `concurrency`, `conflict-action`, `continue-*`, `cycle-plan-approval`, `dead-claim`, `declared-host-limit`, `default-branch`, `delivery-header`, `delivery-metrics`, `delivery-row-form`, `delivery-work-columns`, `desk-*`, `edit-hold`, `empty-claim`, `ended-desk`, `ending-action`, `escalation`, `failed-start`, `fixer-*`, `fleet*`, `fragment-*`, `fresh-agent*`, `handed-to`, `head-route`, `hold-clear`, `human-comment-open`, `jen*`, `listing-*`, `live-review`, `loop-restart`, `loose-delete`, `machine-health`, `main-hold-status`, `main-run-blocked`, `mark-ready`, `merge-*`, `mergeability-reask`, `merged-*`, `monitor-log`, `next-deadline`, `nobody-holds`, `open-listing-memo`, `open-sweep`, `origin-resume`, `parallel-agents-cap`, `pending-reask`, `person-comment`, `pr-answered-at`, `pr-hold-person`, `pr-index*`, `process-candidates`, `pulse*`, `queue`, `question-escalation`, `rate-limit-entry`, `reader-election`, `reapable`, `recorded-reap`, `release-hold`, `release-hold-person`, `repair*`, `restart-*`, `resume*`, `review-*`, `revert-ticket`, `role-*`, `route-decide-action`, `route-decision`, `run-*`, `runner-choice`, `runs-for-sha`, `scan-*`, `sdk-run-exit`, `section-summary`, `settled-past`, `slice-idle`, `slice-pr-next`, `slice-spend-*`, `slice-token*`, `snapshot-*`, `spawn-contract`, `spend`, `stack-verdict`, `stopped-entry`, `supervision*`, `supervisor-reading`, `sweepable`, `ticket-plan-*`, `unblock*`, `unclaimed`, `unworked-branch`, `whose-turn`, `worker-*`, `you-header`, and the index and channel helpers `known-pr`, `foreign-pr-store`, `index-findings`, `event-window`, `channel`, `follow-channel`, `notified-sent-at`, `reaction`, `acting`, `log-activity`, `log-miss`, `missed-changes`, `movable`, `clock-drift`, `pid-current` |
  | `packages/domain/src/workflows/` | 21 | 47 | `agent-findings`, `agent-loop`, `assign`, `brief-ref`, `dispatch`, `dispatch-verbs`, `edit-hold`, `merge`, `pr-hold`, `reap`, `record-listing`, `release-hold`, `repair-pr`, `route-decide`, `run-limits`, `slice-spend`, `spend-rate`, `supervise`, `ticket-plan-retry`, `unpushed-after-merge`, `unsettled-line` |
  | `packages/domain/src/ports/` | 57 | 71 | every port except `host`, `tracker`, `refs`, `plan-store`, `clock`, `scripts`, `passkey`, `plugin-registry`, `release-finish-record`, `shape-round-record`, `state-sync-record`, `write-probe`, `state-receipts`, `action-receipts` |
  | `packages/domain/src/entities/` | 37 | 56 | `agent`, `budget`, `build`, `channel-message`, `charter`, `default-branch`, `edit-hold`, `ending`, `fixer-attempts`, `fleet*`, `foreign-pr-index`, `identity`, `issue-index`, `issue-write`, `limit`, `machine`, `main-run-blocking`, `pr-hold-person`, `pr-index`, `pulse`, `reader-state`, `release-hold*`, `repair-record`, `route-decision`, `scan-listing-index`, `slice-spend`, `snapshot`, `subscription`, `supervision-report`, `ticket-plan-record`, `ticket-record`, `wave`, `worktree` |
  | `packages/domain/src/transitions/` | 5 | 14 | `agent`, `build`, `repair-record`, `worker`, `worktree` |
  | `packages/domain/src/adapters/` | 62 | 88 | the adapter directory of every removed port, plus `merger-app`, `review-start`, `harness`, `ci-workflow-path.ts`, `signal-zero.ts` |
  | `packages/board/src/app/components/` | 29 | 67 | `AgentList`, `AgentPanelFacts`, `AmendControls`, `ChangedFilesModal`, `CleanUpMenu`, `ContinueWithAnAnswer`, `Delivery*`, `DispatchLogModal`, `DropAgentButton`, `FleetAgentRow`, `FleetControls`, `LooseDeleteButton`, `MainRunBlocked`, `PrHoldControl`, `ReleaseClaimButton`, `ResliceButton`, `RestartTheWorker`, `RoleChip`, `RouteDecideControl`, `SectionHead`, `SectionSummary`, `StartWorkButton`, `StatusPanel`, `TicketPlanRetryControl`, `TupleRow`, `WorkerLogModal`, `WriteBriefButton` |
  | `packages/board/src/app/lib/agent-rows/`, `styles/delivery.css` | 33 | 33 | the whole directory and the stylesheet |
  | `packages/board/src/server/` | 42 | 78 | `agent-*`, `amend`, `attention`, `brief-ask*`, `channel-events`, `claim`, `continue`, `dispatch`, `drop`, `edit-hold-*`, `ended-desks`, `findings`, `fleet*`, `loose-delete`, `machine-reading`, `mock-fleet`, `monitors`, `pr-hold-*`, `release-claim`, `release-hold-*`, `reslice`, `restart`, `resume`, `route-decide-*`, `run-log-read`, `sdk-runner`, `signals`, `stuck`, `supervision-report-reading`, `supervisor-reading`, `ticket-plan-retry-*`, `worker-log` |
  | `packages/board/src/server/entry/` | 51 | 107 | the entries behind the 43 bundles below, plus `act`, `delta-core`, `estate-fingerprint`, `ladder`, `merge-ports`, `open-prs`, `pr-hold`, `pr-index-lookup-answer`, `record-ref`, `record-repo`, `release-hold`, `route-decide`, `sprint-ticket-write`, `stack-readings`, `ticket-plan-retry` |
  | `skills/plot/scripts/board/*.mjs` | 43 | 95 | `plot-agent-*`, `plot-amend-command`, `plot-bitbucket-mergeable`, `plot-brief-book`, `plot-checkout-yield`, `plot-ci-reuse`, `plot-claim-answer`, `plot-continue-command`, `plot-delta`, `plot-desk-*`, `plot-dispatch-command`, `plot-empty-claim`, `plot-finding-tickets`, `plot-fleet*`, `plot-given-up`, `plot-jenkins-pr-checks`, `plot-landed`, `plot-listing-*`, `plot-loose-delete-command`, `plot-movable`, `plot-pinned-delete`, `plot-pr-index-lookup`, `plot-pr-reader`, `plot-propose-stack`, `plot-reap`, `plot-restart*`, `plot-review*`, `plot-scan-walk`, `plot-slice-claims`, `plot-slice-spend`, `plot-standing`, `plot-start-command`, `plot-task`, `plot-verdicts` |
  | `skills/plot/scripts/*.sh` | 17 | 59 | `plot-agent-manifest`, `plot-agent-settings`, `plot-brief-name-gate`, `plot-budget`, `plot-desk-dirt`, `plot-desk-root`, `plot-dispatch`, `plot-estate-changed`, `plot-fleet-scan`, `plot-fleetctl`, `plot-merge-queue`, `plot-monitor-subject`, `plot-quiet-stretch`, `plot-reap`, `plot-release-refs`, `plot-review-status`, `plot-worker-loop`, `plot-worker-state`; and `skills/plot/units/` |
  | `skills/` | 6 | 23 | `plot-dispatch`, `plot-fleet`, `plot-pulse`, `plot-merge-queue`, `plot-reslice`, `ralph-plot-sprint` |
  | `mods/` | 1 | 1 | `plot-follow`, and its `marketplace.json` entry |
  | `test/reconcile/`, `test/e2e/` | 92 | 268 | 84 contract tests named for fleet, worker, dispatch, pulse, merge queue, reap, desk, agent, budget, review, claim, brief, monitor, scan, slot, fixer and repair; 8 e2e suites (`fleet`, `monitors-*`, `spike-dispatch`, `unattended-launch`, `worker-*`) |
  | `packages/domain/test/`, `packages/board/test/` | per group | 690, 589 | the test of each removed source leaves with it |

- **`[decision-seam]` The seam files stay public, and their imports of removed rules are cut.** Every one of the 46 importers is a plan-lifecycle reader, so each keeps its public question and drops or inverts the removed input (see `### Seam files`). Three removed-looking rules stay public because the lifecycle owns their question: `ownership.ts` (whose plan or ticket this is, 11 public readers), `checks-of.ts` and `mergeable-of.ts` (fields of a host PR row, read by `github-pr-row.ts` and `bitbucket-pr-row.ts`), and `claim.ts`/`claims.ts` (the claim marker on a branch, read by `verification.ts`, `release-checklist.ts` and `design-work.ts`). `delivery-placement.ts` splits: the release placement that `release-card.ts`, `release-group.ts` and `release-person-cards.ts` read stays public as `release-placement.ts`, and the rest is removed.
- **`[decision-tab-extension]` The board loads a tab from an installed plugin.** The board reads the plugin registry (`ports/plugin-registry.ts`, which exists) and, for each installed plugin whose root carries `board-extension.json`, loads one ES module that names a tab id, a label, its server routes and a client module. The server mounts the routes under `/api/ext/<id>/` and serves the client module; the client imports it on demand and calls its `mount(element, context)` into the tab's container, so an extension carries its own renderer. `boardTabOf` answers the built-in tabs plus the installed extension ids, and an unknown `?tab=` still answers `planning`. With no extension installed the board shows Discovery and Planning. The first slice moves the existing Delivery tab behind this point unchanged, which proves it with the real consumer.
- **`[decision-release-view]` The release view reads git and the host, not the fleet payload.** The board's Planning tab gains a Release section: the open release PR from `host.prState`, the unbooked release from `release-unbooked.ts` over git, the passkey approval (`POST /api/release-approve`), Book as Released (`POST /api/release-finish`) and the hand merge command `plot-ask.mjs merge <pr> <sha>` with the head filled in. It exists and is tested before the Delivery tab is removed.
- **`[decision-gate-split]` The hook answers public gates from one entry, and the removed gates from a second.** `board/plot-gate.mjs` keeps `bundle-commit`, `state`, `sprint-member`, `phase`, `main-checkout` and the public half of `controller` (the action receipts for `approve`, `deliver`, `release`, `needs-design`, `supersede` and `story-status`). A second entry, `board/plot-work-gate.mjs`, takes `brief-name`, `brief-push`, `role-deny` and the removed half of `controller` (the merge head pin `--match-head-commit`, the hold records and the fleet routes). Until the removal slices, `hooks/hooks.json` lists both entries; the last removal slice deletes the second entry and its hook line. `controller-gate.ts` splits along the same line, and `pr-hold-person` leaves its import.
- **`[decision-host-direct]` Public consumers ask the host directly.** `plot-impl-status.sh` and `plot-reconcile-scan.sh` drop their PR index read and ask `plot-host.sh` as before the index existed; `release-approvable.ts` and `release-prepare.ts` read the release PR from the host. No rate-limit budget or backoff remains on the public path; this regression is accepted for single-operator use. CLAUDE.md "A Decision Reads The Index" leaves with the index.
- **`[decision-removal-gate]` One gate keeps the removed parts out, as a ratchet that ends at zero.** `scripts/check-planning-core.sh` reads `scripts/planning-core-removals.txt`, the globs of the move set above. It fails where (1) a file outside the set imports, sources or spawns a path in the set, counted against the merge base and allowed only to fall, (2) the number of tracked files in the set grows against the merge base, (3) a public `SKILL.md`, `README.md` or `hooks/hooks.json` names a removed skill, script or bundle, or (4) `packages/board/dist/bundle-inputs.json` lists a source in the set for a shipped bundle. From the last removal slice on, (1) and (2) hold at zero, so the check refuses any path in the set outright. It joins `Local checks` and the `gates` job in `ci.yml`.
- **`[decision-removal-waits]` A removal slice merges on a person's go.** This repository's own development uses the parts being removed until the removal slice of their group. Each removal slice is ready when its tests pass, and it merges only after jwloka confirms in the PR that nothing on the operator's machine still runs the removed paths from this checkout. jwloka holds the PR with `plot-ask.mjs pr-hold <pr>` when it opens and lifts the hold at the go, so no agent merges it on green alone.
- **`[decision-major]` The release after the last removal slice is 4.0.0.** Public Plot loses six skills, the Delivery tab, `packages/fleet`, the `plot-ask.mjs` subcommands `pr-hold`, `pr-hold-lift`, `edit-hold`, `edit-hold-lift`, `route-decide`, `ticket-plan-retry`, `repair-pr` and `release-hold*`, and the `Worker command`-family config keys stop being read. An adopter who used any of them breaks, so semver calls it a major release; each removal slice's changeset declares `'plot': major`, and the version bump is applied once at release.

### Seam files

| Public file | Imports today | Side that keeps it | Cut |
|---|---|---|---|
| `ownership.ts` | — | public | stays; 11 public readers |
| `checks-of.ts`, `mergeable-of.ts` | — | public | stay as PR row fields |
| `claim.ts`, `claims.ts` | — | public | stay as the claim-marker reading |
| `delivery-placement.ts` | — | split | release part becomes `release-placement.ts`; rest removed |
| `stack.ts` | — | public | stays; `adoption.ts` and `node-pin.ts` read the repo's stack |
| `eligible.ts` | — | public | stays; `slice-readings.ts` reads slice order eligibility |
| `controller-gate.ts` | `pr-hold-person` | split | per `[decision-gate-split]` |
| `release-approvable.ts`, `release-prepare.ts`, `release-scope.ts` | `pr-index`, `auto-dispatch`, `review-run`, `slice-pr-next` | public | read the host, per `[decision-host-direct]` |
| `release-approve-button.ts`, `release-card.ts`, `release-group.ts`, `passkey-settings.ts` | `release-hold-person` | public | the release-hold input becomes absent; the release view shows no hold |
| `approval-arm.ts` | `fleetd-wrote` | public | answers from the plan's review channel only |
| `board-watch.ts` | `fleetd-live`, `reader-election`, `snapshot-link` | public | watches git refs only |
| `design-work.ts` | `claim`, `fleet-run` | public | drops the fleet-run input |
| `gates.ts` | `reapable` | public | drops the reap arm |
| `main-checkout-write.ts`, `prompt-env.ts` | `spawn-contract`, `agent-run-env` | public | the spawn contract input leaves with the second gate entry |
| `prompt-exit.ts` | `background-drop` | public | drops the background-drop input |
| `push-selection-base.ts` | `default-branch` | public | reads the base from git |
| `refusal.ts` | `cadence`, `budget-record` | public | drops the budget refusals |
| `plan-card-facts.ts`, `shape-route.ts`, `sprint-findings.ts`, `ticket.ts`, `scope-tickets.ts` | `person-cause`, `route-outcome`, `review-verdict`, `fixer-attempts`, `review-issue`, `unrecorded-slice-prs`, `person-outcome` | public | drop the run-log and review inputs |
| `plan-spend.ts` | `slice-spend-record` | public | removed with its input if nothing public reads spend |
| `link-icon.ts`, `status-pill.ts`, `todo-list.ts`, `slice-states.ts`, `sprint-card.ts`, `sprint-delivery.ts` | `delivery-placement`, `delivery-row-form`, `delivery-scope` | public | read `release-placement.ts` or the plan's own phase |
| `pr-status.ts`, `bitbucket-pr-row.ts`, `github-pr-row.ts` | `bb-ledger`, `checks-of`, `mergeable-of` | public | drop the ledger; keep the row fields |
| `shape-round-next.ts` | `ticket-plan-run` | public | drops the ticket-plan input |
| `state-sync.ts` | `brief-path`, `hold-clear` | public | drops the brief and hold paths |
| `release-pr-of-subject.ts` | `loose-delete` | public | takes the release-branch test from `release-branch.ts` |
| `adoption-roles.ts` | `role-command` | public | drops agent roles |
| `skills/plot/scripts/board/plot-ask.mjs` (`ask.ts`) | merge, release, hold, route and retry subcommands | public | keeps `board`, `deliverable`, `release-claim`, `spike`, `shape-drift`, `merge`, `release-approve`, `release-finish`; loses the rest |

### Kept behaviour

- The plan lifecycle and its controllers: `plot-approve.mjs`, `plot-deliver.mjs` (`--release` included), `plot-needs-design.mjs`, `plot-supersede.mjs`, `plot-story-status.mjs`, `plot-sprint-member.mjs` (`add`, `defer`, `remove`), `plot-sprint-transition.mjs`, and the `State:` receipt gate `plot-state-gate.sh`.
- Delivery's merge check: `deliverabilityOf` and `plot-impl-status.sh` answer "did every slice merge" from the host's `mergedAt` (CLAUDE.md "One Answer To Did This Land").
- The passkey release approval `POST /api/release-approve` with its refusals `person-unproven`, `passkey-unregistered`, `passkey-refused`, `challenge-expired`, `head-moved`, and `release-finish` through the board and `plot-ask.mjs release-finish`.
- The hand merge `plot-ask.mjs merge <pr> <sha>`, pinned to `<sha>`, refusing a release PR.
- `plot-push-main.sh` and the Writer app for approve, deliver and sprint commits.
- The host and tracker ports and their adapters (`ports/host.ts`, `ports/tracker.ts`, `adapters/host/`, `adapters/tracker/`), with credentials and app-key resolution.
- The board's Discovery and Planning tabs, their URLs and their `?tab=` legacy redirects (`stories`, `plans`, `board`); `agents` and `delivery` redirect to `planning` once no extension answers them.
- The planning skills `plot`, `plot-idea`, `plot-approve`, `plot-implement`, `plot-deliver`, `plot-release`, `plot-sprint`, `plot-init`, `plot-board`, `plot-board-setup`, `plot-reconcile`, `plot-reject`, `plot-panel`, `challenge-the-plan`, `feature-shapes`, `story-tracking` and `tracer-bullets`.
- Public CI green after every slice, and the board's Discovery and Planning tabs serving after every slice (`pnpm run test:board`).

### Open Questions

- [ ] `[question-hand-merge-holds]` `mergeAt` refuses `default-branch-stale`, `default-branch-red` and `default-branch-unsettled` from a reading only the removed parts write. With no writer, every public hand merge would refuse as stale. Options: drop the default-branch holds from the public merge, or ask the host for the default branch head's checks at merge time with no persisted reading. Recommendation: ask the host at merge time, refusing `default-branch-red` on a red head and nothing on an absent answer; it keeps a person from merging onto red main and stores nothing.
- [ ] `[question-release-review-check]` `release-approve` refuses `review-missing` where the release PR has no `plot/review` status, and only a removed part writes it. Recommendation: the check applies only where the `## Plot Config` names a `Review app`; with none, the passkey proof alone admits the merge.

## Slices

### Board tab extension point

- `feature/board-loads-a-tab-extension` — tracer: the board loads tabs from installed plugins' `board-extension.json`, and the existing Delivery tab moves behind the point unchanged <!-- builds: board-extension.json contract, extension loader in packages/board/src/server, boardTabOf over extension ids, the client mount in App.tsx --> <!-- tests: fails first. packages/domain/test/board-tab.test.ts: boardTabOf answers an installed extension id and answers planning for an unknown or uninstalled id (fails before: the signature takes no extension list). packages/board/test/unit/board-extension.test.ts: a fixture plugin root with board-extension.json mounts its route under /api/ext/<id>/ and serves its client module; a root without the file adds nothing; a malformed file is named and skipped. packages/board/test/integration: the board with the in-repo Delivery extension shows three tabs, and with none shows Discovery and Planning only -->

### Removal gate

- `infra/planning-core-removal-gate` — `scripts/check-planning-core.sh` and `scripts/planning-core-removals.txt` hold the move set as a ratchet that may only fall <!-- builds: check-planning-core.sh, planning-core-removals.txt, its Local checks entry and ci.yml gates step --> <!-- tests: fails first. test/reconcile/check-planning-core.test.ts over fixture repositories: a kept file that gains an import of a set path is refused naming both; a new file inside a set glob is refused as growth; a SKILL.md naming plot-dispatch is refused once the set marks skills removed; a bundle-inputs.json listing a set source for a shipped bundle is refused; an unchanged tree passes; a missing manifest fails the gate rather than passing -->

### Release view

- `feature/the-board-shows-a-release-view` — the Planning tab shows the open release PR, the unbooked release, the passkey approval, Book as Released and the hand merge command, read from git and the host <!-- builds: release view in Planning, releaseViewOf in packages/domain/src/rules, release-placement.ts split from delivery-placement.ts --> <!-- tests: fails first. packages/domain/test/release-view.test.ts: releaseViewOf over a host reading of an open changeset-release PR and an unbooked version answers the approval, finish and merge actions, each disabled with its reason (fails before: the export is missing). packages/board/test/unit: the release section renders with no fleet payload at all. packages/board/test/integration: a fixture board with fleetd absent approves a release with a stubbed passkey assertion and books it --> waits: `feature/board-loads-a-tab-extension`

### Gate split

- `infra/the-hook-splits-its-gates` — `board/plot-gate.mjs` answers the public gates and `board/plot-work-gate.mjs` answers `brief-name`, `brief-push`, `role-deny` and the merge pin, holds and fleet routes; `hooks/hooks.json` lists both <!-- builds: packages/board/src/server/entry/work-gate.ts, the controller-gate.ts split, plot-work-gates.sh launcher --> <!-- tests: fails first. packages/board/test/gate: each of the nine gate names answers from exactly one entry, and plot-gate.mjs --list names only the public six (fails before: one entry lists nine); a git commit changing State: without a receipt is still refused through the public entry alone; a gh pr merge without --match-head-commit is refused through the work entry alone; with the work entry missing, the public entry still answers and the hook allows the merge-pin case (proves the public gate runs on its own) -->

### Domain seam

- `infra/the-lifecycle-rules-stand-alone` — the 46 public rules stop importing removed rules, per the seam table; `ownership`, `checks-of`, `mergeable-of`, `claim`, `claims`, `stack` and `eligible` stay public <!-- builds: the seam cuts in packages/domain/src/rules, the check-planning-core.sh ratchet count for kept-to-set imports at zero inside packages/domain/src --> <!-- tests: fails first. check-planning-core.sh over packages/domain/src reports zero kept-to-set imports (fails before: 46). packages/domain/test: each seam rule's existing test passes with the removed input absent; sprint-card, status-pill and release-card answer the same words for every fixture that carried no fleet input -->

### Public lifecycle asks the host

- `infra/public-reads-ask-the-host` — `plot-impl-status.sh`, `plot-reconcile-scan.sh`, `release-approvable.ts` and `release-prepare.ts` read the host and no index; the hand merge and release approval answer per the two open questions <!-- builds: host-direct reads in the two shell consumers and the release rules, the public mergeAt holds --> <!-- tests: fails first. test/reconcile/impl-status-index.test.ts and scan-index.test.ts invert: with a store present, the host is asked (fails before: zero host calls). packages/domain/test: mergeAt with no default-branch reading file proceeds or refuses per question-hand-merge-holds; releaseApprove with no Review app configured and no plot/review status proceeds past review-missing -->

### Remove the agent runtime

- `infra/remove-the-agent-runtime` — removes `packages/fleet`, the 17 shell scripts and `skills/plot/units/`, the six skills, `mods/plot-follow`, their bundles, contract and e2e tests, and every mention in public `SKILL.md` files <!-- builds: removal of the process half of the set; the eight public SKILL.md edits; marketplace.json without plot-follow --> <!-- tests: fails first. check-planning-core.sh: the set count for packages/fleet, skills and mods reaches zero and a public SKILL.md naming a removed skill fails (fails before: 316 fleet files). pnpm test, test:contracts and test:board pass with the package gone; a fresh clone runs pnpm install and pnpm board with no fleetd and the Planning tab serves -->

### Remove the Delivery tab

- `infra/remove-the-delivery-tab` — removes the Delivery extension, its 29 components, `lib/agent-rows/`, `delivery.css`, the 42 server files and their entries and bundles, and the second gate entry and its hook line <!-- builds: removal of the board half of the set; hooks.json with one entry --> <!-- tests: fails first. packages/board/test/integration: the board with no extension installed shows Discovery and Planning and the Release view, and ?tab=delivery redirects to planning (fails before: the in-repo Delivery extension answers). check-planning-core.sh: no board source or bundle input lies in the set -->

### Remove the autonomous rules

- `infra/remove-the-autonomous-rules` — removes the domain's rules, workflows, ports, entities, transitions and adapters in the set; the gate turns absolute <!-- builds: removal of the domain half of the set; check-planning-core.sh with both counts at zero --> <!-- tests: fails first. check-planning-core.sh: every set glob matches zero tracked files and a fixture that adds one is refused outright (fails before: 241 rule files). The domain coverage gate holds for the remaining rules; the purity and spawn-ratchet steps in ci.yml pass with their allowed counts lowered to what remains -->

### Docs describe the planning core

- `docs/docs-describe-the-planning-core` — CLAUDE.md, AGENTS.md, README.md's skill table, `skills/plot/scripts/README.md`, `docs/` and the changelog entry describe the planning core only <!-- builds: CLAUDE.md without the sections on the removed parts (A Decision Reads The Index; the removed controllers, holds and fleet rules in The Master Agent Uses The Controllers; the Worker and Agent vocabulary in The Domain Package; the removed Plot Config keys), regenerated AGENTS.md, the 4.0.0 changeset --> <!-- tests: fails first. check-planning-core.sh rule (3) over CLAUDE.md, README.md and AGENTS.md refuses a removed skill, script or bundle name (fails before: CLAUDE.md names plot-fleetd.mjs); check-agents-md.sh and check-helper-table.sh pass; check-changeset-packages.sh passes with 'plot': major -->

## Notes

Created on 2026-12-15 from issue #4257. `Sprint:` stays empty until a person assigns the plan to `public-plot-narrows-to-planning`.

**Shape.** A: the hard part is the module boundary and the bundle build, and correct is stated without domain knowledge (no public file imports the set, every public bundle builds, CI is green). The first slice is the tracer: the tab extension point carries the real Delivery tab before anything leaves. No slice carries its own letter.

**Slicing checks (feature-shapes).** Feature Gap: every slice starts from an existing element (the board's tabs, `gate.ts`, the 46 seam rules, the two shell consumers, the files of the set). Feature Overlap: `### Kept behaviour` lists what each slice must keep, and the Release view lands before the Delivery tab leaves. Feature Fragment: each slice changes what a person or a caller sees (a tab, a gate answer, a host call count, a missing skill). Scattered Slices: every move-set row maps to one removal slice, and every seam row to the seam or host slice. Obfuscated Slices: no two slices name the same `builds:` element. Incomplete Slices: each slice's result is observable by its tests and by the board or the hook. Behaviour slicing: each removal has its counterpart, a fixture that adds the path back and is refused.

**Order.** The three seams (tab extension, release view, gate split) and the two decoupling slices land before any removal, so public Plot stays complete after every merge. The removal slices run process side, board, then domain, because the runtime and the Delivery tab import the domain rules and the domain rules import nothing public that leaves.

**Proposed MoSCoW tier:** Must.
