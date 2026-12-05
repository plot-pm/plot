# The flaky tests depend on nothing shared

> Four tests that failed on main CI or in a full local run without a code change stop depending on ambient state or a timing they do not control, or, where the cause is not yet known, fail with enough detail to name it.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #3739, #3899
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Started:** 2026-12-04, Jan Wloka, `bug/the-merged-rows-tests-read-no-ambient-store`
- **Started:** 2026-12-04, Jan Wloka, `bug/the-worker-log-wheel-test-sees-its-menu`
- **Started:** 2026-12-04, Jan Wloka, `bug/the-page-channel-test-moves-only-fake-time`
- **Started:** 2026-12-04, Jan Wloka, `bug/the-gone-line-hop-test-names-what-it-saw`
- **Started:** 2026-12-04, Jan Wloka, `bug/a-test-waits-for-its-children-before-cleanup`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- Four tests no longer fail without a code change: `page-hears-channel.browser.test.ts`, `worker-log.browser.test.ts`, `dispatch.test.mjs`'s gone-line hop test and `registryd-main.test.ts`'s merged-rows tests.

<!-- Board impact: none. Test files only, plus at most a test seam in the code under test. -->

## Motivation

Verified on `origin/main` at `98b6b50bd` on 2026-12-04. All four tests are present under the same names, and no commit since 2026-11-24 changed the two browser test files.

**CI history.** Of the main-branch CI runs since 2026-11-20, 13 were re-run. Their failed first attempts show:

| Test | Failed first attempts on main | Runs |
|---|---|---|
| `page-hears-channel.browser.test.ts:48` "ignores the first welcome, refetches once for a burst, …" — `expected 3 to be 4` | 3 | 44902068432, 44909886058 (2026-11-21), 45073796184 (2026-11-22) |
| `worker-log.browser.test.ts:376` "does not scroll the list behind it when the backdrop takes a wheel" — 30 s timeout | 1 | 45181147170 (2026-11-23) |
| `dispatch.test.mjs:4984` "dispatch: the wrapper's gone line follows a hop to the new desk" — `not ok 1214` | 1 | 45076083508 (2026-11-22) |
| `registryd-main.test.ts:2641` "asks GitHub for 500 merged rows" | 0 (local full runs only, 2026-11-24 and 2026-11-26) | — |

None of the four failed in a first attempt after 2026-11-23. Four other re-runs were `helper-contracts` 16-minute timeouts, the subject of `the-helper-contracts-fit-their-limit`, and are out of scope.

**What the code shows, per test.**

- **`registryd-main` — cause determined.** The test calls `queueWorldForRepo(dir, dir, { calls: 0 })` with no index argument, so it takes the default `prIndexFile({ cwd: repoRoot })` (`packages/fleet/src/server/entry/registryd-main.ts:1076`). That store reads `process.env.PLOT_PR_INDEX_HOME` first (`packages/domain/src/adapters/pr-index/pr-index-file.ts:81-83`), and other fleet test files set that variable (`pr-store.test.ts`, `pr-reader.test.ts`, `auto-review.test.ts` among them). Where a complete store is found, `mergedBranches` takes the delta path and asks `pr-list --state merged --limit 500 --since …`, which the exact assertion refuses. The Bitbucket sibling at `:2652` has the same exposure. The test at `:2641` depends on ambient process state.
- **`worker-log` — strong hypothesis.** A 30 s timeout means an awaited step hung, not the assertion. The test opens the panel at the default 720 px viewport. Its sibling at `:407` sets `1280×1400` because, as its comment records, the row menu button drifted below the fold at each smaller size. `openPanel` clicks that button.
- **`page-hears-channel` — hypothesis.** The test installs Playwright's fake clock with `page.clock.install()` (`:35`), which keeps the clock running in real time between `runFor` calls, and counts `request` events that Node receives asynchronously. The page's throttle reads `Date.now` and `setTimeout` (`packages/board/src/app/lib/event-listener.ts:176-195`). Under load, real time between steps moves the window edges, so a later event can land inside the window and owe a trailing refetch the test never advances the clock for. The failing line is not named in the log (all three failures read `expected 3 to be 4`).
- **`dispatch` gone-line hop — not determinable.** The test waits up to 10 s in three polling loops on the agent pid sentinel, `.plot-worker.pid` and the gone line in the new desk, then asserts exactly one gone line there and none in the launch desk. `not ok 1214` does not say which assertion failed, so the race that lost is unknown.

