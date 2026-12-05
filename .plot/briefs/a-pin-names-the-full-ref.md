## Implementation brief — a-pin-names-the-full-ref

- **Plan (canonical):** [docs/plans/2026-12-05-a-pin-names-the-full-ref.md](../../docs/plans/2026-12-05-a-pin-names-the-full-ref.md) on `main`
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/a-pin-names-the-full-ref` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** standard PR review

One slice, no slice above or below it, no `waits:` line.

### What to build

Two defects in the recovery path of a destructive action. The reaper pins a branch's tip at `refs/plot/reaped/<branch>/<sha>` before it deletes the branch, and prints `restore: git branch <branch> <sha>`. The pin is the only way back. Fix two places where the pin points at the wrong commit or at nothing (issue #2852, both MEDIUM findings; verified on `origin/main` at `e700e11e3`, unchanged at `4d6a5861d`).

1. **`pinTip` resolves the short name.** `packages/board/src/server/entry/reap.ts:379-385` calls `ctx.refs.resolve(branch)`, which runs `git rev-parse <branch>`. Git checks `refs/tags/<name>` before `refs/heads/<name>`. The delete sites (`:1138`, `:1365`, `:1520`) remove `refs/heads/<branch>`. With a tag and a branch of one name at different commits, the reaper pins the tag's commit, deletes the branch, and prints a restore command for the wrong commit. Change the call to `ctx.refs.resolve(`refs/heads/${branch}`)`. `pinnedTips.pin(branch, sha)` and the printed `restore: git branch ${branch} ${sha}` keep the short name.
2. **`prune` deletes a ref a younger row still names.** `packages/domain/src/adapters/pinned-tips/pinned-tips-file.ts:118-148` runs `git update-ref -d row.ref` for every stale row and never reads `kept`. Restoring a branch and reaping it again at the same tip writes the same ref `refs/plot/reaped/<branch>/<sha>` with a second row. When the first row passes 30 days, the ref is deleted and the second row's restore command points at nothing. Change `prune` so a stale row's ref is deleted only where no row in `kept` has the same `ref`. The stale row leaves the file either way. `removed` lists only refs actually deleted.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **Resolve through the full ref, not through `--verify` or a tag check.** `refs/heads/<branch>` names exactly the ref the delete sites remove, so the pin and the delete cannot disagree. A "refuse when a tag of that name exists" guard would keep the branch and reap nothing for a name collision that the full ref already handles correctly.
- **Do not touch `Refs.resolve`.** It serves callers that pass a SHA, `origin/<x>` or a tag on purpose. Changing it is a repo-wide diff with no bearing on this bug. `loose-delete-command.ts:105-116` already resolves `refs/heads/${branch}` before pinning, so it needs no change.
- **Prune keeps the file row semantics.** The fix is a guard on the `update-ref -d` loop. Do not dedupe rows, rewrite the append path, or change the 30-day rule.
- **Out of scope, stays on #2852:** the unchecked tip between pin and delete, refs left without a row on a failed append or delete, the non-atomic rewrite, the `feature`/`feature/x` test that passes by sort order, the 31-day test that checks only the ref, the unused `runBranchKind` export. If you touch one, report it instead.
- **Absent is not false; read the exit code.** `resolve` and `pin` answer through `PortResult`. A failed resolve still returns `null` from `pinTip`, and the caller keeps the branch.

### Done when

The plan has no `## Done when` list; its Slices line names the two tests that must fail before the fix:

- A `test/reconcile/sweep.test.mjs` case: a tag and a branch both named `feature/x` at different commits. The sweep pins the branch's tip (not the tag's commit) and prints that sha in the restore line. This catches a fix that resolves the right ref but pins or prints the wrong sha, and it fails on `main` today.
- A pinned-tips adapter test (no adapter test file exists yet: add `pinned-tips-file.test.ts` beside the adapter, following the nearest adapter test in `packages/domain`) with two rows naming one ref, one 31 days old and one 1 day old. After `prune`, the ref still exists (`git rev-parse` on it), the file holds only the young row, and `removed` does not list the ref. Add the inverse: a stale row whose ref no row in `kept` names still deletes the ref, so the guard is not "never delete".

Plus: add a changeset from `.changeset/_template` (package `plot`, `patch`, description first and `bumps:` block last, skills `plot-reconcile` or the skill that owns the reaper — check `skills/` and name a real directory; `./scripts/check-changeset-packages.sh` refuses a typo). Use the plan's two Changelog lines as the description. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. Do not run `test:e2e` locally. If you touch a `.sh` file, `scripts/check-shell-lines.sh` refuses growth: remove shell elsewhere in the same change. This slice should touch none. Domain code is arrow functions; keep TSDoc factual (what, parameters, return, failure), with no history of the decision.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Commit subject style: `plot-reap: <description>`.

### Scope guard

This branch owns `packages/board/src/server/entry/reap.ts` (the `pinTip` call), `packages/domain/src/adapters/pinned-tips/`, `test/reconcile/sweep.test.mjs`, one new adapter test and one changeset. Verified at dispatch: no other open slice of this plan, and no commit on `main` since `e700e11e3` touches `reap.ts` or the pinned-tips adapter. If you find something the plan did not anticipate, report it rather than improvising outside scope.
