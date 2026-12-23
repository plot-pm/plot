# Factory-fit verdict

Position: amend

Lens: factory-fit. Can an unattended fleet agent implement the one slice from the plan alone, in one PR, without stopping on an ambiguity?

## (a) Defect stated truly

Yes. The plan was verified at `13bfe341f`; `git diff --stat 13bfe341f origin/main` over `registry.ts`, `drop.ts`, `drop.test.ts` and `desk-manifest.ts` is empty, so the findings hold on `origin/main` at `f2cf27e5f`.

- `packages/board/src/server/drop.ts:162-171` matches with `list.find((wt) => wt.path === entry.worktree)` and falls back to `entry.branch`. The docblock at `:155-160` states the "without that module's realpath fallback" reason. Confirmed.
- `packages/fleet/src/shared/registry.ts:895-898` holds `branchOf`: `deskBranches.get(entry.worktree) ?? deskBranches.get(realpathOrUndefined(entry.worktree) ?? '') ?? entry.branch`. The map is keyed by the listed path only (`:872`). Confirmed, but the plan cites `:903-906`, which is wrong by eight lines.
- `classifyState` (`drop.ts:213-246`) asks `deskBranchMerged(await prIndex(), branch)` with the resolved branch, so an empty `entry.branch` reads not-merged and the `waiting` state stands. Confirmed.
- LOW: the `drop()` helper forwards `worktrees` only when set (`drop.test.ts:138`), and `handleDrop` defaults to `gitWorktrees(opts.repoRoot)` (`drop.ts:312`). Confirmed.
- Production orientation: `packages/fleet/test/unit/registry.test.ts:1062` asserts that `gitWorktrees` answers `fs.realpathSync(main)`, so git lists the real form. The realistic case is a manifest in the symlinked form (`os.tmpdir()` on macOS) and a real listed path. The drop misses that case; the registry already catches it through its manifest-side realpath. The plan's Effect bullet describes exactly this case, so the defect statement is right. The swapped orientation (real manifest, symlinked listing) is a test-only hardening.

## (b) Approach without a new defect

The rule itself is sound and fits the Layering Rule: a pure domain arrow function over values, with `fs.realpathSync` on the caller's side, the same split `deskManifest` uses (`desk-manifest.ts:42-57`, `ManifestReading.worktreeReal`). The `./rules/*` export map (`packages/domain/package.json:15`) means the new file needs no packaging change.

One instruction cannot be executed as written. `[decision-one-resolver]` says "the registry exports the readings it already builds so the drop does not build a second set". Those readings are local variables inside `readRegistry` (`registry.ts:852-873`, `manifestReadings` and `deskBranches`). The drop never calls `readRegistry`; it reads one manifest (`drop.ts:291`) and calls its own lister (`drop.ts:312`). No export of "the readings" can reach it. The drop must build its own reading from its own listing. And `realpathOrUndefined` is a private function (`registry.ts:432`), so the drop has no shared way to take the resolved forms. An unattended agent will either stop here or invent a shape. The plan must name the shape: export `realpathOrUndefined` (or one small helper that turns a `WorktreeInfo[]` plus a desk path into the rule's input) from `registry.ts`, and have both `branchOf` and `resolveCheckedOutBranch` build that input through it.

No other new defect found. The rule keeps the fallback to the manifest's branch on an empty listed branch and on no match, which preserves the current behaviour of both callers.

## (c) Slices and tests

Sizing is right: one new domain file with its test, two call-site edits, three test files. One PR. No ordering problem, since there is one slice. No collision with the open plans: `gh pr list --search "Plan:" --state open` lists #3943, #3994 and #4104 to #4112; none of the plans I checked (#4104, #4107, #4110, #4111) names `drop.ts`, `registry.ts`, `drop.test.ts` or `branchOf`.

Test gaps an agent would hit:

- The fleet test is named only as "packages/fleet test over `readRegistry`". The file is `packages/fleet/test/unit/registry.test.ts`. `branchOf` is not exported, so the test needs an observable. The plan must name it, for example a manifest with `branch: ''`, a `waiting` liveness, a dead pid and a merged index row for the listed branch, asserting the entry's refined `state` (or `finishedCount`) in both orientations. Only the real-manifest/symlinked-listing orientation fails before the change; the plan should say which one is the fails-first case.
- "a case with no `worktrees` option starts no `git` process" has no checkable mechanism. `child_process` spying on an ESM import is unreliable in vitest, and the helper change is test-only. Either name the mechanism (a counting lister the helper installs by default, asserted called) or drop the case and keep only the pinned-default test.
- The drop cases fail before in both orientations, because the drop has no realpath fallback. That is correct and fails-first.
- The domain test path `packages/domain/test/desk-branch.test.ts` matches the convention (`packages/domain/test/desk-manifest.test.ts`).

Open question `[question-synthesis-join]` is not blocking: it carries a recommendation and the slice text already excludes the synthesis loop. Ticking it with the recommendation removes the one place an unattended agent could stop and ask.

## (d) Amendments before approval

1. Rewrite `[decision-one-resolver]`: the drop builds its own rule input from its own lister call. Name the shared helper `registry.ts` exports for that (`realpathOrUndefined`, now private at `registry.ts:432`, or a named input builder), and remove "exports the readings it already builds".
2. Correct the line references: `branchOf` is at `registry.ts:895-898`, the synthesis loop at `:862-887`, and give the full path `packages/fleet/src/shared/registry.ts` once.
3. In the `tests:` comment, name `packages/fleet/test/unit/registry.test.ts`, the observable (refined `state` or `finishedCount` for a cleared-branch `waiting` desk with a merged row), and mark the real-manifest/symlinked-listing orientation as the fails-first case.
4. Replace "starts no `git` process" with a checkable assertion, or remove that case.
5. Tick `[question-synthesis-join]` with its recommendation as the decision.
6. Replace "`docs/domain/` if a concept page lists the desk rules" with a definite instruction: `git grep deskManifest origin/main -- docs/domain` finds no page, so state that no `docs/domain` page changes. Name the changeset package (`plot` or `@plot-pm/board`), since the change touches `domain`, `fleet` and `board`.

## Read and ran

Read (no execution): the plan at the worktree; `origin/main:packages/board/src/server/drop.ts` (lines 60-95, 140-330); `origin/main:packages/fleet/src/shared/registry.ts` (lines 425-440, 830-915, grep for `realpathOrUndefined`, `deskBranches`, `branchOf`, `gitWorktrees`); `origin/main:packages/board/test/unit/drop.test.ts` (lines 100-145, grep); `origin/main:packages/domain/src/rules/desk-manifest.ts` (grep for `ManifestReading`); `origin/main:packages/domain/package.json` (exports); the plan files on `origin/idea/{the-review-nits-of-october-are-fixed,an-old-merged-row-does-not-settle-a-reused-branch,reap-refuses-what-it-cannot-read,a-board-load-during-a-request-runs-after-it}` (grep for touched files).

Ran: `git log`, `git rev-parse origin/main`, `git diff --stat 13bfe341f origin/main -- <four files>` (empty), `git show`/`git grep`/`git ls-tree` on `origin/main`, `git fetch` of four plan branches, `gh pr list --search "Plan:" --state open`. No tests were run.
