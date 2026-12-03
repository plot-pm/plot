## Implementation brief — a-commit-named-slice-delivers-unattended (slice: Retry wording)

- **Plan (canonical):** docs/plans/2026-12-03-a-commit-named-slice-delivers-unattended.md on main
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Branch:** `bug/an-unknown-auto-deliver-hold-says-it-retries` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Review: pr`, Auto-review on)

The slice above it, `bug/auto-deliver-reads-commit-named-slices`, merged as #3862 on 2026-12-03, so this slice is eligible. Nothing waits on this one.

### What to build

fleetd logs one line the first time a pass holds a plan, and the advice in that line is wrong for an `unknown` hold. `holdAdvice` (`packages/fleet/src/shared/auto-deliver.ts:665-668`) returns `needs a person to deliver it` for every hold that does not start with `restricted `. An `unknown` hold means a host call or a plan read did not answer (`holdFromClaimOnly` on an `'unknown'` answer, and `readHolds` seeding every candidate as `'unknown'` at `:832` when the listing or the read fails). The next pass asks again and can clear it, so the line sends a person to deliver a plan that fleetd delivers itself. Second, `heldLogged` is a `Set<string>` of slugs (`:643-645`), so a plan that moves from `unknown` to `claim-only …` logs nothing the second time, and the person-facing reason never reaches the log.

Build two changes in `runAutoDeliverPass` and `holdAdvice`:

1. `holdAdvice` answers `the host did not answer; the next pass asks again` for `unknown`. `restricted …` keeps its sentence. Every other hold (`rejected`, `claim-only …`) keeps `needs a person to deliver it`.
2. The log dedupe keys on slug and hold, not on slug alone. Keep the parameter type `Set<string>` and store `` `${slug}\u0000${hold}` `` or similar, so no caller changes (`packages/fleet/test/unit/auto-deliver.test.ts:1085` and `:1446` pass a plain `Set<string>`). A slug whose hold changes logs once more; the same hold on two passes logs once.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **Do not move the wording into the domain type.** `AutoDeliverHold` (`packages/domain/src/rules/auto-deliver.ts:443`) is a string union and `holdAdvice` already sits beside the log call. Adding a field to the hold would touch five domain functions for one sentence.
- **Do not widen `heldLogged` to a `Map`.** The exported signature `heldLogged: Set<string> = new Set()` is the caller's record across passes (fleetd and the tests). A composite string key keeps it a `Set<string>` with zero caller edits. A `Map<string, AutoDeliverHold>` would change the caller in `registryd-main.ts` for no gain.
- **The `unknown` sentence is about a missing answer, not only a host error.** `readHolds` seeds `'unknown'` when the plan listing or read fails too. Word it as "did not answer", which is true for both; do not say "host error".
- **Do not stop the log from repeating on a held `unknown` plan beyond one line per hold.** One line per (slug, hold) pair is the rule. Logging every pass would flood the log: fleetd passes every tick.
- Carried invariants: an `'unknown'` answer is never cached in `carried` (`:595`), and the index never says no. This slice changes wording and logging only; it adds no host call and no hold.

### Done when

The plan's tests for this slice are the specification, all in `packages/fleet/test/unit/auto-deliver.test.ts`:

- an `unknown` hold logs the retry sentence;
- a claim-only hold logs the person sentence;
- a slug whose hold moves from `unknown` to claim-only logs twice (this catches an implementation that keeps keying on slug alone);
- the same hold on two passes logs once (this catches an implementation that logs every pass).

Each test must fail before the change. Assert on the captured `console.log` text, as the tests at `:1085-1091` do.

Plus: a changeset for `plot` with the description first and the `bumps:` block last (patch, `plot` skill if a skill file changes; this slice touches no skill, so a bare `'plot': patch` with a description of 20 or more characters). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to charge. Write any new helper as an arrow function; keep the TSDoc factual and put the history in the commit message.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/fleet/src/shared/auto-deliver.ts` (`holdAdvice` and the log line in `runAutoDeliverPass`), its test file `packages/fleet/test/unit/auto-deliver.test.ts`, and one changeset. A slice that touches the same file may fix the JSDoc placement in passing (the plan's Notes name it), but nothing else. The domain rules (`packages/domain/src/rules/auto-deliver.ts`, `claim-only-slice.ts`) and the board's `deliverability.ts` are out of scope. `bug/auto-deliver-reads-commit-named-slices` (#3862) merged and touched the same file; rebase on `main` before the first commit. If you find something the plan did not anticipate, report it rather than improvising outside scope.
