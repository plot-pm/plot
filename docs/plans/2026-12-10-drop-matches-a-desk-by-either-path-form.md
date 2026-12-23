# Drop matches a desk by either path form

> `drop` finds the checked-out branch of a desk by comparing the manifest's recorded path with the path `git worktree list` prints, as plain strings. Where one is the symlinked form and the other the real form (`/var` against `/private/var` on macOS), the drop misses the desk and refuses a merged desk as still running. One domain rule matches the two forms, and the registry and the drop both ask it.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-review-findings-close
- **Issue:** #2613
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 2
- **Approved:** 2026-12-10, jwloka, plan-PR #4106 merged
- **Started:** 2026-12-10, Jan Wloka, `bug/drop-matches-a-desk-by-either-path-form`
- **Delivered:** 2026-12-10
- **Released:** 2026-12-11, v2.46.0

## Changelog

- `drop` resolves a desk's branch from the worktree listing where the manifest's `worktree` and the listed path name the same directory in different forms, so a merged desk is dropped and a live desk is refused on its real branch.
- The registry's `branchOf` and the drop's `resolveCheckedOutBranch` call one domain rule, `deskBranch`, and the two cannot drift again.
- The registry shows a merged desk as `finished` instead of `waiting` where the manifest records the real form of the desk's path, git lists the symlinked form, the manifest's branch is cleared and the worker is dead; before, the registry answered `waiting` for that desk.
- The `drop()` helper's cases that pass no `worktrees` run against an empty lister and start no `git` process; one test calls the default lister on purpose.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board shows the same merged-desk row it shows today for a desk the registry already resolved. For a desk whose manifest records the real form of its path while git lists the symlinked form, with a cleared manifest branch, a merged branch and a dead worker, the board row changes from `waiting` to `finished`; a drop of such a desk, in either path-form direction, now succeeds instead of refusing with "the agent is still running". -->

## Motivation

Issue #2613 holds the review findings on PR #2612 (`bug/drop-reads-the-boards-branch`, reviewed at `b456f0f03`). The reviewer found HIGH 0, MEDIUM 1, LOW 1.

Verified on `origin/main` at `13bfe341f` on 2026-12-10 and again at `4f27712ec` after panel round 1, both findings still hold. `registry.ts` below is `packages/fleet/src/shared/registry.ts`.

- **MEDIUM holds, at `packages/board/src/server/drop.ts:162-171`.** `resolveCheckedOutBranch` finds the desk with `list.find((wt) => wt.path === entry.worktree)` and falls back to `entry.branch`. The docblock at `:155-159` states that it mirrors `registry.ts`'s `branchOf` "without that module's realpath fallback". The reviewer rejects the stated reason: the two strings come from different writers, the manifest and git, and the codebase already holds the "both-forms-match-either-form" property for this join (`desk-manifest.ts`, `registry.ts:850-852`).
- **`branchOf` still carries the fallback.** `registry.ts:895-898` tries `deskBranches.get(entry.worktree)`, then `deskBranches.get(realpathOrUndefined(entry.worktree) ?? '')`, then `entry.branch`. It keys the map by the listed path (`registry.ts:872`) and resolves only the manifest side, so a listed path in a symlinked form and a manifest in the real form still miss. The domain rule that holds the property, `deskManifest`, resolves both sides; the branch lookup does not use it.
- **Effect.** A manifest records `/var/folders/x/desk`, git lists `/private/var/folders/x/desk`. The board resolves the branch through its fallback and shows the desk as merged. The drop finds no listed path, falls back to `entry.branch === ''` after a cleared manifest branch, and refuses with "the agent is still running". The test fixture lives under `os.tmpdir()`, which is such a directory on macOS.
- **LOW holds, at `packages/board/test/unit/drop.test.ts:121-138`.** The `drop()` helper passes `worktrees` only when a case sets it (`:138`), and `handleDrop` defaults to a lazy `() => gitWorktrees(opts.repoRoot)` (`drop.ts:312`). `classifyState` calls that lister only in the `waiting` arm, and the helper's default liveness is `finished` (`:131`). So `git` runs in the 6 cases that set `fixedLiveness('waiting')` and pass no `worktrees`, not in every case. Each of those 6 starts one `git` subprocess against a temp directory, and its result depends on the host: a `TMPDIR` inside a checkout lists that checkout's worktrees.

## Design

### Approach

