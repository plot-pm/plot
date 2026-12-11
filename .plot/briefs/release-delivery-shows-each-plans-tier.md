## Implementation brief — release-delivery-shows-each-plans-tier

- **Plan (canonical):** docs/plans/2026-12-11-release-delivery-shows-each-plans-tier.md on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4144 merged
- **Branch:** `feature/release-delivery-shows-each-plans-tier` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

The plan has one slice, so nothing waits on it and it waits on nothing. The plan names no `waits:` line.

### What to build

Release 2.46.0 spans two sprints, `bitbucket-costs-what-it-reads` and `the-review-findings-close`. The Release delivery table lists the plans of both under Plan, Phase, Slices and Owner, and nothing says which plan is a Must of which sprint, although the Musts gate the release. Give each plan row a secondary tier label beside the plan name: the bare tier (`Must`) where the block's release names one Active sprint, `<sprint slug> · <Tier>` where it names several, and no label where no sprint of the release lists the plan.

Three pieces change together:

1. **Domain.** A new arrow `releaseRowTier` in `packages/domain/src/rules/sprint-tier.ts` takes the plan slug and the block's sprints and returns the label text or `null`.
2. **View.** `planRow` in `packages/board/src/app/lib/agent-rows/delivery-view.ts` (inside `placeMapping`) fills a new `tier: TierLabel | null` field on `PlanRowView`, marked `secondary` through `tierLabelOf`'s shape (`sprint-tier-groups.ts`).
3. **Render.** The plan row in the Release block of `AgentList.tsx` and `PlanName` in `ReleasePlanParts.tsx` render the text beside the plan name. The component decides nothing.

The plan is canonical; this is orientation. Line numbers in it are from 2026-12-11: search by symbol.

### The decisions the plan settles — do not re-derive them

**The Release delivery table shows the tier with no filter condition.** The delivered plan `the-sprint-filter-groups-by-tier` shows the Delivery tab label only while the sprint filter is on, `[decision-label-only-while-filtered]`, because that tab lists plans of every sprint and a label on every row would repeat. The Release table is scoped to a release whose sprints are known. Do not gate the label on the sprint filter and do not edit the delivered plan.

**`tierOfRow` is reused, not copied, and it cannot be called as is for the sprint name.** `tierOfRow` (`sprint-tier.ts`) holds the strongest-tier, deferred, `known: false` and unknown-sprint behaviour, and the plan wants one rule for all of it. But `tierOfRow` names a sprint by its **title** (`best.title`), and the maintainer decided on 2026-12-11 that the Release table names it by **slug**. The plan's own test line says `<second title> · Should` and its decision says slug: the decision wins, as the Open Question `[question-sprint-wording]` is checked and settled. Resolve it in the domain without changing the Delivery tab's wording: either factor the shared selection out of `tierOfRow` so both callers use it, or have `releaseRowTier` call `tierOfRow` over `TierSprint`s whose `title` field holds the slug. Pick one; do not duplicate `strongestTier`. A test must assert the slug, so a title in the label fails it. Existing `sprint-tier.test.ts` cases for `tierOfRow` must still pass unchanged.

**The sprint name shows only where the block's release names more than one Active sprint.** One sprint gives the bare tier. Under the `my-sprint` scope each block is one sprint (`sprintGroups`), so its rows show the bare tier. The block's sprints are those of `sprints` whose `release` equals the block's release (`releaseBlocks` is fed `{ release, members }` per sprint at the same place). Count the sprints of the release, not the members of the block.

**A plan in no sprint of the release shows no label.** That covers a plan no Active sprint names, a deferred or struck member and a member whose plan the board did not find. `tierOfRow` already answers `null` for each. Absent is not false: do not draw an empty label or a default tier.

**A plan under Must in one sprint and Should in the other shows the Must and that sprint's slug.** This is `[question-plan-in-two-sprints]`, recommendation kept; it is what `tierOfRow` does.

