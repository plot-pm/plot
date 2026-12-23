# Panel round 1: reap-refuses-what-it-cannot-read

## Reconcile

`unanimous	amend	correctness,operator,factory-fit`

All three verdict files passed `plot-panel.mjs check Position proceed,amend,reject` on the first run. No juror was sent back.

## Jurors

| Lens | Position | Evidence kind |
|------|----------|---------------|
| correctness | amend | Read origin/main `f2cf27e5f` (`reconcile.ts`, `recorded-reap.ts`, `ports/reap-record.ts`, `reap.ts`, `workflows-reconcile.test.ts`, `plot-reap.sh`) and ran `git grep`. Ran no tests. |
| operator | amend | Read the plan and `reap.ts`, `recorded-reap.ts`, `reconcile.ts` on origin/main and ran `git grep` for callers. Ran no tests. |
| factory-fit | amend | Read the same files, ran `git grep` for callers and refusal types, and ran `gh pr list` and an open-PR file filter. Ran no tests. |

All three positions come from reading code. No juror executed a test, so no claim below is proved fails-first by a run.

## Agreement

- All four defects hold on origin/main `f2cf27e5f`. The plan cites `13bfe341f`.
- The repair defect is overstated. `reconcile.ts:449-453` already prints the dry-run-then-yes pair for a null slug, so the defect holds only for a prefixed branch whose plan slug differs.
- `stillPrMerged` is dead. The live gate asks the host fresh in every mode (`reap.ts:961`, `:1254`/`:1256`, `:1276`), so the slice removes the function. The wire-it branch must go.
- In dry-run mode no rule decides the `tip-unread` keep row, because the verdict rules run only in `act-recorded` (`reap.ts:1052`, `:1332`, `:1487`). The plan must name the domain function and the three call sites before `counters.rows.push` (`:1113`, `:1355`, `:1510`).
- None of the round-1 Open Points is resolved in the plan body. The body is unchanged since that round.
- One branch is the right size. No open PR or plan touches `reap.ts`, `recorded-reap.ts` or `workflows/reconcile.ts`.
- Exit 1 for a failed record write reaches no unattended caller. `plot-reconcile-scan.sh:3364` runs `--sweep-temp`, and `auto-deliver.ts` runs `--yes --plan-slug`.

## Disagreements

1. **Worktree kind under `--yes --plan-slug`.** Correctness: `pinTip` covers branch and claim rows, but the worktree kind removes a desk whose HEAD read failed, so the Changelog claim "for the worktree, branch and claim kinds" overclaims. Operator: `act-scoped` is safe as it stands, so close the question and add no second check. Factory-fit asks the plan to decide. The panel does not settle this. The author must read `reap.ts:1138` and choose between a `tip-unread` refusal for that worktree path and a narrower Changelog.
2. **Exit code 1.** Correctness: the entry returns only 0 and 2 today, and a refused `--yes` returns 0, so 1 is a new code and `[question-write-exit]` states its reason falsely. Operator and factory-fit accept 1 and do not check the claimed precedent. The value 1 is acceptable to all three. The stated reason must change.
3. **Consumers of the refusal union.** Correctness: no production code outside `recorded-reap.ts` names `RecordedRowRefusal`, and `reap.ts` only joins the refusals into a string. Factory-fit: the entry's reason switch consumes it, and the type `RecordedRefusal` that the Open Point names does not exist. Both agree that no change is needed beyond correcting the type name. They differ on whether the entry counts as a consumer.
4. **What the operator sees on a failed write.** Only the operator lens raises it. stdout still looks like a complete dry run, and the stderr warning names no next action. The other lenses do not contradict this. They do not look at output wording.

## Shared blind spot

- No juror ran a test. The fails-first claims for all three test files are readings. Before approval, an implementer or a later round must run each named test on main and show that it fails.
- No juror took up `[question-one-tip-read]`: whether one `readTip` that cannot return `''` replaces the empty check in two verdict functions, the dry-run call sites and the `act-scoped` worktree path. Disagreement 1 and the dry-run gap each come from `''` reaching code that does not check it. A single reader would close both, so this question is now more urgent than in round 1.
- Only correctness notes that the pair repair's `--yes` acts on every recorded row and not only the reported desk.

## Amendments

1. Rewrite the repair bullet in Motivation: the defect holds only for a prefixed branch whose branch slug differs from its plan slug. Cite `reconcile.ts:449-453`, and update the verified commit to the current main.
2. Close `[question-still-merged]` as remove, citing `reap.ts:961`, `:1256` and `:1276`. Delete the wire-it branch of `[decision-still-merged-wired]` and of its Changelog line. Add the removal of `'pr-not-merged'` from `RecordedRowRefusal` (`recorded-reap.ts:48`) to the slice.
3. Close `[question-write-exit]` as 1, and state that 1 is a new exit code. The entry returns 0 or 2 today. Close `[question-dry-run-callers]` with the caller list (`plot-reconcile-scan.sh:3364` `--sweep-temp`, `auto-deliver.ts` `--yes --plan-slug`). Close `[question-plan-branch-map]` as no.
4. Name the domain function that decides the dry run's `tip-unread` keep row, for example `tipUnreadable` in `recorded-reap.ts` or a single `readTip` (see the blind spot). Name its call sites before `counters.rows.push` at `reap.ts:1113`, `:1355` and `:1510`, and count the row as kept.
5. Decide the `--yes --plan-slug` worktree path (disagreement 1): add a `tip-unread` refusal there, or narrow the Changelog to the dry run and `act-recorded`. State that `pinTip` already covers branch and claim rows.
6. Give the record outcome a stdout fact, for example `recorded=0|1` in the `summary:` line. End the stderr warning with the cause and the next action: do not run `--yes`, fix the cause, then run `--dry-run` again. Make the Changelog and the Approach agree on whether "would" rows still print.
7. Print `tip-unread` at `--yes` as its own row text, not under the `not in the recorded dry run:` prefix.
8. Add the reconcile cleanup to `builds:`: `ReapReadings.branchPrefixes` (`reconcile.ts:164`), the `deskFindings` parameter, `DEFAULT_BRANCH_PREFIXES` (`:602`) where unused, the comment at `:440-446` and the `:12` import. Name the rewrite of the existing test at `workflows-reconcile.test.ts:238-243`, which asserts `--plan-slug one`.
9. Name the test seams in `tests:`: extend `test/reconcile/reap-failed-readings.test.mjs`, and say how it forces a failed record write and a failed tip read for one branch. Add a worktree row with an unread HEAD and an `act-scoped` case.
10. Move the Docs line from `plot-reap.sh` to `HELP_TEXT` in `reap.ts:181-210`. Name a patch changeset for `plot`. State that the generated bundle stays uncommitted.
11. Correct `[question-refusal-consumers]`: the union is `RecordedRowRefusal`, not `RecordedRefusal`. Close the point with its one consumer, the entry's joined reason string.
12. Add a `### Kept behaviour` list: the null-slug pair fallback, the `tip-changed`, `now-checked-out` and `default-branch` refusals, and the `no plan found` warning at `reap.ts:1658` with its exit 0. State as accepted that the pair repair's `--yes` acts on the whole record.
13. Tick each Open Point that the amendments above close.
