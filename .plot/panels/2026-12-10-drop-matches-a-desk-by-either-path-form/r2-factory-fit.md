# Factory-fit verdict, round 2

Position: proceed

Lens: factory-fit. Can an unattended fleet agent build the one slice from the amended plan alone, in one PR, without stopping on an ambiguity?

Code: `origin/main` at `4f27712ec`. `git diff --stat 4f27712ec origin/main -- packages/` is empty, and `git diff --stat 13bfe341f origin/main` over `drop.ts`, `registry.ts`, `drop.test.ts`, `registry.test.ts` and `desk-manifest.ts` is empty, so every citation below reads the code the plan was verified against.

## (a) Defect stated truly

- `packages/board/src/server/drop.ts:162-171`: `resolveCheckedOutBranch` matches with `list.find((wt) => wt.path === entry.worktree)` and falls back to `entry.branch`. The docblock at `:155-160` carries the "without that module's realpath fallback" sentence. Confirmed.
- `packages/fleet/src/shared/registry.ts:895-898`: `branchOf` tries `deskBranches.get(entry.worktree)`, then the manifest-side realpath, then `entry.branch`. The map is keyed by the listed path at `:872`. `realpathOrUndefined` is private at `:432`. The synthesis loop is at `:862-887`. All confirmed; the round-1 line errors are gone.
- LOW: the `drop()` helper forwards `worktrees` only when set (`drop.test.ts:138`), the default liveness is `finished` (`:131`), and `handleDrop` defaults to `gitWorktrees(opts.repoRoot)` (`drop.ts:312`). `classifyState` calls the lister only in the `waiting` arm (`drop.ts:222-224`). The restated scope ("the 6 cases that set `fixedLiveness('waiting')` and pass no `worktrees`") matches: the file has 7 `fixedLiveness('waiting')` sites and one (`:541`) passes `worktrees`.
- The reason string the drop symlink cases assert exists: `manifest removed — agent was ${state}` (`drop.ts:368`), so `finished` gives `manifest removed — agent was finished`. The refusal text `cannot drop a ${state} worker — the agent is still running` (`drop.ts:318`) matches `/still running/`.

## (b) Approach

- The rule is string work over values, the same split `deskManifest` uses with `ManifestReading.worktreeReal`. It fits the layering rule: the domain imports nothing new, and `fs.realpathSync` stays in `registry.ts`.
- `drop.ts:6` already imports from `@plot-pm/fleet/shared/registry` (`gitWorktrees`, `WorktreeLister` and others), so adding `deskBranchReader` to that import needs no new package edge.
- Behaviour is preserved for both callers: empty listed branches are skipped (as `deskBranches` does at `:872`), an empty desk path answers the manifest's branch (as `realpathSync('')` throws today and `branchOf` falls through), and a throwing lister still answers `entry.branch`.
- `mergedDeskState` (`merged-desk.ts:47-48`) turns `waiting` into `finished` only with `!workerAlive`, and `pidAlive` reads `entry.worktree`, so `[decision-live-worker-guard]` holds as stated.
- The registry test observable works: `dropSettledWorkers` only drops on a clean answer, and `defaultCleanliness` answers `[]` (`registry.ts:1293-1295`), so a `finished` entry stays in `entries` and `entry.state === 'finished'` is readable.

## (c) Slices and tests

- Sizing: one new domain file with its test, one export plus a hoist in `registry.ts`, one call-site edit in `drop.ts`, three docblocks, three test files and a changeset. One PR. One slice, so no ordering question.
- Fails-first claims, traced by reading: the domain cases fail before (module missing). Both drop symlink orientations fail before, because the drop has no realpath fallback and `entry.branch === ''` reads not merged, so the `waiting` state refuses. The registry case with the manifest in the real form and the listing in the symlinked form fails before, because the map key is the symlinked listed path and only the manifest side is resolved. The reverse registry orientation passes before through `:897`, and the plan marks it as a guard. The live-worker case and the counting-lister case are marked as not fails-first. Each label matches the code.
- Collisions: `gh pr list --search "Plan:" --state open` lists #3943, #3994, #4104 to #4112 and the release PR #4116. I read the `builds:` notes of the eight open plan branches and the file list of #3943; none names `drop.ts`, `drop.test.ts`, `shared/registry.ts`, `registry.test.ts`, `branchOf` or `realpathOrUndefined`. #4111 changes comments in `fleet.ts`, not `registry.ts`.
- Plan gates run on the worktree: `scripts/check-plan-headings.sh` and `scripts/check-plan-routes.sh` pass.

