# Correctness juror, round 2

Position: amend

## Evidence kind

Read on `origin/main` at `4f27712ec`: `packages/domain/src/workflows/reconcile.ts`, `packages/board/src/server/entry/reconcile.ts`, `packages/board/src/server/entry/reap.ts`, `packages/domain/src/rules/recorded-reap.ts`, `packages/domain/src/rules/reapable.ts`, `packages/domain/src/adapters/reap-record/reap-record-file.ts`, `packages/domain/src/adapters/refs/refs-git.ts`, `packages/domain/src/adapters/refs/ref-files-fs.ts`, `packages/domain/src/adapters/trees/trees-git.ts`, `packages/domain/src/workflows/unpushed-after-merge.ts`, the two domain tests, `test/reconcile/reap-failed-readings.test.mjs`, `packages/board/test/unit/reap-branch-kind.test.ts` and `reap-worktree-kind.test.ts`, and the three named callers.

Ran, in a scratch detached worktree of `origin/main` (removed afterwards), against the shipped `plot-reap.mjs` bundle and through vitest:

- Case (1): a dry run with `PLOT_REAP_RECORD_HOME` at a regular file exits 0, prints `summary: ... dry_run=1` with no `recorded=` field and writes nothing to stderr. The test fails first as the plan states.
- Case (4) with the plan's seam: a dispatch desk whose HEAD is a symbolic ref to a missing branch, merged per a `gh` stub, run with `--yes --plan-slug`. With the index as it stands, the desk is kept as `uncommitted: A  .gitignore`. With an emptied index and working tree, it is kept as `unpushed commits: unknown`. The desk survives on main in both runs, so the test does not fail first.
- Case (4) in process: `runWorktreeKind` in `act-scoped` mode with the `reap-worktree-kind.test.ts` fixture shape (a desk directory that is not a git repository, `trees.unpushedCommits` answering `[]`). The desk prints `reaped  feature/desk-a  merged into main` and `trees.removeOnly` is called. This seam fails first.
- Case (3) in process: `runBranchKind` with `refs.resolve` answering `failed()` and the host answering merged. The dry run prints `would  feature/x  PR merged (squash)` and records `tipSha: ""`. `act-recorded` with a recorded `''` and `act-scoped` both print `keep  feature/x  could not pin the tip` and delete nothing.

I did not run the domain unit tests; their fails-first claims follow from the code (`'' !== ''` is false at `recorded-reap.ts:94` and `:125`).

## (a) Is the defect stated truly on current origin/main?

- **Repair slug:** true. `reconcile.ts:447` derives the slug, `:449-454` prints `--plan-slug` where it is not `null`, and `reap.ts:1655` resolves it through `planPathFor`. Every cited line matches `4f27712ec`: `:12`, `:16-17`, `:103`, `:164`, `:407`, `:412`, `:440-446`, `:602`, and the board entry's `:316-317` and `:332`. The board entry is the only producer of `branchPrefixes`, and no test sends it.
- **Record write:** true. `reap.ts:1696-1706` skips the write on a `null` identity and discards the `PortResult`; `:1711` returns 0. My case (1) run confirms it.
- **Empty tip:** the code citations are true (`:985`, `:1330`, `:1485`, `:1113`, `:1355`, `:1510`), but the stated consequence overreaches. On main no kind deletes anything on an unreadable tip:
  - Branch and claim kinds: `pinTip` runs after the mode branch in every acting mode, `act-recorded` included (`:1359`, `:1514`). It re-resolves the ref and keeps the row as `could not pin the tip`. The plan says `pinTip` covers branch and claim rows "in `act-scoped` mode". It covers both acting modes.
  - Worktree kind: a HEAD that `git rev-parse` cannot resolve also fails `git rev-list HEAD --not --remotes` (`trees-git.ts:650-656`). `unpushedAfterMerge` then answers `'unknown'`, and `reapProblems` refuses `unpushed-commits` unconditionally (`reapable.ts:172`). The `''` tip therefore passes the live gate only where the HEAD read fails and the unpushed read succeeds in the same run: a transient failure, or a test fixture.
  - What does hold on main: the dry run prints a "would" row and records `tipSha: ""` for a row it could not read. At `--yes` the row is kept, but for a reason that does not name the cause.
- **`stillPrMerged`:** true. `recorded-reap.ts:144` has no production caller, `'pr-not-merged'` at `:48` has no producer, the four tests sit at `recorded-reap.test.ts:111-127`, and the live gate asks `prMerged` at `reap.ts:961`, `:1254` and `:1276`.

## (b) Does the Approach fix it without a new defect?

- `[decision-repair-names-the-pair]`: correct and complete. The pair works for every desk, and the cleanup list matches every orphaned symbol.
- `[decision-record-write-refuses]`: correct. Exit 1 reaches no unattended caller: `plot-reconcile-scan.sh:3364` and `temp-sweep-shell.ts:40` run `--sweep-temp`, which returns at `reap.ts:741-743` before the record write, and `auto-deliver.ts:420` runs `--yes --plan-slug` and ignores the exit code. Existing contract tests match `/dry_run=1/` with `assert.match`, so a trailing `recorded=1` breaks none of them. `recordOutcome` in the domain and printing in the entry keeps the layering rule.
- `[decision-empty-tip-refuses]`: the change is safe and improves the dry run, which stops printing "would" and recording `''`. The recorded-`''` refusal in the two verdicts is defence in depth. Once the entry checks `tipUnread` first, a verdict never sees a live `''`. A recorded `''` against a live sha is already refused as `tip-changed` on main, so the new refusal only changes the reason word. The plan does not say whether a recorded `''` gives `['tip-unread']` alone or `['tip-unread', 'tip-changed']`. The domain test must pin one answer.
- `[decision-act-scoped-worktree]`: the check is harmless, but its stated reason is false. The plan says "the worktree kind is the one place where nothing else catches `''`". The live gate's unpushed read catches every on-disk shape I could build. The check guards only the case where the HEAD read fails and the unpushed read succeeds.
- No new defect found.

