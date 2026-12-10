# The sprint filter groups by tier

> While the sprint filter is on, every Delivery tab row of a selected sprint's plan carries its MoSCoW tier label, and with exactly one sprint selected the Work items list groups its rows under Must, Should and Could headings that show the tier's progress.

## Status

- **State:** Released
- **Type:** feature
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:**
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4024 merged
- **Started:** 2026-12-08, Jan Wloka, `feature/the-sprint-filter-groups-by-tier`
- **Started:** 2026-12-08, Jan Wloka, `feature/the-delivery-tab-shows-tiers`
- **Delivered:** 2026-12-08
- **Released:** 2026-12-09, v2.44.0

## Changelog

- While My sprint or a per-sprint chip is on, each Delivery tab row of a selected sprint's plan shows its tier, Must, Should or Could. With several sprints selected the label reads `<sprint> · <Tier>`.
- With exactly one sprint selected, the Work items list groups its rows under Must, Should and Could headings, each with the tier's progress, for example `Must · 1 of 2 merged`. The You sections keep their grouping by who acts.

<!-- Board impact: the Delivery tab gains a tier label on rows while the sprint filter is on, and the Work items list gains tier group headings while exactly one sprint is selected. With the filter off, the tab is unchanged. No plan-format, template, helper-script, sprint-format or docs/plans change. -->

## Motivation

Verified on `origin/main` at `68fb855d8` on 2026-12-08. The operator asked on 2026-12-08 for MoSCoW tier labels on the Delivery tab, grouped, only while the sprint filter is on.

- **The board carries the tier and shows it only on the sprint card.** The payload's sprint members carry `tier` (`must`, `should`, `could`, `deferred`; `SprintMemberSchema`, `packages/board/src/contract/schema.ts:880-896`). `sprintCard` (`packages/domain/src/rules/sprint-card.ts:164-185`) turns them into tier progress, `Must 5/5 · Should 2/3`, on the sprint card only. `scopeItems` (`packages/domain/src/rules/release-scope.ts:18`) reads the same tiers from a sprint file for the release scope.
- **The Delivery tab's sprint filter reads membership without tiers.** `chipRow` (`packages/domain/src/rules/chip-row.ts:123`) and `rowInSprintSelection` (`packages/domain/src/rules/sprint-selection.ts:117`) read `membership: Map<string, Set<string>>`, sprint slug to plan slugs. Nothing on the Delivery tab knows a row's tier, so a person filtering to one sprint sees its rows in stage order with no sign of which are Must.
- **The Work items list groups by stage.** `delivery-view.ts` (`packages/board/src/app/lib/agent-rows/delivery-view.ts:1084-1100`) builds each Work items group from the placement's `WorkItemGroup` (`at-a-gate`, `being-built`, `queued`) and nests slice rows under their plan row (`nestItems`).

## Design

### Approach

