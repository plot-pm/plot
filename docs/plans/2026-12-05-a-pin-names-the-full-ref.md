# A pin names the full ref

> The reaper pins the branch's own tip through `refs/heads/<branch>`, and the pruner keeps a pinned ref while any younger row still names it, so every printed restore command points at a commit that is kept.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #2852
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/a-pin-names-the-full-ref`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-07, v2.42.0

## Changelog

- `plot-reap` pins a branch's tip from `refs/heads/<branch>`, so a tag with the same name as the branch no longer makes it pin the tag's commit and delete the branch.
- Pruning old reaped pins keeps a pinned ref while a younger row still names it, so restoring a branch and reaping it again keeps the second restore command working for its full 30 days.

<!-- Board impact: none. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05.

- **The pin resolves the short name.** `pinTip` (`packages/board/src/server/entry/reap.ts:379-385`) calls `ctx.refs.resolve(branch)`, which runs `git rev-parse <branch>`. Git checks `refs/tags/<name>` before `refs/heads/<name>`. The delete sites (`:1138`, `:1365`, `:1520`) run `deleteBranch`, which removes `refs/heads/<branch>`. With a tag of the same name, the reaper pins the tag's commit and deletes the branch, and the printed restore command names the wrong commit. The pin is the only recovery for a destructive path.
- **An old row prunes a ref a newer row needs.** `prune` (`packages/domain/src/adapters/pinned-tips/pinned-tips-file.ts:118-148`) runs `git update-ref -d row.ref` for every stale row and does not check `kept`. Restoring a branch and reaping it again at the same tip writes the same ref with a second row. When the first row turns 30 days old, the ref is deleted and the second row points at nothing.

## Design

### Approach

- `pinTip` resolves `refs/heads/${branch}`. The restore line still prints the short name.
- `prune` deletes a stale row's ref only where no row in `kept` names the same ref; the stale row leaves the file either way.

### Open Questions

None.

## Slices

### Pin and prune

- `bug/a-pin-names-the-full-ref` — `pinTip` resolves `refs/heads/<branch>`, and `prune` keeps a ref that a younger row names <!-- tests: tests that fail before the fix: a sweep.test.mjs case with a tag and a branch both named feature/x at different commits pins the branch's tip and prints it in the restore line; a pinned-tips adapter test with two rows naming one ref, one 31 days old and one 1 day old, keeps the ref and drops only the old row --> → #3917

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should. Both findings break the recovery a destructive path relies on. One slice for two small changes in two files; it fits the week.

**Scope:** #2852 holds two MEDIUM and five LOW findings on PR #2850. Both MEDIUM findings are planned. The LOW findings (an unchecked tip between pin and delete, refs left without a row on a failed append or delete, the non-atomic rewrite, the `feature`/`feature/x` test that passes by sort order, the 31-day test that checks only the ref, the unused `runBranchKind` export) stay on the issue.
