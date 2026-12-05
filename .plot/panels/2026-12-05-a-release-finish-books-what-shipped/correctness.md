# Correctness juror

Position: amend

Lens: correctness. I read the plan, issue #3905 (`gh issue view 3905 --comments`: the body is the plan-link comment only), `packages/domain/src/workflows/release-finish.ts`, `packages/domain/src/rules/release-scope.ts`, `packages/domain/src/rules/release-unbooked.ts`, `packages/domain/src/rules/delivery-row-form.ts:1050-1080`, `packages/board/src/server/entry/release-finish.ts:390-460`, `packages/board/src/server/release-finish-route.ts:26-45`, `packages/board/src/server/passkey.ts:15,371`, `packages/domain/src/transitions/sprint.ts`, the two test files, and `skills/plot-sprint/SKILL.md` / `skills/plot-release/SKILL.md` by grep. I ran no tests and no build; every claim below comes from reading code.

## 1. Does the plan solve the stated problem?

Yes, for the main case. The cited facts hold:

- `release-finish.ts:153-162` refuses `plan-unbookable` before any write, and `:121-123` says a named plan that is not Delivered is a note. Correct.
- `releaseOwed` (`release-scope.ts:287-297`) books only `releaseOwes` plans: a Delivered plan, or a sprint plan at `released` with no record. Removing the refusal does not change the booking set. Correct.
- `release-approve` reaches the same function: `passkey.ts:371` calls `finishRelease`, which calls `releaseFinish` at `entry/release-finish.ts:398`. So the Changelog line is right to name both actions.
- One small error: the plan says `plan-unbookable` leaves "the route's status map". `releaseFinishStatus` (`release-finish-route.ts:33-45`) does not name it; the reason reaches 409 through `default`. Only the test row at `release-finish-route.test.ts:80` names it.

Three gaps in the plan's understanding:

- **A refusal carries no notes.** `refuse()` returns a reason and a `detail` string only. The entry (`entry/release-finish.ts:446-451`) turns `already-released` into `{outcome, version, detail}` and drops everything else. The plan's "the notes name the unfinished plans" for the nothing-owed case cannot hold as written. The names must go into `detail`. Also, the current detail text (`release-finish.ts:226`) says "every scope plan holds its Released record … and the sprint is closed". That text is false for the new case and needs a branch.
- **The board row persists.** `releaseUnbooked` (`release-unbooked.ts:69-70`) returns a finding whenever a sprint of the release is open. `delivery-row-form.ts:1058` then counts the release as owed (`owes = plans.length > 0 || sprintOpen !== null`). With the sprint left open on purpose, the Delivery tab keeps an `unbooked` row reading "sprint X open". Its Book as Released button answers `already-released` and writes nothing. This repeats until a person runs `/plot-sprint close`. The plan's Board-impact comment ("shows fewer plans") does not mention this, and the two rules stop agreeing. `release-unbooked.test.ts:197` ("one scope") exists to keep them aligned.
- **Withdrawn plans keep the sprint open.** `sprintSlugs` holds the unstruck Must/Should/Could slugs only. An unstruck plan at `superseded` or `rejected` is not Delivered or Released, so under the new condition the sprint never closes. `skills/plot-sprint/SKILL.md:91,566` treats `rejected`/`superseded` as a withdrawal that "is reported and never held". The close condition should count both phases as finished, not as unfinished.

## 2. Slices and tests

One slice is the right split. The change is a single domain function plus its test rows, and it can land alone. The listed tests do fail before the fix: today the three `plan-unbookable` cases at `workflows-release-finish.test.ts` (about :122-:137) refuse, and the new assertions expect a decision. Add these tests:

- the `already-released` detail for an open sprint with unfinished plans names those plans and does not say "the sprint is closed";
- a sprint whose only non-Delivered plan is `superseded` (or `rejected`) closes;
- in `release-unbooked.test.ts`, `releaseUnbooked` and `releaseFinish` agree for a sprint the finish leaves open. Either the row does not offer a booking that cannot write, or it names the reason.

## 3. What can go wrong

- **No destructive path is added.** The finish still writes in one commit. Leaving a sprint open is reversible; closing one past unfinished plans was the irreversible direction, and the plan guards that.
- **Wrong-version booking (pre-existing, made more likely).** The plan's "A later finish … closes it" invites a person to re-run the same version's finish. The sprint arm books with `inSprint = true` (`release-scope.ts:274-278, 293`) and never consults the tag. So an unfinished plan that reaches Delivered after the tag gets `Released: <date>, <old version>` on a re-run of the old finish, and the persistent board row offers exactly that button. `releaseScope` includes closed sprints too, so the hazard exists today. The new flow makes the re-run the documented path. The plan should either say only `/plot-sprint close` closes such a sprint, or exclude from the sprint arm a plan whose slices merged after the tag. The tag arm's `tagVerdict` already reads that.
- **Request budget:** no host call is added. `setSprintState` is now skipped where the sprint stays open, so a `Planned` sprint with unfinished plans no longer refuses `sprint-unclosable`. That is acceptable, but a test should pin it.

## 4. Open question

`[question-must-still-refuses]`: I agree with the recommended **no**. `/plot-release` already holds an open Must at cut time (`skills/plot-release/SKILL.md:85-148`, `must-haves-open`). After the merge, a refusal only leaves shipped plans unbooked. One caveat for the person deciding: `--ignore-sprint` clears that gate, so after an override the finish is the last place an open Must shows. The note covers that only if it names the tier. Recommend that the unfinished-plan note carry the MoSCoW tier (for example `d (phase approved, must)`).

## 5. Required amendments

1. **Design › Approach, "Nothing to book and an open sprint":** state that the unfinished plans and "sprint left open" go into the refusal's `detail`, because a refusal carries no `notes`. Replace the false "sprint is closed" wording for this case.
2. **Design › Approach, "The sprint stays open":** count `superseded` and `rejected` plans as finished for the close condition, as `/plot-sprint close` does.
3. **Design › Approach, new bullet, plus the Board-impact comment:** say what `releaseUnbooked` / `delivery-row-form.ts:1058` show for a sprint the finish leaves open. Align them, for example with no Book button and a "left open: n unfinished" reason. Add the agreement test to the slice.
4. **Design › Approach, "A later finish … closes it":** drop "a later finish", or guard the sprint arm against booking a plan delivered after the tag into the old version.
5. **Motivation:** correct "the route's status map": `plan-unbookable` reaches 409 by `default`, and only the test names it.
