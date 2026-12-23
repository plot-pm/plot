## Implementation brief — the-sprint-filter-groups-by-tier (slice: Tier rule)

- **Plan (canonical):** docs/plans/2026-12-08-the-sprint-filter-groups-by-tier.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4024 merged
- **Branch:** `feature/the-sprint-filter-groups-by-tier` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review per the plan's `Review: pr`

`feature/the-delivery-tab-shows-tiers` waits on this slice. It calls the three functions below, so their names and signatures are the seam. Do not touch `delivery-view.ts` here.

### What to build

One new domain module, `packages/domain/src/rules/sprint-tier.ts`, with three exported arrow functions and TSDoc, plus `packages/domain/test/sprint-tier.test.ts`. Nothing renders in this slice.

The failure it prepares for: a person who filters the Delivery tab to one sprint sees rows in stage order with no sign of which are Must. The payload already carries each sprint member's `tier` (`SprintMemberSchema`, `packages/board/src/contract/schema.ts`), but the Delivery tab reads membership as `Map<string, Set<string>>` (`chipRow`, `rowInSprintSelection` in `rules/sprint-selection.ts`) and never sees a tier. The new rule is the one place that decides the tier label, the grouping mode and the heading text, so the view slice only calls it.

- `tierOfRow(plan, selected, members)` gives the label text or `null`.
- `tierGrouping(selected)` answers `'tiers'` for exactly one selected sprint and `'stages'` otherwise.
- `tierHeading(tier, slices)` gives `<Tier> · <merged> of <total> merged`, for example `Must · 1 of 2 merged`.

Pick the parameter types yourself. Take the sprint members as the payload shape (`slug`, `tier`, `known`) keyed by sprint slug, and the selection as the sanitised sprint slugs `deliveryScope` already gives. The plan is canonical; this brief is orientation.

### Settled decisions — do not re-derive them

- **A label exists only while a sprint is selected.** With `selected` empty, `tierOfRow` answers `null` for every plan. Alternative rejected: label every row of every Active sprint. The operator asked for the label only while the sprint filter is on (`[decision-label-only-while-filtered]`).
- **A plan under two tier headings keeps the stronger tier**, as `scopeItems` does in `rules/release-scope.ts` (`TIER_STRENGTH`: must 3, should 2, could 1). Reuse or export that map; do not write a second copy that can drift.
- **A `deferred` member answers `null`.** The plan gives it no label and no tier group; the view places it in `No tier`. `[question-deferred]` is open, so do not invent a `Deferred` label.
- **Several selected sprints give `<sprint title> · <Tier>`.** The title is the sprint's chip label. With exactly one selected sprint the label is the bare tier, `Must`, `Should` or `Could`. Where a plan sits in two selected sprints, take the stronger tier and name the sprint that holds it.
- **`tierGrouping` answers `tiers` for exactly one sprint, `stages` for zero or two or more.** The grouping needs one sprint because a tier heading with several sprints' rows has no single progress count.
- **The heading counts merged slices, not delivered plans.** A slice counts as merged where its slice reading is complete. A plan with no slice counts as one unit, merged where the plan is Delivered or Released. `sprintCard` counts delivered plans instead (`sprint-card.ts`, `planDelivered`); the two differ while a plan's slices are merged and the plan is not yet delivered. `[question-merged-or-delivered]` is open. Follow the plan: merged slices. Use the slice-reading type the view already holds; find it by reading how `sprintBarOf` and `countSliceStatesOver` consume `CountedSlice`.
- **A label is secondary.** The rule only decides text. The `secondary` marking and the CSS belong to the view slice.

Rules carried over unchanged: absent is not false. A missing reading is not a zero, so a plan whose slices are unread must not count as merged. Arrow functions, not declarations, in `packages/domain`. TSDoc states what the export does, its parameters, what it returns and how it fails, and does not narrate history. The module imports `zod` and nothing outside the domain.

### Done when

The plan's `## Slices` test list is the specification, in `packages/domain/test/sprint-tier.test.ts`:

- `tierOfRow` with no sprint selected answers `null`.
- One sprint selected and the plan under Must answers `Must`.
- Two sprints selected answers `<title> · Should`.
- A plan under Must and Could answers `Must`. A naive last-wins or first-wins loop passes every other case and fails this one, so keep it.
- A deferred member answers `null`.
- `tierGrouping` answers `tiers` for one selected sprint and `stages` for zero and for two.
- `tierHeading` for two Must slices with one complete answers `Must · 1 of 2 merged`.
- A plan with no slice counts as one unit. Add the two states: Delivered counts merged, Approved does not.

Add one case for a plan that names no member of any selected sprint (answers `null`), and one for the unread-slices case above.

Plus: add a changeset (`.changeset/*.md`, package `plot`, description first, `bumps:` block last, `plan:` line inside the block). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not bind it.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/sprint-tier.ts`, `packages/domain/test/sprint-tier.test.ts`, the changeset, and at most an `export` added to `TIER_STRENGTH` or `ScopeTier` in `rules/release-scope.ts`. It does not touch `packages/board/**`, `chip-row.ts`, `sprint-selection.ts`, `sprint-card.ts` or the sprint file. `feature/the-delivery-tab-shows-tiers` holds the board view, the CSS, the browser test and the design-doc update, and starts only after this slice merges. If you find something the plan did not anticipate, report it rather than improvising outside scope.
