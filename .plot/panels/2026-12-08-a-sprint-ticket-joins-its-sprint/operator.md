Position: amend

## 1. Stated cause and code claims against main

The code claims hold on the worktree head `380367480` (parent `f37d68c7e`).

`plot-sprint-member.mjs` refuses every writing verb under `PLOT_UNATTENDED=1` at `packages/board/src/server/entry/sprint-member.ts:237-240`, after `check` returns at `:233`, so an `admit` verb needs its own branch ahead of that refusal, as the plan says.

`runAutoDesignPass` reads `readSwitch(opts, 'autoDesign')` at `packages/fleet/src/shared/auto-design.ts:515`, and `fleet-settings-store.ts:71` declares `AUTO_DESIGN_SWITCH_KEY = 'Auto-design'` beside `Auto-review` and `Auto-verify` (`:69-70`), each defaulting off. A fourth switch fits that shape.

`addSprintMember` (`packages/domain/src/transitions/sprint-member.ts:350`) writes `Reprioritized` for a live member at a different tier (`:391-394`), so the write-time `already-member` re-read is needed and correctly placed.

`planOfIssue` is at `packages/domain/src/rules/plan-reference.ts:305`, `activeSprintOf` at `packages/domain/src/rules/sprint-ticket-record.ts:165`, and the write-before-start fixer attempt at `packages/domain/src/entities/fixer-attempts.ts:55`; all match the citations.

The ticket path has almost no record on this machine: `.plot/state/tickets/` does not exist in the main checkout, and the run log's ticket lines are about branches named "ticket", not ticket records. Every pass in this plan starts from a ticket record, so on this repository and on a Bitbucket/Jira repository where `ticket-open` answered `tracker-unaskable`, both passes would find nothing to do until step 1 produces records.

## 2. Slices, order and tests

The order switch, planning pass, rule and verb, receipt gate, admission pass can land, and each slice names a test that fails before the change.

The first slice `feature/auto-admit-switch` waits on `[question-who-approves-the-ticket-plan]`, but a settings key and a board switch do not depend on who approves a plan. The wait belongs on nothing or on the last slice; as written it stalls the whole plan on an open question that the design already answers for now (a person merges the plan PR).

The planning pass starts "once for each ticket" per pass with no bound. `runAutoDesignPass` returns "none or one" started run per pass (`auto-design.ts:500-504` doc). The plan names no per-pass limit and no reading of `Parallel agents` or the machine's `starved` reading, so a sprint with several same-sprint tickets starts several `Idea command` agents in one tick on the machine the board runs on.

The receipt gate slice tests a hand-written line, but `plot-state-receipt.sh --unowned <path> <value> <reason>` (`skills/plot/scripts/plot-state-receipt.sh:11`) is a named escape that writes a receipt for any path and value. The plan does not say whether `--unowned` clears an "admitted by the cycle" line. If it does, the gate refuses only an agent that does not know the escape; the slice needs a test that `--unowned` does not clear the `#admitted <slug>` key.

## 3. What it can destroy, hide or stall

Admission writes one member line into Should and one scope-change line; a person reverses it with `plot-sprint-member.mjs remove`. That is recoverable, but the plan does not name the reversal or say that a removed admitted plan is not re-admitted on the next pass. `admitByCycle` checks "not yet a member", and a struck line after `remove` may read as not a member, so fleetd would admit the plan again every pass after a person removed it. This needs a named refusal (for example `removed-by-person`) and a test.

Turning `Auto-admit` off stops new starts and new admissions. The plan does not say what happens to an `Idea command` run already started; it presumably runs to its end and opens a plan PR. The operator needs that stated, and the start record's `pid` gives the means to stop it.

A run that writes no plan settles `no-plan`, writes one `nobody` line `ticket-plan-missing`, and is never retried; the only way to retry is "a person removes the record". That is a hand edit of a state file with no controller, board button or `plot-ask.mjs` verb, which is the shape *The Master Agent Uses The Controllers* forbids for a master agent. A retry action is missing.

The `nobody` line's placement is `no-actor`, which `delivery-placement.ts:242` maps to `blocks-delivery`. The plan places it "under You", but the row it attaches to is the finding's PR of a current sprint item. The plan must say whether that row moves the sprint item's PR under Blocks delivery; a failed Idea run should not read as a hold on an unrelated PR's delivery.

An admitted plan dispatches whether or not it is a member (`planAutoDispatch` has no sprint test, as the plan states), so admission changes the sprint's scope record and the score, not what runs. A wrong admission costs a Should line, not work. Sprint scope has no cap: every admitted ticket grows Should, and the plan names no limit per sprint.

Refusals are logged once per plan and reason, with the run log as the memory. An operator who truncates or rotates `.plot/logs/fleetd.log` gets every refusal logged again; that is noise, not harm, and acceptable.

## 4. Story goal and decisions

The story's goal is a sprint with no person between start and review. Under the plan as written a person still approves every ticket plan by merging its plan PR (`Plan PRs: required`). Today a person approves the plan and also writes the sprint line; the plan removes the second touch and keeps the first. That is a real reduction of one touch per added item (5.3 to 6.2 per sprint in the story's data), so the plan is worth building before the open question is answered, provided the first slice no longer waits on it.

The switch default off, the start record before the start, and the receipt gate follow the estate's existing decisions (auto-design, fixer attempts, `plot-state-gate.sh`). Admission into Should keeps the Must commitment unchanged, which an operator can accept.

## 5. Missing before the slices start

Remove the `[question-who-approves-the-ticket-plan]` wait from `feature/auto-admit-switch`.

Bound the planning pass to one start per pass, and make it read `Parallel agents` and the machine reading as other fleetd starts do.

Name the reversal of an admission and refuse re-admission of a plan a person removed, with a test.

Add a retry action for a `no-plan` ticket (a board button and a `plot-ask.mjs` verb that remove the start record), instead of a hand delete under `.plot/state/ticket-plans/`.

State whether `plot-state-receipt.sh --unowned` clears an admission line, and test that it does not.

State what turning `Auto-admit` off does to a running Idea run, and where the `ticket-plan-missing` row is placed on the board.
