## Implementation brief — the-shape-gates-hold-approval (slice: Card names the shape refusal)

- **Plan (canonical):** `docs/plans/2026-12-08-the-shape-gates-hold-approval.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4043 merged
- **Branch:** `feature/the-plan-card-names-the-shape-refusal` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, the review app writes `plot/review`)

Sixth of eight slices, in heading order. Both `waits:` prerequisites are merged: `feature/a-plan-names-its-shape-field` (#4054) and `feature/a-plan-names-its-shape-lens` (#4064), so `[question-waits-names]` holds. The approve-side work this slice reads is on `main` at `428b29bf5` (verified 2026-12-09): `shapeGatesOf`, `shapeReadingAt` and `shapeAgreement` (#4066), `approvalArm` with its `ArmShape` parameter, `personCause`, `personCauseDetail` and `shapeLetters` (`rules/person-cause.ts`), `shapeOwed`, and the private `shapeRefusal` in `workflows/approve.ts`. Two slices follow this one and do not touch it: `feature/implement-reports-shape-drift` and `feature/the-shape-lens-applies-the-slicing-rule`.

### What to build

The plan card's Approve control must say why a shape stops the approval, before a person clicks it.

The failure it fixes: `approve` refuses an H plan, a misplaced slice letter or an unrecognised `Shape gates` word, and sends a disputed plan to a person. The card knows none of this. `nextOf` in `packages/domain/src/rules/plan-card-facts.ts:250` enables Approve whenever `controls.approve` holds, so a person clicks, waits for the agent run, and reads the refusal in a failure message. The card must answer the same question from the same facts.

Four parts:

- `ReasonSchema` (`packages/domain/src/entities/card-facts.ts:126`) gains `shape-refused` and `shape-person`. `shape-refused` carries the refusal's reason word (`shape-h`, `shape-i-slices`, `shape-slice-letter-on-i`, `shape-slice-letter-invalid`, `shape-slice-exception-not-first`, `shape-gates-unrecognised`, `shape-juror-ambiguous`, `shape-juror-unreadable`) and its next step. `shape-person` carries the cause (`shape-disagree` or `shape-o`), both letters and the plan's slug.
- `planCardFacts` takes the shape reading as a value in `PlanCardFactsReadings`, and `nextOf` disables Approve with the first shape refusal, or else with the shape cause. `reasonWords` (`packages/board/src/app/lib/card-presentation.ts:344`) words both. The `shape-person` sentence names both letters and the command `/plot-approve <slug> --who <handle>`.
- The board reads each Draft or Design plan's reading through `shapeReadingAt` from the tree it read the plan from, and hands it to `planFactsOf` through `PlanFactsExtras` (`packages/board/src/server/plan-facts.ts:22`). `collectBranchPlans` (`board.ts:1387`) holds `BranchPlan { path, content, author }` and the branch's tip sha from its listing; the panel directory at that sha is what the card needs.
- Tests below.

`ApproveButton.tsx` sends the slug only (`:198`), and this slice keeps it that way: the card asks for no reviewer handle. The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **The card calls the same function `approve` calls.** `shapeRefusal` is a private `const` in `workflows/approve.ts` (`:616`). A second copy of the H test and the four slice-letter rules in `plan-card-facts.ts` is the duplicate this repo measures disagreeing, and no corpus test holds it. Export the function (or move it to `rules/` beside `shape-slice-refusal.ts`) and call it from both. `approve`'s refusal order, wording and tests do not change; `workflows-approve.test.ts` stays green untouched. This is the one edit outside the plan's named files, and it is a move, not a rewrite.
- **The card's refusal is the first one in `approve`'s order** (`[decision-refusal-order]`): `shape-gates-unrecognised`, `shape-juror-ambiguous`, `shape-juror-unreadable`, `shape-h`, then the four slice-letter refusals. A refusal wins over the person cause, because `approve` refuses before it reaches the review-channel switch. A disputed plan that also reads H shows `shape-refused shape-h`, not `shape-person`.
- **The cause is `personCause`'s, with its precedence** (`[decision-cause-precedence]`). `shape-person` appears only where `personCause` answers `shape-disagree` or `shape-o`. A Design plan or an `in-session` plan with agreeing letters keeps today's enabled Approve: those two causes are not shape facts, and the card does not change what it says about them. A disputed in-session plan reads `shape-person`, not the in-session cause.
- **The card reads the letters where it reads the plan** (`[decision-card-reads-the-branch-tip]`). A `Review: pr` Draft lives on its idea branch, and its juror file is committed beside it there. A reader that looks at the working tree or at `origin/<default>` finds no juror file and reads "no juror" for every such plan, so the card would enable Approve for a plan the entry refuses. Read `.plot/panels/<plan basename>/` with `refs.listBlobs` and `refs.showFile` at the branch tip sha `collectBranchPlans` already holds, with the same `panelDir` helper `entry/approve.ts` uses. `branchPlanCache` is keyed on `branch@sha`, so a juror file pushed to the tip changes the key and the cache stays correct; do not add a second key. For a plan on the default branch, read where the card read the plan.
- **The card shows a reason only for a plan the gates can still refuse.** `approve` reads the shape only before approval (`phase === 'approved'` answers `gates: 'off'`, `workflows/approve.ts:381`; `[decision-approval-fixes-the-shape]`). A plan in any other state than Draft or Design gets no shape reading, and an approved plan never shows a shape reason.
- **A failed read is not an absent juror file.** A `listBlobs` or `showFile` answer of `ok: false` must not become an empty list that reads "no juror". The board's route has the precedent: `shapeInCheckout` (`packages/board/src/server/approve.ts:178`) answers `gates: 'off'` where the plan or its panel directory cannot be read, because the entry refuses for its own reason a moment later. Follow it: the card shows no shape reason on a failed read, and the click still reaches the entry's refusal. The card is advisory and `approve` is the gate. State this choice in the PR description.
- **Scope of the card's reasons.** `shape-o-expert-unnamed` and `shape-o-examples-absent` are reached only after a person is named, and the card's `shape-person` already sends an O plan to a person with the command. The card does not name them; the entry does. Under `Shape gates: off`, or an absent key, the card answers as before. Do not extend this slice to the O refusals; if you think the card should, report it.

**Rules carried over unchanged:**

- **Absent is not false.** The two rules above are one rule: a reading that could not be taken says nothing, and says nothing visibly.
- **Every rendered state is a domain property** (CLAUDE.md, *The Layering Rule*). The refusal, the cause and the disabled state are computed in `planCardFacts` and asserted in `plan-card-facts.test.ts`. No `.tsx` file decides one. The browser test then shows it; it does not decide it.
- **No hidden UI, and content stays in its box** (project memory). The Approve control stays visible and disabled with the missing criterion in its reason. The reason is long (two letters, a refusal and a command), and it must stay inside the card at 375 px: assert the reason's bounding box against the card's, not only that the text exists.
- **New code is arrows.** A function you write is an `export const f = (…) =>`; a neighbour you pass through stays as it is. TSDoc states what an export does, its parameters, its return and its failure, and carries no history.

### Done when

The plan's `## Slices` annotation for this slice is the specification. Write the tests first and see them fail.

