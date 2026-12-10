Position: amend

## 1. Cause and code claims against main

Read in the worktree at `0148e000b` (the plan cites `95395dfb7`); every cited place still says what the plan claims.

The four lenses and their "guess" sentence are at `skills/challenge-the-plan/SKILL.md:200-207`; Contradiction (`:206`) compares with sibling plans and decisions, and Estate (`:205`) asks whether the deliverable exists. No lens compares a plan with behaviour already in the code. The Overlap cause holds.

`builds:` is written by `/plot-idea` (`skills/plot-idea/SKILL.md:308-311`) and parsed at `skills/plot/scripts/plot-plan-meta.sh:951`; the plan's claim that nothing compares two slices' values matches what I found.

`plot-plan-meta.sh:105-110` documents `sprint` and `story`, `:309` and `:813-821` read `rounds`; no `shape` key exists. Four plans carry a body line starting `shape:` (`docs/plans/2026-08-17-an-outage-is-not-an-answer.md:19`, `2026-08-26-setup-tells-me-what-it-found.md:305`, `2026-08-26-the-plan-file-states-what-the-board-shows.md:83`, `2026-08-30-two-monitors-watch-the-agent.md:405`), as the plan states.

`tracer-bullets` anti-patterns are at `skills/tracer-bullets/SKILL.md:69-72`; `package.json:3` reads 2.43.0.

The panel mechanism already takes a commitment list with per-label words: `readJuror` in `packages/domain/src/rules/panel.ts:227-236` gates every label, and `readLabel` (`:148-180`) refuses a word outside the label's positions. `Shape: V|A|H|I|O` needs no change to the mechanism, which the plan's `[decision-separate-panel]` assumes correctly.

The numbers match the story: 25 of 296 fixed (8%), Overlap 11 (44%), missing scenario 7 (28%), ceiling about 6% (`STORY-feature-shapes.md` "Factory failures", consequence 5), kappa 0.80 over 144 plans and Fisher p about 0.03 and 0.004 ("Shape kappa test").

## 2. Slices, order and tests

The six slices build what they claim, and the heading order (skill, field, duplicate builds, blind copy, author step, lens) puts each producer before its consumer: the author step needs the field and `duplicate-builds`, and the lens needs `blind`, `duplicate-builds` and the skill.

The lens slice's `packages/domain/test/panel.test.ts` case ("Position and `Shape: A` commits under the list Position, Shape; `Shape: X` is refused") passes before the change, because `panel.ts:148-180` already gates a second label. It is not a test that fails before; the failing-before test of that slice is only the prose test `shape-lens.test.mjs`.

The Notes say the bundle gets a README row "if `scripts/check-helper-table.sh` counts bundles". It does: `check-helper-table.sh:135-140` counts every tracked `board/*.mjs` and every bundle `build.mjs` declares. The builds slice must add the row, and its test list should name `check-helper-table.sh`.

`[risk-shell-lines]` is named with a stop rule, which is the right shape for a gate the slice cannot predict.

## 3. What the change can destroy, hide or stall

Nothing is gated on a letter, the parser output is additive and byte-identical for plans without the field, and the board reads none of it. The destructive surface is near zero.

What it can hide is the factory case of the kept list. Every factory plan is written unattended (`Idea command` runs with `PLOT_UNATTENDED=1`). The author-step test only requires "an Unattended line with a PLOT-UNASKED default that proceeds". If that default writes `None: <reason>` or skips the list, the Overlap remedy is absent from exactly the plans the 44% came from, and the lens then checks an empty list. The plan must state what the unattended default writes: the agent derives the kept list from the code the slices touch, and `None` is allowed only with a reason the lens can check.

It can stall nothing; a second panel call adds cost (`[question-lens-cost]`), which the plan names.

## 4. Fit with the story's goal and decisions

The plan follows `[decision-delivery-order]` and `[decision-routes-first]` step 2 item for item: method half, kept list, lens with the data-supported checks, optional field, author and blind juror recording letters, nothing gated. It follows `[decision-who-sets-shape]` points 1 and 2 and leaves points 3 to 6 to step 3.

Expected factory effect is small and the plan says so: the ceiling is about 6% of factory PRs. Coverage lowers it further. The lens runs only in Phase 3P of `challenge-the-plan` (`skills/challenge-the-plan/SKILL.md:143`); the attended interview path gets no lens, and a Draft gets a panel only where Interrogate or the Design command runs it (`Auto-design: false`). This checkout holds 252 directories under `.plot/panels/` against 668 plans dated 2026-09 to 2026-12. If that ratio holds, the lens reaches roughly a third of plans, and the reachable share of fixes is nearer 2% of factory PRs than 6%. The kept list, written in `/plot-idea` for every plan, is the part that reaches all plans; it carries more of the expected effect than the lens does.

The "before and after" measure through the route record cannot show a difference of that size soon. At 25 fixes per 296 PRs, halving the plan-level classes (about 18 to about 9 per 296) needs on the order of a thousand PRs per arm to separate from noise. The plan should state that the route record shows routes and classes per finding, not a significant change in first-pass rate within a sprint, so nobody reads one sprint's number as the lens's effect.

Step 1 (route record) does not exist on main: no plan under `docs/plans/` names it. `[decision-factory-measures]` relies on it for the "before". The plan has no `waits:` on step 1 and names no fallback baseline. The story's own measurement (review logs `.plot/logs/review-<PR>-<sha>.log`, blind two-reader classification of fixes) is a usable baseline and should be named as the "before" if this plan lands first.

## 5. What the plan must add before its slices start

State the unattended default of the kept-list question: derived from the code the slices touch, never an empty list without a reason.

Define the prospective test of `[question-shape-hypothesis]` before letters are recorded, so the analysis is not chosen after the data: which letter is primary (the blind juror's, because the story's 0.80 is between blind readers and the author is not blind), the outcome (per-plan fix after first review, and the route of each finding once step 1 exists), the test (Fisher's per plan, O against the rest and I against the rest, as in "Shape kappa test"), and a minimum sample. For the observed 31% against 12% at 5% significance and 80% power that is about 64 O plans, about 245 plans at the observed O share of 26%. At 150 to 240 plans a month the author letter reaches that in about two months; the juror letter, recorded on about a third of plans, in about six.

Name the second use of the record: author-against-juror agreement. Step 3's disagreement finding compares the author with the blind juror, but the 0.80 was measured between two blind readers. This plan's record is the first measure of the pair step 3 will gate on, and step 3 should read that kappa before it gates.

Say that the juror letter covers only plans that run the panel, and either add the lens to the interview path or accept the selection and record it in the test's limits.

Replace the passing-before `panel.test.ts` case with a test that fails before, or drop the claim that it does; settle the README row for `plot-plan-checks.mjs` as required.

Manifesto checklist: questions 1 to 4 and 6 to 8 pass (git-only, opt-in optional field, absent field costs nothing, a person can strip a line by hand, the mechanical parts are Small-tier, no effort tracking). Question 5 passes only if the prospective test is defined: a recorded letter that no stated analysis reads can be removed without loss. Question 9 needs a weight rule: a three-part shape question and a kept list on every plan, including a one-line fix, is ceremony that does not scale; `/plot-idea` already matches ceremony to the change and should let a light plan write `None: <reason>` and skip the shape.
