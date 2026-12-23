# Factory-fit juror, round 2

Position: amend

Evidence kind: read the plan at `5e5aa0b88`, the round-1 panel file, and on `origin/main` `4f27712ec`: `reap.ts` (`:312`, `:344-349`, `:380-385`, `:955-1145`, `:1250-1360`, `:1480-1515`, `:1630-1711`), `recorded-reap.ts`, `recorded-reap.test.ts`, `workflows/reconcile.ts`, `entry/reconcile.ts`, `workflows-reconcile.test.ts`, `reap-record-file.ts`, `trees-git.ts`, `refs-git.ts`, `unpushed-after-merge.ts`, `rules/reapable.ts`, `test/reconcile/reap-failed-readings.test.mjs`, and the unit tests `packages/board/test/unit/reap-worktree-kind.test.ts`, `reap-branch-kind.test.ts` and `reap-given-up-desk.test.ts`. Ran `git grep` for every consumer of `branchPrefixes`, `dry_run=1`, `--plan-slug` and `PLOT_REAP_RECORD_HOME`; ran `gh pr list --state open` with a changed-file filter over the five named files; ran one git experiment in a temp repo (a worktree whose HEAD names a missing branch). Ran no test suite: no worktree here has `node_modules`.

## (a) The defect on current origin/main

All four defects hold at `4f27712ec`, and every line number the plan cites matches: `reconcile.ts:447`, `:449-454`; `reap.ts:985`, `:1330`, `:1485`, `:1051`, `:1113`, `:1355`, `:1510`, `:1658`, `:1698`, `:1711`; `recorded-reap.ts:48`, `:94`, `:125`, `:144`. `branchPrefixes` has no producer upstream of `readingsFrom`: no shell script sends the key, so removing the read orphans nothing. The worktree half of the third defect is narrower than the Motivation says, see (c).

## (b) The Approach

The Approach fixes the stated defects. One consequence is unstated: `tipUnread` before the mode branch turns every existing unit test that reaps a desk with no readable HEAD into a `tip-unread` keep, see (c) item 2. That change is correct behaviour, but the slice must own it.

The plan says the verdict rules "refuse `tip-unread`" and does not say to add `'tip-unread'` to `RecordedRowRefusal`, or whether a recorded `''` against a live sha pushes `tip-unread` alone or `tip-unread` and `tip-changed`. An agent can answer both; the plan should state them so the `--yes` row text ("a verdict whose refusals hold `tip-unread`") has one reading.

## (c) Slices and tests

One branch is the right size: four source files, three or four test files, one changeset. The order inside the slice does not matter. No open question blocks. The test seams are where an unattended agent stops.

1. **Case (4) cannot fail first through its named seam.** A worktree whose HEAD is a symbolic ref to a missing branch is already kept on `main` by the live gate, before the mode branch. Ran in a temp repo: `git status --porcelain` in that desk prints `A  f` (the index still holds the files), so `desk_dirt` reports `uncommitted-changes`; and `git rev-list HEAD --not --remotes` (`trees-git.ts:653`) fails on the same unborn HEAD, so `unpushedAfterMerge` answers `'unknown'` and `reapProblems` refuses `unpushed-commits: unknown` (`reapable.ts:172-173`). The test passes before the change, and the agent faces "my fails-first test does not fail" — a PLOT-BLOCKED-shaped judgement call. Through the real adapters the worktree tip read fails only where the two HEAD reads disagree, so the contract test cannot reach it.
2. **The working seam for the worktree kind already exists, and the plan does not name it.** `packages/board/test/unit/reap-worktree-kind.test.ts` builds each desk as a plain `mkdtempSync` directory (`:18-20`) with fixture `Trees` that answer clean and unpushed `[]`. The worktree kind reads HEAD through an inline `refsGit({ repoRoot: tree.path })` (`reap.ts:984`), not through `ctx.refs`, so in that file every desk's `tipSha` is `''` today. Two consequences: (i) `runWorktreeKind` called there with `{ kind: 'act-scoped', branches: new Set(['feature/desk-a']) }` and a `removeOnly` fixture is the fails-first test for `[decision-act-scoped-worktree]` (before: the desk is removed; after: `tip-unread`); (ii) the three positive assertions `toContain('would')` at `:88`, `:120` and `:147` turn into `tip-unread` keeps after the change and fail. The slice must make that file's desk a real git repository with one commit (or give it a readable HEAD) and say so in `builds:`/`tests:`.
3. **Case (3) names a seam that cannot reach the code from a `.mjs` contract test, and ignores the one that exists.** `reap-failed-readings.test.mjs` spawns `plot-reap.sh`, which runs the shipped bundle, so "a resolve override to the reap entry's Context" is not reachable from it. `packages/board/test/unit/reap-branch-kind.test.ts:37` already builds a `Context` whose `refs.resolve` answers `failed()`; a branch that passes the live gate there (`contains` answering `yes`) gives the fails-first dry-run and `act-recorded` cases with no new seam. The plan should move case (3) to that file and drop the conditional "if no on-disk shape fails the reader".
4. **No test covers the claim kind.** The Changelog claims `tip-unread` for the claim kind, and `reap.ts:1485` reads the tip the same way, but `runClaimKind` is not exported (`reap.ts` exports `runWorktreeKind`, `runBranchKind`, `runDirtyKind`, `run`). The slice must export it, or reach it through `run` with a fixture `Context`, and add one claim case.
5. Cases (1) and (2) are sound. `PLOT_REAP_RECORD_HOME` (`reap-record-file.ts:14`) at a regular file makes `mkdir` fail and the write answer `failed()`. Case (1) cannot use the file's `runReap` helper as written, because `execFileSync` throws on exit 1; the agent needs `spawnSync` to read the exit code and stderr. The `no-repo-identity` arm is unreachable from the entry in a test (`repoIdentityOf` reads `--git-common-dir`, and the entry already refused a non-repository at `:1740`), so its only test is the domain test of `recordOutcome`, which the plan names. The two contract tests that read the summary line (`reap-log.test.mjs:305`, `reap-manifest.test.mjs:349`) match `/dry_run=1/` unanchored, so a trailing `recorded=1` keeps them green.

