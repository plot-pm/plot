# The board fits a phone screen

> At 375 CSS px every tab is reachable, a Release delivery plan row takes two lines, a plan in review says its slice state once, a branch name truncates on one line, and no Delivery content crosses its card's right edge.

## Status

- **State:** Draft
- **Type:** bug
- **Issue:** #3951
- **Review:** pr
- **Impl:** own branches

## Changelog

- The board fits a phone screen: the tab bar wraps instead of cutting off a tab, a Release delivery plan row shows its title on one line and its phase, slices and owner on the next, a plan in review says "plan not approved yet — still in review" and "N slices wait" once on its plan row instead of on every slice, a branch name truncates on one line with its full name in the link's title, and status pills, sprint pills and link tuples stay inside their card.

<!-- Board impact: yes, rendering only. The Delivery tab and the app header change their layout below 640 px, and the You section's plan head gains the lines its slices no longer repeat. No plan-format, template, helper-script or docs/plans change. The board artifact is rebuilt by CI on main. -->

## Motivation

Issue #3951 reports five defects from a phone screenshot of the Delivery tab on 2026-12-06. Measured the same day with Playwright (Chromium) against the board served from the main checkout at `b80530d90` (`localhost:7777`, Delivery tab, live data):

| # | Defect | Measured at 375 px | Cause |
|---|---|---|---|
| 1 | Tab bar cut off | Not at the default text size: the Delivery tab ends at x=269 in a 343 px header. At 320 px with a 20 px root font the tab ends at x=329 in a header that ends at x=300; at 375 px with a 24 px root font, x=389 against x=351. | `App.tsx:1315` — the nav is `mr-auto flex gap-1`: no `flex-wrap`, no `min-w-0`, no overflow handling. The header (`App.tsx:1272`, `flex flex-wrap`) wraps the nav onto its own line but cannot shrink it below its min-content width, so a larger text setting pushes the last tab past the edge. |
| 2 | Release delivery rows take three lines | Name on line 1 (truncated at about 30 characters), chip and slice strip on line 2, `Owner jwloka` and `⋯` on line 3. | `AgentList.tsx:1897` — below `sm` the row is `flex flex-wrap`, and `PlanName` is `w-full` below `sm` (`ReleasePlanParts.tsx:106`). Chip, strip, owner and menu are four separate flex items with no line of their own, so they wrap wherever the width runs out. |
| 3 | Blocks delivery repeats lines | Plan `plot-runs-as-typescript-on-node-26`: five of six slice rows each say "plan not approved yet — still in review", all six say "6 slices wait". | Content, not CSS. The note is `DRAFT_PLAN_NOTE` (`contract/schema.ts:1944`), which the server writes on every slice row of a Draft or Design plan (`server/fleet.ts:5163`, `:5371`) and `SliceRow` renders per slice as `data-row-note` (`lib/agent-rows/rows.tsx:1380-1390`). The consequence is `slicesWait` (`domain/src/rules/delivery-row-form.ts:290-291`), a count of the PLAN's slices, which `youRowCells` (`:956-972`) puts on every You row and `youLead` (`AgentList.tsx:1387-1399`) attaches to every slice item. Nothing decides that a line every slice shares belongs to the plan head. |
| 4 | Branch names wrap | `bug/main-repair-0a4fed7b6afc` and `bug/main-repair-b2da07de5f64` are 47 px tall (two lines) in Work items › Queued. In Fleet the branch line middle-elides on one line. | `TupleRow.tsx:302-303` — `FoldedLabel` defaults to `wraps = true`, which adds `max-sm:flex-wrap max-sm:break-all`; `BranchLabel` (`:299`) takes that default, and every unsegmented branch link renders through it (`:503`). |
| 5 | Content exceeds its card | Document `scrollWidth` 503 at a 375 px viewport. A Work items status cell ends 144 px past its card, a Fleet sprint pill 81-89 px past, three link tuples 1 px past. | `DeliveryRows.tsx:167` — `StatusPills` is `whitespace-nowrap` with no wrap, and `TupleRow.tsx:979` makes the whole status cell `whitespace-nowrap` on the work grid. `FleetAgentRow.tsx:88-91` puts the sprint pill inside a `delivery-truncate` block, so it is clipped rather than placed. `TupleRow.tsx:947` makes `data-item-links` `shrink-0`, so the PR and branch tuple cannot shrink inside its `overflow-hidden` item cell. |

