# Release delivery shows each plan's tier

> Each plan row of the Release delivery table carries its MoSCoW tier, `Must`, `Should` or `Could`, and the sprint's name too where the release spans more than one sprint, so a person reads which plan gates the release without opening a sprint card; the label is secondary and hides where the row lacks room.

## Status

- **State:** Released
- **Type:** feature
- **Sprint:** the-review-findings-close
- **Issue:**
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4144 merged
- **Started:** 2026-12-11, Jan Wloka, `feature/release-delivery-shows-each-plans-tier`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-11, v2.46.0

## Changelog

- Each plan row of the Release delivery table shows its tier beside the plan name. A release with one sprint shows the bare tier, `Must`. A release with several sprints shows `<sprint slug> · <Tier>`, for example `the-review-findings-close · Should`. A plan that no sprint of the release lists under Must, Should or Could shows no label.
- The label is secondary: a row without room hides it, and no text crosses the row's edge at 375 px.
- Row order and grouping stay as they are.

<!-- Board impact: the Release delivery table gains a secondary tier label on each plan row. No plan-format, template, helper-script, sprint-format or docs/plans change, and no new payload field: the sprint members already carry `tier`. -->

## Motivation

No issue exists for this change. The maintainer asked on 2026-12-11 for the tier in the Release delivery table.

Release 2.46.0 now spans two sprints, `bitbucket-costs-what-it-reads` and `the-review-findings-close`. The table lists the plans of both with the columns Plan, Phase, Slices and Owner, and nothing says which plan is a Must of which sprint, although the Musts gate the release.

Verified on `origin/main` at `8ccfc7312` on 2026-12-11:

- **The tier rule exists and the table does not call it.** `tierOfRow` (`packages/domain/src/rules/sprint-tier.ts:70`) answers the bare tier for one selected sprint and `<sprint title> · <Tier>` for several, strongest tier first, and gives no label for a deferred member, a member with `known: false` or an unknown sprint. `tierLabelOf` (`packages/domain/src/rules/sprint-tier-groups.ts:34`) marks it `secondary`.
- **Only Delivery tab items use it, and only while the sprint filter is on.** `placeMapping` builds `tierSprints` from the Active sprints (`packages/board/src/app/lib/agent-rows/delivery-view.ts:1047`) and calls `tierLabelOf` per placed item (`:1064`). The delivered plan `the-sprint-filter-groups-by-tier` states the limit as `[decision-label-only-while-filtered]` and never mentions the Release delivery table.
- **The Release delivery plan row has no tier fact.** `PlanRowFacts` (`packages/domain/src/rules/release-plan-rows.ts:257`) holds the plan, Owner, strip, lines, phase and accent. `planRow` (`delivery-view.ts:1225`) builds it from the counted slices. The row renders in `AgentList.tsx:2005-2013` as `PlanName`, `PhaseChip`, `PlanStrip` and `PlanOwner`.
- **The release block already knows its sprints.** `releaseBlocks` groups approved plans by `Release:` (`release-plan-rows.ts:327`), and `placeMapping` holds each sprint's `release` and members with their tier (`:1260`). Under the `my-sprint` scope each block is one sprint (`sprintGroups`, `:1240`).
- **The label's hide rule is CSS.** `delivery.css:268-278` hides `[data-tier-label][data-emphasis="secondary"]` in a `delivery-row` container narrower than 36rem, for rows marked `data-tier-row`.

## Design

### Approach

