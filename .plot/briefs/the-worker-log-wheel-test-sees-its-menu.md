## Implementation brief — the-flaky-tests-depend-on-nothing-shared (slice: Worker log)

- **Plan (canonical):** `docs/plans/2026-12-04-the-flaky-tests-depend-on-nothing-shared.md` on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/the-worker-log-wheel-test-sees-its-menu` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review, as the plan's `Review: pr` records

The first slice, `bug/the-merged-rows-tests-read-no-ambient-store`, has its PR (#3892). The two slices below this one (`Page channel`, `Dispatch hop`) touch other test files and do not depend on this slice.

### What to build

`packages/board/test/integration/worker-log.browser.test.ts`, test "does not scroll the list behind it when the backdrop takes a wheel" (line 376), failed once on main CI with a 30 s timeout (run 45181147170, 2026-11-23). A 30 s timeout means an awaited step hung, not the assertion. The likely hung step is the first click in `openPanel` (line 100), which targets the Fleet row's menu button.

That test never sets a viewport, so it runs at Playwright's default 720 px height. Its sibling "restores the scroll position it opened at when it closes" (line 407) sets `1280×1400`, and its comment records why: the row menu button drifted below the fold at each smaller size (735 px, then 918.5 px, then 1209 px).

Make two changes:

1. In the wheel test, call `page.setViewportSize({ width: 1280, height: 1400 })` before `makeScrollable(page)`, as the sibling does. Do not copy the sibling's comment. Share the number only if a shared constant is smaller than a second copy; if you add one, the sibling uses it too.
2. In `openPanel`, make a failed menu-button click report where the button was. When the click times out, throw an error whose message carries the button's `boundingBox()`, `window.scrollY` and the viewport size. Use a bounded click timeout (5 s, like the waits below it) so the error arrives before the 30 s test timeout.

The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **No retry, no raised timeout.** #3739 requires it. The 5 s click timeout in `openPanel` is a bound that produces a message, not a raised limit: the test timeout stays where it is.
- **The cause is a strong hypothesis, not a proof.** The CI log does not say which step hung. That is why change 2 exists: if the test fails again at 1400 px, the message names the position instead of a bare timeout. Do not claim a root cause in the PR body beyond what the 20-run result and the viewport comparison support.
- **Viewport, not scroll offset.** `makeScrollable` scrolls to 60 px on purpose (its comment: the button must stay visible so the reader position is real). Do not change that offset to make the button visible.
- **Wheel position.** The wheel is delivered at `(20, 20)`, outside the dialog. Check that this point is still on the backdrop at 1280×1400 before you rely on it; the assertion would otherwise pass for the wrong reason.
- **Rules carried over:** absent is not false; read the exit code, not the emptiness. A poll with a message beats a fixed `waitForTimeout`. The existing `waitForTimeout(200)` in the wheel test is a settle for a negative assertion; leave it.

### Done when

The plan's slice criteria are the specification: the test passes at its new viewport, and 20 consecutive runs of `worker-log.browser.test.ts` pass.

Assertions that exist because a naive change would pass without them:

- **Forced failure shows the reading.** Temporarily set the viewport back to 720 px height (or point the locator at a missing selector) and run the test once. It must fail within the click timeout and the message must contain the bounding box, `scrollY` and viewport. This catches a diagnostic that is wired to the wrong catch path. Revert before you commit.
- **20 runs of the one file only.** Loop `pnpm --filter @plot-pm/board exec vitest run <the file>` (or the project's browser-test invocation) 20 times. Do not loop the whole board suite: the machine is shared. Record the 20-run result in the PR body (`[question-proof-runs]`).

Plus: add a changeset (`'@plot-pm/board': patch`, description first, `bumps:` block last, with a `plan:` line inside the block). Do not run `pnpm build:board` for the diff: a PR carries no generated bundle. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/board/test/integration/worker-log.browser.test.ts` and one changeset file. Nothing else: no change to the worker-log component, to `makeScrollable`'s default, or to other tests' viewports.

In flight: `bug/the-merged-rows-tests-read-no-ambient-store` (#3892) edits `packages/fleet/.../registryd-main.test.ts`. `Page channel` and `Dispatch hop` edit `page-hears-channel.browser.test.ts` and `dispatch.test.mjs`. No overlap.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
