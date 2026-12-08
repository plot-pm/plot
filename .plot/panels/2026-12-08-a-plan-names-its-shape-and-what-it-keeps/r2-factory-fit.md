Position: proceed

## 1. Round-1 amendments against current main

Read on `origin/main` at `f37d68c7e` (2026-12-08 23:06). The cited places hold: `readJuror` gates a commitment list at `packages/domain/src/rules/panel.ts:225-231`; the one-rubric sentence is at `skills/challenge-the-plan/SKILL.md:238-240`; the unattended Design and Type defaults are at `skills/plot-idea/SKILL.md:273-274` and `:336-341`; `check-helper-table.sh:135-140` counts every bundle `build.mjs` declares; "Runs instead of Phases 3–4" is at `skills/challenge-the-plan/SKILL.md:145`.

Amendment 1 (unattended authoring) holds: `[decision-unattended-author]` (plan line 50) has the agent write its own three-part `Shape:` line and draft `### Kept behaviour` from the code its slices touch, with two named `PLOT-UNASKED` outcomes and a ban on `None:` for an underived list. The author-step test (line 120) asserts each of these.

Amendment 2 (prospective test) holds: `### Prospective test` (lines 65-73) names the question, the blind juror's letter as primary, the outcome, Fisher's test per plan two-sided at 5%, the minimum sample, author-against-juror kappa as a second record, and its limits; `[decision-factory-measures]` (line 61) names the story's review-log classification as the baseline and says one sprint's number shows nothing; `[decision-shape-tally]` (line 60) and the tally slice (line 116) build the reader the panel's shared blind spot asked for.

Amendments 3 and 4 hold: the shape read moved into `planShape` and `plot-plan-meta.sh` does not change (line 47), the shell-line count is restated at about 13 for `rounds` (line 37), and the blind strip uses the same matchers over masked code with a corpus test (lines 52, 112).

Amendment 5 holds: `[decision-blindness-limits]` (line 53) names the three places that still hold the letter, briefs the juror away from them, runs the shape panel first, has the caller run `duplicate-builds`, and records `Cited original:`.

Amendment 6 holds: both engines run the shape panel, a refused shape panel is recorded and the round continues, cost is written as a `Cost:` line, and the reachable gain is stated as nearer 2% of factory PRs (lines 35, 55, 56).

Amendment 7 holds: the zero baseline is stated (line 33), the lens test no longer claims the passing `panel.test.ts` case as fail-before (line 124), the README row is in the field slice (line 104), and light plans have a weight rule (line 51).

## 2. Slices, order and tests

Seven headings run as seven sequential slices: skill, field, builds, blind, tally, author step, lens. Each producer precedes its consumer: blind and tally need `planShape` from the field slice; the author step needs the field and `duplicate-builds`; the lens needs the skill, `blind` and `duplicate-builds`. The order can land.

Each slice names a test that fails before it: the skill, rule and verb tests fail on missing files or exports, and the lens test reads the commitment letters from `SKILL.md` and compares them with `planShape`'s accepted letters, which fails before the lens text exists.

The order delays the first juror letter more than it needs to. Juror letters start only when the lens slice merges, and the juror letter is the slow clock of the test. The tally slice sits before the author step and the lens, although nothing reads the tally until the minimum sample, months later. Moving the tally slice after the lens would start both letter streams one slice earlier. This is a recommendation; the stated order is correct.

Seven slices is a fair scope for step 2 of the story. The field and blind slices share `plan-shape.ts` and one set of matchers and could be one slice, and the duplicate-builds slice has a measured yield of zero; both are small, and splitting them keeps each PR reviewable. I see no slice to drop: the skill, the kept list and the lens are the story's step 2 item for item (`STORY-feature-shapes.md:150`), and the tally answers the round-1 blind spot.

## 3. What it can destroy, hide or stall

Nothing gates on a letter or on the kept list, `plot-plan-meta.sh` is byte-identical, and the board reads none of the new text, so nothing is destroyed. A refused shape juror is recorded and does not stop the round, so nothing stalls.

