## Implementation brief — handoffs (slice: Run log reads back)

- **Plan (canonical):** docs/plans/2026-12-05-handoffs.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4021 merged
- **Branch:** `feature/handoffs-run-log-reads-back` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — one PR, reviewed as code

This slice is first in heading order. It waits on nothing. `feature/handoffs-run-log-times` and `feature/handoffs-nobody` build on the lines this slice makes readable, so they wait on it.

### What to build

fleetd writes lines to the run log that nothing reads back. On this repository's live `run-log.tsv` (2026-12-07), 4,822 of 6,972 lines (69 %) decode to `null`, because `decodeRunLogLine` (`packages/domain/src/adapters/run-log/run-log-file.ts`) drops every line with an empty `plan`. fleetd writes `plan: ''` on every `review-start`, `fixer-start`, `fixer-end`, `ci-rerun`, `merge`, `merge-hold`, `ticket-open` and `ticket-status` line, and the worker loop's `correction` line writes `deps.slug ?? ''` with `PLOT_SLUG` unset (all 121 `correction` lines here). Because no `moved` line of those kinds is readable, the idle episode start of every desk stays at `UNMOVED_EPISODE_START` (1970), so the idle rule notifies at most once per branch in its life (656 of 659 `notified` lines read 1970). All 1,249 fleetd `dispatch` lines carry `branch: ''`, so no reader can join a dispatch to a slice.

Build four changes:

1. **The decoder accepts an empty `plan`.** Keep the `at === ''` refusal and the seven-field rule. A released decoder still skips what it does not know, so nothing else in the format moves.
2. **The writers name the plan that names the branch.** Use the plan-line lookup `notifyIdleSlices` already uses (`planLinesFor`, called through `planOf` in `registryd-main.ts`). Writers: `auto-review.ts` (`review-start`), `auto-fixer.ts` (`fixer-start`, `fixer-end`, `ci-rerun`), `auto-merge.ts` (`merge`, `merge-hold`), `auto-ticket.ts` (`ticket-open`, `ticket-status`), and the `correction` line in `worker-loop.ts` where `PLOT_SLUG` is unset. Where no plan names the branch the line keeps `plan: ''`, now readable.
3. **fleetd's dispatch writes one `dispatch` line per branch it marks in flight**, outcome `moved`, in place of the one plan-wide line with `branch: ''` (`runAutoDispatch` in `auto-dispatch.ts`). The branches come from the `startableBranches(...).slice(0, plan.max)` call that already marks them in flight. Append the lines after that call, fire-and-forget as today.
4. **The idle rule as `[decision-idle-once-per-episode]` states it.** fleetd notifies once per idle episode. An episode starts at the newest `moved` line naming the slice's branch, from any writer, or at the PR's `createdAt`; a `failed` or `partial` line starts none (`episodeStartMs`, `slice-idle.ts`). This rule is already coded in `sliceIdle`. Changes 1 to 3 make it hold on real data for the first time, and it needs no rewrite.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**`notified` keeps its `plan` fallback to the branch** (`planOf(...) || branch` in `notifyIdleSlices`). The fallback looks like the same defect as gap 1 and is not. A released reader skips a `notified` line with an empty plan and would then notify again on every tick. Leave it and do not "fix" it in this slice.

**`at` of a `notified` line stays the idle episode's start.** It is the episode key (`idleEpisodeKey`). Moving the send time into it is the next slice (`run-log-times`, which puts it in the outcome). Do not touch the `notified` line's fields here.

**Test through the file adapter, not `runLogFixture`.** The fleet tests pass the in-memory `runLogFixture`, which returns every appended line and runs no decoder. That is why 69 % unreadable lines went unseen. Every new fleet assertion in this slice reads back through `runLogFile`.

**The upgrade notifies once more for each still-stalled slice.** Every desk whose episode start moves off 1970 opens a new episode. The count is bounded by the desks open at the upgrade. This is accepted in the plan; name it in the changeset description. Do not add a suppression for it.

**Do not add a `nobody` step, a `sent` outcome, a board read or a `merge` line from `plot-ask.mjs`.** Those belong to the three later slices. A `RunLogStepSchema` value added here is out of scope.

**Rules carried over from the repo.** Absent is not false: an unread plan lookup (`planLinesFor` returns an empty map both for "no plan names it" and for "plans unreadable") must not turn a readable line into a wrong plan name. Read the exit code, not the emptiness. New functions you write are arrows. A TSDoc block states behaviour, not the history of the decision.

### Done when

The plan's `## Done when`-equivalent is the slice's `Failing first` list. Write each test red first:

- `packages/domain/test/run-log-file.test.ts`: a line with an empty plan decodes. A line with an empty `at`, or with six or eight fields, still decodes to `null`.
- `packages/fleet/test/unit/auto-dispatch.test.ts`: a dispatch of two startable branches appends two lines, each naming its branch with outcome `moved`, and no line with `branch: ''`. A dispatch capped by `plan.max` appends only the capped branches.
- `packages/fleet/test/unit/registryd-idle.test.ts`: through the file adapter, a `review-start` line with an empty plan and outcome `moved` starts a new episode that notifies once, and a second tick with no new `moved` line notifies nothing. This test fails on main because the decoder drops the line. It catches a fix that names the plan in the writers and forgets the decoder, or the reverse.

Add one writer test per changed writer that asserts the line carries the plan where a plan names the branch, and `plan: ''` where none does.

Plus: a changeset for `plot` (a patch; description first, `bumps:` block last, then run `./scripts/check-changeset-packages.sh`). No generated bundle in the diff (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches TypeScript only. If a `.sh` file changes, pay for the growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/domain/src/adapters/run-log/` and `packages/domain/test/run-log-file.test.ts`
- `packages/fleet/src/shared/auto-dispatch.ts`, `auto-review.ts`, `auto-fixer.ts`, `auto-merge.ts`, `auto-ticket.ts`
- the `correction` write in `packages/fleet/src/server/entry/worker-loop.ts`
- the plan-name wiring in `packages/fleet/src/server/entry/registryd-main.ts`
- the matching tests under `packages/fleet/test/unit/`

Verified at dispatch: no other `feature/handoffs-*` branch exists on origin. The three later slices (`run-log-times`, `nobody`, `nobody-placed`) touch `notified` outcomes, `plot-ask.mjs merge`, `whoseTurn`, `delivery-placement.ts` and the board server. Stay out of those files.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
