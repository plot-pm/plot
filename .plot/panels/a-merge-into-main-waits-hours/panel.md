# Panel: a-merge-into-main-waits-hours

Round 1, unattended, 2026-11-30. Four jurors (estate, contradiction, deliverable, cost). All four committed `amend`; the gate accepted every file. Siblings read: 3 active plans, the active sprint `fleet-runs-safely-alone` (does not name #3724), and `2026-11-17-main-merges-more-than-one-pr-per-ci-run`.

## Reconciliation

Unanimous `amend`. No juror held `reject`.

## What the jurors agree on

- `.github/workflows/ci.yml:72-79` already answers `question-cancel-source`: a `main` push run shares the `main-push` group with `cancel-in-progress: false`, and a newer push cancels the pending run by design. The comment rejects `true`. Lever 1 and the Measurement slice's first half re-ask a decided question.
- `settledPast` (`packages/domain/src/rules/settled-past.ts:46-49`) also answers `false` for more than `ANCESTOR_ASKS_MAX` (5, `default-branch.ts:180`) commits past `settled`. The plan names only the path clause.
- The Measurement slice ships a table in Notes only, and the Fix slice names no artifact.

## Disagreements

None in position. Emphasis differs: estate and cost name "which `settledPast` clause was false for the 30 refusals" as the missing fact; deliverable wants one slice with a fixture replay; contradiction wants the second lever as the main lever.

## Shared blind spot

No juror ran `gh` or `git log` against 2026-11-24/25. Every claim about the commit sequence, the paths and the `settled` reading is read from code and unchecked against the data. The plan's own measurement is equally unverified here.

## Evidence kind

All four jurors read the repository; none ran code.
