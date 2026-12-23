Position: amend

# Factory-fit juror

Lens: does the plan, as sliced, move sprint-goal completion with only the fixer and same-sprint tickets as escape hatches, is it the right first step, which person touches remain, is the scope one plan, and does it pass the manifesto checklist. Read on the worktree at `fd1f46cc3`.

## 1. Cause and code claims against main

The code claims I checked match. `plot-sprint-member.mjs` refuses every writing verb under `PLOT_UNATTENDED=1` at `packages/board/src/server/entry/sprint-member.ts:237-240`. `highStep` (`packages/domain/src/rules/slice-pr-next.ts:355-376`) starts the fixer on a trusted `failure` bound to the head and reads no content of the finding; `FIXER_ATTEMPTS_BUDGET = 2` is at `packages/domain/src/rules/fixer-attempts.ts:5`. `review.ts:644` writes `failure` exactly where `counts.high` is not zero. `reviewRequestBlock` (`packages/domain/src/rules/review-verdict.ts:98-133`) carries the PR, head, base, merge base, files and diff and no plan, slice, `builds:` or `Done when`, so the divergence the plan names from the story ("the reviewer already reads the plan") is correct. `RunLogStepSchema` (`packages/domain/src/ports/run-log.ts:39`) has no `route` or `person` step. `fixerPrompt` says "MEDIUM and LOW findings are not yours" (`packages/domain/src/rules/fixer-start.ts:87`). `### Opened tickets` exists (`sprint-ticket-record.ts:4`). `whoseTurn` already has a `nobody` turn with a cause (`whose-turn.ts:21,63`).

One cause claim is incomplete for this lens. The Motivation counts the scope-change line "approved by <person>" as the person touch to remove. The recent lines in `docs/sprints/` read "operator request 2026-11-09: …", which records a person deciding the work should happen, not only a sprint write. `planAutoDispatch` (`packages/domain/src/rules/auto-dispatch.ts:452`) contains no sprint test, so an approved plan dispatches whether or not it is a sprint member. The gate that keeps unattended work from starting is plan approval, not sprint membership.

## 2. Slices, order and tests

The slices build what they claim, in an order that can land: run-log steps, person lines, reviewer routes, arm, fleetd routes, fixer reroute, close, Idea pass, admit verb, fleetd admit. Each later slice reads only what an earlier slice writes. Each slice names a test that fails before and passes after, with the failing reason stated.

The unrouted fallback (`highArm` behaves as today where a verdict has no `Routes:` line) makes slices 3 to 6 landable one at a time without a flag day. That is the right shape.

Gap in slice 5: fleetd writes route lines "when it acts on a step". A PR with only MEDIUM findings has `plotReview: success`, so `highStep` answers `none('no-high')` and fleetd acts on nothing. The story counts 123 of 258 first-pass PRs in exactly this state. Their MEDIUM routes exist only in the verdict file, no `route` line is written, and a MEDIUM routed `ticket` opens no ticket and reaches no Idea pass. The plan must state that the close reads every finding's route from the verdict files, and must state what a MEDIUM routed `ticket` or `fixer` on a no-HIGH PR becomes (an action, or a recorded deferral). Without that, `[decision-sprint-reach]` counts these findings as routed while nothing happens to them.

## 3. What it can destroy, hide or stall

Hide: a HIGH routed `ticket` writes an accepted `success` once the ticket covers the head, so the PR merges with a known HIGH open. The plan names this as `[question-ticket-holds-pr]` and as today's exhausted path; it is recoverable through the ticket. It moves that outcome from "after two fixer attempts" to "with zero attempts" on a reviewer's call with kappa 0.63, and the fixer's second check (`PLOT-REROUTE`) never runs on this path because no fixer starts. The plan must say that a reviewer `ticket` route on a HIGH has no second check, or keep one fixer attempt on it.

Stall: a HIGH routed `next-sprint` holds the PR as `route-next-sprint` with no accepted status. This is a deliberate person touch inside the sprint, reached through `nobody` and the `no-actor` placement. It is named, so it is acceptable, but it counts against the main measure and the plan must say so in its Changelog.

Overclaim: `[decision-admit-verb]` says `check-sprint-members.sh` makes "a hand-written admission line stop at the commit". The described check refuses only a line whose cited item is not a live member; a hand-written line citing a real item passes, because the route and ticket evidence is machine-local and the tracked tree cannot show it. The text must state the narrower guarantee.

Machine-local evidence: `admitByCycle` and the close read the run log, so admission works only on the machine that ran fleetd, and a close elsewhere writes an empty `## Findings`. `[question-close-on-one-machine]` names it; it does not destroy anything.

## 4. Fit with the story's goal and decisions

The route record, the reviewer route, the arm extension and the fixer reroute follow `[decision-route-record]`, `[decision-fixer-trigger]` and `[decision-routes-first]` and make escape-hatch use and the route share computable. That half measurably serves the story: it turns the main measure from uncomputable into computable.

The admission half does not yet remove a person from the ticket path. `Plan PRs: required` and the absence of any approve call in `packages/fleet/src/shared/` mean a person merges the plan PR of every plan fleetd writes for a same-sprint ticket. The plan says so in `[question-who-approves-the-ticket-plan]` ("admission waits on that approval"). After all ten slices land, a same-sprint ticket still needs one person act (plan approval) before work starts; the cycle replaces the scope-change write, which the person did in the same session as the decision. The story's goal (no person between sprint start and review) is not reached on this path until that question is decided.

Person touches that remain after this plan: approval of each fleetd-written ticket plan; each `route-next-sprint` hold (by design); the release approval and merges the story places outside its scope; the close itself if run on a machine other than fleetd's.

## 5. What to add before slices start

Decide `[question-who-approves-the-ticket-plan]`, or move slices 8 to 10 (Idea pass, admit verb, fleetd admit) into their own plan that waits on that decision. As written, three slices build an unattended admission whose input cannot arrive unattended.

Split the plan along that line. Slices 1 to 7 (route record, reviewer routes, arm, fleetd routes, fixer reroute, close) are one coherent change that delivers the instrument the story needs before step 2; slices 8 to 10 are the admission cycle with an open dependency. Ten slices and seven Changelog lines over two goals is more than one plan carries well (manifesto question 9).

State what happens to MEDIUM routes on a PR with no HIGH (section 2).

State that a HIGH routed `ticket` by the reviewer gets no second check, or give it one (section 3).

Correct the `check-sprint-members.sh` claim to the guarantee it gives (section 3).

## Manifesto checklist

1. Planning stays in git: the close writes the tracked sprint file; the route record is a machine-local run log, which the plan names. Pass.
2. Project-agnostic: reads `Idea command`, `Plan PRs` and the plan's own fields; no project name. Pass.
3. Fails gracefully: unrouted verdicts behave as today, refusals are named. Pass.
4. Convention over enforcement: the admit verb is an unattended exception to a person rule; it is narrow and evidence-checked. Pass with the overclaim corrected.
5. Removing it loses something essential: the route record, yes. The admission slices, while plan approval stays a person's step, remove a sprint write and little else. Question 5 argues for splitting them out.
6. A person can execute it manually: routes are text lines, admission is one verb. Pass.
7. A smaller model can follow the mechanical parts: parsing `Routes:` and writing lines, yes; routing itself is Frontier judgement and the plan places it in the reviewer. Pass.
8. Scheduling, not effort tracking: routes and person touches are scheduling facts. Pass.
9. Ceremony scales with the change: ten slices over two goals is heavy for one plan. Amend by splitting.
