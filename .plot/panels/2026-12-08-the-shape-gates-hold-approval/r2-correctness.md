Position: amend

# Correctness juror, round 2

Read on `origin/main` at `f37d68c7e`; `git diff 95395dfb7 origin/main` is empty for every cited source file. Siblings read at `idea/feature-shapes-checks` `5d46de894`, `idea/feature-shapes-routes` `83fa67060` and `idea/feature-shapes-admission` `9cf324285`. No tests were run.

## 1. Round-1 amendments against the plan and main

Amendment 1 (slice 6) holds. `[decision-triage-routes]` (plan:69) drops the admission arm and writes a run-log `route` line for a Draft ticket plan. Step 1 says no lifecycle decision reads a `route` line (routes plan:53), and the admission reads the ticket record and no run-log line (admission plan:46), so a person's approval admits the plan as the plan claims.

Amendment 2 holds in the design. The four direct `approvalArm` callers are exactly `workflows/approve.ts:344`, `transitions/plan.ts:339`, `server/approve.ts:328` and `server/entry/approve.ts:1164` (`git grep "approvalArm("`), each with the "is in the Design phase" text the plan cites. Slice 2 now names a test for each of the four, and each test asserts the shape sentence rather than "the person-arm sentence". The `approve` transition has two further callers, `entry/approve.ts:613` (`applyLocalWrites`) and `entry/transition.ts:174`, and `approvable` at `transitions/plan.ts:259`; a required parameter forces each to pass a reading, and none weakens the gate because the workflow decides first and `plot-transition.mjs` has no shipped caller (`skills/plot/scripts/README.md:163`).

Amendment 3 holds: `juror-only` reads the juror letter for every gate (plan:61), and slice 3 tests author NONE with juror H refusing `shape-h`. The `shape-juror-absent` exception is underspecified; see question 5.

Amendment 4 holds for the tree and fails for the file set. The tree is right: `readSha` is the PR head or `origin/<main>` (`entry/approve.ts:1091-1092`). The file set is wrong on two counts, and question 3 gives the effect. First, step 2 writes the moderation of the shape round to `shape-panel.md` (`moderationPath(subject, 'shape-')`, `panel.ts:99-100`; step 2 plan:54, :56, :57) beside the juror file `shape-shape-and-slices.md`, so every completed round holds two current `shape-*.md` files. Second, the archive form is `<prefix><n>-<rest>` (`panel.ts:59-65`, `:79-89`), so slice 1's fixture `shape-lens.1.md` is not archived by `isArchivedRound`, and its expected answer "juror O" is wrong: the reader returns `ambiguous` for that fixture.

The next step "run `/challenge-the-plan` again, which archives the round" (plan:56) does not match main. `archiveRound` has one caller, `entry/verify.ts:380`, for the `verify-` prefix, and `/plot-panel` states "Two rounds with the same prefix write the same files" (`skills/plot-panel/SKILL.md:66`). A second shape round overwrites the juror file; it archives nothing.

Amendment 5 holds: `[decision-o-arms-window]` (plan:65) keeps the O gates behind `all` until 30 O plans are approved under `on`.

Amendment 6 holds. `shapeGatesOf` accepts `on` and `true` and refuses any other word by name (plan:55), matching `readSwitch`'s literal `true` (`fleet-settings-store.ts:224`). The card reasons are a slice. Each refusal has a next step, and the order is stated (plan:66). Case folding of the config word is not stated; `On` or `TRUE` would refuse as unrecognised, which fails safe.

Amendment 7 holds: `[decision-shape-drift]` and slice `feature/implement-reports-shape-drift`.

Every `waits:` value names a real branch. `feature/a-plan-names-its-shape-field` and `-lens` are in step 2 (step 2 plan:105, :125). `feature/route-run-log-steps` is in step 1 (routes plan:80). `feature/fleetd-plans-same-sprint-tickets`, `feature/cycle-admits-sprint-tickets` and `feature/fleetd-runs-admission` are in the admission plan (admission plan:69, :73, :81). The plan attributes `feature/fleetd-plans-same-sprint-tickets` to step 1 at plan:61 and plan:72; the name is right and the attribution is wrong. `[question-waits-names]` says `idea/feature-shapes-admission` was not on origin; `git ls-remote` shows it at `9cf324285`.

## 2. Slices, order and tests

Slice 1 (`feature/the-shape-gates-read-the-juror-letter`) builds the reader, but two of its test expectations contradict main: the archived fixture name (above), and "two current shape-*.md files read ambiguous" with no exclusion of `shape-panel.md`. Written to these tests, the reader refuses every plan that has had a shape round.

