# Panel round 2: reap-refuses-what-it-cannot-read

## Reconcile

`unanimous	amend	r2-correctness,r2-operator,r2-factory-fit`

All three verdict files passed `plot-panel.mjs check Position proceed,amend,reject` on the first run. No juror was sent back. The subject is the plan at `5e5aa0b88`, amended from round 1, read against `origin/main` at `4f27712ec`.

## Jurors

| Lens | Position | Evidence kind |
|------|----------|---------------|
| r2-correctness | amend | Read origin/main and ran checks in a scratch worktree: the shipped `plot-reap` bundle for test cases (1) and (4), and scratch vitest cases of `runBranchKind` and `runWorktreeKind`. Did not run the domain unit tests. |
| r2-operator | amend | Read the plan, the panel files and origin/main, and ran `git grep` for callers and tests. Ran no tests. |
| r2-factory-fit | amend | Read the same files, ran `git grep`, `gh pr list` with a changed-file filter, and one temp-repo git experiment on an unborn desk HEAD. Ran no test suite. |

This round closes round 1's blind spot in part: correctness ran cases (1), (3) and (4), and factory-fit ran the case (4) git shape. Case (1) holds as fails-first. Cases (3) and (4) do not hold as written.

## Agreement

- All four defects still hold on `4f27712ec`, and the repair, record-write and `stillPrMerged` citations are true.
- Round-1 amendments 1, 2, 3, 6, 7, 8, 10, 11, 12 and 13 are applied correctly. Amendment 8's type name is corrected from `ReapReadings` to `ReconcileReadings`.
- The four round-1 disagreements are each settled with a reason.
- No open PR or plan PR touches `reap.ts`, `recorded-reap.ts`, `workflows/reconcile.ts`, `entry/reconcile.ts` or `reap-failed-readings.test.mjs`. One branch is the right size.
- The exit 1 reaches no unattended caller, and the `recorded=` field at the end of the `summary:` line breaks no existing `dry_run=1` assertion.
- The plan does not say whether a recorded `''` gives `['tip-unread']` alone or beside `tip-changed`, and it does not state that `'tip-unread'` joins `RecordedRowRefusal`. Its domain test pairs a recorded `''` with a live `''`, which the entry check makes unreachable at `--yes`. The reachable input is a recorded `''` against a live sha.

## Disagreements

1. **Amendment 9, the test seams.** Correctness and factory-fit find it applied wrongly. Case (4), a desk HEAD that names a missing branch, passes before the change: the desk is already kept as uncommitted or as `unpushed-commits: unknown` (both jurors, one by a bundle run and one by a git experiment). Case (3)'s `Context` override cannot reach the entry from a spawned `.mjs` test, and its `--yes` half passes on main. The operator lens reads the seams as applied and does not test them. The operator view loses: two jurors ran the cases and the operator read them.
2. **The premise of the worktree check (amendment 5).** Correctness: `[decision-act-scoped-worktree]` says nothing else catches `''` in the worktree kind, and that is false through the real adapters, because `trees-git.ts:650` fails with the HEAD read and `reapable.ts:172` keeps the desk first. `pinTip` also covers branch and claim rows in `act-recorded`, not only in `act-scoped`. Factory-fit agrees on the adapter path and keeps the check as a guard for two HEAD reads that disagree. Operator accepts the decision as written. All three keep the check; only its stated reason must change.
3. **What the empty-tip fix changes at `--yes`.** Correctness: on main no kind deletes on an unreadable tip, so the slice fixes the dry run's "would" row and recorded `''`, the `--yes` reason text and the verdict's latent hole, and the Changelog must narrow. The other lenses do not contradict this; they do not test the acting paths.
4. **Operator wording.** Only the operator lens asks for a next action on both `tip-unread` rows, for the record path in the `write-failed` text, and for a Kept-behaviour line that a bare `--yes` after a failed dry run still acts on the older record inside `Checks wait`. The other lenses do not look at wording.

## Shared blind spot

- No juror ran the domain unit tests or the reconcile test. The fails-first claims for `recorded-reap.test.ts` and `workflows-reconcile.test.ts` remain readings.
- All three lenses read the change through the `plot-reap` entry. None asks whether a `tipUnread` check placed before the mode branch changes the order of existing keep reasons that the dry run prints, for example `--max N reached` against `tip-unread` for the same row.

## Amendments

1. Restate the LOW empty-tip finding in Motivation: on main no kind deletes on an unreadable tip. `pinTip` keeps branch and claim rows in both acting modes (`reap.ts:1359`, `:1514`), and the worktree kind's unpushed read fails with the HEAD read (`trees-git.ts:650`, `reapable.ts:172`). The slice fixes the dry run's "would" row and its recorded `''`, the `--yes` reason text and the verdict rule's latent hole.
2. Correct `[decision-act-scoped-worktree]` and `[question-act-scoped-empty-tip]`: `pinTip` covers branch and claim rows in `act-recorded` too, and the worktree check guards a HEAD read that fails while the unpushed read succeeds. Keep the check and drop "nothing else catches `''`".
3. Narrow the Changelog line: a tip that cannot be read is no longer shown or recorded as a "would" row in the dry run, and every mode names it `tip-unread`; at `--yes` this changes the reason text and not the outcome.
4. Move test case (4) to `packages/board/test/unit/reap-worktree-kind.test.ts`: `runWorktreeKind` in `act-scoped` mode on a non-repository desk with a clean `Trees` fixture, asserting `keep ... tip-unread` and no `removeOnly` call. Drop the missing-branch HEAD seam. Name the change to that file's positive `would` assertions at `:88`, `:120` and `:147`, whose desks need a readable tip.
5. Move test case (3) to `packages/board/test/unit/reap-branch-kind.test.ts`, whose context answers `refs.resolve` with `failed()` (`:37`): a dry-run case (kept, `tip-unread`, not in `rows`) and an `act-recorded` case. State that only the dry-run assertion fails first. Drop the `Context` override clause. Add one claim-kind case and state how it reaches `runClaimKind` (export it, or name a `run`-level fixture).
6. State that `'tip-unread'` joins `RecordedRowRefusal`, and whether a recorded `''` gives `['tip-unread']` alone or beside `tip-changed`. Assert the exact array, with the reachable input of a recorded `''` against a live sha.
7. State in case (1) that the test reads the exit code and stderr with `spawnSync`, because the file's `runReap` helper throws on a non-zero exit.
8. Give both `tip-unread` rows a next action (check the ref for a live read; run `plot-reap --dry-run` again for a recorded read), and name the record's path in the `write-failed` stderr text or in `HELP_TEXT`.
9. Add to `### Kept behaviour`: a bare `--yes` after a failed dry run still acts on the older record inside `Checks wait`, guarded only by the exit 1 and its stderr instruction and by each row's live gate and tip check.