- **`[decision-shows-always]` The Release delivery table shows the tier whenever a plan has one, with no filter condition.** `[decision-label-only-while-filtered]` shows the label only while the sprint filter is on because the Delivery tab lists plans of every sprint and no sprint, and a label there would repeat on every row of an unfiltered tab. The Release delivery table is a release view: its scope is the release, whose sprints are known, and the tier is the fact that gates it. The two decisions differ in what the view lists, and neither contradicts the other. The delivered plan stays as written.
- **`[decision-one-rule]` The domain decides the label.** A new arrow function `releaseRowTier` in `packages/domain/src/rules/sprint-tier.ts` takes the plan slug, the sprints of the block and returns the label text or `null`. It calls `tierOfRow` with the block's sprint slugs as the selection, so one rule holds the strongest-tier, deferred and unknown-member behaviour. `placeMapping` passes the result through `PlanRowView` as `tier: TierLabel | null`, marked `secondary` by `tierLabelOf`'s shape. The component renders the text and decides nothing.
- **`[decision-sprint-name-only-when-several]` The sprint name shows only where the block's release names more than one Active sprint.** One sprint gives the bare tier. Several give `<sprint slug> · <Tier>`: `releaseRowTier` names the sprint by its slug, not its title, as the maintainer decided on 2026-12-11; `tierOfRow`'s title wording on the Delivery tab stays unchanged. A `my-sprint` block holds one sprint and its heading names it, so its rows show the bare tier.
- **`[decision-no-tier-no-label]` A plan in no sprint of the release shows no label.** This holds for the plan a release no Active sprint names, a deferred or struck member, and a member whose plan the board did not find. `tierOfRow` already answers `null` for each.
- **`[decision-label-is-secondary]` The label hides before it crosses its box.** The label is information and not a control, so the maintainer's earlier instruction applies: it may drop where the row lacks room. The plan row sets `data-tier-row` and the label carries `data-tier-label` and `data-emphasis="secondary"`, so the existing container rule in `delivery.css` hides it below 36rem. The plan name, Phase, Slices and Owner cells keep their tracks. Nothing crosses the row's edge at 375 px, asserted in the browser.
- **`[decision-no-grouping]` Rows keep their order and are not grouped by tier.** The table lists plans in release order and the strip shows state, so a tier heading would split a sprint's plans from each other. The label gives the tier without moving a row.

### Open Questions

- [x] `[question-sprint-wording]` Use the sprint slug, for example `the-review-findings-close · Should` (decided by jwloka 2026-12-11). The title is longer and reads as prose; the slug is the sprint's identifier and matches the sprint file.
- [ ] `[question-plan-in-two-sprints]` A plan listed in both sprints of the release shows the stronger tier and the name of the sprint that gives it, as the Delivery tab does. Recommendation: keep that, because the Must is the fact that gates the release.
- [ ] `[question-label-place]` The label sits beside the plan name in the first cell. It could sit in the Phase cell instead. Recommendation: beside the name, where a person scans for the plan.

## Slices

### Release row tier

- `feature/release-delivery-shows-each-plans-tier` — the domain rule gives each Release delivery plan row its tier label, `placeMapping` carries it on `PlanRowView`, and the row renders it as a secondary label <!-- builds: releaseRowTier in packages/domain/src/rules/sprint-tier.ts, the tier field of PlanRowView and its fill in planRow of delivery-view.ts, the label in the plan row of AgentList.tsx with data-tier-row, the delivery.css rule reused --> <!-- tests: tests that fail before the change. packages/domain/test/sprint-tier.test.ts: releaseRowTier with one sprint and the plan under Must answers `Must`; with two sprints and the plan under the second's Should answers `<second title> · Should`; with a plan in no sprint of the release answers null; with a deferred member answers null; with a member of known false answers null; with a plan under Must in one sprint and Should in the other answers the Must with that sprint's title (fails before: the export is missing). packages/board/test/unit/delivery-view.test.ts: a release of two sprints gives each plan row its label and a plan named by neither sprint a null tier; a `my-sprint` block gives the bare tier (fails before: PlanRowView has no tier). packages/board/test/integration/release-delivery-visual.browser.test.ts: at 1280 px a plan row of a two-sprint release shows `<title> · Must`; at 375 px no plan row's content crosses the row's right edge and the plan name stays visible --> → TBD → #4146

## Notes

Created on 2026-12-11 from the maintainer's request. No issue exists, and the sprint files are unchanged.

The slice stays one branch: the rule, the view field and the render change together, and the browser test needs all three.

**Docs to update:** the Delivery tab section of the board's design doc names the tier label on the Release delivery table.

**Proposed MoSCoW tier:** Could.
