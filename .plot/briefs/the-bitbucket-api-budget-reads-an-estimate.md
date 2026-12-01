## Implementation brief — a-free-agent-reads-as-free-on-the-snapshot (slice: Budget)

- **Plan (canonical):** `docs/plans/2026-12-02-a-free-agent-reads-as-free-on-the-snapshot.md` on `main`
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Branch:** `bug/the-bitbucket-api-budget-reads-an-estimate` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This slice waits on `bug/board-free-desks-unknown` (PR #3822). The two slices touch different files, and the wait only keeps one slice of the plan in flight at a time. Cut this branch from `main` after slice 1 merges.

### What to build

On Bitbucket, `/api/fleet` reads `machine.host.buckets = [{bucket: 'api', limit: 800, remaining: null}]`, and the machine row prints `API not recorded` (`budgetMeter`, `packages/domain/src/rules/delivery-header.ts:259`). Bitbucket Cloud sends no `X-RateLimit-*` headers, so a shell call records basis `predicted`, limit 800 and `remaining` absent (`budget_reading`, `plot-host.sh:3466-3475`; the adapter side is `bitbucket-api.ts:296`). `isRead` in `machine-health.ts:129` and `budgetMeter` both refuse a bucket whose `remaining` is null, so the number the board could show is thrown away.

The reading becomes an estimate, derived on each read. Where the newest reading for a connector and bucket has basis `predicted`, a known `limit` and `remaining: null`, the reading answers `remaining = max(0, limit - spent)`, with `spent` the sum of `entry.spent` over the lines in the trailing hour, and basis `predicted`. The machine row shows the number with the word *estimated*.

The path today: `machineReaderFor` (`packages/board/src/server/machine-reading.ts`) calls `accountSpend`, which returns one `SpendRate` per bucket. `SpendRate` already carries `spent` (the live window's count), `reading` (the newest line with basis not `unknown`) and `headroom`. So the estimate is a pure function over a `SpendRate`. It needs no new file read and no host call.

### Decisions the plan settles — do not re-derive them

- **The estimate goes on the display path only.** Do not change `headroom()` (`entities/budget.ts`), `spendVerdict`, `spendRate` or `connectorSpend`. They feed the cadence and the call gate: `spendVerdict` answers `spent` at `remaining` 0, and an estimate that reached it would let a guess refuse a real call. `spendRate` is also held to the shell's `spend-rate` by `corpus/spend-rate.corpus.test.ts`; changing its output breaks that pair, and adjusting either side to make it pass is the move the repository forbids. Add a new rule in `packages/domain/src/rules/` that takes a `SpendRate` and returns the estimated `remaining` or null, and call it from the `budgets` seam of `machineReaderFor`.
- **The record keeps what it recorded.** Do not write the estimate to the budget file, to `.plot/state/` or to any cache. *Answers, never verdicts*: the estimate is re-derived from the lines on every read, and a file holding it would be stale the moment an hour passes.
- **The window is the trailing 3600 s** — `BB_BUDGET_WINDOW_S` (`rules/bb-ledger.ts`), which equals `FALLBACK_WINDOW_MS` in `budget-record.ts`. `readWindow` already applies it, so `rate.spent` is the figure; do not re-count lines. `plan [question-estimate-window]` recommends every line for that connector, account and bucket inside that window, and `spendRate` already scopes by `BudgetKey`. A line older than an hour is dead and counts nothing.
- **Count `entry.spent`, never the number of lines.** A line may account for more than one call. `windowSpend` sums `spent`; use its result.
- **An `actual` line is unchanged.** A GitHub line carries `remaining` from the response headers and basis `actual`; the rule returns it as it stands. A `predicted` line that already carries a `remaining` (the `bbLimitReading` path in `bb-ledger.ts`, `bitbucket-api.ts:299`) is also unchanged: the estimate fills an absence and overrides no stated count.
- **Absent is not zero, and an unknown limit gives no estimate.** A `limit` of null, an `unknown` basis and a bucket with no reading each answer null, and the row keeps reading `not recorded`. `max(0, …)` clamps an over-spent hour to 0, which then reads as spent. That is a true statement about the estimate and the row says *estimated*, so it does not claim the host refused anything.
- **The board names the estimate.** `MachineBudget` (`machine-health.ts:48`, and `MachineBudgetSchema` at `packages/board/src/contract/schema.ts:4571`) gains an optional `basis`, optional so an older server still parses. The wording is decided in the domain (`budgetMeter` and `budgetFigure`), not in a `.tsx` file: *every rendered state is a domain property*. One browser test shows the word; the unit tests assert it.

### Done when

The plan's slice line is the specification:

- a `predicted` line with limit 800 and 300 requests in the trailing hour reads `remaining` 500, basis `predicted`;
- a line older than an hour counts nothing;
- an `actual` GitHub line is unchanged;
- the machine row renders the word *estimated* from a domain property.

Assertions that exist because a naive implementation passes without them:

- **The estimate never reaches the gate.** Assert that `spendVerdict`, `headroom` and `spendRate` answer exactly what they answered before for the same predicted line. This catches the shortcut of filling `remaining` inside the record decoder, which passes the four tests above and lets a guess stop real calls.
- **A predicted line with a stated `remaining` keeps it.** This catches an estimate that always overrides.
- **Spend is summed, not counted.** One line with `spent: 3` plus one with `spent: 1` reads 4 spent. This catches `lines.length`.
- **An unknown limit and an `unknown` basis give no estimate.** This catches a default of 800 invented in the board.
- **The wording distinguishes the two cases.** `API not recorded` stays for a bucket with no reading, and the estimate carries the word `estimated`. This catches a row that prints an estimate as a fact.

Plus the repository's gates: add a changeset (`@plot-pm/board: patch` and `plot: patch`, description first, `bumps:` block last); the board bundle is generated and a PR carries no bundle diff (`scripts/check-no-bundle-diff.sh`). For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice needs no shell change: the estimate is a domain rule. If a change reaches into a `.sh` file, remove an equal number of lines elsewhere in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: a new rule in `packages/domain/src/rules/` and its test; `machine-health.ts` and `delivery-header.ts` (wording); `MachineBudgetSchema` in `packages/board/src/contract/schema.ts`; the `budgets` seam in `packages/board/src/server/machine-reading.ts`; one changeset. New functions are arrows.

Slice 1, `bug/board-free-desks-unknown` (PR #3822), owns `snapshotRegistryOptions` in `packages/board/src/server/fleet.ts` and the registry's liveness seam. Do not touch them. The sprint `plot-builds-axsy` carries other plans; if a file named above has changed on `main` since this brief, rebase first and report any conflict rather than resolving it by taking a side.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
