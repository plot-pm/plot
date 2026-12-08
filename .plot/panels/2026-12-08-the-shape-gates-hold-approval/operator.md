Position: amend

# Operator juror

Lens: an operator who approves plans daily, on this repository and on a customer's Bitbucket repository. Read against the worktree at `040be0c52` (main `95395dfb7` plus the plan commit), the step-1 plan on `idea/feature-shapes-routes` and the step-2 branch `idea/feature-shapes-checks`.

## 1. Cause and code claims

The code claims hold. `approvalArm` is at `packages/domain/src/rules/approval-arm.ts:20` and reads only `phase` and `review`; its comment at `:7` says "never on a record", which the plan cites in `[question-field-editable]`.

The four callers are where the plan says: `packages/domain/src/workflows/approve.ts:344`, `packages/domain/src/transitions/plan.ts:339`, `packages/board/src/server/approve.ts:328` and `packages/board/src/server/entry/approve.ts:1164`, with the unattended refusal at `entry/approve.ts:1224`. `ApproveRefusal` at `approve.ts:20-43` holds 23 reasons and none about the shape. `demandPerson` at `approve.ts:345` refuses `review-human` and `reviewer-undeclared` as stated.

The skill citations hold: step 2c is at `skills/plot-approve/SKILL.md:175`, "Absent is not false" at `:187`, and the reason the reject gate lives in prose at `:236`. `PANEL_DIRECTORY` is at `packages/domain/src/rules/panel.ts:32` and `isArchivedRound` at `:65`.

One claim is incomplete, and it matters to an operator: every person-arm refusal text on main names only two causes. `approve.ts:351-353` and `transitions/plan.ts:345-347` say "declares 'Review: in-session'" or "is in the Design phase"; `entry/approve.ts:1225-1231` and `server/approve.ts:329-332` say the same. A disputed or O plan on `Review: pr` in Draft reaches the `else` branch of each, so with the plan as written the operator reads "plan 'x' is in the Design phase — a person approves it" for a Draft plan. The refusal is right and its reason is false.

## 2. Slices, order and tests

The four approve slices (disagreement, H, slice letters, O) are independent of each other, each waits only on step-2 branches, and each names a test that fails before. The order can land.

Slice 1's entry test reads "refuses a disputed plan with the person-arm sentence". As written that sentence is the Design-phase sentence. The test must assert a sentence that names the disagreement and both letters (for example "author V, juror O"), and the same for the O arm in slice 4. The `review-human` detail in `approve.ts:351` and `plan.ts:345` needs the same third case.

Slice 1 says "every caller passes the reading", but `server/approve.ts:327` reads `readPlanFacts(opts, slug)`, which carries phase and review only. The board's agent-arm 409 needs the juror letter from `.plot/panels/`, so slice 1 must name `readPlanFacts` (or its replacement) in its `builds:` and give the board server a test: a disputed plan with an `Approve command` declared answers 409 with the shape sentence.

The Board impact comment promises that the plan card's Approve control asks for a handle on a disputed or O plan and shows a disabled reason for H, I-slice, slice-letter and O refusals. No slice builds that. `plan-card-facts.ts:258-265` holds the Approve control's disabled reasons today (`awaits-spike`); a shape reason belongs there as a domain property with a unit test, per CLAUDE.md "Every rendered state is a domain property" and the "no hidden UI" practice. Either a slice adds it, or the comment must state that the card shows the refusal only after a click.

Slice 2 tests that the H detail "names separate plans". Slice 3 names no detail text for its four refusals. An operator who reads `shape-i-slices` needs the two ways out: merge the slices to two, or change the letter and re-question the plan. `shape-slice-exception-not-first` needs "move the lettered slice first, or split the plan". The plan must state the detail for each.

The plan does not state where the shape refusals sit in `approveWorkflow`. They must be asked before the PR reading and before any write, in the block with `slice-unnamed` and the channel check, so a refused shape never merges a plan PR. One test per slice that the refusal leaves the plan PR open would prove it.