`packages/domain/test/plan-card-facts.test.ts`:

- A Draft plan with Shape H under `on` gives Approve disabled with `shape-refused` and reason `shape-h` (fails before: enabled).
- A disputed plan (author V, juror O) under `disagree` gives `shape-person` naming both letters and the command `/plot-approve <slug> --who <handle>`.
- The same plan under `on` gives Approve enabled. This catches a card that disputes under every level.
- A plan with gates `off` gives Approve enabled as before.
- Added by this brief: a plan that reads H and is also disputed gives `shape-refused`, not `shape-person` (the order); a disputed `Review: in-session` plan gives `shape-person`, and an agreeing one stays enabled (precedence, and no change to the non-shape causes); an I plan with three branches gives `shape-refused shape-i-slices` with its next step; an unrecognised word gives `shape-refused shape-gates-unrecognised` naming the word; a plan in Approved state with Shape H gives no shape reason.
- A refusal asserted here must equal what `approve` answers for the same readings. One table of readings, run through both `shapeRefusal` and `planCardFacts`, is the cheapest way to hold that; it is the check that the shared function stayed shared.

`packages/board/test/unit/branch-plan-shape.test.ts` (new): a Draft plan on an idea branch whose juror file exists only at that branch's tip gives the card the juror letter from the tip (fails before: no reading). Add the pair a naive reader fails: the same plan with the juror file only on the default branch reads juror absent from the idea tip's tree, and a failed `listBlobs` gives no shape reason and not a refusal.

`packages/board/test/integration/approve.browser.test.ts`: the card of a disputed plan shows the disabled Approve control and its reason text at 375 px, and the reason's box lies inside the card's.

Plus the repo gates: a changeset (package `@plot-pm/board`, description first and the `bumps:` block last, no hand-edited versions); no generated bundle in the diff (`scripts/check-no-bundle-diff.sh`); `reasonWords` and every other exhaustive switch over `reason.kind` handle the two new kinds (grep for them, since `Reason` is a closed union and the typecheck is the check). For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e`. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count; if you add one, pay for its growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Where a project board is configured, set the PR to "Ready" once it exists; none is configured here.

### Scope guard

This branch owns: `packages/domain/src/entities/card-facts.ts`, `packages/domain/src/rules/plan-card-facts.ts`, the moved or exported shape refusal (`workflows/approve.ts` and its new home, a move only), `packages/board/src/server/plan-facts.ts`, `packages/board/src/server/board.ts` (the branch-plan shape read only), `packages/board/src/app/lib/card-presentation.ts`, the tests above, and one changeset.

Not this branch's: `approvalArm`, `personCause` and the `approve` refusal order (slices 2 to 5, merged); `ApproveButton.tsx`'s request; the board's approve route and its 409 (slice 2); `plot-ask.mjs`, `skills/plot-implement/SKILL.md` and `skills/plot-approve/SKILL.md` (slices 7 and 8); `CLAUDE.md`; the plan file. `feature/implement-reports-shape-drift` and `feature/the-shape-lens-applies-the-slicing-rule` are the branches still to come; neither touches a file above. If you find something the plan did not anticipate, report it rather than improvising outside scope.
