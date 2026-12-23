Position: proceed

Lens: cost. Verified against origin/main at a7b11cc50.

## Findings

- `[cost-realpath-free]` The plan never states the per-read realpath cost. It is near zero. `registry.ts:880` already calls `realpathOrUndefined(wt.path)` once per listed non-main worktree with a branch, inside the synthesis loop, and `registry.ts:854` does the same once per manifest. `branchOf` today adds one `realpathSync` per call (`registry.ts:897`), and it is called per entry in `refreshStates`, `countFinishedDesks` and the merge refinement. The slice can resolve each listed path once while building `deskBranches` and share the value with the `deskManifest` call. That makes the change cost-neutral or cheaper. Repo has 75 worktrees; one tick is about 75 `realpathSync` calls, which are cached stat calls and are dwarfed by the `git worktree list` spawn in the same read. The plan should say "hoist, do not add" so an implementer does not add a second pass.
- `[cost-callers-small]` Blast radius is small and the plan is silent on it. `branchOf` is a closure local to the registry read (`registry.ts:895`), passed to `refreshStates` and `countFinishedDesks` (`registry.ts:908,1025`). `resolveCheckedOutBranch` has one caller (`drop.ts:225`). `WorktreeInfo` and `WorktreeLister` (`registry.ts:714,726`) are unchanged. The only external consumers are `drop.ts:6` and `drop.test.ts:29`. The registry runs once per fleetd tick (`registryd-main.ts:4120`), and fleetd and the board share it, so a mistake in the shared rule would reach both. The tests listed cover that.
- `[cost-no-gates-touched]` No artifact or shell-line gate is touched. The change is TypeScript in `packages/domain/src/rules/`, `packages/fleet/src/shared/registry.ts`, `packages/board/src/server/drop.ts` and tests. `check-shell-lines` counts shipped shell only. `check-no-bundle-diff` refuses generated bundles in the PR, and the plan does not commit one, but board and fleet source changes rebuild bundles on main. The plan should name `check-no-bundle-diff` as a thing the implementer must not stage after `pnpm build:board`. The domain coverage thresholds (`packages/domain/vitest.config.ts:32`) apply to the new rule, and the five listed domain cases cover its branches. The domain purity gate is satisfied because the rule takes realpath readings as values.
- `[cost-stale-lines]` Line citations are stale. The plan cites `branchOf` at `registry.ts:903-906`. It is at `registry.ts:895-898`. It cites `registry.ts:850-852` for the both-forms property. The comment is at `:847-852` and the manifest readings at `:852-854`. The docblock and `drop.ts:162-171` citations are correct. Re-derive the lines on implementation.
- `[cost-readings-gap]` The plan says "The registry exports the readings it already builds so the drop does not build a second set". `manifestReadings` is private to `readRegistry` and describes manifests. It is not a set of listed-worktree readings, and the drop has one entry and one listing. An implementer would not know what to export. Better: export a small helper (for example `listedWithReal(worktrees)`) or have the drop call `realpathSync` itself. That is one realpath per listed worktree on a rare manual action, so cost is a non-issue. The plan should pick one.
- `[cost-tier-scope]` Could tier and one slice match the spend. One bug with a drop refusal that a person can work around, one domain rule, two call sites and one test helper change. Splitting the hermetic-test change (LOW finding, `drop.test.ts:121-138`) into its own slice would not pay for the extra PR, CI round and review. The `[question-synthesis-join]` recommendation (leave the synthesis loop) is the right cost call.
- `[cost-ci]` CI cost is one PR. The domain rule and the board and fleet changes select the domain, board and fleet vitest suites and the typechecks. `test:e2e` is not needed locally. The new tests are unit tests with real temp symlinks and no host call. The empty-lister default removes one `git` spawn per `drop.test.ts` case, which is a small saving.

## Rubric

- (a) Stale or false: the line numbers above, and "exports the readings it already builds".
- (b) Gaps that would stop an implementer: the readings export is ambiguous (`cost-readings-gap`). Nothing else blocks.
- (c) Shippable as one slice: yes, after the two amendments to wording.

## Summary

Cost is low: realpath work is already done per listed worktree, two call sites, no gate affected.
The plan is honest about tier and scope but omits the cost statement and cites stale lines.
Proceed; fix the readings-export wording and state "hoist the realpath, add none".
