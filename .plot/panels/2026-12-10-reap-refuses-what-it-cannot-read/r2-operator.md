# Operator juror, round 2

Position: amend

## Evidence

Evidence kind: code reading and `git grep` only. Ran no tests and no `plot-reap`.

Read: the plan at branch head `5e5aa0b88`, the round-1 `panel.md` and `operator.md`, and on `origin/main` at `4f27712ec`: `packages/board/src/server/entry/reap.ts` (HELP_TEXT `:175-215`, `pinTip` `:380`, worktree kind `:955-1160`, branch kind `:1250-1365`, claim kind `:1440-1530`, mode and record write `:1625-1711`, `run` `:1717-1782`), `packages/domain/src/rules/recorded-reap.ts:40-146`, `packages/domain/src/ports/reap-record.ts`, `packages/domain/src/adapters/reap-record/reap-record-file.ts`, `packages/domain/src/workflows/reconcile.ts:10-20`, `:150-166`, `:436-460`, `packages/board/src/server/entry/reconcile.ts:305-335`, `skills/plot/scripts/plot-reap.sh`, `test/reconcile/reap-failed-readings.test.mjs` (head), `packages/domain/test/recorded-reap.test.ts:105-130`. Grepped: every `plot-reap` caller in `packages/`, `skills/` and docs; every test that matches `dry_run=`; every producer of `branchPrefixes`; every use of `pr-not-merged` and `stillPrMerged`.

## (a) The defect on current origin/main

All four defects hold at `4f27712ec`, at the lines the plan cites.

- The repair: `reconcile.ts:447` derives the slug from the branch, and `:451-454` print `--plan-slug <slug>` for a non-null slug. `plot-reap` resolves it as a plan file (`reap.ts:1655`), and `:1658` warns `no plan found` and reaps nothing. Correct as narrowed.
- The record write: `reap.ts:1696-1705` skips the write on a `null` identity and discards the `PortResult`; `:1708-1711` print the summary and return 0 in both cases. Correct.
- The tip: `:985`, `:1330` and `:1485` fall back to `''`, and `recordedBranchVerdict` and `recordedWorktreeVerdict` compare `!==`, so `''` equals `''`. In the dry run, `:1113`, `:1355` and `:1510` record `''`. Correct.
- `stillPrMerged`: only `recorded-reap.test.ts` imports it, and nothing outside `recorded-reap.ts:48` names `pr-not-merged`. Correct.

One consequence the Motivation states is not removed by the Approach: "the next `--yes` acts on an older record that is still inside `Checks wait`" (Motivation, second bullet). After the change a failed write still leaves the older record on disk, and a bare `--yes` still acts on it. The change adds exit 1, `recorded=0` and a stderr instruction; it does not invalidate the older record. See amendment 2.

## (b) The Approach, read as an operator

What the operator sees after the change:

1. A failed dry run is no longer silent on stdout. The `summary:` line ends with `recorded=0`, so a captured stdout log, which is what a board log view or an agent's tool output keeps, tells a recorded run from an unrecorded one. The existing tests that match `/dry_run=1/` on the last stdout line (`reap-log.test.mjs:305`, `reap-manifest.test.mjs:349`) still pass, because `recorded=` is appended after `dry_run=` and the warning goes to stderr. No production caller parses the full-run `summary:` line; `plot-reconcile-scan.sh:3364` reads only `temp-summary:`.
2. Exit 1 reaches the caller: `plot-reap.sh` ends with `exec node`, and `run` goes through `endEntry` (`reap.ts:1782`). No unattended caller runs the record-writing dry run: `temp-sweep-shell.ts:40` runs `--sweep-temp --yes`, and `auto-deliver.ts:420` runs `--yes --plan-slug`. A person or a master agent that chains the reconcile repair `--dry-run, then --yes` with `&&` now stops at a failed write.
3. The stderr warning names the cause class and the next action ("Do not run --yes; fix the cause, then run plot-reap --dry-run again"). It does not name where the record lives. HELP_TEXT says only "under the common git dir", and the file is `.plot/state/reap-dry-run.json` there or under `PLOT_REAP_RECORD_HOME` (`reap-record-file.ts:14-17`). An operator who must "fix the cause" of a write failure needs the path. See amendment 3.
4. The `tip-unread` rows name a cause and no next action. `keep <label> the tip could not be read — tip-unread` does not say what to check, and `keep <label> the recorded tip could not be read — tip-unread` does not say that a fresh `--dry-run` clears it, although the plan states that a recorded `''` comes only from a pre-change record. See amendment 1.
5. Placement is sound for the operator. The `tipUnread` check sits after the live gate and the `--max` check and before the mode branch, so a tip-unread row counts as kept in every mode and never increments `reapable=`, `branches=` or `claims=`. In `act-none` and `act-scoped` it pre-empts `no recorded dry run` or `not in --plan-slug's plan` for that row; the row is kept either way, so no row reads as removed.
6. The `--yes` text rule "a verdict whose refusals hold `tip-unread` prints … the recorded tip could not be read" hides any other refusal on the same row. On a recorded `''` with a live sha, `tip-changed` also holds unless the verdict returns early, and `now-checked-out` can hold too. The Approach says the verdicts refuse `tip-unread` "before they compare the two" and does not say whether they return early. See amendment 4.
7. The repair change gives the operator a command that always runs. Both halves of the pair are commands that `plot-reap` accepts, and the dry run shows every "would" row before the `--yes`. `### Kept behaviour` states that the `--yes` acts on the whole record. No board view renders the repair text other than as a string, and the only test asserting `--plan-slug` is `workflows-reconcile.test.ts:242`, which the slice rewrites.
8. Rollback is a plain revert. The record format does not change, so a reverted binary reads a post-change record, and a post-change binary reads a pre-change record through the recorded-`''` refusal. Every change adds a keep or a non-zero exit; none adds a delete.

