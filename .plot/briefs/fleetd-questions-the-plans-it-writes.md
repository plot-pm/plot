## Implementation brief — a-cycle-plan-is-questioned-before-it-joins (slice: fleetd questions its plans)

- **Plan (canonical):** `docs/plans/2026-12-08-a-cycle-plan-is-questioned-before-it-joins.md` on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4047 merged
- **Branch:** `feature/fleetd-questions-the-plans-it-writes` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (Auto-review on)

This slice waits on three merged branches: `feature/fleetd-plans-same-sprint-tickets` (#4075, the ticket-plan start record), `feature/a-plan-names-its-shape-lens` (#4064, the shape round files) and `feature/the-shape-gates-read-the-juror-letter` (#4066, `shapeReadingAt`). The slice above it, `feature/a-ticket-plan-without-a-juror-takes-the-person-arm` (#4078), is independent code; the slice below, `feature/a-ticket-plan-routes-to-a-person`, waits on this one and reads the shape-round record this slice writes.

### What to build

fleetd writes a ticket plan (the `Idea command` run of `runAutoTicketPlanPass`) and nobody questions it. With `Auto-admit` on, add a pass that starts one blind shape round per plan head: for each Draft plan that reads fleetd-written and whose plan PR head holds no juror letter, write `.plot/state/shape-rounds/<plan basename>.json` (`plan`, `head`, `at`), start the configured `Interrogate command` once with a `/challenge-the-plan` prompt, then add `pid` and `pidStartedAt`. The record is written BEFORE the spawn, so a crash between the two never starts a second round for the same head.

Build on what exists, do not parallel it:

- **Model the pass on `runAutoTicketPlanPass`** (`packages/fleet/src/shared/auto-ticket-plan.ts`) and `runAutoDesignPass` (`auto-design.ts:507`): record first, spawn through the same role-command start path (`fragmentKey: 'Interrogate command'`, as the ticket-plan pass passes `'Idea command'`), liveness through `processProbeSystem()` with the same pid-start slack. Wire it in `packages/fleet/src/shared/auto-writes.ts` beside the ticket-plan pass, skipped under `stopped()` because a round is an agent run.
- **"fleetd wrote this plan"** is the ticket-plan start record: `.plot/state/ticket-plans/<key>.json` (`TicketPlanRecordSchema`, `ports/ticket-plan-record.ts`) whose key equals the plan's `Issue:` after `planOfIssue` normalises both. A person-written plan has no record and starts nothing. If slice #4078's `fleetdWroteOf` is merged by the time you start, call it; if not, do not write a second copy, read the record through the same port and say so in the PR.
- **"No juror letter on the head"** is `shapeReadingAt(planText, panelFiles)` (`rules/shape-reading.ts`) over the plan PR head's panel files, read as `juror: 'absent'`. A head whose newest round holds only `shape-r1-panel.md` is still `absent` and gets one start. `ambiguous` and `unreadable` start nothing: a round cannot repair them, a person reads them.
- **The record is a domain entity.** Add a `ShapeRoundRecord` schema and a port in `packages/domain` (arrow functions, TSDoc facts only), with a file adapter, as `ticket-plan-record` does. The fleet pass takes readings as values; the decision "start / skip / settle" is a domain rule (`shapeRoundNext` or similar) with its own unit test, not logic in the pass.

### Settled decisions — do not re-derive

- **One round per head, keyed by plan and head.** A record for the same head starts nothing; a new head starts one more. Keying by plan alone would let a stale round hide a plan whose head moved. Keying by PR number would break for a plan whose PR is replaced.
- **Settle, never delete.** Where the pid no longer lives (alive AND start time agree, as `livenessOf` does), write `ended` with the time into the same record. The next slice reads `ended` to decide `shape-juror-absent`; a deleted record would read as "no round ever ran" and the route would never fire. A record with no pid older than the start grace settles as lost, as `ticketPlanRun` does for the ticket-plan record; reuse `TICKET_PLAN_START_GRACE_MS` semantics, do not invent a second constant without a reason.
- **Absent or `none` `Interrogate command` settles `start: 'no-command'`, logs once per plan, starts nothing.** Not silent: the slice below turns this exact state into a `shape-juror-absent` route. The log line is once per plan, not per pass (a pass runs every tick; the run-log "once" is the guard that kept the ticket-plan pass from flooding).
- **`Auto-admit` off starts nothing and writes no record.** The switch key is `AUTO_ADMIT_SWITCH_KEY` in `fleet-settings-store.ts`; read it the way the ticket-plan pass does.
- **The `Interrogate command` is configured in `## Plot Config`** (Plot declares it). It is an existing key; add no new config key. The prompt asks for a blind juror letter under `.plot/panels/<plan slug>/shape-r<N>-<lens>.md`; take the file naming from step 2's `[decision-shape-round-files]` and the shape lens plan (#4064), do not restate it from memory.
- **Machine-local state.** The record lives under the common git dir's state home, like `ticket-plans/`; it is never committed and never read by a lifecycle decision other than the next slice's route timing.

Carried over unchanged from related work: absent is not false (an unread record or unreadable file means "ask / do nothing", never "no record, start one"); read the exit code and the record, not whether output is empty; a record whose `v` is unknown reads unreadable and starts nothing, because reading it as absent starts a second round.

### Done when

The plan's slice `tests:` list for this slice is the specification: `packages/fleet/test/unit/auto-shape-round.test.ts` (new) with these cases, each failing before the change:

- a Draft plan whose `Issue` names a ticket with a start record and whose head holds no `shape-r<N>-` juror file gets exactly one `Interrogate command` start, and the record exists before the spawn call (catches an implementation that spawns first);
- `Auto-admit` off starts nothing; a second pass on the same head starts nothing; a new head starts one more;
- a head whose newest round holds a juror file starts nothing; a head whose newest round holds only `shape-r1-panel.md` gets one start (catches reading any panel file as a letter);
- a person-written plan with no start record starts nothing (catches reading `Issue:` alone as proof of authorship);
- an ended pid settles `ended`; an absent `Interrogate command` settles `no-command`, logs once and starts nothing (catches a per-pass log).

Add domain unit tests for the rule and for the record's decode (`none`, `unreadable`, a foreign `v`). Plus: a changeset (description first, `bumps:` block last), and the fleet settings documentation names the shape round pass under `Auto-admit`.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` should see no growth; if you do touch one, pay for the growth in the same change. `scripts/check-state-declarations.sh` may require a `plot-state:` comment on a new persisted field: read its message. Add no `spawn`/`execFile` outside `adapters/` beyond the existing role-command path (the CI ratchet counts them).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: the new shape-round pass and its world/ports in `packages/fleet/src/shared/`, the wiring line in `auto-writes.ts`, the `ShapeRoundRecord` entity, port, adapter and rule in `packages/domain`, their tests, the changeset and the fleet settings doc line.

It does not own: `approvalArm`, `personCause` or `fleetdWroteOf` (#4078), the admission pass and `route` lines (`feature/fleetd-runs-admission`), `sprintFindings` and the sprint close (`feature/a-ticket-plan-routes-to-a-person`). Write no `route` line here, and no `shape-juror-absent` cause: this slice only starts rounds and records their state.

If you find something the plan did not anticipate, report it rather than improvising outside scope. The plan's open question `[question-waits-names]` (branch names matching origin) is moot for this slice: all three `waits:` branches merged.
