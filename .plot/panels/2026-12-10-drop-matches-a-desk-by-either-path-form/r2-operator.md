# Operator juror, round 2

Position: amend

Lens: what a person at the board and the fleet sees before and after a Drop, and after a registry read; the refusal and success wording; whether a failure can read as success; rollback.

Subject: `docs/plans/2026-12-10-drop-matches-a-desk-by-either-path-form.md` at plan branch head `5b1a751e2`. Code: `origin/main` at `4f27712ec`.

## (a) Defect stated truly

Yes. Every cited line was re-read on `origin/main` at `4f27712ec`:

- `packages/board/src/server/drop.ts:162-171`: `resolveCheckedOutBranch` matches with `list.find((wt) => wt.path === entry.worktree)` (`:165`) and falls back to `entry.branch` (`:170`). The "without that module's realpath fallback" sentence sits at `:157-160`.
- `drop.ts:312` defaults the lister to `() => gitWorktrees(opts.repoRoot)`; `drop.ts:318` is the refusal `cannot drop a ${state} worker — the agent is still running`; `drop.ts:368` is the success reason `manifest removed — agent was ${state}`.
- `packages/fleet/src/shared/registry.ts:872` keys `deskBranches` by the listed path; `:895-898` is `branchOf` with the manifest-side realpath fallback only; `:432` is the private `realpathOrUndefined`; `:850-852` is the both-forms comment; `:862-888` is the synthesis block; `:1225-1229` is `gitWorktrees`, which answers `[]` on failure.
- `packages/board/test/unit/drop.test.ts:121-143` is the helper; `:131` defaults liveness to `finished`; `:138` forwards `worktrees` only when set. The six `fixedLiveness('waiting')` cases with no `worktrees` are at `:331`, `:449`, `:471`, `:491`, `:511` and `:574`, as the plan now says.
- `desk-manifest.ts:172` answers `unnamed` for an empty desk path, matching the plan's `:171-172`.

What the operator sees today is as the Effect paragraph says: the board row reads the desk as finished through `branchOf`'s fallback, and Drop refuses with a cause that is false ("the agent is still running"). The refusal is the safe direction; only an orphaned manifest stays.

## (b) Approach

The approach fixes the defect and adds no unsafe path for the operator. The safety rests on `mergedDeskState` (`merged-desk.ts:47-48`): `waiting` turns into `finished` only where `merged && !workerAlive`, and `pidAlive(entry.worktree)` reads the manifest's own path. `[decision-live-worker-guard]` now states this, and the slice pins it with a drop case. A wider match therefore cannot drop a live worker and hide it from the board.

Layering holds: `deskBranch` is string work in `packages/domain/src/rules/`, the realpath readings stay in `registry.ts` next to the existing `realpathOrUndefined`, and `drop.ts` already imports `gitWorktrees` from the same module. The domain imports nothing new.

Rollback: one slice, no file format, no persisted state, no new route, no new refusal word. A revert of the one PR restores today's behaviour; `main` rebuilds the bundles.

One operator-visible change is not stated. The registry half changes what the board shows, not only what Drop answers. For the reverse form (manifest in the real form, listing in the symlinked form, cleared manifest branch, merged branch, dead pid), `readAgentRegistryWithInfo` answers `waiting` today and `finished` after the change; the plan's own fails-first registry case asserts exactly that. The `<!-- Board impact -->` comment says only that "the board shows the same merged-desk row it shows today for a desk the registry already resolved", and the Changelog names the drop and the shared rule but not the board row. A person reading the release note cannot learn that a row moves from waiting to finished. Checked for wider effect: fleetd's busy-slot count (`auto-dispatch.ts:564`) counts a live entry only where `a.branch` is non-empty, so the cleared-branch case frees no dispatch slot, and `isAgentFree` (`free.ts:64-67`) never treats `finished` as free. The change is the row, its state word, and the Drop button's outcome.

The known residual (`gitWorktrees` answers `[]` on failure, so a failed listing on a cleared manifest still refuses with "the agent is still running") is named in Notes. It stays a safe refusal with a false cause; I do not make it a condition.

## (c) Slices and tests

One slice is the right size. Fails-first claims, traced by reading:

- Domain cases: fail before because the module does not exist. Sound.
- Drop, manifest on the symlink, listing on the real path, `branch: ''`, merged index, dead pid: today the string compare misses, `entry.branch === ''` gives `deskBranchMerged(..., '') === false`, the state stays `waiting`, and `:318` refuses. After, the match finds the listed branch, `mergedDeskState` answers `finished`, and `:368` answers `manifest removed — agent was finished`. The plan now asserts that reason, which separates this path from the `unknown`-and-gone path at `:338`. Sound, and the same holds for the swapped forms.
- Drop live-worker guard: refuses before (no match) and after (`workerAlive` true keeps `waiting`). Correctly marked as a guard, not fails-first.
- Registry, manifest real and listing symlinked: today `deskBranches.get(real)` and `deskBranches.get(realpath(real))` both miss a map keyed by the symlinked path, so the state stays `waiting`. Fails before. The reverse direction passes through `:897`. The plan marks both correctly.
- Counting-lister case: correctly marked test-only.

