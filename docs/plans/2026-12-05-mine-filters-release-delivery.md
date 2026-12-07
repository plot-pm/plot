# Mine filters release delivery

> With Mine on, the Release delivery section hides plans owned by someone else, hides unowned plans in strict mode, counts both in the Mine chip and in "hide N unknown", and reads its header counts from the plans it shows.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #3908
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/mine-filters-release-delivery`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-07, v2.42.0

## Changelog

- With Mine on, the Delivery tab's Release delivery section shows only the reader's plans, and also unowned plans unless "hide N unknown" is pressed. The Mine chip's hidden count and the "hide N unknown" count include the hidden release plans, and the section's plan, delivered and not-started counts read the plans it shows.

<!-- Board impact: the Release delivery section's rows and header counts change under Mine, and the Mine chip's counts grow by the release plans it hides. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05, against #3908 (seen 2026-12-05 on another repository's board, where Mine hid 16 rows and Release delivery still listed six unowned plans and the reader's one).

- **Mine narrows four sections.** `SectionHiddenCounts` holds `you`, `work-items`, `fleet` and `tickets` (`packages/board/src/app/lib/agent-rows/delivery-view.ts:1360-1365`), and `sectionHiddenCounts` counts only those.
- **Release delivery applies no owner test.** It takes its plans from the counted slices (`approved`, `:1146-1147`) and builds `releaseBlocks` from them (`:1189-1199`). Each plan row already carries its owner: `planRow` calls `planRowFacts` with `ownerOf` (`:1149-1152`, `:1163`), which asks `planOwner` (`packages/domain/src/rules/plan-owner.ts:27`).
- Under `scope.kind === 'my-sprint'` the blocks are the sprint's plans (`sprintBlocks`, `:1182-1187`), which is why the section looks filtered when the scope is the reader's sprint.
- **The strict control misses them.** `mineCounts`, `mineHiddenCount` and `mineStrictControl` (`packages/domain/src/rules/mine-mode.ts:73-122`) read the rows of the four sections, so an unowned release plan is neither counted nor hidden.

## Design

### Approach

- **The decision is a view-model property.** A rule `releasePlanShown(owner, reader, mode)` answers whether Mine keeps a plan row, with the rule `mineMode` already applies to rows: the reader's own plan shows; a plan owned by someone else hides in `mine-and-unknown` and `mine`; an unowned plan hides only in `mine`; every plan shows in `all`.
- **The blocks are built from shown plans.** `releaseScoped` and `sprintBlocks` filter `plans` through the rule before `stripStateCounts`, `headerCounts` and `releaseDeliveryHeader`, so the header counts read the shown plans. A block left with no plan is dropped; a section left with no block shows the Mine-hidden frame the other sections show.
- **The counts include the section.** `SectionHiddenCounts` gains `release-delivery`, counted as the plans the unfiltered blocks hold and the filtered blocks do not. The Mine chip's total and the unknown count that `mineStrictControl` reads add the release plans.
- The rendered-state rule holds: the filtering and the counts are asserted in unit tests over `deliveryView`; one browser test proves the row is hidden.

### Open Questions

- [ ] `[question-card-owner]` A release's person cards (`releasePersonCards`) name sprint owners. Should Mine also hide another owner's card? Recommended: no, for this plan. A card is the release's people, not a plan row, and #3908 names the plan rows. A person decides.

## Slices

### Release rows

- `bug/mine-filters-release-delivery` — Release delivery's plan rows pass Mine's owner rule, the hidden release plans count in the Mine chip and in "hide N unknown", and the header counts read the shown plans <!-- builds: releasePlanShown, Mine's rule for a release plan row --> <!-- tests: unit tests that fail before the fix, in packages/board/test/unit: a deliveryView with Mine in mine-and-unknown hides another owner's release plan and keeps an unowned one, in mine hides both, in all keeps both; sectionHiddenCounts gives release-delivery the hidden plans; the strict control's unknown count includes an unowned release plan; the header's plan count reads the shown plans; a section with every plan hidden shows the Mine-hidden frame; one case in packages/board/test/integration/mine-filter.browser.test.ts: with Mine on, another owner's release plan row is not rendered --> → #3916

## Notes

Created on 2026-12-05 from #3908, added to the triage for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should. A person who reads the board with Mine on sees other people's plans in Release delivery and counts that do not match the chip. One slice; it fits the week.
