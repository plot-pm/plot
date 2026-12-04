## Implementation brief — the-flaky-tests-depend-on-nothing-shared (slice: Fleet store)

- **Plan (canonical):** docs/plans/2026-12-04-the-flaky-tests-depend-on-nothing-shared.md on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/the-merged-rows-tests-read-no-ambient-store` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This slice is first in heading order. The three slices below it (`the-worker-log-wheel-test-sees-its-menu`, `the-page-channel-test-moves-only-fake-time`, `the-gone-line-hop-test-names-what-it-saw`) touch other test files and do not depend on it.

### What to build

Two tests in `packages/fleet/test/unit/registryd-main.test.ts` fail in a full local run with no code change (2026-11-24 and 2026-11-26): `asks GitHub for 500 merged rows` (`:2641`) and its Bitbucket sibling `asks Bitbucket for 50 merged rows, not 500` (`:2652`). Both call `queueWorldForRepo(dir, dir, { calls: 0 })` with no index argument. The `index` parameter then defaults to `prIndexFile({ cwd: repoRoot })` (`packages/fleet/src/server/entry/registryd-main.ts:1076`), which reads `process.env.PLOT_PR_INDEX_HOME` before it asks git for the common dir (`packages/domain/src/adapters/pr-index/pr-index-file.ts:81-83`). Other fleet test files set that variable (`auto-merge-from-a-worktree`, `auto-review`, `base-unread`, `fleet-pr-index`, `auto-deliver-planning-clone`). When one leaves a complete, current store behind, `mergedBranches` takes the delta path and asks `pr-list --state merged --limit 500 --since …`, and the exact-list assertion refuses it.

The fix: both tests pass an explicit empty store as the fifth argument, the way `reads no rows from a missing store` (`:2605`) already does: `{ ...index([]), read: async () => answered(null) }`. Define the empty store once where the `describe` at `:2625` can reach it, not twice. The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**The cause is determined, not hypothesised.** The plan read the default, the env lookup and the delta path in the code. Do not hunt for a timing race or add diagnostics to these two tests.

**No retry, no raised timeout, no `beforeEach` that deletes the env variable.** #3739 forbids retries and longer timeouts. Clearing `PLOT_PR_INDEX_HOME` in the test would fix the leak from this side only and leave the test reading whatever store the real git common dir holds. The explicit store removes both dependencies.

**Do not change `queueWorldForRepo`'s default or `prIndexFile`.** The default is correct for production. The seam already exists (the fifth parameter). The fix is test-only.

**Absent is not false.** A store that answers `null` means "ask the host", which is what these two tests assert. Do not build a store that reads `complete: true` to "prove" the delta path here; the `mergedBranches reads a current store as a delta against the host` describe at `:2665` owns that.

### Done when

The plan's slice note is the specification: the two tests pass with `PLOT_PR_INDEX_HOME` pointed at a complete current store, and 20 consecutive full runs of `pnpm --filter @plot-pm/fleet exec vitest run` pass.

Lift these assertions, which a naive fix passes without:

- **Reproduce first.** Run the two tests with `PLOT_PR_INDEX_HOME` set to a directory holding a complete store at `PR_INDEX_VERSION` (copy the shape of `storeOf` at `:2669`, written as `github.json`). Both must fail before your change. A fix that never saw the failure may have fixed nothing.
- **Both arms.** The Bitbucket sibling at `:2652` has the same exposure. A fix of the GitHub test alone leaves the other flaky.
- **Record the proof in the PR body** (`[question-proof-runs]`): the pre-fix failure output, and the 20-run result. Loop the fleet suite from one shell, one run at a time. Do not start parallel loops: the machine is shared with the board.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. A test-only change needs no changeset unless `plot-local-checks.mjs` or `scripts/check-changeset-packages.sh` asks for one. Any function you write is an arrow.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR through the controller, never `gh pr create`:

```bash
../plot/scripts/plot-open-pr.sh          # current branch
../plot/scripts/plot-open-pr.sh --draft  # while still moving
```

The opener records `→ #<number>` on this branch's line under `### Fleet store` in the plan. Never edit the plan by hand.

### Scope guard

This branch owns `packages/fleet/test/unit/registryd-main.test.ts` only. The other three branches of the plan each own one other test file (`worker-log.browser.test.ts`, `page-hears-channel.browser.test.ts`, `dispatch.test.mjs`) and do not overlap. If another test in the fleet suite also depends on the ambient store, report it rather than fixing it here.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