Slice 5 (lens prose) and slice 6 (admission) are dealt with below.

## 3. What it can destroy, hide or stall

Destroy: nothing, provided the refusals sit before the merge write (see 2). Every approve refusal on main writes nothing, and the new ones are of the same kind.

Hide: an operator who writes `Shape gates: true` gets the gates off with no notice. The plan reads every value but `on` as `off`, while the neighbouring switches `Auto-review` and `Auto-verify` take `true` (`packages/fleet/src/shared/auto-review.ts:60`, `readSwitch`). Two words for one kind of switch in one config block is a mistake an operator makes in a normal week. The plan must accept `true` as well, or use `true` as the word, or report an unrecognised value by name where the config is read.

Stall, the main operator finding: step 1's admission pass runs only for an approved plan (`feature/fleetd-runs-admission`: "fleetd runs `admit` for each approved plan whose `Issue:` names a ticket"). Under this plan a disputed or O ticket plan takes the person arm, so its unattended approval refuses at `entry/approve.ts:1224` and the plan stays Draft. Nothing then writes a `route` line or a `Route: next-sprint — shape-o` record for that ticket; it waits in Draft with no reason recorded where the sprint close reads routes. That is the silent stall the story's route record exists to remove ("every finding the sprint raises has a route", `[decision-sprint-reach]`).

The reverse case is a refused person decision. The admission arm is reached only after approval, and for an O or disputed plan approval needs a person with `--who`. So `shape-o` and `shape-disagreement` in `admitByCycle` fire only on a plan a person already approved, and send it to the next sprint over that person's decision. A person who approved a disputed plan while keeping the author's letter leaves the readings disagreeing for ever, against story point 6, "Approval fixes the shape". The `shape-h-split-first` arm is reachable only for a plan approved before the gates were on or edited after approval, because slice 2 refuses an author H and a juror H against another author letter is a disagreement.

So slice 6 must be redesigned before it starts: the next-sprint route belongs where the unattended approval refuses the person arm for a ticket plan, and the admission arm must treat a person's `Approved:` record as the resolution of a dispute. Who splits an H ticket, and by when its hold becomes a next-sprint route, must be named; "holds until split" with nobody to split it is an open-ended hold.

## 4. Story goal and decisions

The approval arms follow `[decision-who-sets-shape]` points 3 to 5 and `[decision-a-versus-o]`: agreement needs no person, disagreement and O need one. The opt-in follows `[decision-transfer-test]` ("until then the results of this story hold for Plot only") and the Project-Agnostic Design rule. On a customer's Bitbucket repository nothing changes until the key is set, which is the right default; nothing in the approve path is host-specific, so the gates behave the same on both hosts once on.

Person touches: at kappa 0.80 about one plan in seven disagrees, and 32 of 144 plans read O (22%), so roughly a quarter to a third of plans take the person arm. For sprint plans that touch falls in planning, before sprint start, so it does not break the goal of no person between start and review. For an in-sprint ticket the story's triage table routes O and disputed work to the next sprint, which is what the plan intends; the stall in 3 is what keeps it from happening unattended.

`[question-shape-drift]` (story point 6) is left unowned. The plan names that honestly; the story's step 3 does not list it either.

## 5. What the plan must add before its slices start

- A third person-arm reason in all four callers' refusal texts, naming the shape cause and both letters, with slice 1 and slice 4 tests asserting it.
- `readPlanFacts` or the board server's caller in slice 1's `builds:`, with a 409 test for a disputed plan under an `Approve command`.
- A slice, or an explicit statement, for the plan card's shape disabled reason and handle prompt that the Board impact comment promises.
- The detail text and next action for each of the four slice-letter refusals.
- A sentence that the shape refusals are asked before the PR reading and before any write.
- `Shape gates:` accepting `true`, or naming an unrecognised value, so a mistyped switch is not silently off.
- A redesigned slice 6: route the ticket next-sprint where the unattended approval refuses the person arm, read a person's approval as resolving a dispute, and name who splits an H ticket and when its hold becomes a route.
