# Correctness juror

Position: amend

Lens: correctness. Code read at `origin/main` = `f2cf27e5f`. The plan names `registry.ts` without a directory; the file is `packages/fleet/src/shared/registry.ts`.

## (a) Defect statement

The MEDIUM finding is true. `packages/board/src/server/drop.ts:162-171`: `resolveCheckedOutBranch` uses `list.find((wt) => wt.path === entry.worktree)` and falls back to `entry.branch`. The docblock at `:155-160` states "without that module's realpath fallback". `classifyState` (`drop.ts:214-245`) calls it only in the `waiting` arm. Where `entry.branch === ''` and the listing names the desk in another form, `deskBranchMerged(index, '')` is false, the state stays `waiting`, and `handleDrop` (`drop.ts:314-321`) refuses with "the agent is still running". The effect the plan describes holds.

The registry finding is true, but the line numbers are off. `branchOf` sits at `registry.ts:895-898` on `f2cf27e5f` and also at `13bfe341f`, where the plan says it verified. The plan cites `:903-906`; no commit between the two touched the file. `deskBranches` is keyed by the listed `wt.path` only (`:872`), and only the manifest side is resolved (`:897`). So a manifest in the real form with a listing in the symlinked form misses, as the plan says. The manifest join the plan cites (`:850-852`) sits at `:848-854`, which is close enough.

The LOW finding is overstated. The plan says "every other case runs the default `gitWorktrees(opts.repoRoot)`". The default at `drop.ts:312` is a lazy closure, `() => gitWorktrees(...)`, and `classifyState` calls it only when liveness answers `waiting`. The helper's default liveness is `fixedLiveness('finished')` (`drop.test.ts:131`). So `git` runs only in the `waiting` cases that pass no `worktrees`: the cases at `drop.test.ts:320, 440, 459, 482, 502, 554`. That is 6 cases, not every case. The host dependence is real for those 6.

## (b) Approach

The design fixes the defect. A pure rule that compares both forms on both sides, with realpath readings taken by the caller, removes both misses: forward (manifest symlink, listing real) and reverse (manifest real, listing symlink). The rule mirrors `deskManifest` (`packages/domain/src/rules/desk-manifest.ts:170-187`), and its "unresolvable = no second form, never a non-match" convention matches `ManifestReading.worktreeReal`. It respects the layering rule: the domain imports nothing, and `fs.realpathSync` stays in `packages/fleet/src/shared/registry.ts` (`realpathOrUndefined`, `:432`). `drop.ts` already imports from that module (`drop.ts:6`), so the drop adds no new dependency direction. Taking the first match instead of `several` is safe here, because git refuses two worktrees on one directory.

Three points need fixing so that the slice does not ship with ambiguity or a quiet regression:

1. `[decision-one-resolver]` says "the registry exports the readings it already builds so the drop does not build a second set". This cannot be done literally. The readings are locals inside `readAgentRegistryWithInfo` (`registry.ts:797`), and the drop runs in a separate request that never calls the registry read. The registry builds no listed-worktree readings with a resolved form today: it calls `realpathOrUndefined(wt.path)` inline in the synthesis loop (`:880`). The plan has to name an exported builder (for example a function in `registry.ts` that maps `WorktreeInfo[]` to readings with `pathReal` through `realpathOrUndefined`) that both callers call. Without that, the drop can build its own readings in a different way, which is the drift the plan sets out to remove.
2. Behaviour on an empty desk path is not stated. Today `branchOf` with `entry.worktree === ''` gets `deskBranches.get('')` and falls through to `entry.branch`. The rule must keep that: an empty desk path matches nothing, as `deskManifest` returns `unnamed` (`desk-manifest.ts:171-172`). The domain test list does not include this case.
3. The docblocks at `drop.ts:77-82` and `drop.ts:197-205` also say the drop "mirrors" `branchOf`. Only the docblock at `:155-160` is named for rewrite.

## (c) Slices and tests

One slice is the right size. The fails-first claims are mixed:

