## Implementation brief — a-board-test-signals-no-live-agent

- **Plan (canonical):** `docs/plans/2026-12-05-a-board-test-signals-no-live-agent.md` on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/a-board-test-signals-no-live-agent` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** repo convention (CI green + review)

One slice. Nothing waits on it and it waits on nothing. Sprint `plot-runs-axsy-unattended`, tier Could.

### What to build

The failure: `endDesks` (`packages/board/test/rm-tree.mjs:91-116`, same code in `packages/fleet/test/rm-tree.mjs`) reads a fixture's `.plot-worker.wrapper.pid` and signals `-pid` (SIGTERM, then SIGKILL) when the process's command line contains `PLOT_WRAPPER_PID_FILE` (`isWrapper`). Every real Plot wrapper on the machine carries that string. A fixture pid file that outlived its wrapper, with the pid reused by a live fleet agent's wrapper, takes down that agent's whole group. Board tests run on the machine that runs this repository's fleet.

The fix: send each signal through `signalRecorded(file, signal, { command: 'PLOT_WRAPPER_PID_FILE', group: true })` from `test/reconcile/own-process.mjs:230`. It compares the process start time with the pid file's mtime and refuses a pid started after the file was written. A refused pid is left alone and named on stderr. Second change: `test/e2e/monitors-end.test.mjs:220` creates `plot-monitors-end-*` with `mkdtempSync` in the real `TMPDIR` and never removes it. Remove it by the exact name `mkdtempSync` returned, in the test's `finally`. `test:e2e` does not run under `owned-run.sh`, so nothing else reports that leak. The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **Use `signalRecorded`, not a new check.** It already refuses a start-time mismatch, and `monitors-end.test.mjs:224-228` asserts that refusal against a `sleep` impostor. A second, local implementation of the same stamp check would be the undeclared duplicate this repo forbids.
- **`isWrapper`'s command-line match alone is not enough.** It cannot tell a fixture's wrapper from a live fleet agent's wrapper, because both carry `PLOT_WRAPPER_PID_FILE`. The stamp is what separates them. Keep `command: 'PLOT_WRAPPER_PID_FILE'` as the leader check and add the stamp; do not replace one with the other.
- **The two `rm-tree.mjs` copies stay two copies.** `ci.yml` (around line 2250-2300, the *A teardown does not race a child* step) allows one raw recursive `fs.rmSync` per package, and the fleet header says a fleet test does not import the board's test tree. Do not merge them. The plan asks for a test that asserts both hold the same `endDesks`.
- **Both copies must import `signalRecorded` from the repo-root `test/reconcile/own-process.mjs`.** `test/reconcile/verify-pinned-run.test.mjs:26` already imports from `packages/board/test/rm-tree.mjs` in the other direction, so crossing this boundary has precedent. Check that the import path resolves from both packages and that typechecking (`rm-tree.d.mts` exists beside each copy) still passes.
- **Keep SIGTERM first, then SIGKILL after `waitGone`.** `plot-tmp.sh` traps remove their temp entries on SIGTERM and cannot on SIGKILL. The existing order has a reason; do not change it.
- **Absent is not false; read exit codes, not emptiness.** `signalRecorded` returns `false` for both a refusal and a missing or unreadable file. Name a refusal on stderr only where the pid is alive; a wrapper that already exited is the normal case and needs no message.

### Done when

The plan's slice `tests:` note is the specification:

1. A test that fails before the fix: a fixture desk whose `.plot-worker.wrapper.pid` names a live process carrying `PLOT_WRAPPER_PID_FILE` in its command line, with a start time later than the file's mtime, is NOT signalled by `endDesks`. A naive implementation that keeps `isWrapper` alone passes every other test and fails this one. Run it against the unfixed code and see it fail first.
2. A real fixture wrapper is still ended. This catches an over-strict stamp check that makes `endDesks` signal nothing, which the first test cannot see.
3. The monitors-end test leaves no `plot-monitors-end-*` entry in `TMPDIR`.
4. A test asserts that the two `rm-tree.mjs` copies hold the same `endDesks`.

Plus: no changeset is needed, because the change is test helpers only (the plan's Changelog says no user-facing change). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. The change touches no `.sh` file, so `scripts/check-shell-lines.sh` is not in play; if that changes, growth is paid for in the same change.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (add `--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/board/test/rm-tree.mjs`, `packages/board/test/rm-tree.d.mts`, `packages/fleet/test/rm-tree.mjs`, `packages/fleet/test/rm-tree.d.mts`, `test/e2e/monitors-end.test.mjs`, and the one new test file for the points above. `test/reconcile/own-process.mjs` is read-only here: if `signalRecorded` needs a change, report it rather than editing it. Other members of tracking issue #1851 and #1538's LOW findings stay on the tracker. No other slice of this plan exists; the other plans of the sprint were not checked for overlap with these files.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
