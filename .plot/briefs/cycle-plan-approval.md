## Implementation brief — a-sprint-ticket-joins-its-sprint (slice: Cycle plan approval)

- **Plan (canonical):** docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md on the default branch
- **Approved:** 2026-12-08, jwloka, plan-PR #4046 merged
- **Branch:** `feature/cycle-plan-approval` (base: default branch)
- **Ends as:** one PR to the default branch
- **Review of the code:** PR review per repo convention

This is the last slice. It waits on `feature/fleetd-plans-same-sprint-tickets` (merged, #4075) and `feature/fleetd-runs-admission` (merged, #4092). Nothing waits on it.

### What to build

Today a person approves every cycle plan. fleetd writes a Draft plan for a same-sprint ticket (`auto-ticket-plan.ts` settles the start record `ended: 'plan-written'`), opens a draft plan PR, and then stops: the Draft waits for a person, about 5 to 6 acts per sprint at the story's rate of added items (plan, Motivation). This slice adds fleetd's approval pass for that plan, behind the `Auto-admit` switch (`readSwitch(opts, 'autoAdmit')`, the same read every pass of this plan uses).

The pass, for a start record settled `plan-written` whose plan is a Draft with an open **draft** plan PR:

1. Start the `Interrogate command` once on the plan and write `interrogatedAt` to the start record BEFORE the start, at most one start per pass.
2. When the panel's moderation and every verdict file beside it name `proceed`, call `Host.prReady` on the plan PR, then approve through `plot-approve.sh <slug>` under `PLOT_UNATTENDED=1`. Under `Review: pr` that script reads the non-draft state as the approval, applies the panel gate unchanged and merges the plan PR.
3. Any `amend` or `reject`, a verdict file that names no position, and a panel that has not ended leave the PR in draft and write ONE `nobody` line `ticket-plan-unapproved`.
4. A plan whose PR a person already took out of draft is that person's approval: start no panel on it.

A new domain rule `cyclePlanApproval` takes the readings as values and answers `approve`, `unapproved` or `wait`; the fleet pass is the thin caller (the domain takes readings, not ports). Build it from `readJuror` and `readPanel` in `packages/domain/src/rules/panel.ts`, whose `unanimous` reading carries the position. The commitment vocabulary is the caller's: this caller's words are `proceed`, `amend`, `reject`. A `refused` panel (a juror file naming no position) is `unapproved`, never `wait` and never `divided`. A panel with no moderation file is `wait`.

The model for the fleet half is `auto-ticket-plan.ts` (start record before the spawn, pid and `pidStartedAt` after, `startBoardRun`, the plan search, the `nobody` line) and `auto-shape-round.ts` (same shape, on the same plans). Read both first. The record is `TicketPlanRecord` in `packages/domain/src/entities/ticket-plan-record.ts`; `interrogatedAt` is a new optional field, so `TICKET_PLAN_RECORD_VERSION` moves only if the schema rejects an old record.

### Decisions the plan settles — do not re-derive them

- **A unanimous `proceed` approves; nothing else does (`[question-who-approves-the-ticket-plan]`, decided by the maintainer 2026-12-08).** The alternative, a person approves every cycle plan, is the status quo and the reason the slice exists. A split panel is not averaged: `amend` or `reject` from one juror gives `unapproved`.
- **The panel gate is not reimplemented.** `plot-approve.sh` applies it unchanged and refuses a `reject` unattended (`skills/plot-approve/SKILL.md:231-234`). `cyclePlanApproval` decides whether to TRY; the script remains the second check. Do not copy its gate into TypeScript.
- **`prReady` precedes the approval and is the approval signal.** Under `Review: pr` the non-draft state is the approval (`SKILL.md:125-127`) and `plot-approve.sh` refuses a draft PR. The order is asserted by a test.
- **The prompt asks for a decision panel, not a shape round.** The plan's tests name `Interrogate command`, so the prompt is `/challenge-the-plan <plan path>` as `interrogate.ts` builds it (read `packages/board/src/server/interrogate.ts`), in a detached worktree of the PR head, pushing the round to the plan's `idea/` branch only.
- **No `interrogatedAt`, no second panel.** A second pass starts nothing while the field is set. A person re-asks through the board's Interrogate button, which this slice leaves alone.
- **The `nobody` line is written once per episode.** The run log holds the "once" (`nobodyEpisodeKey`, `nobodyEpisodesOf`, as `ticket-plan-missing` does in `auto-ticket-plan.ts`), so a restart writes no second line.
- **Carried over:** absent is not false. A failed read of the PR, the refs, the panel files or the record settles nothing and starts nothing that pass; an unparseable record holds the ticket. A switch that reads off starts nothing and approves nothing, and signals no live run.

### Three places where the plan and the code disagree

Measured on `origin/main` at `1269b14fd`. Report each in the PR body, follow the recommendation and say so.

1. **A second Interrogate pass already runs on the same plans.** `auto-shape-round.ts` (merged, `3e8029b7c`) starts the `Interrogate command` on every fleetd-written Draft plan whose head holds no juror letter, with `shapeRoundPrompt` asking for a BLIND shape juror, files `shape-r<N>-*`, and "approve nothing". The plan was approved before it. Two interrogations of one head race each other's push to the `idea/` branch. **Recommendation:** start the approval panel only after the shape round for the same head has settled (its record carries `ended`, or the head holds the juror letter), read through the shape-round record store; the shape round's files are `shape-r<N>-` prefixed, the approval panel's are not (`jurorPath`'s `prefix`), so `readPanel` over the approval files never reads a shape file. Say in the PR which order you chose and why.
2. **The approval arm can refuse before the script runs.** `approvalArm` (`rules/approval-arm.ts`) answers `person` for a plan whose author and juror shape letters disagree under `Shape gates: disagree` or `all`, for an O under `all`, and for a fleetd-written plan with no juror letter. A unanimous `proceed` does not override that: the shape gates hold approval (`the-shape-gates-hold-approval`). **Recommendation:** after `proceed`, ask `approvalArm` with the plan's `ShapeReading` before `prReady`; where it answers `person`, take the `unapproved` branch (one `nobody` line) and do not take the PR out of draft. Check `plot-approve.sh` and `approve.ts` to see whether the script enforces the arm itself; if it does not, a `prReady` followed by a refused approval strands a non-draft PR that a person never saw, and that is the failure this recommendation prevents. Report what you find.
3. **fleetd has no approve call today, and a script is reached only from an adapter.** `grep -rn "plot-approve" packages/fleet/src` finds no caller. The layering rule says a controller never spawns, and the CI spawn ratchet (*One place reaches a process*) counts direct `spawn`/`execFile` in `*.ts` under `packages/` outside `adapters/` and fails when the number grows. **Recommendation:** reach `plot-approve.sh` through an existing port/adapter (find how `loop-writes.ts` and `worker-loop.ts` call `Host`, and how the scripts adapter is used by `plot-approve-command`), add no direct spawn, and say which seam you used. `plot-approve-command.mjs` refuses `PLOT_UNATTENDED=1` and the bundles `plot-approve.mjs` / `plot-deliver.mjs` are gated against an agent; fleetd is not an agent, but do not route through a command that refuses unattended callers.