- **`[decision-label-only-while-filtered]` A row carries a tier label only while the sprint filter is on.** While My sprint or a per-sprint chip is on, each row whose plan is a member of a selected sprint carries a tier label, `Must`, `Should` or `Could`. With no sprint selected, no row carries a label and the tab is unchanged.
- **`[decision-work-items-only]` Only the Work items list groups by tier.** The You sections stay grouped by who acts. A You row still carries its tier label.
- **`[decision-one-sprint-groups]` Grouping needs exactly one selected sprint.** With one sprint selected, the Work items list shows the groups Must, Should and Could, in that order, and omits a tier with no row. Inside a tier, rows keep the order the stage groups give today (at a gate, being built, queued), and the status pills still name the stage. Rows with no tier in the selected sprint, such as a release row or an unplanned PR that the filter keeps (`rowIsSprintExempt`), follow in a last group named `No tier`. With several sprints selected, the list keeps its stage groups and each label reads `<sprint title> · <Tier>`, with the sprint's chip label as its title.
- **`[decision-heading-progress]` Each tier heading shows progress.** The heading reads `<Tier> · <merged> of <total> merged`, for example `Must · 1 of 2 merged`, counted over the slices of that tier's member plans: a slice counts as merged where its slice reading is complete. A plan with no slice counts as one unit, merged where the plan is Delivered or Released.
- **`[decision-label-is-secondary]` The tier label is secondary and hides where a row lacks room.** The operator decided this explicitly: the label is information and not a control, so the rule that controls always show does not apply. The domain marks the label `secondary`; the row's CSS hides a secondary label where the row's container is too narrow, and the tier stays visible in the group heading. No text, chip or control crosses its card's edge at any width, asserted at 375 px.
- **`[decision-domain-owns-it]` Every rendered state is a domain property.** A new rule in `packages/domain/src/rules/sprint-tier.ts` (arrow functions, TSDoc) answers: `tierOfRow(plan, selected, members)` gives the label text or `null`, keeping the stronger tier where a plan sits under two headings, as `scopeItems` does; `tierGrouping(selected)` answers `tiers` for exactly one sprint and `stages` otherwise; `tierHeading(tier, slices)` gives the heading text. The board's `delivery-view.ts` calls these and decides nothing itself. The readings are the payload's sprint members, the selection `deliveryScope` already gives, and the slice readings the view already holds.

### Open Questions

- [ ] `[question-deferred]` A plan listed under `### Deferred` in the selected sprint passes the filter but is no commitment. This plan gives it no label and places it in `No tier`; the operator may prefer a `Deferred` label and group.
- [ ] `[question-merged-or-delivered]` The heading counts merged slices, the operator's word. The sprint card counts delivered plans (`sprintCard`). The two counts differ while a plan's slices are merged and the plan is not yet delivered; the operator may prefer the card's count for consistency.
- [ ] `[question-narrow-width]` CSS decides when the row lacks room, so the hide itself is asserted in the browser test only. The width at which the label hides is the implementer's choice; the test asserts that nothing crosses the card's edge at 375 px and that the heading names the tier.

## Slices

### Tier rule

- `feature/the-sprint-filter-groups-by-tier` — the domain rule gives each row's tier label, the grouping mode and each tier heading, with unit tests <!-- builds: tierOfRow, tierGrouping, tierHeading --> <!-- tests: tests that fail before the change (the module does not exist). packages/domain/test/sprint-tier.test.ts: tierOfRow with no sprint selected answers null; with one sprint selected and the plan under Must answers Must; with two sprints selected answers `<title> · Should`; a plan under Must and Could answers Must; a deferred member answers null; tierGrouping answers tiers for one selected sprint and stages for zero or two; tierHeading for two Must slices with one complete answers `Must · 1 of 2 merged`; a plan with no slice counts as one unit --> → TBD → #4027

### Tier view

- `feature/the-delivery-tab-shows-tiers` — `delivery-view.ts` groups Work items rows by tier for one selected sprint, every row of a selected sprint's plan carries its secondary label, and the label hides where the row lacks room <!-- waits: feature/the-sprint-filter-groups-by-tier --> <!-- builds: the Work items tier groups and the row tier label --> <!-- tests: tests that fail before the change. packages/board/test/unit/sprint-delivery-view.test.ts: with one sprint selected, the Work items section's groups are Must, Should, No tier in that order, each heading reads its tierHeading text, and the You groups are unchanged; with two sprints selected the groups are the stage groups and a row's label reads `<title> · Must`; with no sprint selected no row carries a label. packages/board/test/integration/the-board-fits-a-phone.browser.test.ts: with one sprint selected at 1280 px a Work items row shows its tier label; at 375 px no row content crosses its card's edge and the Must heading shows --> → TBD → #4031

## Notes

Created on 2026-12-08 from the operator's request of the same day. The sprint file is unchanged.

**Order:** the view slice needs the rule slice merged first.

**Docs to update:** the Delivery tab section of the board's design doc names the tier label and the tier groups.

**Proposed MoSCoW tier:** Could.