Slices 2, 3 and 4 build what they claim and their tests fail before and pass after, once the reader is fixed. Slice 4's rule that "first slice" is the first branch of the first heading answers round 1's question.

Slice 5 (O) and slice 6 (card) are sound as written. The card reads the shape "through `shapeReadingAt`" without naming the tree; for a `Review: pr` Draft it must be the plan PR's head, or the card and the entry give different answers on the same plan.

Slice 7 (drift) is sound. A plan approved before step 2 has no letter at its approval commit and answers `no-reading`, which does not stop `/plot-implement`.

Slice 8 (lens) changes step 2's assertion "it says nothing acts on the two letters" (step 2 plan:125), as round 1 asked.

Slice 9 (fleetd questions its plans) waits on the right branches. Slice 10 (routes) waits on step 1 and the admission plan but on none of this plan's slices; that holds only if heading order in this plan is the start order, which the plan does not state.

## 3. What the change can destroy, hide or stall

With the reader as specified, `on` stalls every questioned plan. Each completed shape round has `shape-panel.md` and `shape-shape-and-slices.md`, so `approve` refuses `shape-juror-ambiguous` on every plan that ran `/challenge-the-plan`, and its next step (re-run, which "archives") does not clear it, because the re-run writes the same two files. The refusal is named and nothing is written, so it is recoverable, but no plan approves until the reader changes.

A refused shape panel turns into an approval refusal. Step 2 writes `shape-panel.md` with `refused` and the round continues, because "the lens gates nothing, so its absence must not stop a review" (step 2 plan:56). If `shape-panel.md` counts as a juror file, it has no `Shape:` line and reads `unreadable`, so `approve` refuses `shape-juror-unreadable`; the plan must say a refused panel reads as juror absent.

A wrong juror H has no person override. `shape-h` sits before `demandPerson` (plan:66), so a person cannot approve over it; the only ways out are a split or a new round whose blind juror reads another letter. The refusal is named and recoverable by a split, so this is a stated cost, not a defect.

The shape `route` lines join the sprint close's `## Findings`, because the close is one of the two readers of `route` lines (routes plan:53). A `next-sprint` line for a plan a person later approved may then be counted as an open next-sprint finding at close. The plan names neither reader.

The board route's 409 reads the checkout (`resolvePlanBySlug`, `server/approve.ts:121-137`), where a `Review: pr` Draft on an idea branch is absent, so `readPlanFacts` returns null and the command runs. The entry then refuses under `PLOT_UNATTENDED=1` with the shape cause, so this fails safe; the 409 covers only plans present in the checkout.

The earlier-approval case is correct: `[decision-approval-fixes-the-shape]` reads letters only at approval, an Approved plan never re-enters `approve`, and the drift check refuses nothing.

## 4. Story goal and decisions

The plan follows `[decision-who-sets-shape]`, `[decision-h-needs-slicing]`, `[decision-h-parts-are-plans]` and `[decision-a-versus-o]`, and records its one divergence from the triage table (plan:135). The person arm adds a named handle to the plan-PR merge a person already does (`fleet-scope.ts:125`), before sprint start, so no person enters between start and review. A fleetd ticket plan with a disputed or O letter waits for a person in Draft with a recorded route, which is the story's triage outcome.

## 5. Missing before the slices start

Exclude `<prefix>panel.md` from the juror set: the juror letter is read from `shape-<lens>.md` files other than `shape-panel.md`, and a round with only a `shape-panel.md` reads juror absent. Change slice 1's tests to a current `shape-shape-and-slices.md` beside `shape-panel.md` reading one letter, and to the archive name `shape-1-shape-and-slices.md`.

Replace "which archives the round" in the `shape-juror-ambiguous` next step with what main does: a re-run overwrites the same file, so the way out is to remove the extra file.

Name the reading behind `shape-juror-absent`: which record shows that fleetd wrote the plan (the start record `.plot/state/ticket-plans/<key>.json` or the ticket record `.plot/state/tickets/<pr>.json`), how each of the four callers reads it, and what a caller answers where that machine-local record is absent. Plan:61 says "a ticket that fleetd planned" and plan:68-69 say "names a ticket in a ticket record", which differ for a person-written plan of a finding ticket.

State how `shapeAgreement` answers an author letter of `UNKNOWN`, and which `personCause` wins for a Design-phase or in-session plan that is also disputed.

Name the tree the card reads the shape from, and state that the shape `route` lines are read by the sprint close and how the close counts them.

Correct the attribution of `feature/fleetd-plans-same-sprint-tickets` to the admission plan, and close `[question-waits-names]` for the branch now on origin.
