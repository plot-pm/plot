## Implementation brief — the-flaky-tests-depend-on-nothing-shared (slice: Page channel)

- **Plan (canonical):** docs/plans/2026-12-04-the-flaky-tests-depend-on-nothing-shared.md on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/the-page-channel-test-moves-only-fake-time` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

The slice has no dependency on the other three slices (`the-merged-rows-tests-read-no-ambient-store`, `the-worker-log-wheel-test-sees-its-menu`, `the-gone-line-hop-test-names-what-it-saw`). Each touches a different test file. Heading order only sequences them.

### What to build

`packages/board/test/integration/page-hears-channel.browser.test.ts`, first test (`:48`, "ignores the first welcome, refetches once for a burst, …"), failed 3 times on main CI as `expected 3 to be 4` (runs 44902068432, 44909886058, 45073796184). The number is the last `expect.poll(boardRequests).toBe(before + 3)`: the final `emit` produced no refetch.

The cause is a hypothesis, and the code supports it. `openBoard` calls `page.clock.install()`, which keeps the page clock running in real time between `runFor` calls. The page throttle (`listenForEvents`, `packages/board/src/app/lib/event-listener.ts:176-195`) reads `now()` and `setTimeout`, and `ruleEventWindow` (`packages/domain/src/rules/event-window.ts:37-40`) admits an event only when `now - admittedAt >= windowMs`. Under load, real time between steps moves `admittedAt` and the trailing timer. The last `emit` then lands inside a window and owes a trailing refetch that the test never advances the clock for. `request` events also reach Node asynchronously, so the count read by a bare `expect(...).toBe` can trail the page.

Change the test file so that only `runFor` moves page time:

- After the reload in `openBoard`, pause the fake clock (`page.clock.pauseAt`). Pause once, so every test that uses `openBoard` gets it.
- Every assertion that follows a `runFor` polls (`expect.poll`) rather than reading the count once. This covers the two bare `expect(boardRequests()).toBe(before)` and `toBe(before + 2)` after `runFor` in the first test, and the same shape in the other tests of the file.
- Every poll names its step in its message (`expect.poll(fn, { message: 'trailing refetch at window end' })`), so a failure says which refetch is missing. All three CI failures read `expected 3 to be 4` and the log does not name the line.

Read the plan's Design › Approach for this slice. The plan is canonical, and this brief is orientation.

### Decisions the plan settles — do not re-derive them

**No retry and no raised timeout.** #3739 requires this. A longer `expect.poll` timeout or a retried test hides the race and does not remove it.

**Pausing is the fix, not polling alone.** Polling only absorbs the lag of Node receiving `request` events. It does not stop the real-time drift of window edges, which the `3 to 4` failure points to.

**Pause time must lie in the future.** `pauseAt` fast-forwards to the time you give it and fires timers on the way, and it refuses a time in the past. Pick a time a short step after the install time and confirm in a local run that the page's own startup timers still behave. Check that a paused clock does not stall the `networkidle` wait in `openBoard` or the `second` page in test 2.

**Test 2 uses `follower.clock.runFor` on a second page.** Check whether the clock is per page or per context in the installed Playwright (`^1.61.1`) before you assume the pause covers `second`. Do not widen the slice into a rewrite of test 2.

**Scope is test files only.** Board impact is none (plan comment). The slice may touch `event-listener.ts` only if a local run shows the page code itself is wrong, and then report it instead of changing it.

**Carried rules.** Absent is not false, so a missing refetch is a count and not a verdict on the channel. Read an exit code, never emptiness.

### Done when

The plan's slice line is the specification:

- 20 consecutive runs of `page-hears-channel.browser.test.ts` pass. Loop the one file and not the whole board suite, so the shared machine stays unloaded (plan `[question-proof-runs]`). Record the 20-run result in the PR body.
- A deliberate removal of the trailing refetch (the `setTimeout` branch in `arrive`, `event-listener.ts:189-192`) in a local run fails, and the failure message names the step. Revert the removal before you commit. This catches a test that passes with or without the behaviour it claims to cover.

Plus: no changeset (test files only), and no generated bundle in the diff (`scripts/check-no-bundle-diff.sh`). For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/board/test/integration/page-hears-channel.browser.test.ts`.

In flight: `bug/the-merged-rows-tests-read-no-ambient-store` (#3892, `registryd-main.test.ts`) and `bug/the-worker-log-wheel-test-sees-its-menu` (#3894, `worker-log.browser.test.ts`). Neither touches this file or `event-listener.ts`. `bug/the-gone-line-hop-test-names-what-it-saw` is not started and touches `dispatch.test.mjs`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
