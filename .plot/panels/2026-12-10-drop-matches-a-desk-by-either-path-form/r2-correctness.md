# Round 2 verdict: correctness

Juror lens: correctness. Subject: `docs/plans/2026-12-10-drop-matches-a-desk-by-either-path-form.md` at plan head `5b1a751e2`. Code: `origin/main` at `4f27712ec`.

Position: proceed

## (a) Defect on current origin/main

- `packages/board/src/server/drop.ts:162-171` holds `resolveCheckedOutBranch` with `list.find((wt) => wt.path === entry.worktree)` at `:165` and the fallback to `entry.branch` at `:170`. The docblock at `:154-161` carries the "without that module's realpath fallback" sentence at `:157-160`. True.
- `packages/fleet/src/shared/registry.ts:895-898` holds `branchOf`: exact key, then `realpathOrUndefined(entry.worktree)`, then `entry.branch`. The map is filled at `:872` keyed by the listed path. `realpathOrUndefined` is module-private at `:432`. The synthesis block runs `:862-887`. True.
- `desk-manifest.ts:171-172` answers `unnamed` where both the desk path and its resolved form are empty. True.
- LOW: the `drop()` helper in `drop.test.ts:121-142` forwards `worktrees` only when set (`:138`), and `handleDrop` defaults to `gitWorktrees(opts.repoRoot)` (`drop.ts:312`). Seven cases use `fixedLiveness('waiting')` (`:331, :449, :471, :491, :511, :541, :574`), and only `:541` passes `worktrees` (`:544`). So 6 cases reach `gitWorktrees`. True.
- Ran on a copy of `origin/main`: a drop with the manifest on a symlink and the listing on the real path, `waiting`, `branch: ''`, a MERGED row for the listed branch and a dead pid, answers `dropped: false` with "cannot drop a waiting worker — the agent is still running". The swapped forms answer the same. The defect holds in both directions on macOS.
- Ran on the same copy: `readAgentRegistryWithInfo` with the manifest in the real form and the listing in the symlinked form leaves the manifest entry `waiting`; the reverse direction answers `finished` through the `:897` fallback. The plan's direction claim holds. A finished entry stays in `entries`, because the default cleanliness resolver answers `[]` and `dropSettledWorkers` keeps every entry on a wrong count, so the planned `entry.state === 'finished'` assertion can read the entry.

## (b) Approach and layering

- `deskBranch` in `packages/domain/src/rules/` is string work over values and imports nothing. `@plot-pm/domain` exports `./rules/*`, so `registry.ts` can import it by path as it imports `desk-manifest` today. The purity gate holds.
- `deskBranchReader` lives in `packages/fleet/src/shared/registry.ts`, which already reads `fs` and already serves `drop.ts` (`drop.ts:6` imports `gitWorktrees` and the reader types from it). The drop already imports from this module, so no new edge appears and no script is reached from a new place.
- Semantics match today's for every case the old code answered: a listed worktree with an empty branch is skipped (as the map skipped it at `:872`), the main checkout is not skipped (the map held it too), and a no-match answers `entry.branch`. Git refuses two worktrees on one directory, so first-match is safe.
- Ran a prototype of the plan's design on the copy (`deskBranch` rule, exported `deskBranchReader`, `branchOf = deskBranchReader(worktrees)`, `resolveCheckedOutBranch` answering `deskBranchReader(list)(entry)`). Both drop symlink directions then answer `dropped: true` with "manifest removed — agent was finished" and remove the file. The live-worker case still refuses with /still running/ and keeps the file. Both registry directions answer `finished`. The existing suites stayed green: `drop.test.ts` with the scratch file 23 of 23, `registry.test.ts` with the scratch file 103 of 103.
- Live-worker guard: `mergedDeskState` (`merged-desk.ts:47-48`) promotes `waiting` only where `workerAlive` is false, and `pidAlive(entry.worktree)` reads the manifest's own path. Widening the match cannot drop a live worker. Confirmed by the prototype run.
- Cost note, no amendment: the hoisted reader takes one `realpathSync` per listed worktree per registry read, beside the one the synthesis loop already takes for each branchful non-main worktree. That is a few syscalls per read and changes no answer.

## (c) Slices and fails-first tests

