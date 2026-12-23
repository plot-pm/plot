## Implementation brief — the-merged-set-reads-the-fresh-store (slice: A fresh store answers the merged set)

- **Plan (canonical):** docs/plans/2026-12-10-the-merged-set-reads-the-fresh-store.md on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4102 merged
- **Branch:** `bug/the-merged-set-reads-the-fresh-store` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** `Review: pr` — the PR is reviewed as code, per the plan's Status

This slice is second in heading order. Slice one (`bug/the-merged-set-read-names-its-window`, #4114) merged on 2026-12-10 and put `path`, `storeComplete`, `since` and `requests` on `MergedListing` and the tick line, with `store` declared as a path value that nothing produced. This slice produces it. Slice three (`bug/a-large-bitbucket-store-narrows-the-merged-set`) waits on this one.

### What to build

Issue #4099 records the 2026-12-09 Bitbucket run: fleetd made 237 `pr-list --state merged` windowed calls in one hour against about 61 expected. The PR pass (`writePrStore`, `pr-refresh.ts`) folds the same delta about once per `PR_REFRESH_MS` (60 s) and stamps the store's `at` with the fold's time. The tick (`mergedBranches`, `packages/fleet/src/server/entry/registryd-main.ts`) then asks the host for the same window again, every tick. A store that the PR pass wrote a moment ago already holds the answer.

The change, and nothing past it:

- **`mergedSetWindowFor`** (`packages/domain/src/rules/known-pr.ts`, near `:258`) gains a third answer, `{ kind: 'store' }`, added to `MergedSetWindow`. It answers `store` for a store that is `complete`, has a watermark, and whose `at` is younger than a maximum age before `now`. The caller passes the maximum age, as it already passes `lastWholeAt` and `now`; the rule reads no clock. An unparseable `at` is not fresh. The check order is the existing one with freshness last: missing store, `!complete` and missing watermark answer `full`; `lastWholeAt` null or aged answers `full` with `aged: true`; then fresh answers `store`; otherwise `delta`.
- **`mergedBranches`** (`registryd-main.ts`, near `:1157`) passes the age bound and, on `store`, returns the store's MERGED heads (`indexMergedHeads`) unioned with `carriedHeads`, `whole: true`, `kind: 'store'`, `path: 'store'`, no `since`, and `requests` 0. It makes no host call on this path, so `tally.calls` does not move.
- **The tick line** prints `merged-set=whole(store)` with `req=0`. `MergedSetState` and `tickLine` already carry the fields from slice one; extend the `kind` union and the TSDoc, and add no new field.
- **The `CLAUDE.md` paragraph** *One consumer reads a complete store plus a host delta as its merged listing* gains the fresh-store answer and the tick-line fields (`path`, `store=`, `since=`, `req=`). Run `./scripts/check-agents-md.sh --write` in the same commit; CI refuses a mirror that differs. Change the text in `CLAUDE.md` only, never `AGENTS.md` by hand.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**The age bound is the PR pass's actual interval for the backend, not the constant.** `prRefreshMsFor` (`packages/fleet/src/shared/pr-refresh.ts:689`) multiplies `PR_REFRESH_MS` by the backend's request cost and stretches under rate pressure. A bound of a flat 60 s leaves the tick reading an old store as fresh whenever the pass is slowed, and Bitbucket's cost multiplier makes that the normal case there. Find the value the running PR pass uses (`prIntervalMs` at `pr-refresh.ts:134`, and the gate's next-at computation near `:994` and `:1051`) and pass that. The plan says "plus the PR pass's own cost bound" without a number. If the tick cannot reach the pass's current interval from where `mergedBranches` sits, report it and name the nearest value that is reachable; do not hardcode `PR_REFRESH_MS` and call it settled. A store `at` younger than the bound by a few seconds on a slowed pass is the failure the tests below guard.

**An aged listing beats a fresh store.** `window.aged` forces the plain listing once an hour and on the first tick after a start, because the host's search index updates late and a delta — folded by the PR pass or asked by the tick — misses a merged PR whose `updatedAt` lies below the next watermark. A fresh store licenses skipping the delta and nothing else. `lastWholeAt` is read before the freshness test, so the order of the checks above is load-bearing: swap them and the hourly listing never runs on a healthy fleet, which is the silent version of the original bug. The test *an aged tick over a fresh store asks the plain listing* catches it.

**The carried heads stay.** The store answer unions `carriedHeads` as the delta answer does. A merged PR the store lacks and the last whole plain listing carried stays merged until the next whole plain listing replaces the set. Dropping the union reads a merged branch as not merged for up to an hour.

