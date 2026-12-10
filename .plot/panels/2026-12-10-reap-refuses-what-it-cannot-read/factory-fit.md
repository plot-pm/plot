# Juror: factory-fit

Position: amend

## Evidence

Read: the plan file on `origin/idea/reap-refuses-what-it-cannot-read`; `origin/main` (`f2cf27e5f`) `packages/domain/src/workflows/reconcile.ts:425-460`, `packages/domain/src/rules/recorded-reap.ts:35-120`, `packages/board/src/server/entry/reap.ts` (grep for record write, tip reads, `firstBranchRefusal`, `mergedAnswer`, `--plan-slug`, `--sweep-temp`), `packages/domain/test/recorded-reap.test.ts`. Ran: `git grep` for `stillPrMerged`, `RecordedRowRefusal`, `RecordedRefusal`, `pr-not-merged`, and every `plot-reap` caller under `packages/fleet/src`, `packages/board/src`, `skills/`; `gh pr list --search "Plan:" --state open` and an open-PR file filter on `reap.ts|recorded-reap|workflows/reconcile.ts|reap-failed-readings`; grep of `docs/plans/active/` for `reap.ts`. Ran no tests. Evidence kind: read and grep, no execution.

## (a) Defect stated truly

Mostly yes. All four findings hold on `f2cf27e5f`: `reconcile.ts:447-453` prints `--yes --plan-slug ${slug}` from `slugOfBranch`; `reap.ts:1695-1705` discards the write result and skips it on a `null` identity, then returns 0; `reap.ts:985`, `:1330`, `:1485` turn a failed tip read into `''`; `recordedBranchVerdict` compares `check.tipSha !== row.tipSha` with no empty check; `stillPrMerged` is imported only by its test. The Motivation still says the repair prints `--plan-slug` without qualification, while the code already prints the pair for a `null` slug (open point `[question-repair-motivation]` is unresolved in the text).

## (b) Approach without a new defect

The fixes are sound in direction. Three gaps an unattended agent would hit: (1) `mergedAnswer` at `reap.ts:1256` comes from a fresh `hostMerged` call in every run, before `firstBranchRefusal`, so `stillPrMerged` is dead; the Design still carries a wire-it branch, which leaves the agent a judgement call the panel already settled. (2) Removing `stillPrMerged` leaves `'pr-not-merged'` in `RecordedRowRefusal` (`recorded-reap.ts:48`) with no producer; the plan does not name it. (3) Open point `[question-refusal-consumers]` names a type `RecordedRefusal` that does not exist on main; only `RecordedRowRefusal` exists, and its consumer is the entry's reason switch, so the point is answerable by grep and should be closed with that fact. The exit-1 change has no unattended victim: the one scripted caller, `plot-reconcile-scan.sh:3364`, runs `--sweep-temp --dry-run`, a separate mode (`reap.ts:1736`) that never reaches the record write, and fleetd's `auto-deliver.ts` calls `plot-reap.sh` only through `--yes --plan-slug`. The plan should state this to close `[question-dry-run-callers]`.

## (c) Slices and tests

One branch is the right size: the change touches three source files and three test files, all in one call chain, and no part ships value alone. Ordering is not an issue with one slice. The tests are named and fails-first. Two seams are underspecified for an agent working from the plan alone: how the test forces a failed record write and a failed tip read for one branch (`[question-test-seams]`), and which function writes the dry run's `tip-unread` keep row and whether `--yes --plan-slug` (no record, so no verdict rule) refuses an empty tip (`[question-act-scoped-empty-tip]`). Without answers the agent either guesses or writes `PLOT-BLOCKED`.

## Collisions

None found. No open PR touches `reap.ts`, `recorded-reap.ts`, `workflows/reconcile.ts` or `reap-failed-readings.test.mjs`. None of the ten other open plan PRs (#4105-#4112, #3994, #3943) names these files. The one active plan that mentions `reap.ts` (`2026-11-21-fleet-state-is-read-whole-and-from-one-home`) is Released.

## (d) Amendments before approval

1. Close `[question-still-merged]` as remove: cite `reap.ts:1256` (fresh `hostMerged` per run, before `firstBranchRefusal`), delete the wire-it branch of `[decision-still-merged-wired]`, and add removal of `'pr-not-merged'` from `RecordedRowRefusal` to the slice.
2. Close `[question-write-exit]` as 1 and `[question-dry-run-callers]` with the caller list above (`plot-reconcile-scan.sh:3364` uses `--sweep-temp`, `auto-deliver.ts` uses `--yes --plan-slug`).
3. Close `[question-plan-branch-map]` as no.
4. Answer `[question-act-scoped-empty-tip]` in the Approach: name the function that emits the dry-run `tip-unread` keep row, and state whether the act-scoped path (`reap.ts` at `:985`, `:1330`, `:1485` under `--plan-slug`) refuses `''` in the entry or relies on `pinTip`.
5. Answer `[question-test-seams]` in the slice's tests comment: extend the existing `test/reconcile/reap-failed-readings.test.mjs` and name the seam for a failed write and a single failed tip read.
6. Rewrite the repair Motivation bullet to say the defect holds only for a prefixed branch whose plan slug differs; state whether `ReapReadings.branchPrefixes`, the `deskFindings` parameter and the comment at `reconcile.ts:435-446` are removed.
7. Correct the Docs line: the `--plan-slug` usage text lives in `reap.ts:~204`, not `plot-reap.sh`; name a patch changeset for `plot`, and state that the bundle stays uncommitted.
8. Correct `[question-refusal-consumers]`: `RecordedRefusal` does not exist; name `RecordedRowRefusal` and its one consumer.

Once these are folded into Design and the Open Points are ticked, the slice is implementable by an unattended agent in one PR.