**Why no test caught it.** Four browser tests already assert no horizontal scroll at 320 px on the Delivery tab (`delivery-tab-screenshots.browser.test.ts:117`, `delivery-tab-sections.browser.test.ts:75`, `:92`, `:167`, `delivery-fleet-look.browser.test.ts:213`), and all pass. Their scenarios carry none of the shapes above: no work-grid row with two status pills, no agent with a sprint pill, no long branch on an unsegmented link, no Draft plan with several slices in You.

**The 583 px figure.** With Playwright's mobile emulation (`isMobile: true`) at a 375 px device width, the 503 px overflow made the browser lay the page out at about 468 px. The 583 CSS px in the issue is probably such a layout width after the phone zoomed out to fit the overflow, not the phone's device width. Fixing defect 5 removes that zoom.

## Design

### Approach

**`[decision-css-is-the-components]` Defects 1, 2, 4 and 5 are layout, and the component owns them.** Each fix changes classes at the cited lines and decides no wording and no row membership. Controls stay visible at every width: a wrap or a truncation never hides a button, the `⋯` menu, the verb or a disabled control's reason.

- **Tab bar.** The nav gets `flex-wrap` and `min-w-0`, so the tabs wrap inside the header at any text size. No scroll container: a tab behind a horizontal scroll is reachable only by a gesture a reader has to discover.
- **Release delivery rows.** Below `sm`, a plan row is two lines: the name on line 1, and phase chip, slice strip, owner and `⋯` on line 2 as one non-wrapping group in which the strip text and the owner truncate (`min-w-0`) before anything wraps. The `sm` grid (`PLAN_TRACKS`) is unchanged.
- **Branch names.** `FoldedLabel` stops wrapping below `sm` (remove the `wraps` default, or default it to `false` and delete the unused prop): the head truncates and the tail stays. The anchor already carries `title="branch: <name>"` (`TupleRow.tsx:592`), and a tap follows the link to the host's branch page, which names the branch in full.
- **Card edges.** `StatusPills` wraps (`flex-wrap`, `row-gap`) instead of `whitespace-nowrap`. The work-grid status cell keeps `whitespace-nowrap` from `sm` up only (`sm:whitespace-nowrap`, `min-w-0` below). The Fleet sprint pill moves out of the truncating plan line onto its own wrapping line. `data-item-links` becomes `min-w-0` instead of `shrink-0`, so the tuple's head segment truncates inside the cell.

**`[decision-said-once]` Defect 3 is a content decision and moves into the domain.** A new rule `planHeadLines` (`packages/domain/src/rules/plan-head-lines.ts`, arrow function, TSDoc) takes the lines of one plan block's slice rows and answers which lines the plan head says and which each slice row keeps:

- Input: per slice row, its note and its You consequence, each `string | null`.
- A line with the same text on two or more slice rows of the block moves to the plan head, once, and leaves those rows.
- A line on one slice row only stays on that row. In the measured block, "the plan needs approving first" and "slice not cut" stay on the `Type, by group` row; "plan not approved yet — still in review" and "6 slices wait" go to the head.
- A block with one slice row moves nothing.
- Output: `{ head: string[]; rows: { note: string | null; consequence: string | null }[] }`, in the input's order.

The board renders the answer and decides nothing: `sliceBody` (`AgentList.tsx:1596`) passes each slice row its kept note and consequence, and the You section's plan head row shows `head`. The verb (`Interrogate ›`) and the `⋯` menu stay on every slice row, because they are controls.

**`[decision-browser-tests]` Two new browser cases at most, one per surface.** One new file, `packages/board/test/integration/the-board-fits-a-phone.browser.test.ts`, opens the catalogue with `cat.open(<scenario>, { viewport: { width: 375, height: 900 } })`, the way `tiny-garden.browser.test.ts:57` and `delivery-tab-screenshots.browser.test.ts:69` set a viewport. It holds two `it` blocks:

- **Header:** with the root font at 20 px, every `nav[aria-label="Views"]` button's right edge is at or left of the viewport's, and a click on each sets `aria-current="page"` on it.
- **Delivery tab:** `document.documentElement.scrollWidth <= clientWidth`, and no element inside a `.delivery-card` has a right edge past that card's right edge. Slices 3 and 4 add their assertions to this same `it`.