## (c) Slices and tests

One branch is the right size; nothing in this lens argues for a split.

Fails-first, by reading: test (1) fails on main because the dry run exits 0 and prints no `recorded=` field; test (2) fails because no `recorded=1` exists; test (4) fails because the `act-scoped` worktree path removes the desk with no tip check; the reconcile test at `:238-243` fails because it asserts `--plan-slug one`. Test (3) depends on a seam the plan leaves to the implementer. A listed branch whose ref cannot be read also fails the earlier `contains` read and is kept as unlanded before the tip read runs, so an on-disk shape is unlikely to isolate the tip read, and the `Context` override is the likely seam. The plan already says so; no amendment.

Missing from the operator's side: the domain test for the verdicts asserts a recorded `''` against a live `''`, which the entry check now makes unreachable at `--yes`. The reachable case is a recorded `''` against a live sha (a pre-change record). See amendment 4. No test asserts the stderr text names the record path, which follows from amendment 3 if adopted.

No juror in either round ran a test, so every fails-first claim above is a reading.

## (d) Round-1 amendments

All 13 amendments are applied. None is applied wrongly.

1. Applied. The Motivation narrows the repair defect, cites `reconcile.ts:449-454`, and moves the verified commit to `4f27712ec`.
2. Applied. `[decision-still-merged-removed]` removes the function, its four tests and `'pr-not-merged'`; the wire-it branch is gone.
3. Applied. `[decision-exit-one]` states that 1 is new and that the entry returns 0 or 2 today; the caller list adds `temp-sweep-shell.ts:40`, which is correct.
4. Applied. `tipUnread` in `recorded-reap.ts`, called once per kind before the mode branch (`:1051`, `:1332`, `:1487`) and so before `:1113`, `:1355`, `:1510`; the row counts as kept.
5. Applied. The plan adds the check for the `act-scoped` worktree path and states that `pinTip` covers branch and claim rows.
6. Applied. `recorded=0|1` on the `summary:` line, a stderr warning with cause and next action, and the Changelog and the Approach agree that "would" rows still print. The round-1 operator ask to name the `PortResult` detail did not reach the panel's amendment; amendment 3 below asks for the record path instead.
7. Applied. `tip-unread` has its own row text at `--yes`.
8. Applied. `builds:` names the reconcile cleanup and the board entry's `readingsFrom` read, and `tests:` names the rewrite of `:238-243`. The plan correctly says `ReconcileReadings.branchPrefixes`, where the panel wrote `ReapReadings`.
9. Applied. `tests:` names the extended `reap-failed-readings.test.mjs`, the record-home seam, a worktree row with an unread HEAD, and an `act-scoped` case.
10. Applied. The Docs line names `HELP_TEXT` at `reap.ts:181-210`, a patch changeset for `plot`, and the uncommitted bundle.
11. Applied. `[question-refusal-consumers]` names `RecordedRowRefusal` and its one consumer.
12. Applied. `### Kept behaviour` lists the four items and accepts the whole-record `--yes`.
13. Applied. Every Open Point is ticked.

The four named disagreements: 1 is decided for the correctness juror with a reason; 2 has the corrected reason; 3 is closed with the correctness reading; 4 is answered by `recorded=` and the next-action text.

## (e) Amendments before approval

1. Give both `tip-unread` rows a next action. For the live read: `keep <label> the tip could not be read — tip-unread; check git rev-parse <ref>` (the desk's `HEAD` for a worktree, the branch for branch and claim rows). For the recorded read: `keep <label> the recorded tip could not be read — tip-unread; run plot-reap --dry-run again`. Assert both texts in tests (3) and (4).
2. Add to `### Kept behaviour`: a bare `--yes` after a failed dry run still acts on the older record while it is inside `Checks wait`, and the exit 1 with its stderr instruction is the only guard; each row still passes the live gate and the tip check. Or make the failed dry run remove the older record where it can. Either way, stop the Motivation's consequence from reading as fixed.
3. Name the record's location in the `write-failed` stderr text, for example `… (the record write failed: <common git dir>/.plot/state/reap-dry-run.json) …`, or name it once in HELP_TEXT beside `recorded=`. An operator told to "fix the cause" needs the path.
4. State whether `recordedBranchVerdict` and `recordedWorktreeVerdict` return `['tip-unread']` alone on a recorded `''`, or push it and continue. Add the reachable test case, a recorded `''` against a live sha, and assert its exact `refusals`. If other refusals can hold beside `tip-unread`, print them after it in the `--yes` row rather than dropping them.