## Design

### Approach

- **No retry, no raised timeout.** Each slice removes the dependency or adds detail; it never adds a retry or a longer timeout, as #3739 requires.
- **`registryd-main`:** both merged-rows tests pass an explicit empty store as the fifth argument, as `reads no rows from a missing store` already does.
- **`worker-log`:** the test sets the sibling's viewport before `makeScrollable`, and `openPanel` reports the menu button's bounding box and `scrollY` when its click times out.
- **`page-hears-channel`:** the test pauses the fake clock (`page.clock.pauseAt`) after the reload so only `runFor` moves page time, and every assertion that follows a `runFor` polls. Each poll names its step in its message, so a failure says which refetch was missing.
- **`dispatch` gone-line hop:** diagnostic first. Every assertion's message carries the wrapper log, both findings files and the manifest's `worktree` field read at the moment of SIGTERM. The slice ends with the cause named in the PR body from a reproduction or the next CI failure, and fixes it in the same slice only where that reading names it.

### Open Questions

- [ ] `[question-proof-runs]` #3739 says a test is fixed when 20 consecutive runs of its file pass, and 20 full fleet-suite runs for `registryd-main`. Recommended: each slice records its 20-run result in its PR body; for the browser tests the runs use `--repeat-each`-style looping of the one file, not the whole board suite, so the shared machine is not loaded.
- [ ] `[question-dispatch-follow-up]` If the gone-line race is not reproduced by 2026-12-12, does the diagnostic slice count as done? Recommended: yes. It ships the detail that names the cause on the next failure, and a follow-up plan fixes it.

## Slices

### Fleet store

- `bug/the-merged-rows-tests-read-no-ambient-store` — the two `mergedBranches` limit tests in `registryd-main.test.ts` pass an explicit empty store <!-- tests: the two tests pass with PLOT_PR_INDEX_HOME pointed at a complete current store (which fails them before the fix); 20 consecutive full runs of pnpm --filter @plot-pm/fleet exec vitest run pass --> → #3892

### Worker log

- `bug/the-worker-log-wheel-test-sees-its-menu` — the backdrop-wheel test sets a viewport that holds the row menu, and `openPanel` reports the button's position when it cannot click it <!-- tests: the test passes at its new viewport; 20 consecutive runs of worker-log.browser.test.ts pass --> → #3894

### Page channel

- `bug/the-page-channel-test-moves-only-fake-time` — `page-hears-channel.browser.test.ts` pauses the fake clock after the reload, polls after every `runFor`, and names each step in its assertion message <!-- tests: 20 consecutive runs of page-hears-channel.browser.test.ts pass; a deliberate removal of the trailing refetch in a local run fails with the step's name --> → #3896

### Dispatch hop

- `bug/the-gone-line-hop-test-names-what-it-saw` — diagnostic: every assertion of the gone-line hop test reports the wrapper log, both findings files and the manifest's worktree at SIGTERM, and the slice fixes the race where that detail names it <!-- tests: the test still passes; a forced failure (manifest left on the launch desk) prints all four readings; 20 consecutive runs of the test pass --> → #3900

### Cleanup races

- `bug/a-test-waits-for-its-children-before-cleanup` — `verify-keeps-the-release-checklist.test.ts` and `test/reconcile/pushmain.test.mjs` (the PLOT_PUSH_LOCK_WAIT holder test) wait for every child process they start, or kill it and wait for its exit, before they remove the directories it writes to <!-- tests: each file passes 50 consecutive runs under owned-run.sh with no entry left in TMPDIR and no ENOTEMPTY; the holder test asserts the holder process has exited before rmSync --> → #3903

## Notes

Created on 2026-12-04 from the Should items of sprint `plot-builds-axsy` (ends 2026-12-12). Intended sprint: `plot-builds-axsy`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should for all four slices, the tier of #3739 in the sprint. Each slice touches one test file; three fit before 2026-12-12. `Dispatch hop` is a diagnostic slice because the cause is not determinable from the code or the one CI log, and its fix may land after the sprint (see `[question-dispatch-follow-up]`).

The slices touch different test files and do not depend on each other. Heading order still runs them one after another, best-known cause first; each is small.
