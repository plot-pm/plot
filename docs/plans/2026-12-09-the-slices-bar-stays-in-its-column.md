# The slices bar stays in its column

> The Slices cell of the «Release delivery» plan table keeps its bar inside its column at every slice count: below a threshold it draws one shrinking segment per slice, and from the threshold up it draws one proportional bar per state with the counts, and the caption stays under the bar.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #4081
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-09, jwloka, plan-PR #4082 merged
- **Started:** 2026-12-09, Jan Wloka, `bug/the-slices-bar-stays-in-its-column`
- **Delivered:** 2026-12-09
- **Released:** 2026-12-09, v2.44.0

## Changelog

- The Slices cell of a plan with many slices no longer overflows its column in the «Release delivery» panel. A plan with 12 or fewer counted slices draws one segment per slice, each shrinking to the column width down to 4 px. A plan with more draws one proportional bar per state with the state counts, and its caption stays aligned under the bar.

<!-- Board impact: the Slices cell of the Release delivery plan table (PlanStrip) changes its form above 12 counted slices. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Reported by Ralph Bänziger in #4081, seen on Plot 2.43.0 at desktop width. Verified on `origin/main` at `948e9ca89` on 2026-12-09.

- **The bar draws one fixed block per slice.** `PlanStrip` (`packages/board/src/app/components/ReleasePlanParts.tsx:143`) renders `Array.from({ length: seg.count })` blocks per state, and `.delivery-strip-block` is a fixed `width: 18px` (`packages/board/src/app/styles/delivery.css:121-126`). 19 blocks with 3 px gaps take 19 × 18 + 18 × 3 = 396 px.
- **The column is narrower than the bar.** `PLAN_TRACKS` (`ReleasePlanParts.tsx:31`) gives the Slices cell `minmax(0,1.5fr)` of the row, and the Owner cell follows it. The bar is `shrink-0` (`ReleasePlanParts.tsx:142`), so the cell cannot shrink it, and the blocks run under the Owner cell and past the panel edge. `.delivery-strip` wraps (`delivery.css:117`) only once its own width is bounded, and a `shrink-0` flex child is not.
- **The caption does not move.** `stripText` (`packages/domain/src/rules/release-plan-rows.ts:101`) gives `6 / 19 delivered`, and the `not read` count follows it as a sibling in the same row, so the words stay in the cell while the blocks leave it.
- **No rule decides the form.** `planStrip` (`release-plan-rows.ts:92`) returns the five-state counts and nothing about layout. The component draws every slice, so the form is decided in `.tsx`, which `CLAUDE.md` rules out for a rendered state.
- **Existing tests do not cover the overflow.** `packages/board/test/integration/the-board-fits-a-phone.browser.test.ts` asserts no horizontal scroll at 375 and 320 px (#3951), and `release-delivery-visual.browser.test.ts` checks colours and the header row. No test renders a plan with more than a handful of slices.

## Design

### Approach

- **`[decision-form-in-domain]` A domain rule decides the form of the bar.** `planStripForm(counted)` in `packages/domain/src/rules/release-plan-rows.ts` returns `'segments'` where the plan has at most `STRIP_SEGMENT_MAX` counted slices and `'proportional'` above. `PlanRowFacts` carries it as `stripForm`, and `PlanStrip` reads it and decides nothing.
- **`[decision-threshold]` `STRIP_SEGMENT_MAX` is 12.** At the 4 px minimum segment width and 2 px gaps, 12 segments take 12 × 4 + 11 × 2 = 70 px, which fits the narrowest Slices cell at 1280 px and at 375 px, where the cell stacks and takes the card's width. 13 or more slices would force segments below 4 px, where a state colour is not readable. The Open Question below asks whether 12 holds against the measured cell width.
- **`[decision-shrinking-segments]` In `segments` form each segment is a flex item that shrinks.** The bar is `display: flex` with `min-width: 0` and `width: 100%`, each segment has `flex: 1 1 0` and `min-width: 4px`, and the cell no longer uses `shrink-0` on the bar. A plan with 1 to 12 slices fills the column evenly, and a plan with 1 slice no longer draws an 18 px block that reads as a stub: segments cap at `max-width: 18px` so a short plan looks as it does today.
- **`[decision-proportional-bar]` In `proportional` form the bar is one track with one fill per state.** Each state's fill takes `flex-grow` equal to its count, so the widths are proportional and sum to the column. A state with a count of 0 draws nothing. Each fill carries `data-strip-segment` and the `sr-only` words as today, so the accessible name and the tests that read a segment keep their wording. The counts show in the caption: `stripText` keeps `6 / 19 delivered`, and the title lists every state (`6 delivered, 3 being built, 10 not started`).
- **`[decision-caption-under-bar]` The caption sits under the bar in both forms.** `PlanStrip` stacks the bar and the caption in a column of the cell (`flex-col`), so the caption's left edge is the bar's left edge at every width and the two never separate. The caption keeps its truncation, and the `not read` count follows it on the same line.
- **`[decision-no-edge-crossing]` The operator's rule is asserted, not assumed.** The browser test checks that no element inside a plan row has a right edge past the Slices cell's right edge, at 1280 px and 375 px, and that the page has no horizontal scroll.
- **No reading change.** `PlanRowFacts.strip` and `stripText` keep their values. `stripStateCounts` and the block header read `strip` and stay as they are.

### Open Questions

- [ ] `[question-threshold]` Is 12 the right threshold? The Slices cell is `minmax(0,1.5fr)` of the row, so its width follows the panel width. The slice measures the cell at 1280 px with the widest owner and phase cells and sets `STRIP_SEGMENT_MAX` so 4 px segments fit. A different measured width changes the constant and the unit test's boundary, not the design.

## Slices

### Slices bar form

- `bug/the-slices-bar-stays-in-its-column` — `planStripForm` decides segments or proportional, and `PlanStrip` and `.delivery-strip` keep the bar inside its column with the caption under it <!-- builds: planStripForm, STRIP_SEGMENT_MAX, PlanRowFacts.stripForm, PlanStrip, .delivery-strip --> <!-- tests: tests that fail before the fix. packages/domain/test/release-plan-rows.test.ts: planStripForm answers segments for 1, 4 and 12 counted slices and proportional for 13 and 19, an unread slice does not count, and a plan row built from 19 slices carries stripForm proportional (fails before the fix: no such export). packages/board/test/unit/release-plan-parts.test.ts: PlanStrip with stripForm segments renders one aria-hidden block per slice and with proportional renders one fill per state and no per-slice blocks. packages/board/test/integration/release-delivery-visual.browser.test.ts: a catalogue scene with a 20-slice plan at 1280 px and at 375 px has no element in the plan row with a right edge past its Slices cell, the caption's left edge equals the bar's, and the page has no horizontal scroll (fails before the fix: the blocks pass the cell) --> → TBD → #4084

## Notes

Created on 2026-12-09 from issue #4081, reported by Ralph Bänziger. The sprint file is unchanged.

**Docs to update:** the TSDoc of `PlanStrip` and `planStrip` names the two forms and the threshold. The catalogue needs one scene with a 20-slice plan for the browser test.

**Proposed MoSCoW tier:** Should.