- **`[decision-one-rule]` The match is a domain rule and both callers ask it.** A new arrow-function export `deskBranch` in `packages/domain/src/rules/desk-branch.ts` takes the desk's manifest path with its resolved form, the listed worktrees each with their path and resolved form, and the manifest's own branch. It skips listed worktrees with an empty branch, as the registry's `deskBranches` map does today, and returns the branch of the first remaining worktree whose path or resolved path equals the desk's path or resolved path. It returns the manifest's branch where no listed worktree matches. An empty desk path matches nothing and answers the manifest's branch, as `deskManifest` answers `unnamed` for it (`desk-manifest.ts:171-172`). Either form matches either form, the property `deskManifest` holds for the manifest join. The rule is string work and reaches no filesystem. Git refuses two worktrees on one directory, so the first match is the only match.
- **`[decision-adapter-resolves]` Path normalisation stays on the caller's side of the port.** The caller takes `fs.realpathSync` readings, as `registry.ts` does with `realpathOrUndefined` for `manifestReadings`, and hands them in as values. An unresolvable path carries no resolved form and is never read as a non-match, as in `ManifestReading.worktreeReal`. The domain imports nothing new.
- **`[decision-one-resolver]` `branchOf` in `registry.ts` and `resolveCheckedOutBranch` in `drop.ts` both resolve through one export, `deskBranchReader`.** `packages/fleet/src/shared/registry.ts` exports `deskBranchReader`, an `export const` arrow function, as `(worktrees: WorktreeInfo[]) => (entry: Pick<AgentEntry, 'worktree' | 'branch'>) => string`. It takes each listed path's resolved form once through the module-private `realpathOrUndefined` (`registry.ts:432`), and the returned function takes the entry's resolved form and asks `deskBranch`. `readAgentRegistryWithInfo` hoists its `worktrees` listing out of the synthesis block and sets `branchOf = deskBranchReader(worktrees)`; the `deskBranches` map goes. The drop runs in a separate request and cannot reach the registry's local readings, so `resolveCheckedOutBranch` calls its own lister and answers `deskBranchReader(list)(entry)`; a throwing lister still answers `entry.branch`. `realpathOrUndefined` stays private. The drop's docblocks at `drop.ts:77-82`, `:155-160` and `:195-202` state the shared rule, and the "without that module's realpath fallback" sentence goes. The two callers cannot disagree for a desk, because one function decides.
- **`[decision-hermetic-drop-tests]` The `drop()` test helper defaults `worktrees` to a counting lister that answers `[]`.** A case that needs a listing passes one, as `fixedWorktrees` does. The helper exposes the count as a field added to the `drop()` helper's `Captured` result, so a `waiting` case with no `worktrees` option asserts that the lister was called once and that the drop answered from `entry.branch`; that is the observable form of "no `git` process". One separate test calls `handleDrop` with no `worktrees` and a `waiting` liveness on a manifest whose `branch` is merged in the index, and asserts that, with no `worktrees` option and no spy, the drop still drops on `entry.branch`; it observes the outcome and cannot tell which lister ran. That assertion holds whether or not `TMPDIR` lies inside a checkout, because the temp desk is never listed and the fallback decides.
- **`[decision-test-fixture]` The symlink case runs on every platform.** The test makes a real directory and a symlink to it under a temp directory, records one form in the manifest and lists the other, so the case fails on Linux CI as well as on macOS. The real form is `fs.realpathSync` of the created directory, because `os.tmpdir()` on macOS lies under `/var`, itself a symlink.
- **`[decision-builder-export]` The export is one reader builder, not the raw realpath helper.** Round 1 named two shapes. Correctness and factory-fit asked for an exported builder that both callers call; operator accepted either a builder or an exported `realpathOrUndefined`. The builder wins: with only the realpath helper exported, each caller assembles the `deskBranch` input itself, and two assemblies are the drift this plan removes. Operator's realpath-helper option loses.
- **`[decision-git-test-replaced]` The "starts no `git` process" test becomes a counting-lister assertion.** Correctness and factory-fit judged the test not fails-first as written; factory-fit offered removal and operator asked how the absence is observed. The counting lister wins over removal, because it pins the helper's default in a `waiting` case, where the lister is reached. Removal loses.
- **`[decision-live-worker-guard]` Widening the match cannot drop a live worker.** `mergedDeskState` turns `waiting` into `finished` only where the desk pid is dead, and `pidAlive(entry.worktree)` reads the manifest's own path. A drop case pins it (see the slice's tests).

