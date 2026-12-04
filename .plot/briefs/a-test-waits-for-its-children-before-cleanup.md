## Implementation brief — the-flaky-tests-depend-on-nothing-shared (slice: Cleanup races)

- **Plan (canonical):** docs/plans/2026-12-04-the-flaky-tests-depend-on-nothing-shared.md on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/a-test-waits-for-its-children-before-cleanup` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (Auto-review is on)

This slice sits last in heading order. It waits on the four slices above it (`bug/the-merged-rows-tests-read-no-ambient-store`, `bug/the-worker-log-wheel-test-sees-its-menu`, `bug/the-page-channel-test-moves-only-fake-time`, `bug/the-gone-line-hop-test-names-what-it-saw`). Nothing waits on it.

### What to build

Two test files remove a directory while a child process still writes to it. The failure is a run that passes every assertion and then fails on cleanup: `ENOTEMPTY` from `rmSync`, or an entry that `scripts/owned-run.sh` finds in `TMPDIR` after the run (the 2026-10-11 measurement in CLAUDE.md, #1582, is the same class). The fix is in the tests: each file waits for every child it starts, or kills it and waits for its exit, before it removes the directories that child writes to.

Read at `63de945bb`:

- **`test/reconcile/pushmain.test.mjs`.** The holder test the plan names is `plot-push-lock.mjs take: a wait outlives PLOT_PUSH_LOCK_WAIT while the holder keeps changing` (about line 464). In its `finally`, `if (waiter.exitCode === null) waiter.kill()` sends the signal and does not wait for `close`. The file's `after()` (line 36) then runs `rmSync` over every `scratch()` directory while the node child can still be inside `lockDir(work)`. Await `closed` after the `kill()`, and assert the exit before `rmSync`. Line 360's test (`a second writer waits for the lock`) awaits `close` already; read the other `spawn` sites (grep `spawn(`) and check each one the same way before you declare the file done.
- **`packages/board/test/unit/verify-keeps-the-release-checklist.test.ts`.** The file creates `plot-verify-checklist-*` and `plot-verify-checklist-out-*` directories and removes them in `afterEach` (line 30). The cause is NOT determined. `record()` in `packages/board/src/server/entry/verify.ts` books through a worktree it cuts under `deskRoot(...)` (line 727) and reaches git through `Scripts`/`Refs`, which this test stubs. Find which write lands after the test body returns: run the file in a loop under `scripts/owned-run.sh` and name the entry and the writer, then fix that writer's wait. If the writer is production code that returns before its child exits, say so in the PR body and fix the wait in the smallest place; do not add a delay.

### Settled decisions — do not re-derive them

- **No sleep, no retry, no `force` widening.** `rmSync(..., { force: true })` already ignores a missing path and does not ignore `ENOTEMPTY`. A `setTimeout` before cleanup or a retry loop hides the child instead of ending it. #3739 forbids retries and longer timeouts, and this plan repeats that rule.
- **Remove by the exact name `mkdtempSync` returned.** Never glob over `TMPDIR`. The helpers `scratch()` (pushmain) and `roots` (verify test) already do this; keep them.
- **Wait for the child, not for the directory.** Await the child's `close` (or `exit`) event. Polling the directory for emptiness is the same sleep with a condition.
- **Absent is not clean.** An empty `TMPDIR` after one run says little: the plan's bar is 50 consecutive runs per file with none left behind.

### Done when

The plan's slice line is the specification: each file passes 50 consecutive runs under `owned-run.sh` with no entry left in `TMPDIR` and no `ENOTEMPTY`, and the holder test asserts the holder process has exited before `rmSync`.

Assertions that a naive fix would pass without:

- The holder test asserts `waiter.exitCode !== null` (or the awaited `close` code/signal) before any `rmSync`. Without it, `kill()` plus `await closed` in a `finally` can still pass while the cleanup order stays wrong.
- Show the fix catches the race. Before the fix, delay the child's exit in a local run (for example a `PLOT_PUSH_LOCK_WAIT` child that sleeps after `kill`) and confirm the `ENOTEMPTY` or the leaked entry appears. After the fix, the same delay passes. Record the result in the PR body.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Run the 50-run loops of the one file only, not the whole suite, so the shared machine is not loaded; record both 50-run results in the PR body. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. Test files carry no changeset by default; add one only if `plot-local-checks.mjs` asks for it. Write any new function as an arrow.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Read `inFlight` in `.plot/state/fixer-attempts/<pr>.json` before any hand fix of the PR.

### Scope guard

This branch owns `test/reconcile/pushmain.test.mjs` and `packages/board/test/unit/verify-keeps-the-release-checklist.test.ts`, plus at most the one production spot that the verify investigation names. The four sibling slices own `packages/fleet/src/server/entry/registryd-main.test.ts`, `worker-log.browser.test.ts`, `page-hears-channel.browser.test.ts` and `dispatch.test.mjs`; none overlaps these files. If a third file leaks entries, report it in the PR body rather than fixing it here.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
