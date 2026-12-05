# Operator lens — a-release-finish-books-what-shipped

Position: amend

Read, not run: the plan, issue #3905 with comments, `packages/domain/src/workflows/release-finish.ts`, `packages/domain/src/rules/release-unbooked.ts`, `packages/domain/src/rules/release-scope.ts`, `packages/domain/src/rules/delivery-row-form.ts:1057-1088`, `packages/board/src/server/release-finish-route.ts`, `packages/board/src/app/lib/release-finish.ts`, `packages/board/src/server/entry/release-finish.ts`, `packages/domain/src/entities/release-finish-record.ts`, `packages/domain/test/workflows-release-finish.test.ts:120-136`, `skills/plot-release/SKILL.md` step 5b. I ran no tests and no finish.

## 1. Does the plan solve the stated problem?

Yes for the booking half. The refusal at `release-finish.ts:153-162` is the only arm that refuses on an unfinished sprint plan, and `releaseOwed` (`release-scope.ts:287-297`) already books only Delivered plans, so removing the return books the seven plans of the 2.40.0 case. The Motivation's citations match the code.

It misses what the operator sees after a partial finish. Three facts on the branch:

- `scopeSlugs` (`release-scope.ts:7`) reads the unstruck slugs under Must, Should **and Could**. The plan's close condition ("every plan the sprint names is Delivered or Released") therefore keeps the sprint open for any unfinished Could. Unfinished Coulds are the normal end of a sprint, so the common outcome of this change is "sprint left open".
- `releaseUnbooked` (`release-unbooked.ts:69-70`) answers an owed release whenever `sprintOpen !== null`, even with zero owed plans. `bookReleasedAction` (`delivery-row-form.ts:1058`) enables the button on `sprintOpen !== null`. So after the partial finish the Delivery tab shows `unbooked · v2.42.0 · 0 plans · sprint <slug> open` with an **enabled** Book as Released button.
- Pressing it runs the finish again. Nothing is owed and, by the plan, the sprint stays open, so it refuses `already-released` with the detail `every scope plan holds its Released record for ${version} and the sprint is closed` (`release-finish.ts:226`). That sentence is false in this case. The board shows `v2.42.0 is already released.` (`release-finish.ts` in `app/lib`, line 16) and the row stays. The operator gets a button that cannot do what its row asks, and a message that contradicts the row. The row disappears only when the next tag (2.43.0) makes `releaseUnbooked` read a different version; the old sprint then stays open with no row naming it.

The plan's Board impact comment ("the `unbooked` row shows fewer plans and no `last finish: plan-unbookable`") does not name this row.

## 2. Slices

One slice is the right size and landable alone. The listed tests fail before the fix. Missing tests for the operator path: `releaseUnbooked` + `unbookedReleaseRow` for a release whose plans are all booked and whose sprint is open by the new rule, and the `already-released` detail text for that case.

## 3. What can go wrong

- **Notes do not reach the operator.** On the board, `releaseFinishWording` prints only `booked: …` for a booked outcome; `notes` are dropped (`app/lib/release-finish.ts:12-15`). For `already-released`, the route sends `notes: []` (`release-finish-route.ts:106`) and the record stores `notes: []` for every non-booked outcome (`entry/release-finish.ts:140`). The Design bullet "Nothing to book and an open sprint … the notes name the unfinished plans" cannot hold: a refusal carries a detail string, not notes. On the board the operator never learns which plans kept the sprint open or that it stayed open. Only the CLI prints `note:` lines (`entry/release-finish.ts:485`).
- **"A later finish closes it" does not hold in practice.** A later finish of the same version closes the sprint only once every unfinished plan is Released, but those plans ship in the next version and are booked by its finish under the `changeset` source. The 2.42.0 sprint then has no finish that will run again for it. The real closer is `/plot-sprint close`, and nothing prompts the operator to run it.
- **Sprint ambiguity later.** A sprint left open keeps `Release: 2.42.0`. If a person re-targets it or creates another sprint with the same release, `sprint-ambiguous` (`release-finish.ts:149`) returns. Low likelihood, but the plan should say the left-open sprint keeps its `Release:`.
- **Irreversibility:** booking a Delivered plan Released is the same write as today's per-plan `plot-deliver.mjs --release`; no new destructive path. Request budget unchanged (no host call added).
- **release-approve path:** the passkey approval runs the same finish after the merge. The person who just approved with a passkey sees the booked list only; with this change they get a partial booking and, on the board, no word that the sprint stayed open.

## 4. Open question

`question-must-still-refuses`: the recommended **no** is right from the operator's seat. After the merge a refusal only leaves shipped plans unbooked, and the cut-time gate (`plot-release-gate.sh`, SKILL.md step 0) is where an unfinished Must is a decision. The plan should, however, carry the tier in the note (`a (Must, phase approved)`) so the operator can tell a broken promise from a dropped Could.

A second question is missing and needs a person: **should the finish close the sprint despite unfinished Should/Could plans?** Recommended: yes — close the sprint when no unfinished **Must** remains (the sprint is time-boxed and the release ended it; `setSprintState` to Closed reads only state and start, `transitions/sprint.ts:277`), and leave it open only for an unfinished Must, naming it.

## 5. Required amendments

1. **Approach, "The sprint stays open while a plan is unfinished":** narrow the hold to unfinished Must plans, or add the open question above with that recommendation. Without it, nearly every finish leaves the sprint open.
2. **Approach, new bullet — the unbooked row:** where the finish leaves the sprint open with nothing owed, the Delivery tab must not show an enabled Book as Released button that refuses. Either `releaseUnbooked` excludes a sprint the finish deliberately left open (e.g. `sprintOpen` only while a plan is owed), or `bookReleasedAction` disables the button with the reason `sprint open: <n> plan(s) unfinished — close with /plot-sprint`. Add a domain test for the row.
3. **Approach, "Nothing to book and an open sprint":** replace "the notes name the unfinished plans" with a refusal detail that names them and says the sprint is open; the current `already-released` detail says the sprint is closed. Add a test on the detail text.
4. **Approach, notes surface:** `releaseFinishWording` shows the `sprint <slug> left open` and `not booked, unfinished …` notes after the booked list, and the finish record keeps them, so a passkey approver and a board user see what the CLI prints.
5. **Board impact comment:** name the row change (items 2–4) instead of "shows fewer plans".
