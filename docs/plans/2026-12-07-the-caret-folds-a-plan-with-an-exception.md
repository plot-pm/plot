# The caret folds a plan with an exception

> A Delivery plan head whose slices hold an exception opens by default, and its caret folds it; the folded head keeps naming the exception.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #3985
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-07, jwloka, plan-PR #3986 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/the-caret-folds-a-plan-with-an-exception`
- **Delivered:** 2026-12-07
- **Released:** 2026-12-08, v2.43.0

## Changelog

- On the Delivery tab, the caret of a plan whose slices hold an exception (`claimed twice`, `conflict`, `artifact conflict`, `slice not cut`) now folds the plan. The plan still opens by default, and the folded head names the exception in amber. Before, the caret showed and took the click, and the plan stayed open.

<!-- Board impact: board UI only. The plan format, the plan template, the helper scripts and the docs/plans layout do not change. The fold decision moves from packages/board/src/app/lib/agent-rows/delivery-view.ts into a new domain rule in @plot-pm/domain; the board artifact is rebuilt by main after the merge. -->

## Motivation

Issue #3985, reported 2026-12-07: under You › Input to the fleet, a person cannot collapse a plan group. The caret shows and responds to a click, and the plan stays open.

The cause is two functions that decide one control separately. `planBlockShown` (`packages/board/src/app/lib/agent-rows/delivery-view.ts:964-971`) answers `true` whenever `hasExceptions(block.rows)` holds, before it reads the reader's override; in `start` mode it answers `overrides.has('open:<key>') || hasExceptions(rows)`. `planBlockToggleKey` (`:974-975`) still names an override, and `AgentList.tsx:1735` wires the click whenever `shown` is not `null`. So the click adds `open:<key>` or `shut:<key>` to the set, and `planBlockShown` ignores it.

Confirmed on `origin/main` at `3af459800` with a scratch unit test over `placeMapping`: a plan of two slices, one row with `stuck: { state: 'unsliced-wave' }`, reads `planBlockShown(block, ∅) === true`, and after adding `planBlockToggleKey(block)` to the overrides it still reads `true`.

Only the four states in `EXCEPTION_STATES` (`stuck.ts:329`) force the fold: `double-claimed`, `conflict`, `artifact-conflict` and `unsliced-wave`. The issue's second example, *slice not cut*, is `unsliced-wave`. Its first example, *plan not approved yet — still in review*, is `DRAFT_PLAN_NOTE`, a row note and not an exception, and does not hold a plan open on its own.

## Design

### Approach

**The decision: the caret folds even with an exception (option a), and an exception changes only the default.** A head with an exception opens by default and its caret writes `shut:<key>`; a head without one keeps today's defaults. Option (b), a disabled caret with a reason, keeps a control that does nothing for as long as the exception lasts, and a person who has read the exception has no way to shorten a long list. Option (a) keeps every control working and hides nothing the person must act on, for three reasons that already hold on `main`:

- The folded head names the exception. `PlanRow` renders `exceptionSummary(group.rows)` (`rows.tsx:697`, `data-plan-exceptions`, amber) in the head line whether `expanded` is `true` or `false`; it names the states (`slice not cut`), not a count. This is the rule of `2026-08-22-a-folded-plan-says-what-it-hides`: *folding may hide repetition, never exceptions*. The fold hides the rows and the head still says the exception.
- The plan's placement under You › Input to the fleet or Blocks delivery does not depend on the fold, so the section and its header count still say a person is needed.
- The default stays open, so a plan that gains an exception appears open until the person folds it.

**`planHeadFold` in `packages/domain/src/rules/plan-head-fold.ts` decides the fold and the toggle as one answer**, so the two can no longer disagree:

```ts
export interface PlanHeadFoldReadings {
  readonly key: string;
  readonly mode: 'start' | 'progress';
  /** `showsSliceFold`'s answer for a `start` head. */
  readonly sliceFold: boolean;
  readonly slices: number;
  /** `hasExceptions(rows)`. */
  readonly exceptions: boolean;
}
export interface PlanHeadFold {
  /** Whether the slices are on the page; `null` where the head has no fold. */
  readonly shown: boolean | null;
  /** The override a click toggles; `null` where `shown` is `null`. */
  readonly toggleKey: string | null;
}
export const planHeadFold = (readings: PlanHeadFoldReadings, overrides: ReadonlySet<string>): PlanHeadFold
```

- A `start` head with `sliceFold` false has no fold: `{ shown: null, toggleKey: null }`.
- The head opens by default where `exceptions` holds, or where it is a `progress` head over one slice. Its toggle key is then `shut:<key>`, and `shown` is `!overrides.has('shut:<key>')`.
- Every other head is folded by default. Its toggle key is `open:<key>`, and `shown` is `overrides.has('open:<key>')`.

Every head without an exception gets the same answer as today. The rule takes readings as values and imports nothing, as `plan-head-lines.ts` beside it does.

**The board reads the rule.** `planBlockShown` and `planBlockToggleKey` in `delivery-view.ts` are replaced by one `planBlockFold(block, overrides)` that builds the readings from the block (`showsSliceFold`, `hasExceptions`, `block.slices.length`) and returns `planHeadFold`'s answer. `AgentList.tsx`'s `planBody` passes `fold.shown` to `expanded` and `fold.toggleKey` to `onToggle`. The orphaned docblock at `AgentList.tsx:301-318`, which says *`hasExceptions` wins over the reader's override*, is rewritten to state the new rule. `PlanRow` and its markup do not change, so the head's layout at 375 px does not change.

### Open Questions

- [ ] `[question-shut-survives-new-exception]` A person folds a plan with an exception, and a second exception arrives. The `shut:` override is in memory only (`AgentList.tsx:663`) and the head names the new state, so the plan stays folded. Accept, or reopen on a changed exception set?

## Slices

### Fold

- `bug/the-caret-folds-a-plan-with-an-exception` — `planHeadFold` decides a plan head's fold and its toggle key in the domain; the board's Delivery plan head reads it, and its caret folds a plan with an exception <!-- builds: planHeadFold, the plan head fold rule in @plot-pm/domain --> <!-- tests: failing first in packages/domain/test/plan-head-fold.test.ts: a progress head over two slices with an exception reads shown true with toggleKey shut:<key>, and shown false once that key is in the overrides; a start head with a slice fold and an exception does the same; a start head with no slice fold reads null and null; every head without an exception keeps today's defaults (start and progress over several slices folded behind open:, progress over one slice open behind shut:). In packages/board/test/unit/delivery-view.test.ts: the plan head over two slices with an unsliced-wave row, built through placeMapping, reads planBlockFold(...).shown false after its own toggleKey is added. One browser assertion in packages/board/test/integration/folded-plan-pr-fold.browser.test.ts: a click on the caret of a plan with an unsliced-wave row removes its slice rows from the page, and data-plan-exceptions still reads slice not cut --> → #3989

## Notes

- 2026-12-07: option (a) chosen over (b): a disabled caret is a control that does nothing while an exception lasts, and the folded head already names every exception through `exceptionSummary`. This amends the default of `2026-08-22-a-folded-plan-says-what-it-hides` (*a fold holding an exception stays open*) to *opens by default, and the person may fold it*; that plan's naming rule is unchanged.
- No `packages/domain` rule decided a plan head's fold before this plan; `showsSliceFold`, `hasExceptions` and `exceptionSummary` stay in `packages/board/src/app/lib/agent-rows/` and feed the readings.
