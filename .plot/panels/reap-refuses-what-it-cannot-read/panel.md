# Panel, round 1

Reconciliation: unanimous `amend` across four lenses (estate, contradiction, deliverable, cost). The mechanism reported unanimity; the moderator asked what the lenses had in common.

## What each juror looked at

All four read the plan and the code at `ddb7e779d` (`reconcile.ts`, `reap.ts`, `recorded-reap.ts`, the existing tests) and the two active sibling plans. No sprint is active; siblings: 2 read, 0 unread (the active plan index). No juror ran the code or the tests.

## Agreement

- `[question-still-merged]` is answerable from the code: `firstBranchRefusal` asks the host fresh before the recorded verdict on every run, so `stillPrMerged` repeats a question already asked. All four jurors read: remove it and its four tests, and drop the hedge in `[decision-still-merged-wired]`.
- `[question-write-exit]` closes as 1 (the entry's refused-run code); `[question-plan-branch-map]` closes as no.
- The Motivation overstates the repair defect: `reconcile.ts:447-455` already falls back to the dry-run-then-yes pair when `slugOfBranch` answers null. The defect holds only for a branch with a prefix match and a different plan slug. The change deletes the `--plan-slug` arm.
- Dropping `slugOfBranch` orphans `ReapReadings.branchPrefixes` (`reconcile.ts:164`, `:602`), the `deskFindings` parameter, the TSDoc at `:407` and the comment block at `:435-446` that argues the opposite policy.
- The "Docs to update" line is stale: `plot-reap.sh` holds no `--plan-slug` text; the usage text is in `reap.ts:~204`, and it describes `--plan-slug` as a no-record mode.
- `test/reconcile/reap-failed-readings.test.mjs` already exists. The slice extends it.
- No sibling overlaps the plan.

## Where the jurors added different things

- Estate and deliverable: `act-scoped` (`--yes --plan-slug`) reads no record, so the verdict rules never refuse an empty tip there; the plan must say whether `pinTip` covers it or the entry adds a check. `RecordedRowRefusal` and `RecordedRefusal` gain a member; the consumers need a check.
- Contradiction: the dry-run "keep with `tip-unread`" row is built by the entry (`reap.ts:~1355`), not by `recordedBranchVerdict`; name the function.
- Deliverable: the plan does not say the generated bundle stays uncommitted (`check-no-bundle-diff.sh`), names no changeset, and does not say how a test forces a failed record write or a failed tip read for one branch.
- Cost: an empty live tip also hits a detached or unborn desk and a claim row whose remote ref is gone; those rows stay kept. State that they are retried on the next dry run and name the operator-visible reason. A recorded `''` can come only from an old record inside `Checks wait`. A non-zero `--dry-run` exit could stop a caller that treats 1 as fatal; name the callers.

## Shared blind spot

All four lenses accepted the plan's four findings as the right scope and checked each against the code. None asked whether a refuse-on-unread rule belongs in one place (a single `readTip` that cannot return `''`) instead of a `tip-unread` check in two verdict functions plus the entry. None ran the existing tests.

Nothing is approved, rejected or moved. The panel recommends the plan stay in Draft until the Open Points below are answered.