**The index never says no.** The store answer supplies `pr: 'MERGED'` and never `pr: 'none'`. A branch absent from the store's rows and the carried heads reads *not merged per this read*, which holds its slice or sends it to the per-branch `queuedHasLanded` question before a hand-over, and starts, releases or deletes nothing. A store older than the bound, a missing, unparseable or other-version store, and a `complete: false` store each keep today's path unchanged. The test *a branch absent from the store reads not merged and the answer carries no pr none* catches an implementation that turns absence into an answer.

**Backend-blind.** The rule applies to GitHub and Bitbucket. The cost was measured on Bitbucket; the plan's `[question-github]` recommendation is one rule for both, and the domain test covers both backend words. Do not branch on the backend word in `mergedSetWindowFor`.

**Terminal answers only.** `at` is "when this machine wrote the file" — every fold rewrites it, delta or whole. A fresh `at` therefore does not mean a whole read happened recently; it means the PR pass looked recently. That is enough for a MERGED row, which cannot revert on the host, and it is why the hourly listing stays.

Rules carried over from the estate: absent is not false (a missing store prints `store=none`, never `store=false`); read answers and exit codes, not emptiness; a field absent from a tick that read no merged set stays absent.

### Done when

The plan's slice `tests:` comment is the specification. Each test below fails before the change:

- `packages/domain/test/known-pr.test.ts`: a complete store with a watermark and an `at` 30 s before `now` answers `store` (fails before: `delta`). This catches a rule that never reads `at`.
- The same store with an `at` 61 s before `now`, with a 60 s bound, answers `delta`. This catches a bound that is ignored or inclusive on the wrong side; add one case at exactly the bound and state which side it falls on in the test name.
- A store 30 s old with `lastWholeAt` 3600 s before `now` answers `full` with `aged: true`. This catches the check order above.
- A store 30 s old with `complete: false` answers `full`; a missing store answers `full`; an unparseable `at` does not answer `store`.
- `packages/fleet/test/unit/registryd-main.test.ts`: a tick over a complete store 30 s old makes no host call, answers `whole` with `kind: 'store'`, and holds the store's merged heads plus the carried heads. This catches a store answer that still asks the host or drops the carried set.
- The next tick over the same store 70 s old asks one delta. This catches a store answer that sticks.
- An aged tick over a fresh store asks the plain listing.
- A branch absent from the store reads not merged and the answer carries no `pr: 'none'`.
- A slowed PR pass: a store older than 60 s and younger than the stretched interval answers `store`. This catches a hardcoded 60 s.
- `packages/fleet/test/unit/registryd-tick.test.ts`: the tick line prints `whole(store)` and `req=0`.

Existing cases must keep passing with no edit to their expected text. `MergedSetWindow` is a shared union, so run `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .` and `pnpm --filter @plot-pm/fleet exec tsc --noEmit -p .` and fix every exhaustive switch.

Plus: a changeset for `plot` (patch). `./scripts/check-changeset-packages.sh` accepts only `plot` or `@plot-pm/board`; write the description first, any `bumps:` block last, and no `plan:` line first. No skill text changes, so no skill version bump. Update the TSDoc of `mergedSetWindowFor`, `MergedSetWindow` and `MergedSetState`; TSDoc states what an export does, its parameters, its return and how it fails, and carries no decision history. Write new functions as arrows. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. No `.sh` file is touched, so `scripts/check-shell-lines.sh` needs no payment; if you find you must touch one, growth is paid for in the same change by removing shell elsewhere or writing the rule in the domain, and the gate counts commands, not lines. Do not commit a rebuilt bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns the store answer: `mergedSetWindowFor` and `MergedSetWindow` in `packages/domain/src/rules/known-pr.ts`, the merged-set branch of `mergedBranches` in `registryd-main.ts`, the `kind` union and TSDoc in `queue-reading.ts` and `rules/queue.ts` where the new value needs them, the `CLAUDE.md` paragraph named above with `AGENTS.md` regenerated, their unit tests and one changeset.

It does not own `PrIndex`, `foldPrIndex` and `PR_INDEX_VERSION` (slice three), `plot-host.sh`, or any other part of `registryd-main.ts`. `fleetd-reuses-a-not-merged-reading` (same sprint, `bitbucket-costs-what-it-reads`) merged on 2026-12-10 and touched the merge memo in `registryd-main.ts`; verify before you push that your hunks there sit in `mergedBranches` only. The merge memo (`mergeMemoOver`) is a different consumer with its own paragraph in `CLAUDE.md`; this slice does not change it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