## (c) Are the slices and tests sufficient and fails-first?

- Domain tests (`workflows-reconcile.test.ts`, `recorded-reap.test.ts`): fail first by reading. The existing assertion at `:242` changes, and the new prefixed-branch case fails on main.
- Contract case (1): fails first, proved by my run. Case (2) is a regression guard and does not need to fail first.
- Contract case (3): only its dry-run half fails first. "Kept at `--yes` (fails before: the row is recorded and acted on)" is false: `pinTip` keeps the branch on main, which my run shows. The seam plan is also misplaced. A contract test spawns the bundle, so it cannot reach a `Context` override. The in-process seam already exists: `packages/board/test/unit/reap-branch-kind.test.ts` builds a `Context` whose `refs.resolve` answers `failed()`. No new override is needed.
- Contract case (4): does not fail first with its named seam, as my run shows (kept as `uncommitted`, or as `unpushed commits: unknown`). The real seam is in process: `runWorktreeKind` with the `reap-worktree-kind.test.ts` fixture, a desk directory that is not a git repository, `trees.unpushedCommits` answering `[]`, and mode `act-scoped`. On main this removes the desk, which my run shows.
- The question in the brief, "does `refs-git.ts` resolve read files first": yes, at `:730-731`. `ref-files-fs.ts:215-220` answers `failed` for a plain name that no ref holds and `unaskable` for a dangling symbolic chain, so a missing-branch HEAD reaches `git rev-parse` and fails there. The resolve does fail for that worktree, but the same HEAD fails `rev-list`, and that refusal keeps the desk first.

## (d) Round-1 amendments

- 1, 2, 3, 6, 7, 8, 10, 11, 12 and 13: applied correctly. The citations match `4f27712ec`. Amendment 8 named `ReapReadings.branchPrefixes`, and the plan names the correct `ReconcileReadings.branchPrefixes`.
- 4: applied. `tipUnread` and its three call sites before `counters.rows.push` are named.
- 5: applied as a decision, but on a false premise. See (b): the live gate already keeps an unresolvable desk on disk, and `pinTip` covers branch and claim rows in `act-recorded` as well as `act-scoped`.
- 9: applied wrongly. Seam (4) does not fail first. Seam (3) proposes a `Context` override for a spawned test that cannot receive one, while an in-process seam with that exact shape already exists. The `--yes` half of case (3) passes on main.
- Disagreement 1: decided. The decision text says nothing else catches `''` in the worktree kind, and that is false (`reapable.ts:172` via `trees-git.ts:650`). Disagreements 2, 3 and 4: settled correctly.
- Shared blind spot "no juror ran a test": this juror ran cases (1), (3) and (4). Case (1) holds, and cases (3) and (4) do not as written.

## (e) Amendments still needed before approval

1. Restate the LOW empty-tip finding in Motivation: on main no kind deletes on an unreadable tip. `pinTip` keeps branch and claim rows in both acting modes (`reap.ts:1359`, `:1514`), and the worktree kind's unpushed read fails with the HEAD read (`trees-git.ts:650`, `reapable.ts:172`). What the slice fixes is the dry run's "would" row and its recorded `''`, the `--yes` reason text, and the verdict rule's latent hole.
2. Correct `[decision-act-scoped-worktree]` and `[question-act-scoped-empty-tip]`: `pinTip` covers branch and claim rows in `act-recorded` too, and the worktree check is defence in depth for a HEAD read that fails while the unpushed read succeeds. Keep the check and drop "nothing else catches `''`".
3. Move test case (4) to `packages/board/test/unit/reap-worktree-kind.test.ts`: `runWorktreeKind` in `act-scoped` mode, a desk directory that is not a git repository, `trees.unpushedCommits` answering `[]`. Assert `keep ... tip-unread` and that `trees.removeOnly` is not called. Drop the missing-branch HEAD seam, which does not fail first.
4. Move test case (3) to `packages/board/test/unit/reap-branch-kind.test.ts`, using its existing `refs.resolve: async () => failed()` context and a host answering merged: in the dry run, assert `keep ... tip-unread` and no row in `rows`. State that only the dry-run assertion fails first. At `--yes`, assert the `tip-unread` text, which replaces `could not pin the tip`. Add the same pair for the claim kind. Remove the "resolve override to the reap entry's Context" clause.
5. State in `[decision-empty-tip-refuses]` whether a recorded `''` against a live sha gives `['tip-unread']` alone or `['tip-unread', 'tip-changed']`, and make the domain test assert that exact array. Also name the reachable input, a recorded `''` against a live sha, beside the `''`-equals-`''` input.
6. Narrow the Changelog line: "A tip that cannot be read is no longer shown or recorded as a "would" row in the dry run, and every mode names it `tip-unread`". At `--yes` this changes the reason text and not the outcome.