What it can hide is a weak test read as a strong one. Two places invite that, and neither is a defect the amendments introduced. First, the plan says the author letter reaches the minimum sample in about two months (line 71) but does not say whether an author-letter analysis is run; with "no result is read before the minimum sample", a reader can take the author result at two months, after the data, which the section exists to prevent. One sentence fixes it: the author-letter Fisher test is a secondary analysis read at its own minimum sample and reported as non-blind. Second, the I-against-rest test is not powered by the stated sample (1 of 37 I plans fixed against 12% is a fall to near zero, and 245 plans hold about 60 I plans at the retrospective share), and two tests at 5% carry no multiplicity statement. Labelling the I test exploratory fixes it.

The outcome source is local: `.plot/logs/` is in `.gitignore:88`, and the 749 review logs on this machine are the only copy. The plan states one repository but not one machine. A plan with no factory PR has no outcome and leaves the sample, which the limits do not state.

## 4. Time to answer, cost and the story's goal

Measured rates on `origin/main`: plans dated 2026-11-10 to 2026-12-08 number 149 (about 154 a month), and 43 of them (29%) carry `Rounds:` above zero, which counts both engines. Plans dated 2026-12-01 to 2026-12-08 number 74 (about 280 a month) with 9 reviewed so far (12%), a figure that lags because these plans are young. Panel directories alone cover 24 of those 149 plans (16%), so the plan's choice to run the lens on both engines raises coverage from about a sixth to about 29%.

At 150 to 280 plans a month and 29% coverage, juror letters accrue at about 45 to 80 a month, so 245 letters take about 3 to 5.5 months before the outcome lag. Light plans do not thin this: about 5 of 467 plans dated 2026-10 to 2026-12 are light by the plan's rule. The plan's "about six" months is a conservative and fair statement. My normal-approximation check at the retrospective O share gives about 45 O plans for 31% against 12% at 80% power, so "about 64" with Fisher's correction is not understated.

Cost per Draft review is one extra juror subagent. Against fix rounds alone the lens does not pay: at about 2% of factory PRs and about two to three PRs per plan, a reviewed plan avoids about 0.05 fix rounds, while it spends one juror run. The plan does not claim otherwise (line 35); the lens is justified as the instrument that answers `[question-shape-hypothesis]` and gates step 3, and as the reader of the kept list, which reaches every non-light plan. That is the story's own reasoning (`STORY-feature-shapes.md:147`). The `Cost:` line gives step 3 the number to weigh, which is the right place for the stop decision while nothing gates.

The plan serves the story's goal: the factory writes the shape and kept list unattended, so no person enters between start and review, and nothing added waits for a person. It follows `[decision-delivery-order]` and `[decision-routes-first]`, and leaves the gates to step 3.

Manifesto checklist: 1 git-only, pass; 2 project-agnostic (the plan directory comes from config), pass; 3 a refused juror is recorded and the round continues, an unknown letter reads `UNKNOWN`, pass; 4 an optional field and a convention, pass; 5 removing the letters would lose the only forward test of a hypothesis that step 3 depends on, and removing the kept list would lose the one remedy aimed at 44% of fixes, pass; 6 a person can write a `Shape:` line and a list by hand and strip a line for a blind copy, pass; 7 the read, strip, duplicate and tally are mechanical and Small-tier, pass; 8 no effort tracking, pass; 9 the light-plan rule bounds ceremony, pass, though it removes almost nothing at today's 1% light share.

## 5. Still missing before the slices start

Nothing blocks the slices. Before the author-step slice records the first letter, add to `### Prospective test`: one sentence that the author-letter test is secondary and non-blind with its own minimum sample, one that the I test is exploratory, and in the limits that the outcome reads gitignored logs on one machine and that plans with no factory PR leave the sample.

Recommended and not required: move the tally slice after the lens slice so juror letters start one slice earlier.