Collisions: none. Of 16 open PRs, none changes `reap.ts`, `recorded-reap.ts`, `workflows/reconcile.ts`, `entry/reconcile.ts`, `reap-failed-readings.test.mjs`, `workflows-reconcile.test.ts` or `recorded-reap.test.ts`. The open plan PRs #4105-#4112 name none of these files; #4110 names only `known-pr.ts`.

## (d) Round-1 amendments

- 1 (Motivation, verified commit): applied correctly; `4f27712ec`, `:449-454`.
- 2 (remove `stillPrMerged`, `'pr-not-merged'`): applied correctly.
- 3 (exit 1 as a new code, callers, no plan-branch map): applied correctly; the caller lines `plot-reconcile-scan.sh:3364` and `temp-sweep-shell.ts:40` match.
- 4 (name the dry-run function and call sites): applied; `tipUnread` placed before the mode branch, which covers the push sites and more.
- 5 (decide the `act-scoped` worktree path): decided correctly in the Approach; its test, case (4), is not fails-first (c.1).
- 6 (`recorded=` field, stderr next action, "would" rows): applied correctly.
- 7 (own `--yes` row text): applied; the union member is implied, not stated (b).
- 8 (reconcile cleanup, rewrite `:238-243`): applied correctly, and the type name is corrected to `ReconcileReadings`.
- 9 (test seams): applied wrongly. Case (4)'s seam passes before the change (c.1), case (3)'s seam cannot reach the entry from the named file (c.3), the existing unit-test seams go unnamed (c.2, c.3), and no claim case exists (c.4).
- 10 (HELP_TEXT, changeset, bundle): applied correctly.
- 11 (`RecordedRowRefusal`): applied correctly.
- 12 (Kept behaviour): applied correctly.
- 13 (tick Open Points): applied; `[question-test-seams]` is ticked on the seams that (c) shows do not hold.
- Disagreements 1-4: each is settled in the plan with its reason named.

## (e) Amendments before approval

1. Replace case (4) with a unit test in `packages/board/test/unit/reap-worktree-kind.test.ts`: `runWorktreeKind` in `act-scoped` mode on that file's non-repository desk (HEAD unread, fixture `Trees` clean, a `removeOnly` fixture), which removes the desk before the change and keeps it with `tip-unread` after. State in Motivation that through the real adapters an unreadable desk HEAD is already kept by `unpushed-commits: unknown`, so the worktree check guards the case where the two HEAD reads disagree.
2. Name in `builds:`/`tests:` the change to `reap-worktree-kind.test.ts`: the desk becomes a git repository with one commit, so the positive `would` assertions at `:88`, `:120` and `:147` keep a readable tip.
3. Move case (3) to `packages/board/test/unit/reap-branch-kind.test.ts`, whose `ctxFor` already answers `refs.resolve` with `failed()` (`:37`): one dry-run case (kept, `tip-unread`, not in `counters.rows`) and one `act-recorded` case. Drop the conditional new override.
4. Add one claim-kind `tip-unread` case, and state in `builds:` that `runClaimKind` is exported for it (or name the `run`-level fixture that reaches it).
5. State that `'tip-unread'` joins `RecordedRowRefusal`, and whether a recorded `''` pushes `tip-unread` in place of `tip-changed` or beside it.
6. State in case (1) that the test reads the exit code and stderr with `spawnSync`, because the file's `runReap` helper throws on a non-zero exit.