## (d) Round-1 amendments

1. Applied. `[decision-one-resolver]` names `deskBranchReader(worktrees: WorktreeInfo[]): (entry: Pick<AgentEntry, 'worktree' | 'branch'>) => string` in `packages/fleet/src/shared/registry.ts`, the drop builds from its own lister call, and the export is in the builds list.
2. Applied. `:895-898` and `:862-887` are cited, with the full path given once.
3. Applied. The fleet test names `packages/fleet/test/unit/registry.test.ts`, drives `readAgentRegistryWithInfo`, asserts `entry.state`, and marks the real-manifest / symlinked-listing case as fails-first.
4. Applied. The drop symlink cases name `waiting`, `branch: ''`, `mergedIndex(<listed branch>)`, `pidAlive: () => false`, the `fs.realpathSync` real form, and the reason `manifest removed — agent was finished`.
5. Applied. The live-worker case asserts `dropped: false`, `/still running/` and the manifest file still present.
6. Applied. The LOW finding names the 6 cases; the counting lister replaces the "no `git` process" test; the default-lister pin states why it holds whatever `TMPDIR` is.
7. Applied. The domain empty-desk-path case is listed, and the three docblocks (`:77-82`, `:155-160`, `:197-205`) are under Docs to update.
8. Applied. `[question-synthesis-join]` is ticked with its answer; the `docs/domain/` statement and the changeset package `plot` at patch are in Notes.
- `[decision-builder-export]` decides disagreement 1 for the builder, consistent with `[decision-one-resolver]`. `[decision-git-test-replaced]` decides disagreement 2 for the counting lister, consistent with `[decision-hermetic-drop-tests]`. Both state which option lost and why.

## (e) Amendments still needed

None blocking. Two optional clarifications an agent can settle alone without stopping:

- State that `deskBranchReader` is written as `export const` arrow, as the repo rule asks of a new function outside the domain package; no gate checks it in `packages/fleet/`.
- Say how the helper exposes the lister count, for example as a field added to `Captured`; any shape works, because the helper is test-only.

## Read and ran

Read (no execution): the amended plan at `5b1a751e2`; `panel.md` and the round-1 `factory-fit.md`; `origin/main:packages/board/src/server/drop.ts` (lines 1-40 imports, 70-90, 145-250, 300-370); `origin/main:packages/fleet/src/shared/registry.ts` (425-440, 840-960, 1215-1230, 1247-1295); `origin/main:packages/domain/src/rules/merged-desk.ts` (`mergedDeskState`); `origin/main:packages/board/test/unit/drop.test.ts` (1-75, 95-150, 530-560, grep for `fixedLiveness('waiting')`, `worktrees:`, `mergedIndex`); `origin/main:packages/fleet/test/unit/registry.test.ts` (585-700); the plan files of the eight open `idea/*` plan branches (grep of `builds:` and touched files) and the file list of `feature/the-board-serves-under-a-path`.

Ran: `git fetch` of `origin main` and the open plan branches; `git rev-parse`, `git diff --stat` (empty over the cited files from `13bfe341f` and over `packages/` from `4f27712ec`); `gh pr list --search "Plan:" --state open`; `scripts/check-plan-headings.sh` and `scripts/check-plan-routes.sh` on the worktree (both pass). No tests ran; every fails-before and passes-after claim above comes from reading the code paths, as in round 1.