**The label hides before it crosses its box, and the existing CSS rule may not match the plan row as written.** `delivery.css:268-278` hides `[data-tier-label][data-emphasis="secondary"]` in a container narrower than 36rem, but its selector is `[data-delivery-row][data-tier-row]`. The plan row `<li>` in the Release block carries `data-plan-row` and the class `delivery-row`, not `data-delivery-row`. Verify what the Delivery tab's rows set (`TupleRow.tsx`) and set the attributes the rule needs on the plan row, or widen the selector for it. Do not add a second hide rule. The plan name, Phase, Slices and Owner cells keep their tracks. At 375 px nothing crosses the row's right edge and the plan name stays visible; the browser test asserts it.

**Rows keep their order and are not grouped by tier.** A tier heading would split a sprint's plans from each other. The label gives the tier without moving a row.

**No new payload field.** The sprint members already carry `tier`. No plan-format, template, helper-script, sprint-format or `docs/plans` change.

### Done when

The plan has no `## Done when` section. Its Changelog bullets and the slice's `tests:` marker are the specification. Assertions that exist because a naive implementation would pass without them:

- **`releaseRowTier`, one sprint, plan under Must** answers `Must`. A version that always prefixes the sprint name fails it.
- **Two sprints, plan under the second's Should** answers `<second sprint slug> · Should`. A version that names the title fails it (see above).
- **Plan in no sprint, deferred member and `known: false` member** each answer `null`. A version that returns `''` or a default tier fails them.
- **Plan under Must in one sprint and Should in the other** answers the Must with the first sprint's slug.
- **`delivery-view.test.ts`:** a release of two sprints gives each plan row its label and a plan neither sprint names a `null` tier; a `my-sprint` block gives the bare tier. It fails before the change because `PlanRowView` has no `tier`.
- **`release-delivery-visual.browser.test.ts`:** at 1280 px a plan row of a two-sprint release shows `<slug> · Must`; at 375 px no plan row's content crosses the row's right edge and the plan name stays visible. This is the only test that catches a CSS selector that never matches the plan row.

Plus: add a changeset that declares its bumps, description first and the `bumps:` block last (see CLAUDE.md › Versioning); the package is `@plot-pm/board`, and a board-only change names no skill. A builder runs `pnpm build:board` locally to test and commits no bundle: `scripts/check-no-bundle-diff.sh` refuses one. Update the board design doc's Delivery tab section where it names the Release delivery table's columns (the plan's `Docs to update`). For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. If a browser test file is added rather than edited, record the `EXPECTED_FILES` / `EXPECTED_TESTS` delta in `packages/board/test/integration/stubbed-tests-start-no-board.test.ts` and in the PR body.

This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is not in play; if that changes, growth is paid for in the same change.

Rules carried over unchanged: every rendered state is a domain property with a unit test, so the label text and its presence are decided in the domain and the `.tsx` only renders them; no hidden UI beyond the one the plan declares (the label hides by container width, a secondary fact and not a control); new code is arrow functions with factual TSDoc, and a function you rewrite in a `.tsx` file becomes an arrow; the one-line prose rule applies to the changeset and the doc edit.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. The opener records `→ #<number>` on this branch's line in the plan's `## Slices` section; never edit the plan by hand. Push the first real commit as soon as it exists. On a conflict in `board-server.mjs`, do not read the diff and do not commit the rebuild: restore the generated paths from the merge base (see CLAUDE.md › Testing).

### Scope guard

This branch owns `packages/domain/src/rules/sprint-tier.ts` and its test, the `PlanRowView` type and `planRow` in `packages/board/src/app/lib/agent-rows/delivery-view.ts` and its unit test, the plan row of the Release block in `packages/board/src/app/components/AgentList.tsx`, `PlanName` in `ReleasePlanParts.tsx`, the tier-row rule in `delivery.css`, `release-delivery-visual.browser.test.ts`, and the board design doc's Delivery tab section.

Other branches in flight touching the Release block of `AgentList.tsx` or `delivery-view.ts`: check `/plot-pulse` and the open PRs at start; the Delivery UI Polish plans (`feature/folded-sections-summarise-visually`, `delivery-activity-has-three-signals`) also edit `AgentList.tsx`. Keep your edits to the plan row's first cell and leave the status column and the row menu alone. The Delivery tab's own label path (`placeMapping`'s `tierSprints`, `tierLabelOf` calls at the item level) stays unchanged.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
