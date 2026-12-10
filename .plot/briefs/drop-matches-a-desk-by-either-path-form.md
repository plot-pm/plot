## Implementation brief — drop-matches-a-desk-by-either-path-form

- **Plan (canonical):** `docs/plans/2026-12-10-drop-matches-a-desk-by-either-path-form.md` on `main`
- **Approved:** 2026-12-10, jwloka, plan-PR #4106 merged
- **Branch:** `bug/drop-matches-a-desk-by-either-path-form` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repo's PR review (`Review: pr`); issue #2613 holds the findings this slice closes
- One slice, nothing above or below it, no `waits:` line.

### What to build

The drop and the registry decide "which branch is checked out at this desk" with two different joins. `drop.ts` `resolveCheckedOutBranch` compares the manifest's `worktree` with the path `git worktree list` prints as plain strings. The registry's `branchOf` (`registry.ts:895-898`) keys a map by the listed path and resolves only the manifest side. Where one side is the symlinked form (`/var/...`) and the other the real form (`/private/var/...`, the macOS case), the drop misses the desk, falls back to `entry.branch`, which is `''` after a cleared manifest branch, and refuses a merged desk with "the agent is still running". The registry also shows such a desk as `waiting` instead of `finished` when the manifest holds the real form and git lists the symlinked form.

Build one domain rule and one resolver that both callers ask:

- `deskBranch` in `packages/domain/src/rules/desk-branch.ts`, an `export const` arrow. Input: the desk's path with its resolved form, the listed worktrees each with path and resolved form, and the manifest's branch. It skips listed worktrees with an empty branch, returns the branch of the first remaining worktree whose path or resolved path equals the desk's path or resolved path, and otherwise returns the manifest's branch. An empty desk path matches nothing and answers the manifest's branch. String work only; no filesystem, no new import.
- `deskBranchReader` exported from `packages/fleet/src/shared/registry.ts`: `(worktrees: WorktreeInfo[]) => (entry: Pick<AgentEntry, 'worktree' | 'branch'>) => string`. It takes each listed path's resolved form once through the private `realpathOrUndefined` (`:432`), and the returned function takes the entry's resolved form and calls `deskBranch`. In `readAgentRegistryWithInfo`, hoist the `worktrees` listing out of the synthesis block, set `branchOf = deskBranchReader(worktrees)`, and delete the `deskBranches` map.
- `resolveCheckedOutBranch` in `packages/board/src/server/drop.ts` calls its own lister and answers `deskBranchReader(list)(entry)`; a throwing lister still answers `entry.branch`. Fix the docblocks at `drop.ts:77-82`, `:155-160` and `:195-202` to state the shared rule; delete the "without that module's realpath fallback" sentence.
- Make the `drop()` test helper in `packages/board/test/unit/drop.test.ts` hermetic: `worktrees` defaults to a counting lister that answers `[]`, and the count is a new field on the helper's `Captured` result.
- A changeset for package `plot`, patch, description first, no `bumps:` block needed (no skill changes).

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive

- **The export is a reader builder, not the raw realpath helper.** Exporting only `realpathOrUndefined` makes each caller assemble the `deskBranch` input itself, and two assemblies are the drift this plan removes. Panel round 1 weighed both; the builder won.
- **Path normalisation stays on the caller's side.** The rule takes `realpathSync` readings as values and reaches no filesystem. An unresolvable path carries no resolved form and is never read as a non-match (same as `ManifestReading.worktreeReal`).
- **Do not share the synthesis loop.** `registry.ts:862-887` already asks `deskManifest` for the listed-path-to-manifest join. It makes no branch decision, so it stays; only the listing moves out of the block (`question-synthesis-join`).
- **The "no `git` process" test becomes a counting-lister assertion, not a removal.** A `waiting` case with no `worktrees` option asserts the lister ran once and the drop answered from `entry.branch`. Removal lost: the counting lister pins the helper's default where the lister is reached.
- **The symlink fixture runs on every platform.** Create a real directory and a symlink to it under a temp directory; the real form is `fs.realpathSync` of the created directory (`os.tmpdir()` on macOS is itself under the `/var` symlink). The case must fail on Linux CI before the change.
- **Widening the match cannot drop a live worker.** `mergedDeskState` turns `waiting` into `finished` only where the desk pid is dead, and `pidAlive(entry.worktree)` reads the manifest's own path. A drop case pins it.
- **Known residual, out of scope:** `gitWorktrees` answers `[]` on a failed listing (`registry.ts:1225`), so a failed listing on a cleared manifest still refuses "the agent is still running". The refusal is safe. Do not change it here.
- **Style:** new code is arrow functions (`export const f = ...`), in the domain and in any helper you write in the board or tests. TSDoc states what the export does, its parameters, return and failure; no decision history (that goes in the commit message). Terminology: `Agent`, not `Worker`, as the actor.
- **Carried invariants:** absent is not false (an unresolved path is no non-match); read the exit code, not the emptiness.

### Done when

The plan's `## Done when` and test list are the specification. Tests that fail before the change:

- `packages/domain/test/desk-branch.test.ts`: desk in symlinked form, listed in real form → listed branch (fails before: module missing); forms swapped; desk with no resolved form matches by exact path; empty desk path answers the manifest's branch although a listed worktree carries a path (catches a rule that matches `'' === ''`); a listed worktree with an empty branch is skipped and the manifest's branch answers; no match answers the manifest's branch.
- `packages/board/test/unit/drop.test.ts`, each symlink case with `liveness: fixedLiveness('waiting')`, manifest `branch: ''`, `prIndex: () => mergedIndex(<listed branch>)`, `pidAlive: () => false`: manifest on the symlink + listing on the real path drops with reason `manifest removed — agent was finished` (fails before: "still running"); same with forms swapped (fails before). Live-worker guard: `pidAlive: () => true` answers `dropped: false`, reason matches /still running/, manifest file still present (passes before and after; a guard). Counting-lister case (test-only, not fails-first). One case with no `worktrees` option and no spy, `waiting`, manifest `branch` merged in the index: the drop still drops on `entry.branch`, whether or not `TMPDIR` lies in a checkout.
- `packages/fleet/test/unit/registry.test.ts` via `readAgentRegistryWithInfo`, `waiting` liveness, `pidAlive: () => false`, manifest `branch: ''`, MERGED index row for the listed branch, assert `entry.state === 'finished'`: manifest real form + listing symlinked (fails before: map keyed by the listed path, only the manifest side resolved → stays `waiting`); manifest symlinked + listing real (passes before through the `:897` fallback; regression guard).

Plus: the board bundle is generated and a PR must carry no generated bundle (`scripts/check-no-bundle-diff.sh`); run `pnpm build:board` only to test locally, then restore generated paths. Add the changeset (`plot`, patch). For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`.

No `.sh` file is in scope. If you touch one anyway, `scripts/check-shell-lines.sh` refuses growth: pay for it in the same change, with no `;`/`&&` joining or folded `fi`/`done`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

Own: `packages/domain/src/rules/desk-branch.ts` (new) and its test, the domain's rules index/export if the package keeps one, `packages/fleet/src/shared/registry.ts` (`deskBranchReader`, listing hoist, `branchOf`), `packages/board/src/server/drop.ts` (`resolveCheckedOutBranch` and three docblocks), `packages/board/test/unit/drop.test.ts`, `packages/fleet/test/unit/registry.test.ts`, one changeset. Do not touch `desk-manifest.ts`, the synthesis loop's `deskManifest` join, `gitWorktrees`, or the plan file. No commit changed these paths between the plan's verification (`13bfe341f`) and the brief's read (`e49932a7a`). Other slices in flight on `registry.ts` or `drop.ts` were not checked; if a rebase conflicts there, report it rather than resolving by taking a side.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
