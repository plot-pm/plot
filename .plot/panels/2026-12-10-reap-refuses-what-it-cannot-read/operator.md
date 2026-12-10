# Operator juror: the-reap-refuses-what-it-cannot-read

Position: amend

## Evidence

Read: the plan at `796afa963` (branch `idea/reap-refuses-what-it-cannot-read`), and on `origin/main`: `packages/board/src/server/entry/reap.ts` (lines 78-215 help and args, 375-386 `pinTip`, 975-1120 worktree kind, 1260-1370 branch kind, 1485-1514 claim kind, 1640-1715 mode and record write), `packages/domain/src/rules/recorded-reap.ts` (verdicts and `stillPrMerged`), `packages/domain/src/workflows/reconcile.ts:425-465`. Ran: `git grep` for `plot-reap` callers and `--dry-run` users. Ran no tests. Evidence kind: code reading only.

## (a) Defect stated truly

Mostly yes. The record write at `reap.ts:1698` discards its result and the `null`-identity path skips the write silently; both still `return 0` after the summary. The three tip reads fall back to `''` (`:985`, `:1330`, `:1485`), and `recordedBranchVerdict` compares `check.tipSha !== row.tipSha`, so `''` equals `''`. `stillPrMerged` has no production caller. The repair defect is overstated: `reconcile.ts:450-455` already prints the pair when `slugOfBranch` returns `null`, and prints `--plan-slug` only for a prefixed branch. Open Point `[question-repair-motivation]` is correct and is not yet folded into the Motivation.

## (b) Approach, read as an operator

1. A failed record write still looks like success on stdout. The Approach prints "would" rows and the normal `summary:` line on stdout, and the warning only on stderr. An operator who reads a captured stdout log, or the board's log view of it, sees a complete dry run. The Changelog says "prints no 'would' row as recorded", the Approach says the warning comes "after the summary line"; the two do not say the same thing.
2. The old record survives a failed write. The warning text concedes that "a later --yes will act on ... an older record" and then ends there. It names the hazard and gives no next action. The rows of the older record still pass the live gate and the tip check, so the blast radius is bounded, but the operator must be told what to do.
3. The dry run's `tip-unread` keep has no owner. `recordedBranchVerdict` and `recordedWorktreeVerdict` run only in `act-recorded` mode (`reap.ts:1051`, `:1332`, `:1487`). In `dry-run` mode nothing calls them, so "the rule decides" does not cover the dry run, and without an entry check an empty-tip row is recorded as "would". This is Open Point `[question-act-scoped-empty-tip]`, still open.
4. The `--yes` keep wording misleads. The recorded refusal prints `not in the recorded dry run: <refusals>`. A `tip-unread` row may be in the record; the operator then reads "not in the recorded dry run" for a row the dry run showed.
5. `act-scoped` is safe as it stands: branch and claim deletes call `pinTip`, which re-resolves the ref and keeps the row as `could not pin the tip` on failure. The plan should state this and close the question, not add a second check.
6. Rollback is a plain revert: every change adds a refusal or a non-zero exit and nothing new deletes. No objection.

## (c) Slices and tests

One branch is right for the size. The tests named fail before the change. Missing: a test that the failed-write run puts a recorded-state marker on stdout (amendment 1), a test that the dry run keeps an empty-tip row and does not record it (amendment 3), and the exact `--yes` row text for `tip-unread` (amendment 4). `[question-test-seams]` is unresolved: the slice must extend the existing `test/reconcile/reap-failed-readings.test.mjs` and name how it fails one tip read.

## (d) Amendments before approval

1. Add a stdout fact for the record outcome, for example `recorded=0|1` in the `summary:` line, so stdout alone tells a recorded dry run from an unrecorded one. Make the Changelog and the Approach agree on whether "would" rows still print.
2. End the record-write warning on the next action: `plot-reap: could not record this dry run (<reason: no repo identity | write failed: <detail>>). Do not run --yes; fix the cause and run plot-reap --dry-run again.` Name the reason the `PortResult` carries.
3. Name the entry function that writes the dry run's `tip-unread` keep row in each of the three kinds, ahead of `counters.reap += 1`, and count it in `kept`.
4. Print the `--yes` refusal for an empty tip as its own row text, e.g. `keep <label> the tip could not be read — tip-unread`, not under the `not in the recorded dry run:` prefix.
5. Close `[question-still-merged]` as remove (the branch gate asks `mergedAnswer` fresh before the recorded verdict at `reap.ts:1276`) and delete the wire-it half of `[decision-still-merged-wired]`.
6. Close `[question-write-exit]` as 1 and `[question-plan-branch-map]` as no, and state that the only unattended callers use `--yes --plan-slug` or `--sweep-temp --yes` (`temp-sweep-shell.ts:40`), so the new dry-run exit 1 reaches only a person or a master agent.
7. Fold the remaining Open Points into the body: correct the Motivation per `[question-repair-motivation]`, remove `branchPrefixes` and the stale comment at `reconcile.ts:435-446` per `[question-branch-prefixes-orphan]`, list the kept behaviour, move the Docs line to the usage text in `reap.ts:~204`, and name the changeset.

The plan is approvable after these; nothing in the Approach is wrong in direction, but every Open Point from round 1 is still unchecked and the body is unchanged since that round.