- `packages/domain/test/desk-branch.test.ts`: "fails before: module missing" is fails-first only in a trivial sense. The cases are correct, but the empty-desk case is missing (item 2 above).
- Drop forward and swapped cases: both are genuinely fails-first, but only if the case uses `liveness: fixedLiveness('waiting')`, `entry.branch: ''`, `prIndex: () => mergedIndex(<listed branch>)` and an injected dead `pidAlive`. Otherwise `classifyState` never reaches `resolveCheckedOutBranch`. The plan names the cleared branch and the merged index. It does not name `waiting` or the dead pid, which `drop.test.ts:440-456` shows are needed for `dropped: true`.
- "A case with no `worktrees` option starts no `git` process": if this goes through the `drop()` helper, it tests the helper's own default, and that is a tautology. If it uses the default `finished` liveness, it passes before the change because the closure is never called. It is not fails-first as written. Replace it with an assertion that the helper's default lister is called and returns `[]` in a `waiting` case, or remove it and keep the test that pins the production default.
- The fleet test: the plan names `readRegistry`, which does not exist. The entry point is `readAgentRegistryWithInfo` / `readAgentRegistry`, and the file is `packages/fleet/test/unit/registry.test.ts`. `branchOf` is not exported, so "give the same `branchOf` answer" cannot be observed directly. The observable is the entry's `state`: `waiting` liveness, a dead desk pid and a MERGED index row for the listed branch give `finished` (the pattern at `registry.test.ts:591-599`). Fails-first holds only for the REVERSE form (manifest real, listing symlinked), and only with a manifest `branch: ''`. The forward form passes today through the `:897` fallback. The plan has to say this, or the test can pass before the change.
- Fixture on macOS: `os.tmpdir()` is itself under `/var` -> `/private/var`. A "real" directory built as `path.join(os.tmpdir(), ...)` is therefore not in realpath form. The cases still fail before and pass after, but the test has to take `fs.realpathSync` of the real directory, as `amend-command.test.ts:51` and others do, so that "real form" means the same on Linux and macOS.

## (d) Amendments

1. Correct the `registry.ts` reference to `packages/fleet/src/shared/registry.ts`, and the `branchOf` lines to `:895-898` (verified on `13bfe341f` and `f2cf27e5f`).
2. Restate the LOW finding: `git` runs only in the 6 `waiting` cases that pass no `worktrees` (`drop.test.ts:320, 440, 459, 482, 502, 554`), not in every case.
3. Replace "the registry exports the readings it already builds" with a named exported reading builder in `packages/fleet/src/shared/registry.ts` (listed `WorktreeInfo[]` -> readings with a resolved form through `realpathOrUndefined`). Both `branchOf` and `resolveCheckedOutBranch` must call it.
4. Add a domain case: an empty desk path answers the manifest's branch even where a listed worktree carries a path.
5. Name the drop symlink cases' required inputs: `fixedLiveness('waiting')`, manifest `branch: ''`, `mergedIndex(<listed branch>)`, `pidAlive: () => false`, and a "real" directory taken through `fs.realpathSync`.
6. Replace the test "no `worktrees` option starts no `git` process" with a fails-first form, or drop it. As written it passes before the change or tests only the test helper.
7. Fix the fleet test: `readAgentRegistryWithInfo` in `packages/fleet/test/unit/registry.test.ts`, observed through `entry.state === 'finished'`. Fails-first is the reverse form with a manifest `branch: ''`; keep the forward form as a regression guard and mark it as not fails-first.
8. List `drop.ts:77-82` and `drop.ts:197-205` among the docblocks to update.

## Read and run evidence

Read (all at `origin/main` `f2cf27e5f` unless noted): the plan file on the plan branch; `packages/board/src/server/drop.ts` (`1-20`, `140-330`); `packages/fleet/src/shared/registry.ts` (`425-440`, `714-726`, `820-930`, the export list); `packages/fleet/src/shared/registry.ts` at `13bfe341f` (`848-854`, `900-908`); `packages/domain/src/rules/desk-manifest.ts` (`1-230`); `packages/board/test/unit/drop.test.ts` (`1-160`, plus a grep of every case); `packages/fleet/test/unit/registry.test.ts` (grep of seams); the domain test and corpus file listing; `packages/domain/package.json` exports.

Ran (read-only): `git rev-parse origin/main`; `git show origin/main:<path>` for the files above; `git show 13bfe341f:packages/fleet/src/shared/registry.ts`; `git log 13bfe341f..origin/main -- registry.ts drop.ts` (empty); `git grep` for `branchOf`, `realpathOrUndefined`, `deskManifest`, `readRegistry`, `@concept`, the `LIVE_STATES` definition; `git ls-tree` over `packages/domain` and `docs/domain`. I ran no tests. The fails-first claims above come from reading the code paths, not from execution.
