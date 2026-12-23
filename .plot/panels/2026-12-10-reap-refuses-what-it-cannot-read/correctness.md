# Correctness juror

Position: amend

## Evidence

Read on `origin/main` at `f2cf27e5f` (the plan cites `13bfe341f`): `packages/domain/src/workflows/reconcile.ts` (:12, :102-115, :164, :405-470, :602), `packages/domain/src/rules/recorded-reap.ts` (whole file), `packages/domain/src/ports/reap-record.ts`, `packages/board/src/server/entry/reap.ts` (:181-210, :344, :370-387, :940-1145, :1240-1380, :1470-1530, :1620-1750), `packages/domain/test/workflows-reconcile.test.ts:225-250`, `skills/plot/scripts/plot-reap.sh`, and `git grep` for `stillPrMerged`, `RecordedRowRefusal`, `plot-reap` callers in `packages/fleet` and `skills/`. Ran no tests; every claim below is a code reading.

## (a) Is the defect stated truly?

Mostly yes. All four findings hold on current main. `reconcile.ts:447` derives the slug from the branch and `:452` prints `--plan-slug <slug>`, while `reap.ts:1655` resolves it with `planPathFor` over plan files. `reap.ts:1696-1706` skips the write on a `null` identity and discards the write's `PortResult`, then `:1711` returns 0. `reap.ts:985`, `:1330` and `:1485` map a failed read to `''`, and `recorded-reap.ts:94` and `:125` compare `''` to `''` as equal. `stillPrMerged` (`recorded-reap.ts:144`) has only test callers.

Two statements are wrong. First, the repair falls back to the pair when the slug is `null` (`reconcile.ts:449-453`), so the defect holds only for a branch under a configured prefix whose slug differs from its plan's slug (Open Point `[question-repair-motivation]` is right and still unresolved in the text). Second, `[question-write-exit]` says 1 is "the code the entry already uses for a refused run". The entry returns only 0 and 2: argument errors and setup failures return 2 (`:1636`, `:1733`, `:1743`), and a refused `--yes` with no record (`act-none`) returns 0 (`:1711`). Exit 1 is therefore a new code, which is acceptable but must be stated as new.

## (b) Does the Approach fix it without a new defect?

The repair change and `recordOutcome` fix their findings. Removing `stillPrMerged` is correct: the live gate asks the host fresh in every mode, at `reap.ts:961` for the worktree kind and `:1254` for the branch kind, and `firstBranchRefusal` (`:1276`) takes that answer before the recorded verdict runs. A wired `stillPrMerged` would ask a second identical question.

The empty-tip design has a gap. `recordedBranchVerdict` and `recordedWorktreeVerdict` run only in `act-recorded` mode (`:1052`, `:1332`, `:1487`). In the dry run the entry pushes the row at `:1113`, `:1355` and `:1510` with no rule call, so "the entry keeps passing `''` and the rule decides" does not cover the dry run. A domain predicate must run before each push, or the entry decides, which contradicts the Approach and the layering rule's "no domain behaviour outside the domain".

In `act-scoped` mode (`--yes --plan-slug`, used unattended by `auto-deliver.ts`), the branch and claim kinds are safe: `pinTip` (`:380`) resolves `refs/heads/<branch>` and keeps the branch on failure. The worktree kind is not covered: it removes a desk with an unread HEAD and calls `pinTip` only for a given-up branch (`:1138`). The Changelog line "refuses the row with `tip-unread`, in the dry run and at `--yes`, for the worktree, branch and claim kinds" therefore overclaims for `act-scoped` worktrees.

The pair repair widens what one repair line does: `--yes` acts on every row the dry run recorded, not only the reported desk. The operator sees the dry run first, so the risk is small, but the plan must state it as accepted.

The cleanup is incomplete. Dropping `slugOfBranch` orphans `ReapReadings.branchPrefixes` (`reconcile.ts:164`), the `deskFindings` parameter (`:412`), `DEFAULT_BRANCH_PREFIXES` at `:602`, the comment at `:440-446`, and possibly the `:12` import. `[question-branch-prefixes-orphan]` is open.

## (c) Are the slices and tests sufficient and fails-first?

The reconcile test fails before the change: `slugOfBranch('bug/deliver-reads-…', prefixes)` returns the branch slug and prints `--plan-slug`. The existing test at `workflows-reconcile.test.ts:238-243` asserts `--plan-slug one`, so it fails after the change and must be rewritten. The plan does not name that. The rule tests for `tip-unread` and `recordOutcome` fail first, because neither the refusal nor the function exists. The entry test in `test/reconcile/reap-failed-readings.test.mjs` (the file exists) is fails-first for exit 1 and for a branch kept with `tip-unread`. It covers no worktree row with an unread HEAD and no `act-scoped` run. The plan names no seam that forces one branch's `resolve` to fail.

## (d) Amendments before approval

1. Rewrite the repair finding in Motivation: the defect holds only for a prefixed branch whose branch slug differs from its plan's slug, because the null-slug case already prints the pair.
2. Correct `[question-write-exit]`: the entry uses 0 and 2 today, and a refused `--yes` returns 0. Choose 1 as a new code and close the question. Close `[question-dry-run-callers]`: the only programmatic caller found, `auto-deliver.ts`, runs `--yes --plan-slug` and never `--dry-run`.
3. Close `[question-still-merged]` as remove, citing `reap.ts:961`, `:1254` and `:1276`. Delete the wire-it branch of `[decision-still-merged-wired]` and its Changelog alternative.
4. Name the domain function that decides the dry run's `tip-unread` keep row (for example a `tipUnreadable(tipSha)` rule in `recorded-reap.ts`). Name the three call sites before `counters.rows.push` at `reap.ts:1113`, `:1355` and `:1510`.
5. Do one of two things for the worktree kind in `act-scoped` mode: add the same `tip-unread` refusal there, or narrow the Changelog to the dry run and `act-recorded`. State that `pinTip` already covers branch and claim rows in `act-scoped`.
6. List the reconcile cleanup in the slice's `builds:`: `branchPrefixes` at `:164`, the `deskFindings` parameter, `:602`, the `:440-446` comment and the `:12` import where unused. Name the rewrite of the test at `workflows-reconcile.test.ts:238-243`.
7. Add the `act-scoped` worktree case to the entry test, and name the seam that fails one branch's tip read and the record write (`[question-test-seams]`).
8. State as accepted that the pair repair's `--yes` acts on the whole record, not only the reported desk.
9. Move the Docs line from `plot-reap.sh` to `HELP_TEXT` in `reap.ts:181-210` (the shell launcher holds no `--plan-slug` text). Name the changeset.

None of the Open Points is resolved in the plan body. Amendments 1 to 9 close all of them except `[question-kept-behaviour]` and `[question-refusal-consumers]`. The second needs no change: no production code outside `recorded-reap.ts` names `RecordedRowRefusal`, and `reap.ts` only joins the refusals into a string.
