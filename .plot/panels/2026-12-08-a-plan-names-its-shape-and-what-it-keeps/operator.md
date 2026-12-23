Position: amend

# Operator juror

Lens: what the new `/plot-idea` step and the extra shape lens cost a plan author and a Draft review, whether the outputs are actionable, and what will be skipped in practice.

## 1. Stated cause and claims against main

The cited anchors hold on this worktree within a few lines: `skills/challenge-the-plan/SKILL.md:200` reads "Four is a guess and nobody has measured it", and the four lenses sit at `:204-207`; `skills/plot-idea/SKILL.md:153` opens the deliverable search and `:311` shows the `builds: name, words` example; `skills/plot/scripts/plot-plan-meta.sh:147-150` documents `builds:` as optional.

The claim "four plans on `main` carry a body line that starts `shape:`" holds: `grep -ln '^shape:' docs/plans/*.md` returns 4.

The claim that nothing reads `builds:` for duplicates holds, and so does a fact the plan does not state: over 851 plans and 774 `builds:` annotations, the exact-name key of `[decision-builds-key]` finds 0 duplicates within a plan (and 0 across plans). 409 of the 774 values (53%) carry no comma, so for those the whole value is the key. The duplicate-builds report, as specified, would have fired zero times on the existing corpus.

No plan on `main` carries a `### Kept behaviour` subsection except this one (`grep -rl 'Kept behaviour' docs/plans` returns 1), so the author cost of the list is unmeasured.

## 2. Slices as written

The skill, field, duplicate-builds and blind-copy slices are each small, independent and testable before the author step and the lens, and the order can land.

The lens slice's domain test does not fail before the change: `packages/domain/test/panel.test.ts:200-266` ("a list of commitments gates every label and reads the first") already gates a second label and refuses a missing one, and `positions` already refuses a word outside the list. A `Position`, `Shape: V|A|H|I|O` verdict commits on main today. The fail-before test for that slice is the SKILL.md wording test alone; the plan should say so rather than list the panel test as new behaviour.

The author-step test checks that `skills/plot-idea/SKILL.md` names the questions and an Unattended line "with a PLOT-UNASKED default that proceeds". It does not say what the default writes, which is the gap in question 5.

## 3. What it can destroy, hide or stall

Nothing is gated on the letters, the parser change keeps existing output byte-identical under a stated test, and the board reads none of the new keys, so nothing is destroyed.

Stall: the plan does not say what a refused shape juror (exit 3 from `plot-panel.mjs check`, a missing `Shape:` line) does to the round. The Position panel's write-back and the `Rounds:` record (`skills/challenge-the-plan/SKILL.md:242-260`) are already defined; the plan must state whether a refused or failed shape panel stops the round or is recorded and the round continues. For an instrument that gates nothing, recording and continuing is the consistent answer.

Hide: blindness is a rule, not a gate. The juror is told to read the code, and the original plan with the same basename sits under `docs/plans/`, so one `Read` shows the author's letter. The juror brief must tell it not to open the original plan file or run `plot-plan-meta.sh` on it, and the plan should name this as a rule.

## 4. Story goal and decisions

The plan follows step 2 of "Delivery order": the field is optional, the author and the juror record letters, nothing acts on them, and the route record of step 1 measures the lens. Making the field optional departs from `[decision-shape-per-plan]` point 1 ("the shape is required") only in the way step 2 itself permits.

The story's goal is a factory with no person between sprint start and review, and in this repository the factory writes plans through the `Idea command` (`PLOT_UNATTENDED=1 ... claude -p --model sonnet`). The prospective test of `[question-shape-hypothesis]` needs the letter on factory plans, so the unattended path is where the instrument earns its data.

## 5. What the plan must add before its slices start

State the unattended behaviour of each new `/plot-idea` question. The existing pattern forbids inference for Type (`skills/plot-idea/SKILL.md:336-341`) and Design (`:273-274`) and reads an explicit prompt line instead. The shape is the opposite case: under `[decision-who-sets-shape]` the agent that writes the plan is the author, so its proposal is the answer. The plan must say that an unattended author writes its own three-part `Shape:` line and drafts the `### Kept behaviour` list from the code it read, and what it writes when it cannot (no `Shape:` line, `None: <reason>`). Without this, the default "proceeds" may write nothing, factory plans carry no letter and no list, and both the forward test and the Overlap check run empty.

State which review path runs the shape lens. `challenge-the-plan` has an interview path (Phases 3-4) and a panel path (Phase 3P, `:143`), and the plan describes only a second `/plot-panel` call. If the attended interview does not call it, every plan a person reviews has no juror letter.

Record the lens's cost where the route record can read it. `[question-lens-cost]` leaves cost unmeasured; 349 plan files were added in the 30 days to 2026-12-08 (about 12 per day), so one extra juror with the code in context per Draft round is a material spend. A wall-time or token line in the `shape-` verdict file costs one line and lets step 3 weigh cost against the route record's benefit.

State the zero baseline of the duplicate-builds report (0 duplicates in 774 annotations) so the route record does not read silence as a working check. The report is cheap and worth keeping; it is not where the Obfuscated signal will come from, and the juror's fuzzy reading is.

Author cost of the remaining asks is acceptable: the three-part shape is one question that a Mid model can propose and a person confirms, the same pattern as steps 4 and 5; the Kept list asks for file and symbol per behaviour, and its `None: <reason>` escape costs findings at the lens rather than a refusal, so a thin list is self-correcting. The outputs are readable: one Status line, one subsection, one report line per shared name, and the juror's letter in a tracked verdict file beside the author's field.
