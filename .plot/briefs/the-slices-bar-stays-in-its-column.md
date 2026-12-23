## Implementation brief — the-slices-bar-stays-in-its-column

- **Plan (canonical):** docs/plans/2026-12-09-the-slices-bar-stays-in-its-column.md on main
- **Approved:** 2026-12-09, jwloka, plan-PR #4082 merged
- **Branch:** `bug/the-slices-bar-stays-in-its-column` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** pull request review, per the plan's `Review: pr`

The plan has one slice. Nothing waits on it and it waits on nothing.

### What to build

The Slices cell of the «Release delivery» plan table draws one fixed 18 px block per slice. A plan with 19 slices takes 19 × 18 + 18 × 3 = 396 px, the bar is `shrink-0`, and the blocks run under the Owner cell and past the panel edge (#4081, Plot 2.43.0, desktop width). The fix has two halves.

1. **The domain decides the form.** Add `STRIP_SEGMENT_MAX = 12` and `planStripForm(counted)` to `packages/domain/src/rules/release-plan-rows.ts`. It answers `'segments'` for at most 12 counted slices and `'proportional'` above. `planRowFacts` sets `PlanRowFacts.stripForm` from it. A slice with an `unread` state is not counted, the same way `stripText` already leaves it out.
2. **`PlanStrip` reads the form and decides nothing.** `packages/board/src/app/components/ReleasePlanParts.tsx:139` and `.delivery-strip` in `packages/board/src/app/styles/delivery.css:117-126` change:
   - `segments`: the bar is `display: flex; min-width: 0; width: 100%`. Each segment is `flex: 1 1 0; min-width: 4px; max-width: 18px`, so a one-slice plan looks as it does today and a 12-slice plan fills the column.
   - `proportional`: one track, one fill per non-zero state, `flex-grow` equal to the state's count. Each fill keeps `data-strip-segment` and the `sr-only` words. The `title` lists every state.
   - Both forms: the bar and the caption stack in a column (`flex-col`), so the caption's left edge is the bar's left edge. Drop `shrink-0` from the bar. The caption keeps its truncation, and the `not read` count follows it on the same line.

The plan is canonical. This brief orients.

### Settled decisions — do not re-derive them

- **The form is a domain rule, not a `.tsx` choice.** `CLAUDE.md` says every rendered state is a domain property. Computing the form in the component makes it testable only by rendering, which is how 42 of 43 browser tests came to start a board server. `planStrip` returns counts and nothing about layout today, and that stays.
- **The threshold is 12 because 4 px is the smallest readable colour segment.** 12 × 4 + 11 × 2 = 70 px fits the narrowest Slices cell at 1280 px and at 375 px, where the cell stacks. 13 segments would force widths below 4 px. The plan's one open question (`question-threshold`) asks you to measure the cell at 1280 px with the widest owner and phase cells. If the measured width differs, change the constant and the unit test's boundary and nothing else; record the measured width in the PR body.
- **Shrinking the blocks alone does not work.** The cell is `minmax(0,1.5fr)` and the bar is a `shrink-0` flex child, so a `flex-wrap` on `.delivery-strip` never fires: wrapping needs a bounded width and a `shrink-0` child has none. The bound has to come from `width: 100%` and `min-width: 0` on the bar.
- **Wrapping the blocks onto several lines is rejected.** 19 blocks wrap to two rows, and 60 slices to four, so the cell grows with the plan and the table rows stop aligning.
- **No reading change.** `PlanRowFacts.strip` and `stripText` keep their values and wording (`6 / 19 delivered`). `stripStateCounts` and the block header read `strip` and stay as they are.
- **Carried rules:** absent is not false, so an `unread` slice is outside the count and outside both forms. Read exit codes, not emptiness. A new function you write is an arrow function (`export const f = (…) => …`). TSDoc states what an export does and returns, without history; the reasoning goes in the commit message.
- **No hidden UI, and content stays in its box:** no text, chip or control crosses its card's edge at any width. The browser test asserts it at 375 px.

### Done when

The plan's `## Done when` and slice test list are the specification. The assertions that a naive fix would pass without:

- `planStripForm` boundary: `segments` for 1, 4 and 12; `proportional` for 13 and 19. This catches an off-by-one on `<=` versus `<`.
- An unread slice does not count: 12 counted plus 3 unread stays `segments`. This catches counting `slices.length`.
- A `planRowFacts` call over 19 slices carries `stripForm: 'proportional'`. This catches a rule that exists and nothing calls.
- `packages/board/test/unit/release-plan-parts.test.ts`: `segments` renders one `aria-hidden` block per slice, and `proportional` renders one fill per state and no per-slice blocks.
- `packages/board/test/integration/release-delivery-visual.browser.test.ts`: a catalogue scene with a 20-slice plan, at 1280 px and at 375 px. No element in the plan row has a right edge past its Slices cell, the caption's left edge equals the bar's, and the page has no horizontal scroll. The scene must fail on `main` before the fix, so run it once before you change the component. Add the catalogue scene the plan names.

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. Add a changeset (`'plot': patch`, description first, `bumps:` block last, `plan:` line inside the block). Do not commit a rebuilt board artifact: `scripts/check-no-bundle-diff.sh` refuses it. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to pay for.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Update the TSDoc of `PlanStrip` and `planStrip` to name the two forms and the threshold.

### Scope guard

This branch owns `packages/domain/src/rules/release-plan-rows.ts`, `packages/board/src/app/components/ReleasePlanParts.tsx`, `packages/board/src/app/styles/delivery.css`, their three test files, the catalogue scene, and one changeset. The sprint `the-fleet-stops-only-where-it-must` has no other slice on these files at dispatch. No plan-format, template, helper-script or `docs/plans` change.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