- One slice is right: the rule, its two callers and the tests move together, and splitting them would leave one caller on the old match.
- Domain cases: "fails before: module missing" is true. The six cases cover both directions, no resolved form, an empty desk path, an empty listed branch, and no match.
- Drop symlink cases: both fail before and pass after (ran, above). The inputs the plan names (`waiting`, `branch: ''`, `mergedIndex(<listed branch>)`, `pidAlive: () => false`, real form through `fs.realpathSync`) are exactly the inputs that reproduce the refusal; with a non-empty manifest branch the cases would pass before through `entry.branch` and test nothing.
- Live-worker case: passes before and after, and the plan labels it a guard. Correct.
- Counting-lister case: labelled test-only and not fails-first. Correct.
- Default-lister pin: passes before and after whatever `TMPDIR` is, because the temp desk is never listed and `entry.branch` decides. Correct as stated.
- Registry cases: the real-manifest / symlink-listing case fails before (ran) and the reverse is a labelled guard (ran). Correct.

## (d) Round-1 amendments

1. Applied. `[decision-one-resolver]` names `deskBranchReader(worktrees: WorktreeInfo[])`, states that the drop builds from its own lister, and the builds comment lists it. The "exports the readings it already builds" wording is gone.
2. Applied. `:895-898` and `:862-887` are both true on `origin/main`.
3. Applied. The fleet tests target `registry.test.ts` through `readAgentRegistryWithInfo`, assert `entry.state`, and mark the failing direction correctly (ran).
4. Applied. Inputs and the reason string are named, and the reason string matches `drop.ts` (`manifest removed — agent was ${state}` with `finished`).
5. Applied. The live-worker case asserts `dropped: false`, /still running/ and the file present.
6. Applied. The LOW finding names the 6 `waiting` cases, the counting lister replaces the "no git process" test, and the pin's assertion is stated independent of `TMPDIR`.
7. Applied, with one citation slip. The empty-desk domain case is present. The three docblocks are listed; `:77-82` and `:155-160` are right, but the `classifyState` paragraph that says it mirrors `branchOf` runs `drop.ts:195-202`, and `:203-205` is the next ("Awaited because…") paragraph.
8. Applied. The question is ticked with its answer, `git grep deskManifest origin/main -- docs/domain` finds nothing (ran), and the changeset names package `plot` at patch.
- `[decision-builder-export]` decides the export disagreement soundly: one builder means one assembly of the `deskBranch` input, and the prototype showed both callers fit it with no adapter code of their own.
- `[decision-git-test-replaced]` decides the test disagreement soundly: the counting lister is observable in a `waiting` case, where the lister is reached, and the plan does not claim it fails first.

## (e) Amendments still needed

None blocking. Two corrections the implementer can make in the slice, neither changing the design:

1. The third Changelog line says the `drop.test.ts` cases "that pass no `worktrees` … start no `git` process". The default-lister pin also passes no `worktrees`, calls `handleDrop` directly, and starts one `git` process by design. Say "the `drop()` helper's cases" instead.
2. Cite the `classifyState` docblock paragraph as `drop.ts:195-202`, not `:197-205`, in `[decision-one-resolver]`, the builds comment and Docs to update.

## Read and ran

- Read on `origin/main` (`4f27712ec`): `packages/board/src/server/drop.ts` (whole), `packages/fleet/src/shared/registry.ts` (`:425-440`, `:820-1110`, `:1200-1340`, export list), `packages/domain/src/rules/desk-manifest.ts` (`:140-200`), `packages/domain/src/rules/merged-desk.ts`, `packages/board/test/unit/drop.test.ts` (`:1-145`, `:425-581`), `packages/fleet/test/unit/registry.test.ts` (`:1-60`, `:560-720`, cleanliness sites), `packages/domain/package.json` exports, `LIVE_STATES` in `packages/board/src/contract/schema.ts`. Read the amended plan and `panel.md`.
- Ran: `git archive origin/main` into a scratch directory outside the repository, `pnpm install --offline --frozen-lockfile --ignore-scripts`, then vitest scratch tests on unmodified code (both drop directions refuse; registry real-manifest / symlink-listing stays `waiting`, the reverse reads `finished`), then the same scratch tests on a prototype of the planned design (both drop directions drop with "manifest removed — agent was finished", the live worker still refuses, both registry directions read `finished`), plus the existing `drop.test.ts` (23 of 23 with the scratch file) and `registry.test.ts` (103 of 103 with the scratch file) on the prototype. Ran `git grep deskManifest origin/main -- docs/domain` (no match). The scratch directory is in the Trash. Did not run `pnpm run test:e2e`, typecheck, or the domain suite.