### Done when

The plan's slice `tests:` line is the specification (`packages/domain/test/cycle-plan-approval.test.ts` and `packages/fleet/test/unit/auto-cycle-approval.test.ts`, both new, each failing before the change). Assertions a naive implementation passes without:

- **A verdict file that names no position answers `unapproved`, not `wait`.** Catches a rule that treats `refused` as "still running" and leaves the PR in draft forever with no line for a person.
- **A panel with moderation and three `proceed` files but one `amend` beside them answers `unapproved`.** Catches reading only the moderation.
- **`interrogatedAt` is on disk before the spawn is called.** Catches a record written after the start, which a crash turns into a second panel.
- **A second pass with the first run still live starts nothing.** Catches a pass that checks the field and not the pid.
- **`prReady` is called before the approval call, and neither is called on `amend`.**
- **A plan PR already out of draft gets no panel and no `nobody` line.**
- **With `Auto-admit` off nothing starts, nothing is approved, and no run is signalled.** Read through `readSwitch`: test the switch from `fleet-controls.json` over a config `false`, and the reverse.
- **An `approvalArm` answer of `person` takes the `unapproved` branch and never calls `prReady`** (disagreement 2).

Plus: a changeset naming the package (`plot` or `@plot-pm/board`, nothing else; `scripts/check-changeset-packages.sh`) with the description first, the `bumps:` block last and a `plan:` line naming this plan. Add to CLAUDE.md, *The Master Agent Uses The Controllers* or the fleet section it belongs to, a paragraph that states the pass: the switch, the `interrogatedAt` rule, the `proceed` condition, the `ticket-plan-unapproved` cause. Then run `./scripts/check-agents-md.sh --write` and commit the regenerated `AGENTS.md`. The fleet settings documentation already names `Auto-admit`; update its text where it lists what the switch governs. If you add a delivery-row cause, `delivery-row-form.ts` and a `ticketPlanUnapproved` placement need a test that asserts the wording (every rendered state is a domain property).

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice needs no shell change. If one appears, pay for it in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

New functions are arrows, in the domain package and in every file you write in this slice. Add no direct `spawn` or `execFile` outside `adapters/`. Do not commit a rebuilt bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `cyclePlanApproval` and its test; the approval pass in a new `packages/fleet/src/shared/auto-cycle-approval.ts` and its wiring into fleetd's tick; the `interrogatedAt` field of the ticket-plan record; the `ticket-plan-unapproved` cause and its row wording; the CLAUDE.md paragraph and regenerated `AGENTS.md`.

It does not own: `auto-shape-round.ts`, `shape-round-next.ts`, `shape-round-prompt.ts` and the shape-round record (read them, change none); `approval-arm.ts` and `approve.ts` (read them, change none; disagreement 2 is a call into them); the ticket-planning pass beyond the one field and its settle path (`auto-ticket-plan.ts`, merged); the admission pass and `admit` (merged). In flight beside it: no other slice of this plan. Verified on `origin/main` at `1269b14fd`: all six other slices of this plan have a `Started:` record, and the five branches that were checked have no open remote branch.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
