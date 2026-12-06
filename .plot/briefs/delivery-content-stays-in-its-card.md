## Implementation brief — the-board-fits-a-phone-screen (slice: Card edges)

- **Plan (canonical):** `docs/plans/2026-12-06-the-board-fits-a-phone-screen.md` on `main`
- **Approved:** 2026-12-06, jwloka, plan-PR #3953 merged
- **Branch:** `bug/delivery-content-stays-in-its-card` (base: `main`)
- **Ends as:** one PR to `main`, linked to issue #3951
- **Review of the code:** per repo convention (`Auto-review: true`, reviewed through the review app)

This is the second slice of six. It waits on `bug/the-tab-bar-wraps-at-phone-width` (PR #3954), which creates `packages/board/test/integration/the-board-fits-a-phone.browser.test.ts` and the catalogue scenario `the-board-at-phone-width`. Slices 3 to 6 wait on this one in heading order: `bug/a-release-plan-row-takes-two-lines`, `bug/a-branch-name-truncates-at-phone-width`, `bug/a-plan-says-its-slice-state-once`, `bug/story-lanes-stack-at-phone-width`.

### What to build

On the Delivery tab at a 375 px viewport the document `scrollWidth` is 503. A Work items status cell ends 144 px past its card, a Fleet sprint pill 81-89 px past, and three link tuples 1 px past. Four causes, all in `packages/board/src/app/components/`, all class changes:

- `DeliveryRows.tsx:167` — `StatusPills` is `flex items-baseline gap-1.5 whitespace-nowrap`. Make it wrap: `flex-wrap` and a row gap (`gap-y-1`), and drop `whitespace-nowrap`.
- `TupleRow.tsx:979` — the status cell is `whitespace-nowrap` on the work grid at every width. Make it `min-w-0` below `sm` and `sm:whitespace-nowrap` from `sm` up. The non-work-grid branch (`min-w-0 truncate`) stays as it is.
- `FleetAgentRow.tsx:88-91` — the sprint pill sits inside the `delivery-truncate` plan line, so the line clips it. Move the sprint pill out of that line onto its own wrapping line (a sibling `<span data-agent-sprint=...>` after the plan line). Keep the `data-agent-sprint` hook and the pill itself.
- `TupleRow.tsx:947` — `data-item-links` is `shrink-0`, so the PR and branch tuple cannot shrink inside its `overflow-hidden` item cell. Make it `min-w-0` instead, so the tuple's head segment truncates inside the cell.

Open the catalogue with `cat.open('the-board-at-phone-width', { viewport: { width: 375, height: 900 } })`, as slice 1 does. The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

**The component owns these fixes, and no wording or row membership changes** (`[decision-css-is-the-components]`). Controls stay visible at every width: a wrap or a truncation never hides a button, the `⋯` menu, a verb or a disabled control's reason. Do not use `overflow-hidden` on the status cell to pass the edge assertion; that clips the pill and the assertion passes while the pill is unreadable.

**Wrap, not truncate, for status pills.** A pill carries its whole words and a tone; a truncated pill ("ready to mer…") loses the state. `StatusPills` wraps onto a second line inside the cell.

**Branch-name truncation is not this slice.** `FoldedLabel`'s `wraps` default (`TupleRow.tsx:302-303`) belongs to `bug/a-branch-name-truncates-at-phone-width`. Leave it alone, even though a long unsegmented branch link may still sit near the edge in the scenario. Build the scenario's long branch so that the card-edge assertion holds with `data-item-links` shrinking; if it cannot hold without the `FoldedLabel` change, report it instead of widening scope.

**Release rows are not this slice.** The two-line Release plan row belongs to `bug/a-release-plan-row-takes-two-lines`. The scenario's Release plan (40-character slug, owner) belongs to that slice too.

**Why the existing tests missed it.** Five browser tests already assert no horizontal scroll at 320 px on the Delivery tab (`delivery-tab-screenshots.browser.test.ts:117`, `delivery-tab-sections.browser.test.ts:75`, `:92`, `:167`, `delivery-fleet-look.browser.test.ts:213`), and all pass, because their scenarios carry none of the shapes above. A new assertion over an old scenario proves nothing. The new `it` must fail on `main` before the class changes: run it and see it red first.

**Do not change `every-delivery-section` or `a-whole-small-estate`.** Tests that count their rows would break. Add shapes to `the-board-at-phone-width` only.

**Rules carried over:** absent is not false, and a refusal reads by name. Neither applies to a class change, so no logic moves.

### Done when

The plan's slice line is the specification: the Delivery tab case in `the-board-fits-a-phone.browser.test.ts` — `document.documentElement.scrollWidth <= clientWidth`, and no element inside a `.delivery-card` has a right edge past that card's right edge. Assertions that exist because a naive implementation would pass without them:

- **Scenario shapes.** Add to `the-board-at-phone-width` the Delivery shapes this slice needs: a work-grid branch row with two status pills, an agent with a sprint pill, and a PR row on an unsegmented branch link `bug/main-repair-0a4fed7b6afc`. Without these the assertion passes on `main` for the wrong reason (the scenarios carry none of them). The Release plan and the six-slice Draft plan are added by slices 3 and 5.
- **Per-element edge check, not only page scroll.** `scrollWidth <= clientWidth` is blind to an element that a card's `overflow-hidden` clips; the per-card right-edge walk catches the sprint pill that `delivery-truncate` hid.
- **Check that every pill is still visible.** Assert each `[data-status-pill]` in the work grid has a non-zero width, so a fix that clips instead of wrapping fails.

Plus:

- A `.changeset/*.md` for `@plot-pm/board` at `patch`, description first, no `bumps:` block (no skill changes):

  ```markdown
  ---
  '@plot-pm/board': patch
  ---

  Status pills, the Fleet sprint pill and the PR and branch links on the Delivery tab stay inside their card at a phone width instead of running past its right edge.
  ```

- Board rendering gate: the board artifact is rebuilt by CI on `main`. Do not commit a generated bundle (`scripts/check-no-bundle-diff.sh` refuses it).
- For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.
- This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not apply.
- Any function you write in the test file or the scenario is an arrow function. The board is not migrated, but new code follows the rule.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work is still moving). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `StatusPills` in `DeliveryRows.tsx`, the status cell and `data-item-links` in `TupleRow.tsx`, the sprint pill in `FleetAgentRow.tsx`, the Delivery `it` in `the-board-fits-a-phone.browser.test.ts`, the Delivery shapes in `the-board-at-phone-width` (`packages/board/test/catalogue/states.ts`), and one changeset.

Other slices and what they hold: slice 1 (#3954) holds the nav in `App.tsx`, the test file and the scenario's first shapes; slice 3 holds `AgentList.tsx:1897` and `ReleasePlanParts.tsx`; slice 4 holds `FoldedLabel` in `TupleRow.tsx:302-303`; slice 5 holds `planHeadLines`, `sliceBody` and the You plan head; slice 6 holds `StoriesTab.tsx` and `Card.tsx:624`. Slice 2 and slice 4 both edit `TupleRow.tsx` on different lines (947 and 979 against 302-303), so a textual conflict is unlikely; if one appears, keep both edits.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
