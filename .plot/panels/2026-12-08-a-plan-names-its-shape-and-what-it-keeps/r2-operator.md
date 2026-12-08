Position: amend

# Operator juror, round 2

Lens: the cost of the `Shape:` line, the Kept behaviour list and the `Not derived:` outcome to an attended or unattended author; the cost per Draft review of a shape panel that runs first on both engines; whether `shape-panel.md` with `Cited original:` and `Cost:` is readable; what will be skipped in practice. I read the amended plan at `a784a3ffc`, the round-1 panel and verdicts, and the cited skill and rule files in this worktree. I ran no tests.

## 1. Round-1 amendments against the plan and main

Amendment 1 (unattended authoring) holds at plan line 50 (`[decision-unattended-author]`): the agent writes its own three-part `Shape:` line, drafts `### Kept behaviour` from the files and symbols its slices name and their callers, and has two named outcomes with `PLOT-UNASKED` lines. The contrast it draws with Type and Design matches main: `skills/plot-idea/SKILL.md:336-341` stops for Type and `:273-274` reads only an explicit `Design:` line. The author-step test at line 120 asserts both outcomes and the "never `None:` for a list it did not derive" sentence.

Amendment 2 (prospective test) holds at lines 65-73 and 60: blind juror letter primary, Fisher per plan, a minimum sample of about 64 O plans, author-versus-juror kappa as a second record, the story's review-log classification as the baseline (line 61), and `shapeTally` as the reader the round-1 blind spot asked for.

Amendments 3 and 4 (masking and shell cost) hold at lines 47-48 and 37: the read moves into `planShape`, `plot-plan-meta.sh` is unchanged, and the masking cites `mask_code` at `plot-plan-meta.sh:488`, which is where it sits. The corpus test is in the blind slice at line 112.

Amendment 5 (blindness) holds at line 53: three places named, shape panel first, the caller runs `duplicate-builds`, and the plan calls it a rule. I checked one leak the plan does not list: `docs/stories/feature-shapes/STORY-feature-shapes.md` does not name this plan's path, so a juror reading the story does not trip `Cited original:` by that route.

Amendment 6 (coverage and cost) holds at lines 55-56 and 35: both engines, refused-and-continue, a `Cost:` line, and the realistic gain of about 2%. The engine choice matches main: `skills/challenge-the-plan/SKILL.md:59-67` sends an unattended run to the panel engine, so the factory's reviews reach the lens on the panel path.

Amendment 7 holds: the zero baseline is stated at lines 33 and 58; the lens slice (line 124) replaces the passing panel test with a SKILL.md wording test and a letters-equal test and names `panel.test.ts` as a regression pin; the README row is in the field slice (line 104); the light-plan rule is at line 51.

The `/plot-panel` contract the plan relies on matches main: the prefix applies to the moderation file too (`skills/plot-panel/SKILL.md:66`), so the moderation is `shape-panel.md`; a list of commitments gates every label (`:85-89`; `packages/domain/src/rules/panel.ts:225-246`).

## 2. Slices

The seven slices land in the order written, and each test list names behaviour absent on main today. The skill, field, builds, blind and tally slices are independent; the author step needs the field and builds verbs; the lens needs blind, builds and the tally's file names.

One stated behaviour has no test. Line 55 says "the round counts once in `Rounds:`", but the lens slice's test (line 124) does not assert it, and `/plot-panel` step 6 says "A panel on a Draft plan IS a round" and, unattended, "record the round" (`skills/plot-panel/SKILL.md:173`, `:183-184`). An unattended caller that follows `/plot-panel` end to end for the `shape-` call and again for the four-lens call reaches that instruction twice. The lens slice must make `challenge-the-plan` say that the `shape-` call records no round, and its test must assert that sentence.

## 3. What it can destroy, hide or stall

Nothing is destroyed: no gate reads the letters, `plot-plan-meta.sh` is unchanged under `parser.test.mjs`, and the board reads none of the new text.

Stall is closed for the review: a refused shape panel writes `refused` and the round continues (line 55). On the interview engine the person still waits for the shape juror before Phase 3, because the panel runs first; the plan records that wall time in `Cost:` but does not say the wait exists. Nothing in the blindness argument needs the interview to wait, because an interview round writes no verdict file the juror could read; only the four-lens call has to follow the shape juror.

Hide, item one: a doubled `Rounds:` count (section 2) corrupts a field that 39 of 42 panel subjects carry and that later rounds read.

Hide, item two: the tally does not show whether the kept list was written. `shapeTally` (line 60) reports letters, `Cited original:`, `Cost:` and light, but not whether `### Kept behaviour` holds items, `None:`, `Not derived:` or nothing. The Overlap check is the plan's main lever (line 30: 11 of 25 fixes), and a Sonnet `Idea command` that writes `Not derived:` on most plans would leave the lens with no list to compare against, and no report would show that. One more column in the tally makes the skip rate visible at no extra cost.

`Cited original:` measures citing, not reading. A juror that opened the original and did not quote its path reads `no`; the plan calls blindness a rule (line 53) and states it in the test limits (line 73), so this is disclosed.

## 4. Story goal and decisions

The plan serves the goal on the factory path: the unattended author writes both artifacts, and the unattended review runs the panel engine with the shape juror first, so a factory plan carries an author letter, a juror letter and a kept list with no person between them. It follows `[decision-who-sets-shape]` and step 2's "record, act on nothing" boundary, and leaves gates to step 3 (line 62).

## 5. Author and reviewer cost, and readability

Attended author cost is low. The `Shape:` line is one question with three parts, and the example `A — data model and its technology; a technology expert` (line 49) reads in one pass. The kept list asks for file and symbol per item, which an author who has read the code already holds.

Unattended author cost has no bound. "The callers of each symbol it changes" (line 50) is unbounded for a widely used symbol: a plan that changes a `plot-plan-meta.sh` key would list every reader. The list should name callers whose behaviour the change affects, not every caller; the lens checks the code itself either way.

The light-plan rule reads two ways. Line 20 says "A light plan writes `None: <reason>` and no `Shape:` line" with no condition; line 51 says it writes `None:` "where it touches no existing behaviour". A one-slice same-branch fix to existing behaviour is the case that differs, and an unattended author will take the shorter reading. Line 51 must say what such a plan writes: the list, with no shape question.

Per-review cost is one extra subagent with the code in context per Draft round, on about a third of about 12 new plans a day. The plan records it per plan and defers the weighing to step 3, which is the right order for an instrument that gates nothing.

`shape-panel.md` is readable if it stays short: a one-juror moderation, then `Cited original:` and `Cost:`. `Cited original: yes` does not say what was searched; naming the path in the line (`Cited original: no — searched docs/plans/<basename>`) lets a reader check it without opening the skill.

## What must change before the slices start

1. The lens slice says the `shape-` panel call records no round, and its test asserts that sentence.
2. `shapeTally` prints the kept-list state per plan (items, `None`, `Not derived`, absent).
3. Line 20 and line 51 agree on what a light plan that touches existing behaviour writes.

The following are recommended and do not block: bound the unattended caller list to callers whose behaviour changes; on the interview engine, let the interview start while the shape juror runs, with only the four-lens call ordered after it; name the searched path in the `Cited original:` line.