One overclaim remains in `[decision-hermetic-drop-tests]`: the separate `handleDrop` test is said to assert "that the drop resolves through the default lister". With no spy on the default, the test observes only the outcome (dropped on `entry.branch`); it cannot tell a default-lister path from a skipped one. The outcome assertion is the right one and holds on any host, as the plan argues; the wording should claim only what is observed.

## (d) Round-1 amendments

1. Applied. `[decision-one-resolver]` names `deskBranchReader(worktrees: WorktreeInfo[])` in `registry.ts`, the drop builds its input from its own lister call, "the readings it already builds" is gone, and the export is in the slice's builds comment.
2. Applied. `registry.ts:895-898` and `:862-887` are cited; both are right on `4f27712ec` (the block closes at `:888`).
3. Applied. The fleet test is in `packages/fleet/test/unit/registry.test.ts`, runs through `readAgentRegistryWithInfo`, asserts `entry.state === 'finished'`, and marks manifest-real/listing-symlinked as the fails-first direction.
4. Applied. Inputs are named (`waiting`, `branch: ''`, `mergedIndex`, `pidAlive: () => false`, realpath'd fixture) and the reason `manifest removed — agent was finished` is asserted.
5. Applied. The live-worker drop case asserts `dropped: false`, `/still running/` and the manifest file present.
6. Applied, with the wording overclaim noted in (c). The LOW finding now says six cases; the counting lister replaces the "starts no `git` process" test.
7. Applied. The empty-desk-path domain case is listed; the three docblocks are listed under Docs to update. The third range is cited as `:197-205`; the "mirrors that resolution" paragraph runs `:195-202` and `:204-208` is the unrelated await paragraph. An implementer finds it, but the range is off by two lines.
8. Applied. `[question-synthesis-join]` is ticked with its answer; `git grep deskManifest origin/main -- docs/domain` finds nothing, as stated; the changeset names package `plot` at patch.

Decisions that settle round-1 disagreements:

- `[decision-builder-export]` settles the export disagreement for the builder. I accept it: two callers assembling the `deskBranch` input separately is the drift the plan removes, and the operator lens had accepted either shape.
- `[decision-git-test-replaced]` settles the test disagreement for the counting lister over removal. I accept it: the lister is reached only in `waiting` cases, and the count pins that the helper's default no longer starts `git`.

## (e) Amendments still needed

1. State the registry's visible change in the Changelog and in the `<!-- Board impact -->` comment: where the manifest records the real form and git lists the symlinked form, a merged desk with a cleared manifest branch and a dead worker reads `finished` on the board instead of `waiting`. The current comment covers only desks the registry already resolved.
2. In `[decision-hermetic-drop-tests]`, replace "asserts that the drop resolves through the default lister and still drops on `entry.branch`" with what the test observes: with no `worktrees` option and no spy, the drop still drops on `entry.branch`.
3. Correct the third docblock range from `drop.ts:197-205` to `drop.ts:195-202` in Approach, the slice's builds comment and Docs to update.

## Read and ran

Read on `origin/main` (`4f27712ec`) through `git show`: `packages/board/src/server/drop.ts` (whole file); `packages/fleet/src/shared/registry.ts` lines 425-440, 820-960, 1215-1290; `packages/board/test/unit/drop.test.ts` lines 1-145, 320-340, 440-581; `packages/domain/src/rules/desk-manifest.ts` lines 150-200; `packages/domain/src/rules/merged-desk.ts` (`mergedDeskState`); `packages/domain/src/rules/free.ts` lines 30-90; `packages/fleet/src/shared/auto-writes.ts` lines 90-150; grep over `packages/fleet/src/shared/auto-dispatch.ts` for state reads; grep over `packages/fleet/test/unit/registry.test.ts` for `readAgentRegistryWithInfo`, `worktrees:` and `prIndex:`. Read in the plan worktree: the plan, `panel.md`, and my round-1 file `operator.md`. I did not read the correctness or factory-fit round-1 files.

Ran (read-only): `git fetch -q origin main`; `git rev-parse --short origin/main`; `git diff --stat 4f27712ec origin/main` over `registry.ts`, `drop.ts`, `drop.test.ts` and `packages/domain/src/rules/` (empty); `git grep` for `readAgentRegistryWithInfo`, `isAgentFree`, `maybeAutoDispatch`, `deskManifest` under `docs/domain` (no hits) and `wanted.size === 0`. No test was run; every fails-first verdict above comes from tracing code paths, not from a test run. `pnpm run test:e2e` was not run.
