# Estate juror verdict

Position: amend

Core claims hold against the code; the amendments are small and mostly turn Open Questions into decisions.

## Claims checked (true)

- reconcile.ts:447 sets `slug = ... slugOfBranch(...)`; :454 prints `plot-reap.sh --yes --plan-slug <slug>`. Confirmed. A fallback to the dry-run-then-yes pair already exists in the same ternary (null slug), so the change deletes the `--plan-slug` arm and does not add the pair text.
- reap.ts:1655 resolves the slug with `planPathFor`; :1658 warns `no plan found`. Confirmed.
- reap.ts:1696-1708: `repoIdentityOf` null skips the write, and the `ctx.reapRecord.write(...)` result is discarded; the function then returns 0 after the summary. Confirmed.
- reap.ts:985, :1330, :1485 set `tipSha = tipResolved.ok ? value : ''`. Confirmed (three sites). recorded-reap.ts:86 and :119 compare `check.tipSha !== row.tipSha` with no empty guard, so `'' === ''` passes.
- `stillPrMerged` (recorded-reap.ts:144) is referenced only in recorded-reap.ts and packages/domain/test/recorded-reap.test.ts. Confirmed.

## Findings

1. **Open Question `question-still-merged` is answerable from the code: remove.** `firstBranchRefusal` runs before `recordedBranchVerdict` in the branch kind (reap.ts:1254-1276 asks `ctx.host.prMerged(br)` fresh on every run, including `act-recorded`), and the worktree kind asks at :961. So `--yes` already re-asks the same question and a non-`merged` answer refuses via `no-merged-pr` or `host-unknown`. `stillPrMerged` would be a second ask of the same question. Drop the "wire it" branch of `[decision-still-merged-wired]`, and name the removal of the function and its four tests as the decision. Note `contained in default` rows (bwhy "merged into ...") never read a PR, so the "row recorded as PR merged" recheck has no row to apply to there either.
2. **Open Question `question-plan-branch-map`: answer no, and the code supports it.** The only plan-to-branch resolution lives in the entry (`planPathFor`, plus a file read). `PlanDrift` and the desk readings carry no such map, and the repair is printed for any desk including detached ones. The pair needs nothing new.
3. **Open Question `question-write-exit`: 1.** reap.ts already returns 1 for a refused run; code 2 is the missing-bundle exit in plot-reap.sh. Make this a decision, not a question.
4. **The test file is not new.** `test/reconcile/reap-failed-readings.test.mjs` exists (contract test, "a reading the reaper could not take keeps the desk"). The slice should say it extends that file, and reuse its copied-scripts technique for forcing a failed `resolve`.
5. **`[decision-empty-tip-refuses]` is under-specified for two modes.** `act-scoped` (`--yes --plan-slug`) never reads a record; with `tipSha` `''` the row is not refused by `recordedBranchVerdict`. The plan says refuse "in the dry run and at --yes" but the rule change covers only `act-recorded`. State whether `act-scoped` also refuses `tip-unread` (the entry would need its own check) or relies on `pinTip` returning null (reap.ts:1357 `restore === null`). Also `RecordedRowRefusal` needs `'tip-unread'` added to its union, and the worktree kind's sites :985 versus the claim kind :1485 both need the dry-run keep.
6. **Orphan field after the repair change.** Dropping `slugOfBranch` use leaves `ReapReadings.branchPrefixes` (reconcile.ts:164, :602) and the `branchPrefixes` parameter of `deskFindings` (:412) unused. Say whether the field and its supplier in the scan are removed or left, and remove the stale comment block at reconcile.ts:~441-446 that argues for `--plan-slug`.
7. **"Docs to update" is partly wrong.** The reap help text is in `packages/board/src/server/entry/reap.ts` (~:204), not plot-reap.sh (13-line launcher). That text names `--plan-slug` as the unattended-caller form, not as the reconcile repair, so it may need no edit. Also `skills/plot/scripts/board/plot-reap.mjs` is generated; the slice must not commit it (check-no-bundle-diff).
8. **Siblings: no overlap.** `fleet-state-is-read-whole-and-from-one-home` mentions `reap.ts:343` (`repoIdentityOf`) only as an out-of-scope caller table row; it does not change the null-identity path this plan handles. `an-absent-spawn-contract-blames-no-spawner` is unrelated. A change to `repoIdentityOf` in the sibling would be a trivial rebase.
9. **Changelog line 3 vs. decision.** The changelog says `tip-unread` for "worktree, branch and claim kinds"; the rule names only the two verdict functions (claim shares the branch one). Fine, but say so.

## Buildable?

Yes. Decisions 1, 2, 4 are buildable as written. Decision 3 needs the finding-5 mode answer; decision 5 needs finding 1 resolved to "remove".
