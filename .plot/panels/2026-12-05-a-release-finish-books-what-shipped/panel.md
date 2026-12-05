# Panel: a-release-finish-books-what-shipped

Reconciled 2026-12-05. Mechanism: `unanimous amend` (correctness, operator, failure-cost). Every juror read the plan, issue #3905 and the cited code; none ran a test, a build or a finish.

## What all three found

The booking half is right: removing the `plan-unbookable` refusal (`release-finish.ts:153-162`) books what shipped. The half that keeps the sprint open while any sprint plan is unfinished is where all three converge, each from its own side:

- **An open sprint leaves a stuck row (operator, correctness).** While the sprint still names the version, `releaseUnbooked` and `delivery-row-form.ts:1058` keep an "unbooked" row whose Book as Released refuses `already-released` on every press, with a detail that says the sprint is closed, which is false.
- **The only way to close it books the wrong plans (failure-cost, correctness).** The plan says a later finish closes the sprint; only a re-run of the same version can, and that re-run books any plan delivered after the tag into the old version (`release-scope.ts:274-278`), closing its tracker issue against it. No controller moves Released back to Delivered, and the state gate refuses a hand edit, so this is the one irreversible outcome on the panel.
- **The unfinished plans reach nobody (operator, correctness).** A refusal carries a `detail` and no `notes`; the board's message shows only the booked list (`app/lib/release-finish.ts:12-16`), so the passkey approver never learns which plans held the sprint open.

## Where they differ in emphasis, not in position

- **Close the sprint or keep it open.** failure-cost prefers closing the sprint at the finish and listing the unfinished plans in its notes. operator would close it unless a Must is unfinished, naming each plan's tier. correctness keeps the plan's shape but requires withdrawn (`superseded`/`rejected`) plans not to hold it, as `/plot-sprint close` already treats them. These are three answers to one question the plan leaves open; the moderation does not pick one.
- **The undelivered-Must question.** All three agree with the recommended "no" refusal; correctness and operator add that the note must name each plan's MoSCoW tier, because `--ignore-sprint` can bypass the Must gate at release time.

## A shared blind spot

All three lenses read code and nothing else, and all three reasoned about one release at a time. None looked at what the next sprint sees: a sprint left open with a `Release:` line naming a version already tagged is the state `/plot-sprint` status and the release gate both read, and how they report it is unexamined. That belongs in the amendment's tests.

## Required amendments, by agreement

1. Decide the close rule explicitly (close at finish with notes; or close unless a Must is unfinished; withdrawn plans never hold it), and drop "a later finish closes it".
2. Never let a finish book a plan whose work is not in the version's tag; the sprint arm tests containment, or the re-run path is removed.
3. Carry the unfinished plans and their tiers to the person: in the finish record, the route's answer and the board message, and make the `already-released` detail true.
4. Remove or disable the stuck Book as Released row once a finish has run for the version.
5. Update the board-impact comment and the CLAUDE.md/AGENTS.md text the change touches; add `plan-unbookable`'s removal to the route status map tests.

Verdicts: `correctness.md`, `operator.md`, `failure-cost.md` in this directory.
