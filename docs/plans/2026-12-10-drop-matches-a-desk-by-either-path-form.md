# Drop matches a desk by either path form

> `drop` finds the checked-out branch of a desk by comparing the manifest's recorded path with the path `git worktree list` prints, as plain strings. Where one is the symlinked form and the other the real form (`/var` against `/private/var` on macOS), the drop misses the desk and refuses a merged desk as still running. One domain rule matches the two forms, and the registry and the drop both ask it.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #2613
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1

## Changelog

- `drop` resolves a desk's branch from the worktree listing where the manifest's `worktree` and the listed path name the same directory in different forms, so a merged desk is dropped and a live desk is refused on its real branch.
- The registry's `branchOf` and the drop's `resolveCheckedOutBranch` call one domain rule, `deskBranch`, and the two cannot drift again.
- The `drop.test.ts` cases that pass no `worktrees` run against an empty lister and start no `git` process.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board shows the same merged-desk row it shows today for a desk the registry already resolved; a drop of such a desk now succeeds instead of refusing with "the agent is still running". -->

## Motivation

Issue #2613 holds the review findings on PR #2612 (`bug/drop-reads-the-boards-branch`, reviewed at `b456f0f03`). The reviewer found HIGH 0, MEDIUM 1, LOW 1.

Verified on `origin/main` at `13bfe341f` on 2026-12-10, both findings still hold:

- **MEDIUM holds, at `packages/board/src/server/drop.ts:162-171`.** `resolveCheckedOutBranch` finds the desk with `list.find((wt) => wt.path === entry.worktree)` and falls back to `entry.branch`. The docblock at `:155-159` states that it mirrors `registry.ts`'s `branchOf` "without that module's realpath fallback". The reviewer rejects the stated reason: the two strings come from different writers, the manifest and git, and the codebase already holds the "both-forms-match-either-form" property for this join (`desk-manifest.ts`, `registry.ts:850-852`).
- **`branchOf` still carries the fallback.** `registry.ts:903-906` tries `deskBranches.get(entry.worktree)`, then `deskBranches.get(realpathOrUndefined(entry.worktree) ?? '')`, then `entry.branch`. It keys the map by the listed path and resolves only the manifest side, so a listed path in a symlinked form and a manifest in the real form still miss. The domain rule that holds the property, `deskManifest`, resolves both sides; the branch lookup does not use it.
- **Effect.** A manifest records `/var/folders/x/desk`, git lists `/private/var/folders/x/desk`. The board resolves the branch through its fallback and shows the desk as merged. The drop finds no listed path, falls back to `entry.branch === ''` after a cleared manifest branch, and refuses with "the agent is still running". The test fixture lives under `os.tmpdir()`, which is such a directory on macOS.
- **LOW holds, at `packages/board/test/unit/drop.test.ts:121-138`.** The `drop()` helper passes `worktrees` only when a case sets it (`:138`), so every other case runs the default `gitWorktrees(opts.repoRoot)` (`drop.ts:312`) against a temp directory. That costs one `git` subprocess per case, and the result depends on the host: a `TMPDIR` inside a checkout lists that checkout's worktrees.

## Design

### Approach

- **`[decision-one-rule]` The match is a domain rule and both callers ask it.** A new arrow-function export `deskBranch` in `packages/domain/src/rules/desk-branch.ts` takes the desk's manifest path with its resolved form, the listed worktrees each with their path and resolved form, and the manifest's own branch. It returns the listed branch of the first worktree whose path or resolved path equals the desk's path or resolved path, when that branch is non-empty, and the manifest's branch otherwise. Either form matches either form, the property `deskManifest` holds for the manifest join. The rule is string work and reaches no filesystem.
- **`[decision-adapter-resolves]` Path normalisation stays on the caller's side of the port.** The caller takes `fs.realpathSync` readings, as `registry.ts` does with `realpathOrUndefined` for `manifestReadings`, and hands them in as values. An unresolvable path carries no resolved form and is never read as a non-match, as in `ManifestReading.worktreeReal`. The domain imports nothing new.
- **`[decision-one-resolver]` `branchOf` in `registry.ts` and `resolveCheckedOutBranch` in `drop.ts` both call `deskBranch`.** The registry exports the readings it already builds so the drop does not build a second set; the drop's docblock states the shared rule and drops the "without that module's realpath fallback" sentence. The two cannot disagree for a desk, because one function decides.
- **`[decision-hermetic-drop-tests]` The `drop()` test helper defaults `worktrees` to an empty lister.** A case that needs a listing passes one, as `fixedWorktrees` does. One separate test pins the default lister on purpose, the way the PR-index default is pinned.
- **`[decision-test-fixture]` The symlink case runs on every platform.** The test makes a real directory and a symlink to it under a temp directory, records one form in the manifest and lists the other, so the case fails on Linux CI as well as on macOS.

### Open Questions

- [ ] `[question-synthesis-join]` The synthesis loop at `registry.ts:866-878` already asks `deskManifest` for the join of a listed path to a manifest. Moving `branchOf` onto the same readings could also share the loop. Recommendation: keep the slice to the branch lookup and leave the synthesis loop as it is, because it makes no branch decision.

## Slices

### Drop and registry resolve one desk branch

- `bug/drop-matches-a-desk-by-either-path-form` — `deskBranch` matches a desk to its listed worktree by either path form, the registry and the drop call it, and the drop tests run hermetic <!-- builds: packages/domain/src/rules/desk-branch.ts with the `deskBranch` rule and its TSDoc, the call in registry.ts `branchOf` and in drop.ts `resolveCheckedOutBranch` with the realpath readings taken by the caller, the empty-lister default in the drop.test.ts `drop()` helper --> <!-- tests: tests that fail before the change. packages/domain/test/desk-branch.test.ts: a desk recorded in the symlinked form and listed in the real form answers the listed branch (fails before: module missing); the same with the forms swapped; a desk with no resolved form matches by exact path; a listed worktree with an empty branch answers the manifest's branch; no matching worktree answers the manifest's branch. packages/board/test/unit/drop.test.ts: a manifest with a cleared `branch` and `worktree` set to a symlink to the real desk, listed by the real path, with that branch merged in the index, drops the desk (fails before: refuses "the agent is still running"); the same with the manifest on the real path and the listing on the symlink; a case with no `worktrees` option starts no `git` process; one case pins the default lister. packages/fleet test over `readRegistry`: a symlinked manifest path and a real listed path give the same `branchOf` answer as the reverse --> → TBD

## Notes

Created on 2026-12-10 from issue #2613. The reviewed PR is #2612. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

**Docs to update:** the TSDoc of `resolveCheckedOutBranch` and of `deskBranch`; `docs/domain/` if a concept page lists the desk rules.

**Proposed MoSCoW tier:** Could.
