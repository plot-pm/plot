Position: proceed
Shape: O

Findings (lens: shape and slices)

1. Feature Overlap: no clash. `resolveCheckedOutBranch` (packages/board/src/server/drop.ts:162-171) matches by exact string only, and `branchOf` (packages/fleet/src/shared/registry.ts:903-906) resolves only the manifest side. Both match the plan's description. `deskManifest` (packages/domain/src/rules/desk-manifest.ts:170) answers a different question (manifest named, unnamed or several), so a new `deskBranch` rule is not a duplicate. Minor: `deskBranch` takes "the first matching worktree", while `deskManifest` has a `several` outcome. The plan does not say why first-match is safe where two listed worktrees resolve to one real path. This is an edge case, not a blocker.
2. Symmetry: the slice's tests name each input and its output (symlink/real in both directions, no resolved form, empty listed branch, no match), plus the failing-before drop case. The failure of the listing itself (lister throws, drop.ts:167-169) falls back to `entry.branch` today and is not named in the tests. Add one case so the kept behaviour stays pinned.
3. Scattered slices: none. The MEDIUM and LOW findings both map to the single slice. Bundling the hermetic-test change with the rule is a small second aspect, but it is one test helper and it is tied to the same files.
4. Feature Gap: none. The slice builds on existing readings (`realpathOrUndefined`, `ManifestReading`) and no scenario depends on an element the plan does not build.
5. Obfuscated slices: n/a, one slice.
6. Groundwork first: shape is O, not V, so no seam requirement. The one slice contains the shared seam itself.
7. Tracer first: shape is O, not A, so it does not apply. The plan holds no unproven technology.

Missing `### Kept behaviour` (non-blocking for a one-slice bug): the exact-path match, the `entry.branch` fallback and the empty-branch fallback should be listed. They are implied by the test list.

Summary:
- Single domain-rule slice (shape O); no overlap with `deskManifest`, no gap and no scattered scenario.
- Gaps are small: no test for a lister that throws, and no first-match note for two worktrees that share one real path.
- Position: proceed.