A new catalogue scenario `a-delivery-tab-at-phone-width` (`packages/board/test/catalogue/states.ts`) carries the shapes the live board had and the existing scenarios lack: a work-grid branch row with two status pills, an agent with a sprint pill, a Release delivery plan with a 40-character slug and an owner, a PR row on an unsegmented branch link `bug/main-repair-0a4fed7b6afc`, and a Draft plan with six slices in You, five carrying the draft note. `every-delivery-section` is not changed, so the tests that count its rows are not touched.

**`[decision-scope]` Delivery tab and app header only.** The Planning and Discovery tabs are not measured here; `tiny-garden.browser.test.ts` already holds a 390 px no-scroll case for the Planning board.

### Open Questions

- [ ] `[question-two-repeated-lines]` Where two different notes each repeat on two or more slice rows of one block, `planHeadLines` moves both to the head and the reader loses which slice said which. No block on the live board has this shape on 2026-12-06. Keep the rule as stated, or move a note only where every row that has a note shares it?
- [ ] `[question-other-tabs]` Measure the Planning and Discovery tabs at 375 px in a later plan, or add them to this plan's header case?

## Slices

### Tab bar

- `bug/the-tab-bar-wraps-at-phone-width` — `App.tsx:1315` nav wraps (`flex-wrap`, `min-w-0`). Failing first: the header case in `packages/board/test/integration/the-board-fits-a-phone.browser.test.ts`, with the new scenario `a-delivery-tab-at-phone-width`. <!-- builds: the-board-fits-a-phone.browser.test.ts, the phone-width browser test -->

### Card edges

- `bug/delivery-content-stays-in-its-card` — `StatusPills` wraps (`DeliveryRows.tsx:167`), the work-grid status cell is `whitespace-nowrap` from `sm` up only (`TupleRow.tsx:979`), the Fleet sprint pill leaves the truncating plan line (`FleetAgentRow.tsx:88-91`), `data-item-links` shrinks (`TupleRow.tsx:947`). Failing first: the Delivery tab case (no horizontal scroll, no element past its card) in `the-board-fits-a-phone.browser.test.ts`.

### Release rows

- `bug/a-release-plan-row-takes-two-lines` — below `sm`, a Release delivery plan row is the name on line 1 and chip, strip, owner and `⋯` on one line 2 (`AgentList.tsx:1897`, `ReleasePlanParts.tsx:106`, `:232`). Failing first: an assertion added to the Delivery tab case in `the-board-fits-a-phone.browser.test.ts` that each `[data-plan-row]`'s `[data-plan-phase]`, `[data-plan-strip]` and `[data-plan-owner]` share one line (equal box tops within 4 px).

### Branch names

- `bug/a-branch-name-truncates-at-phone-width` — `FoldedLabel` no longer wraps below `sm` (`TupleRow.tsx:302-303`). Failing first: an assertion added to the Delivery tab case in `the-board-fits-a-phone.browser.test.ts` that every `a[data-tuple-link="branch"]` and every branch link in Work items and Fleet is one line tall (height at most 28 px) and its `title` holds the full branch name.

### Said once

- `bug/a-plan-says-its-slice-state-once` — the rule `planHeadLines` in `packages/domain/src/rules/plan-head-lines.ts`, rendered by `sliceBody` (`AgentList.tsx:1596`) and the You plan head. Failing first: `packages/domain/test/plan-head-lines.test.ts` (the measured six-slice block, a one-slice block, a block with no shared line), then one case added to `packages/board/test/integration/a-draft-plans-slices-nest-under-its-plan-row.browser.test.ts` that a Draft plan block shows "still in review" and "slices wait" once. <!-- builds: planHeadLines, the plan head's shared slice lines -->

## Notes

- Measurement scripts ran outside the repository against `localhost:7777` on 2026-12-06; the numbers in Motivation come from them.
- Definition of Done: `docs/definition-of-done.md`. Each slice adds a `.changeset/*.md` for `@plot-pm/board` at `patch`.
- Docs to update: none outside the code. No user document describes the Delivery tab's layout below 640 px. The TSDoc of `planHeadLines` documents the rule, and the changesets carry the release note.