### Open Questions

- [x] `[question-synthesis-join]` The synthesis loop at `registry.ts:862-887` already asks `deskManifest` for the join of a listed path to a manifest. Moving `branchOf` onto the same readings could also share the loop. Answer: the slice keeps to the branch lookup and leaves the synthesis loop's `deskManifest` join as it is, because that join makes no branch decision. Only the listing moves out of the block so that `deskBranchReader` can read it.

## Slices

### Drop and registry resolve one desk branch

- `bug/drop-matches-a-desk-by-either-path-form` — `deskBranch` matches a desk to its listed worktree by either path form, the registry and the drop call it through `deskBranchReader`, and the drop tests run hermetic <!-- builds: packages/domain/src/rules/desk-branch.ts with the `deskBranch` rule and its TSDoc; the exported `deskBranchReader` in packages/fleet/src/shared/registry.ts, with `readAgentRegistryWithInfo`'s listing hoisted and `branchOf = deskBranchReader(worktrees)` replacing the `deskBranches` map; `resolveCheckedOutBranch` in packages/board/src/server/drop.ts answering `deskBranchReader(list)(entry)`; the docblocks at drop.ts:77-82, :155-160 and :195-202; the counting-lister default in the drop.test.ts `drop()` helper; a changeset for package `plot` at patch --> <!-- tests: tests that fail before the change. packages/domain/test/desk-branch.test.ts: a desk recorded in the symlinked form and listed in the real form answers the listed branch (fails before: module missing); the same with the forms swapped; a desk with no resolved form matches by exact path; an empty desk path answers the manifest's branch although a listed worktree carries a path; a listed worktree with an empty branch is skipped and the manifest's branch answers; no matching worktree answers the manifest's branch. packages/board/test/unit/drop.test.ts, each symlink case with `liveness: fixedLiveness('waiting')`, manifest `branch: ''`, `prIndex: () => mergedIndex(<listed branch>)`, `pidAlive: () => false` and the real form taken through `fs.realpathSync`: a manifest `worktree` on the symlink and the listing on the real path drops the desk and answers the reason `manifest removed — agent was finished` (fails before: refuses "the agent is still running"); the same with the manifest on the real path and the listing on the symlink (fails before, same refusal); a live worker with the manifest on the symlink, the listing on the real path, the branch merged and `pidAlive: () => true` answers `dropped: false`, a reason matching /still running/, and the manifest file still present (passes before and after; a guard); a `waiting` case with no `worktrees` option calls the helper's counting lister once and answers from `entry.branch` (test-only: it holds the helper hermetic and is not fails-first, because the counting lister is new with the change); one case pins the drop's outcome under the production default lister as `[decision-hermetic-drop-tests]` states. packages/fleet/test/unit/registry.test.ts through `readAgentRegistryWithInfo`, with `waiting` liveness, `pidAlive: () => false`, manifest `branch: ''` and a MERGED index row for the listed branch, asserting `entry.state === 'finished'`: the manifest in the real form and the listing in the symlinked form (fails before: the map is keyed by the listed path and only the manifest side is resolved, so the state stays `waiting`); the manifest in the symlinked form and the listing in the real form (passes before through the `registry.ts:897` fallback; a regression guard, not fails-first) --> → TBD → #4122

## Notes

Created on 2026-12-10 from issue #2613. The reviewed PR is #2612. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

**Docs to update:** the TSDoc of `deskBranch` and of `deskBranchReader`; the three drop docblocks that say the drop mirrors `branchOf`, at `drop.ts:77-82` (the `worktrees` option), `:155-160` (`resolveCheckedOutBranch`) and `:195-202` (`classifyState`). No page under `docs/domain/` mentions `deskManifest` (`git grep deskManifest origin/main -- docs/domain` finds none), so no `docs/domain/` page changes.

**Changeset:** package `plot`, level patch; `@plot-pm/domain` and `@plot-pm/fleet` are not changeset packages.

**Known residual, not in scope:** `gitWorktrees` answers `[]` on a failed listing (`registry.ts:1225`) instead of throwing, so a failed listing on a cleared manifest still refuses with "the agent is still running". The refusal is safe; a follow-up can let it name the branch it asked about.

**Proposed MoSCoW tier:** Could.

Amended 2026-12-10 from panel round 1 (8 amendments).

Amended 2026-12-10 from panel round 2 (5 amendments); approved without a third round by jwloka's decision.
