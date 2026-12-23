## Implementation brief — the-sprint-filter-groups-by-tier (slice: Tier view)

- **Plan (canonical):** docs/plans/2026-12-08-the-sprint-filter-groups-by-tier.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4024 merged
- **Branch:** `feature/the-delivery-tab-shows-tiers` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review, per the plan's `Review: pr`

This slice waits on `feature/the-sprint-filter-groups-by-tier` (the Tier rule). That slice merged as #4027 on 2026-12-08, so `tierOfRow`, `tierGrouping` and `tierHeading` exist in `packages/domain/src/rules/sprint-tier.ts`. Nothing waits on this slice.

### What to build

While the sprint filter is on, a person sees a sprint's rows in stage order with no sign of which are Must. Make the Delivery tab show it: every row of a selected sprint's plan carries its tier label, and with exactly one sprint selected the Work items list groups its rows under Must, Should, Could and `No tier` headings, each with the tier's progress (`Must · 1 of 2 merged`). The You sections keep their grouping by who acts and their rows still carry the label. With the filter off, the tab is unchanged.

The decisions live in the domain rule, which is merged. This slice wires it into the view. `deliveryView` (`packages/board/src/app/lib/agent-rows/delivery-view.ts`, `sections` built at about line 1084 from `DELIVERY_LAYOUT`) builds each Work items group from `homeGroup(v) === group`, where the group is the placement's `WorkItemGroup` (`at-a-gate`, `being-built`, `queued`). Under `tierGrouping(selected) === 'tiers'`, build the Work items groups from the plan's tier instead, in the order Must, Should, Could, `No tier`, and omit a tier with no row. Inside a tier, keep today's stage order. `nestItems` still nests slice rows under their plan row. The plan row and its slices must land in one tier group, so key the tier on the plan, as `homeGroup` keys the stage on the plan's first slice.

The label is the string `tierOfRow(plan, selected, sprints)` gives. The selection is the one `deliveryScope` gives (`AgentList.tsx:899`, `selection`), never the raw selected slugs. `sprints` is a `Map<string, TierSprint>` built from the Active sprints' payload members (`SprintMemberSchema`, `packages/board/src/contract/schema.ts:880-896`) with `title` as the chip label. The heading text is `tierHeading(tier, plans)`, where each plan's reading is its phase and its counted slices (`TierPlanReading`).

### Settled decisions — do not re-derive them

**The label is secondary, and the operator decided that explicitly.** The label is information, not a control, so the rule that controls always show does not apply to it. The domain marks the label `secondary`. The row's CSS hides a secondary label where the row's container is too narrow, and the tier stays visible in the group heading. Do not hide it in TypeScript from a measured width: the domain cannot see a width, and a JS resize listener is a second source of truth. Use a container query on the row. The width at which it hides is your choice.

**Content stays in its box.** No text, chip or control crosses its card's edge at any width. The browser test asserts it at 375 px. A label that wraps past the card's edge is the failure this catches.

**Grouping needs exactly one selected sprint.** With two or more selected, the list keeps its stage groups and each label reads `<sprint title> · <Tier>`. `tierGrouping` already answers this; do not recount the selection in the view.

**`No tier` holds rows the filter keeps without a tier.** A release row or an unplanned PR (`rowIsSprintExempt`) passes the filter and has no tier in the selected sprint. A deferred member and a member with `known: false` also give no tier, so they land in `No tier` too. The plan lists this as `[question-deferred]` and leaves it open; build what the plan states and do not add a `Deferred` group.

**The heading counts merged slices, not delivered plans.** `sprintCard` counts delivered plans, so the two numbers can differ while a plan's slices are merged and the plan is not delivered. That is `[question-merged-or-delivered]`, open. Use `tierHeading`; do not copy `sprintCard`'s count. A plan whose slices nobody read counts as one unit, not merged, whatever its phase: absent is not merged.

**The view decides nothing.** Every rendered state is a domain property. If you find the view needs a decision `sprint-tier.ts` does not give, such as which tier a plan row with several slices belongs to, stop and report it. Do not decide it in `delivery-view.ts` or in `.tsx`. A small additional domain function with a unit test is in scope; a branch in the view is not.

**A new function is an arrow.** The board's older `function` declarations stay as they are; what you write is an arrow with a TSDoc block that states behaviour and no history.

### Done when

The plan's `## Done when` is the specification, and its `tests:` line names two files.

- `packages/board/test/unit/sprint-delivery-view.test.ts`: with one sprint selected, the Work items section's groups are Must, Should, No tier in that order, each heading reads its `tierHeading` text, and the You groups are unchanged. With two sprints selected the groups are the stage groups and a row's label reads `<title> · Must`. With no sprint selected no row carries a label. The file's `sprint()` helper builds members as `{ slug }` with no tier; it needs a tier on its members for these cases, and that change is in scope. Assert the You groups against their pre-change output, because a view that regroups You by tier would pass the other assertions.
- `packages/board/test/integration/the-board-fits-a-phone.browser.test.ts`: with one sprint selected at 1280 px a Work items row shows its tier label. At 375 px no row content crosses its card's edge and the Must heading shows. The 1280 px assertion catches a label that was hidden everywhere.

Update the Delivery tab section of the board's design doc so it names the tier label and the tier groups; the plan lists it under Docs to update.

Add a changeset in the description-first order, with the `bumps:` block last. Run `./scripts/check-changeset-packages.sh` before you push.

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. This slice adds no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count; if you touch one, pay for the growth in the same change. Do not commit a rebuilt `board-server.mjs`: `scripts/check-no-bundle-diff.sh` refuses a generated bundle in a PR.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves), which records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/board/src/app/lib/agent-rows/delivery-view.ts`, the row component that renders a label, the row CSS, the two test files above, the board's design doc, and a changeset. It does not own `packages/domain/src/rules/sprint-tier.ts`: that is merged, and a change to it needs a report, not an edit.

In flight at dispatch: #4026 (`bug/a-held-pr-blocks-delivery-in-every-phase`) touches `delivery-placement.ts` and `delivery-readings.test.ts` and not `delivery-view.ts`. The plan `the-board-shows-a-review-while-it-runs` is approved with no branch yet; it also changes the board's rows, so expect a rebase conflict in the row component and resolve it by keeping both changes.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
