# Operator juror: handoffs

Position: amend

## 1. Does the problem exist on current main, and are the claims true?

The run-log gaps exist and are larger than the plan states. `decodeRunLogLine` returns `null` for an empty `plan` (`packages/domain/src/adapters/run-log/run-log-file.ts:86`), and the writers set `plan: ''` at `packages/fleet/src/shared/auto-review.ts:364`, `auto-fixer.ts:279`, `auto-merge.ts:119` and `:152`, and `auto-ticket.ts:279`, as cited.

Counted on this checkout's live file (`.git/.plot/state/run-log.tsv`, 2026-12-07 18:36): 4,822 of 6,972 lines (69%) carry an empty plan and no reader gets them. The plan says gap 1 is "not yet counted on a live file"; this is the count.

The empty-plan steps on that file are `merge` 3,482, `ci-rerun` 700, `review-start` 273, `fixer-start` 154, `correction` 121, `fixer-end` 91, `ticket-open` 1. `correction` is not in the plan's list of empty-plan writers, so its writer list for gap 1 is incomplete.

Gap 2 holds: 656 of 659 `notified` lines read `1970-01-01T00:00:00.000Z`.

The visibility problem is smaller than the Motivation says. Current main already words most "nobody acts" cases on the row. `conflictActionOf` (`packages/domain/src/rules/conflict-action.ts:57`) answers `fleet stopped`, `fixer tried this head`, `fixer budget spent` and `fixer: <reason>` in the DO cell of a conflicting PR, and `youCaseOfItem` (`packages/domain/src/rules/delivery-placement.ts:353`) places a conflicting PR with no live agent under You › Blocks delivery as `conflict` (`delivery-row-form.ts:265`). The measured 24-minute fixer case reads `conflict` plus `fixer tried this head` on main today. The plan's measurement comes from an adopting repository on an older release, and the plan does not say whether the current row would have shown it.

The 4-day stall was a notification failure, not a board failure: four workers that ended with a question carry `PLOT-BLOCKED` and sit under You › Blocks delivery as `blocked` (`delivery-placement.ts:365`). A turn chip reading "You" on those rows repeats the section they are in.

## 2. Does the plan solve the problem, and is each slice landable alone with a failing-first test?

The run-log slices solve gaps 1 to 4 and each has a natural failing-first test: a decoder test that an empty-plan line decodes, a writer test that `fixer-start` names its plan, a test that a `notified` line's outcome carries `at=`, a test that `plot-ask.mjs merge` appends a `merge` line. They land alone and do not depend on the tracer.

The tracer's turn chip mostly restates existing cells. On a You row the turn is the person's by definition. On a Work items row the By cell already names the acting agent (`workByCell`, `delivery-row-form.ts:465`) and the group (At a gate, Being built, Queued) already names the gate. The one new value is `nobody`.

The mockup does not match the rows it extends. You rows render `YOU_COLUMNS` = verb, object, consequence, menu (`delivery-row-form.ts:29`), not Item/Status/Turn/Last steps/By/Age. Work items rows render `WORK_ITEM_COLUMNS` = item, plan, status, by, age, menu (`delivery-work-columns.ts:18`). The plan must say where the chip and strip sit in each of those two grids.

"Nobody" as written is not actionable. It tells me no actor will move the row; it does not tell me what I do. Every You row today has a verb. `[question-nobody-places]` is the decision that makes the chip useful: a `nobody` item belongs under You › Blocks delivery with a verb (restart the fleet, merge the base in, restart the agent), or it is one more word to read on a row with no action.

The strip as specified will show noise on real data. On this checkout, `feature/state-branch-read` has 1,079 `merge` lines with `failed: pr-not-open` on one head between 2026-11-08T22:32 and 2026-11-09T17:39, after it merged. A strip of the last N steps shows `M✕` N times. The strip slice must collapse repeats of one step and outcome on one head (for example `M✕×1079`) and that collapse is a domain rule with a test. The same data shows a fleetd retry defect the strip would expose, which is value, but it needs its own issue rather than a strip that hides it.

The lanes slice has no failing-first test the table slice does not already give; it draws the same rows.

## 3. Does it make sense to build now?

The W50 sprint Must is a second person's unattended Bitbucket run in `quatico/axsy-integrationlayer`. This plan does not serve it, and six slices across domain, board server, fleet and app displace sprint work if pulled in now.

The run-log slices are worth building soon on their own: 69% of fleetd's lines are unreadable, and the idle clock and any future reader inherit that. Gap 2 means every idle notification carries the wrong time today.

The smallest version with operator value: the two run-log slices, then `nobody` as a You reason with a verb, then the strip with repeat collapse. Defer the chip as a separate column, the Handoffs table, and the lanes.

Over `.plot/logs`: the Handoffs table adds a per-plan join of `run-log.tsv`, `ending-asks.tsv`, `escalations.tsv` and the fixer records in time order, which I cannot do from a phone at all and do by hand with `awk` on a laptop. That is real value for a post-mortem, but it is a post-mortem tool, not a "what do I do next" tool. `.plot/logs` (`fleetd.log`, `review-<pr>-<sha>.log`, `pr-reader.log`) holds the reasons behind a step; the table holds only the step, so I still open the log for the why.

## 4. Fit with Plot's direction as an unattended factory

The chip, strip, table and lanes describe the fleet's work better; none of them moves a slice. They do not reduce the need for a person.

Two parts do reduce it. Gap 1's fix lets fleetd's own idle rule count review, fixer and ticket steps, so it stops notifying for slices that are moving (`[question-idle-clock]`). And `nobody` as a placement reason turns a silent stall into a You row with an action, which shortens the time a person needs to notice. The plan proposes the chip only at first, which keeps the part that would help a person act out of the tracer.

For a Bitbucket/Jenkins repository the plan makes no host call and reads local records only, which holds for both hosts. The CI lane has to name Jenkins build statuses on Bitbucket the same way as GitHub checks; the plan names "CI" as one actor and that is enough.

## 5. What must change before approval

Put the two run-log slices first and make them independent of the board slices; add `correction` to the gap-1 writer list and replace "not yet counted" with the live count.

Decide `[question-nobody-places]` now: `nobody` is a You reason under Blocks delivery with a verb per cause, or it is dropped. Do not ship a chip that says "You" on a You row or repeats the By cell on a Work items row.

Check each Motivation case against current main's row words (`conflictActionOf`, `blocked`, `conflict`, `stuck`) and state which cases the board still does not word; build only for those.

Specify the strip's repeat collapse as a domain rule, and decide `[question-strip-length]` before the strip slice starts.

State the layout at three widths. `WORK_GRID_TRACKS` (`packages/board/src/app/components/TupleRow.tsx:124`) already holds seven tracks with the status track at `max-content`; two more tracks do not fit at 640 px. Below `sm` the row wraps (`TupleRow.tsx:860`, `flex flex-wrap`). Name where the strip sits at 375 px and 640 px, and add a browser assertion that no cell overflows its box at both.

Drop the lanes slice from this plan; keep the table, opened from a row, as the last slice, and say it opens as a route a phone can reach.
