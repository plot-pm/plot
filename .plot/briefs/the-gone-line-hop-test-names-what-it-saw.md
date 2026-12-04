## Implementation brief — the-flaky-tests-depend-on-nothing-shared (slice: Dispatch hop)

- **Plan (canonical):** docs/plans/2026-12-04-the-flaky-tests-depend-on-nothing-shared.md on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/the-gone-line-hop-test-names-what-it-saw` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This slice sits under its own heading, `### Dispatch hop`, and depends on no other slice. The three slices above it (`the-merged-rows-tests-read-no-ambient-store` #3892, `the-worker-log-wheel-test-sees-its-menu` #3894, `the-page-channel-test-moves-only-fake-time` #3896) edit other test files. The slice below it, `a-test-waits-for-its-children-before-cleanup`, touches `verify-keeps-the-release-checklist.test.ts` and `test/reconcile/pushmain.test.mjs`, not `dispatch.test.mjs`.

### What to build

`test/reconcile/dispatch.test.mjs:4984`, "dispatch: the wrapper's gone line follows a hop to the new desk", failed once on main CI (run 45076083508, 2026-11-22) as `not ok 1214`. The log does not say which assertion failed, so the lost race is unknown. The plan's #3739 forbids a retry and a longer timeout. This slice therefore adds detail first and fixes only what that detail names.

Make every assertion in that one test carry four readings in its message, taken at the moment of failure: the wrapper log, `.plot-worker.monitor.worker.jsonl` in the launch desk (`wt`) and in the new desk (`wt2`), and the manifest's `worktree` field as read right when the test sends SIGTERM. Write one helper arrow, local to the test, that builds this text, and call it from all five `assert.*` sites and the two polling loops' timeouts. The three polling loops (agent sentinel plus `.plot-worker.pid`, `findingsB`) each name which wait timed out. Where the failure leaves the desks behind, clean them in a `finally`, as the test next to it does.

### The decisions the plan settles — do not re-derive them

**No retry, no raised timeout.** The 10 s loops stay at 10 s. Raising them would hide the race and #3739 refuses it.

**Diagnostic first, fix only where the reading names the cause.** The plan's `[question-dispatch-follow-up]` recommends that the slice counts as done without a reproduction if none occurs by 2026-12-12: it ships the detail, and a follow-up plan fixes the race. Do not guess a fix to make the slice look complete.

**One lead the code shows, not yet proven.** The test rewrites the manifest's `worktree` field with `fs.writeFileSync(manifest, raw.replace(...))` as soon as the sentinel and `.plot-worker.pid` exist. The wrapper writes `.plot-worker.pid` and then stamps the same manifest (`packages/fleet/src/server/entry/worker-wrapper.ts:138-150`, `writeManifestStamp`, `packages/fleet/src/shared/manifest-stamp.ts`), which reads the file, builds the new text and renames it into place. If the test's rewrite lands between that read and that rename, the stamp restores the launch desk's `worktree`. The wrapper then reads the manifest at exit (`watchedDesk`, `worker-wrapper.ts:154`), takes the launch desk, and writes the gone line into `wt`, so `findingsB` never appears. Both failure assertions would then read "the gone line must land in the NEW desk's findings file". Treat this as a hypothesis the new detail confirms or refutes: the manifest's `worktree` at SIGTERM reads `wt` in that case. If the reading confirms it, the fix is in the test: wait until the stamp has landed (the manifest carries the wrapper's `pid` field) before rewriting `worktree`. It is not in the wrapper, which is working as designed. Two other candidates the detail also separates: the "newest manifest by mtime" pick choosing another agent's file, and the wrapper not yet waiting when SIGTERM arrives.

**Rules carried over:** read the exit code, never the emptiness; absent is not false. `findingsA` absent is the passing state, so its message must say "absent" and not "empty".

### Done when

The plan's `## Slices` line for this branch is the specification: the test still passes; a forced failure (manifest left on the launch desk) prints all four readings; 20 consecutive runs of the test pass. Lift these:

- **The forced failure.** Run the test once with the manifest rewrite removed locally and check that the output holds the wrapper log, both findings files and the manifest's `worktree` (the launch desk). A message that only names the assertion would pass the plain run and be useless on the next CI failure.
- **20 runs of the one test** (`node --test --test-name-pattern 'gone line follows a hop' test/reconcile/dispatch.test.mjs`), looped, not the whole file and not `test:e2e`. Record the result in the PR body, as `[question-proof-runs]` recommends. Name in the PR body the cause if a run or the forced failure names one, or state that none was reproduced.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. Add a changeset only if the slice changes shipped code (a test-only change needs none beyond what the gate demands). If the fix reaches a `.sh` file, `scripts/check-shell-lines.sh` refuses growth, so remove shell elsewhere in the same change.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns the one test in `test/reconcile/dispatch.test.mjs` and, only where the reading names the cause, the code that test exercises (`packages/fleet/src/server/entry/worker-wrapper.ts`, `packages/fleet/src/shared/manifest-stamp.ts`). It must not touch `page-hears-channel.browser.test.ts`, `worker-log.browser.test.ts` or `registryd-main.test.ts`; other branches in flight hold them. The neighbouring test "falls back to the launch desk when the manifest is gone at exit" stays as it is. If you find something the plan did not anticipate, report it rather than improvising outside scope.
