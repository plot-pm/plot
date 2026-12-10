Position: amend

# Correctness verdict

Juror: correctness. Read the plan at `380367480`, the step-1 plan and its panel at `80f538428` in fs-routes, and the cited code at `f37d68c7e`. Ran no tests.

## 1. Stated cause and code claims

Every code citation checked holds at `f37d68c7e`: the unattended refusal is `packages/board/src/server/entry/sprint-member.ts:237-240`; `planAutoDispatch` at `packages/domain/src/rules/auto-dispatch.ts:452` holds no sprint test; `runAutoDesignPass` reads `readSwitch(opts, 'autoDesign')` at `packages/fleet/src/shared/auto-design.ts:515`; `AUTO_DESIGN_SWITCH_KEY = 'Auto-design'` is at `packages/fleet/src/shared/fleet-settings-store.ts:71`; `addSprintMember` is at `packages/domain/src/transitions/sprint-member.ts:350` and reprioritizes a live member at `:391`; `planOfIssue` is at `packages/domain/src/rules/plan-reference.ts:305`; the fixer attempt is "WRITTEN ONCE, BEFORE THE FIXER STARTS" at `packages/domain/src/entities/fixer-attempts.ts:55`; `activeSprintOf` is at `packages/domain/src/rules/sprint-ticket-record.ts:165`.
`planOfIssue` normalises only a leading `#` (`normalizedIssueKey`, `plan-reference.ts:52`), so `PROJ-123` matches `PROJ-123` verbatim, as the plan's Jira test expects.
The ticket record stores the tracker key verbatim as `id`, `#12` on the git host (`packages/domain/src/entities/ticket-record.ts:39`, test fixtures `ticket.test.ts:7`), and a `pending` record carries no key; the plan does not say that a `pending` record is neither planned nor admitted.
`planIndexOf` (`plan-reference.ts:120`) builds its index from board-side sources (cards, drafts, the `/api/fleet` plan index) and has no caller under `packages/*/src` at this commit; fleetd holds no plan index of `idea/` drafts today.
The `nobody` run-log step exists (`packages/domain/src/ports/run-log.ts:39`).

## 2. Slices, order and tests

Every `waits:` names a real branch of the step-1 plan: `feature/route-run-log-steps`, `feature/ticket-route-per-head` and `feature/fleetd-acts-on-routes` are slices at lines 79, 95 and 99 of `2026-12-08-a-finding-gets-a-route-inside-its-sprint.md`. The order switch → Idea pass → rule and verb → receipt gate → fleetd admits can land.
The switch slice waits on two step-1 slices it does not read; this costs time and no correctness.
**The no-plan outcome reads the wrong set of plans as written.** `[decision-fleetd-plans-the-ticket]` writes the plan under `Plan PRs: required`, so a successful run leaves a Draft on an `idea/` branch. `[decision-no-plan-outcome]` settles `no-plan` where "no plan's `Issue:` names the ticket", and the plan does not name which plans fleetd reads for that check. If fleetd reads only default-branch plans, every successful run is settled `ended: 'no-plan'` and writes a false `ticket-plan-missing`. The slice must name the source (the `idea/` branches and open plan PRs) and test "a run that leaves a Draft naming the ticket on an `idea/` branch writes no `nobody` line".
**A start record with no pid has no stated answer.** The record is written before the spawn and `pid` is added after it. A crash between the two leaves a record with no pid. `[decision-no-plan-outcome]` acts where "the record's pid no longer lives"; a missing pid is neither alive nor dead in that wording. If it reads as live, the ticket stalls with no line; the slice must state that a record with no pid settles `start: 'failed'` (or `no-plan`) and writes the `nobody` line, and test it.
The receipt-gate slice names `test/reconcile/sprint-member-gate.test.mjs` for a state-gate behaviour, but that file asks `plot-gate.mjs sprint-member` (`sprint-member-gate.test.mjs:38-40`), a separate gate (`packages/board/src/server/entry/gate.ts:312` `state`, `:539` `sprint-member`). The decision puts the check in the `state` gate; the test must ask the `state` gate.
The rule and verb tests fail before and pass after as written.

## 3. What it can destroy, hide or stall

**`admit` can undo a person's defer or removal.** `addSprintMember` brings a struck or deferred line back live (`sprint-member.ts:382-383`). `admitByCycle` refuses `already-member` only for a plan "on a live line" (slice 3 tests). So a plan a person deferred or struck out of the sprint is re-admitted on the next pass with "admitted by the cycle". The rule must refuse where the sprint holds any line for the plan, struck, deferred or live, and name that refusal.
**The receipt is never spent by `admit`'s own commit.** `plot-state-gate.sh` is a PreToolUse hook launcher that reads hook JSON (`skills/plot/scripts/plot-state-gate.sh:1-18`), so it sees an agent's `git commit` and not the commit `plot-sprint-member.mjs` makes through the `Trees` port (`sprint-member.ts:410`). A receipt is spent only when it clears (`plot-state-receipt.sh` header), so each admission leaves one unspent receipt keyed `<sprint path>#admitted <slug>`. The approve receipts behave the same today, so this is a precedent, not a new defect; the plan must state that the gate refuses an agent's hand-written line and nothing else, and that its receipt is the record of who may write, not proof for every commit.
**Two passes racing.** `plot-sprint-member.mjs` commits locally and pushes nothing (`perform`, `sprint-member.ts:376-420`), and it refuses `staged-elsewhere` while the checkout's index holds any staged path (`:379-383`). The plan names neither the checkout fleetd commits in, nor a push, nor a one-writer rule across machines. Two fleetd processes on two machines each re-read their own sprint file, each pass `already-member`, and each commit the same admission; the write-time re-read closes only a race inside one checkout. The plan must name the push (with the default-branch push the story-status controller uses) and what a rejected push does.
A refusal writes nothing to the sprint, and a `no-plan` record holds until a person removes it; both are recoverable and named.

## 4. Story goal and decisions

The plan follows amendment 8 of the step-1 panel point by point: an `Auto-admit` switch off by default, the start record before the start, a named `no-plan` outcome, `admitByCycle` requiring Approved, and a receipt gate.
It does not by itself remove a person from start to review: `[question-who-approves-the-ticket-plan]` keeps a person merging each ticket plan's PR, and the plan says so. The admission rule is correct for the case it covers; its value to the story waits on that answer.
The admitted plan's sprint item can be Delivered before a person approves the ticket plan; `admitByCycle` then refuses `item-not-in-sprint` for good. That is the right answer for the rule, and it limits how often admission fires.

## 5. Missing before the slices start

The source of plans for "no plan's `Issue:` names the ticket", including `idea/` drafts, with a test.
The answer for a start record with no pid.
A refusal for a plan with a struck or deferred line in the sprint.
The checkout, push and cross-machine behaviour of fleetd's `admit` commit.
The start record's file name for a key `#12`: use the normalised key or the PR number.
The receipt-gate test aimed at the `state` gate.
The answer to `[question-who-approves-the-ticket-plan]`, which the plan already names as the first slice's wait.
