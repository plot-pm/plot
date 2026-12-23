## Implementation brief — the-caret-folds-a-plan-with-an-exception

- **Plan (canonical):** docs/plans/2026-12-07-the-caret-folds-a-plan-with-an-exception.md on main
- **Approved:** 2026-12-07, jwloka, plan-PR #3986 merged
- **Branch:** `bug/the-caret-folds-a-plan-with-an-exception` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Review: pr`)

One slice (`Fold`); nothing waits on it and it waits on nothing.

### What to build

Issue #3985: on the Delivery tab, a person cannot fold a plan group that holds an exception. The caret shows and takes the click, and the plan stays open. Two functions in `packages/board/src/app/lib/agent-rows/delivery-view.ts` decide one control separately. `planBlockShown` (`:964`) answers `true` whenever `hasExceptions(block.rows)` holds, before it reads the override. `planBlockToggleKey` (`:974`) still names an override, and `AgentList.tsx:1735` wires the click whenever `shown` is not `null`. The click writes `open:<key>` or `shut:<key>` and nothing reads it.

Build `planHeadFold(readings, overrides)` in `packages/domain/src/rules/plan-head-fold.ts`, beside `plan-head-lines.ts`, and export it from `packages/domain/src/index.ts` (next to `./rules/plan-head-lines.js`, `:728`). It returns `{ shown, toggleKey }` as ONE answer. Replace `planBlockShown` and `planBlockToggleKey` with one `planBlockFold(block, overrides)` that builds the readings (`showsSliceFold`, `hasExceptions`, `block.slices.length`) and returns the rule's answer. `AgentList.tsx`'s `planBody` passes `fold.shown` to `expanded` and `fold.toggleKey` to `onToggle`. Rewrite the docblock at `AgentList.tsx:301-318` (*`hasExceptions` wins over the reader's override*) and the docblock of the old function to state the new rule. The plan is canonical; this is orientation.

The rule, exactly:

- `start` head with `sliceFold` false: `{ shown: null, toggleKey: null }`.
- Open by default where `exceptions` holds, or where the head is `progress` over one slice: `toggleKey` is `shut:<key>` and `shown` is `!overrides.has('shut:<key>')`.
- Every other head is folded by default: `toggleKey` is `open:<key>` and `shown` is `overrides.has('open:<key>')`.

### Settled decisions — do not re-derive them

**Option (a), not option (b).** The caret folds even with an exception, and an exception changes only the default. Option (b), a disabled caret with a reason, leaves a control that does nothing for as long as the exception lasts. Do not disable the caret and do not hide it.

**The folded head already names the exception.** `PlanRow` renders `exceptionSummary(group.rows)` (`rows.tsx:697`, `data-plan-exceptions`, amber) whether `expanded` is `true` or `false`. So `PlanRow` and its markup do not change, and the head's layout at 375 px does not change (see the `content-stays-in-its-box` rule: assert at 375 px if you touch layout, which you should not). The plan's placement under You › Input to the fleet or Blocks delivery does not depend on the fold.

**Only four states force the default open:** `double-claimed`, `conflict`, `artifact-conflict`, `unsliced-wave` (`EXCEPTION_STATES`, `stuck.ts:329`). *Plan not approved yet — still in review* is `DRAFT_PLAN_NOTE`, a row note and not an exception. Do not widen `hasExceptions`.

**Rules carried over:** the rule takes readings as values and imports nothing, as `plan-head-lines.ts` does (the domain's purity gate). It is an arrow function, `export const planHeadFold = (…) => …`. Its TSDoc states what it returns and how it behaves, with no history of the decision. `showsSliceFold`, `hasExceptions` and `exceptionSummary` stay in `packages/board/src/app/lib/agent-rows/` and feed the readings. Every head without an exception keeps today's answer.

**The open question is not yours.** `[question-shut-survives-new-exception]`: the `shut:` override is in memory only (`AgentList.tsx:663`), so a plan folded by a person stays folded when a second exception arrives. The plan accepts this for now; do not add reopen logic. Report it if you find it wrong.

**The plan's amendment is already recorded** in its Notes (it amends the default of `2026-08-22-a-folded-plan-says-what-it-hides`). Do not edit that plan.

### Done when

The plan's `tests:` annotation on the slice is the specification. Write these first and watch them fail:

- `packages/domain/test/plan-head-fold.test.ts` (new): a `progress` head over two slices with an exception reads `shown: true`, `toggleKey: shut:<key>`, and `shown: false` once that key is in the overrides. A `start` head with a slice fold and an exception does the same. A `start` head with no slice fold reads `null` and `null`. Every head without an exception keeps today's defaults: `start` and `progress` over several slices folded behind `open:`, `progress` over one slice open behind `shut:`. The last case catches an implementation that makes the exception branch the only one that works.
- `packages/board/test/unit/delivery-view.test.ts`: the plan head over two slices with an `unsliced-wave` row, built through `placeMapping`, reads `planBlockFold(...).shown === false` after its own `toggleKey` is added to the overrides. This is the exact failure measured on `origin/main` at `3af459800`; a scratch test read `true` before and after. Its existing assertions at `:235-237` call `planBlockShown` and must move to `planBlockFold(...).shown`, with the same expected values.
- `packages/board/test/integration/folded-plan-pr-fold.browser.test.ts`: one browser assertion. A click on the caret of a plan with an `unsliced-wave` row removes its slice rows from the page, and `data-plan-exceptions` still reads *slice not cut*. This is the one test that proves the badge and fold are seen, as the domain rule is where they are decided.

Plus: `git grep planBlockShown planBlockToggleKey` finds nothing under `packages/` after your change. No changeset is needed unless `plot-local-checks.mjs` or `check-changeset-packages.sh` asks for one for `@plot-pm/board`; if it does, put the description first and the `bumps:` block last. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e`. Do not commit a rebuilt board bundle (`check-no-bundle-diff.sh`); `main` builds its own after the merge.

This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. Keep it that way.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/domain/src/rules/plan-head-fold.ts` and its export in `packages/domain/src/index.ts`
- `packages/domain/test/plan-head-fold.test.ts`
- `packages/board/src/app/lib/agent-rows/delivery-view.ts`
- `packages/board/src/app/components/AgentList.tsx`
- `packages/board/test/unit/delivery-view.test.ts`
- `packages/board/test/integration/folded-plan-pr-fold.browser.test.ts`

Also check `packages/board/test/unit/sprint-delivery-view.test.ts` for any use of the removed names; a grep at the dispatch commit found none outside `delivery-view.test.ts`. This plan is the only slice in its sprint touching these files at dispatch; the open PRs elsewhere (edit-hold work, merged as #3982) do not hold them. If you find something the plan did not anticipate, report it rather than improvising outside scope.
