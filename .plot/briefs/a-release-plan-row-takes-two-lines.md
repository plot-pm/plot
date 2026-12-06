## Implementation brief — the-board-fits-a-phone-screen (slice: Release rows)

- **Plan (canonical):** `docs/plans/2026-12-06-the-board-fits-a-phone-screen.md` on `main`
- **Approved:** 2026-12-06, jwloka, plan-PR #3953 merged
- **Branch:** `bug/a-release-plan-row-takes-two-lines` (base: `main`)
- **Ends as:** one PR to `main`, linked to issue #3951
- **Review of the code:** per repo convention (`Auto-review: true`, reviewed through the review app)

This is the third slice of six. Slices 1 (`bug/the-tab-bar-wraps-at-phone-width`, #3954) and 2 (`bug/delivery-content-stays-in-its-card`, #3958) are merged: `packages/board/test/integration/the-board-fits-a-phone.browser.test.ts` and the catalogue scenario `the-board-at-phone-width` (`packages/board/test/catalogue/states.ts`) exist. Slices 4 to 6 wait on this one in heading order: `bug/a-branch-name-truncates-at-phone-width`, `bug/a-plan-says-its-slice-state-once`, `bug/story-lanes-stack-at-phone-width`.

### What to build

On the Delivery tab at 375 px a Release delivery plan row takes three lines: the name on line 1 (truncated at about 30 characters), the phase chip and slice strip on line 2, `Owner jwloka` and `⋯` on line 3. The target is two lines: the name on line 1, and phase chip, slice strip, owner and `⋯` on line 2.

Cause: below `sm` the row wrapper is `flex flex-wrap items-center gap-x-3 gap-y-1` (`packages/board/src/app/components/AgentList.tsx:1897`), `PlanName` is `w-full` below `sm` (`ReleasePlanParts.tsx:106`), and chip, strip, owner and menu are four separate flex items with no line of their own, so each wraps wherever the width runs out. The `sm` grid (`PLAN_TRACKS`, `ReleasePlanParts.tsx:31`) stays unchanged.

The change, below `sm` only:

- Group the phase chip (`data-plan-phase`), `PlanStrip`, the owner cell and the `data-row-cell="do"` cell into one non-wrapping line. Use `sm:contents` on the group so the `sm` grid still sees four direct grid children and the track layout does not move.
- In that group, the strip text and the owner get `min-w-0` and truncate before anything wraps. The chip, the `⋯` menu and the verb never shrink or hide.
- `PlanOwner` (`ReleasePlanParts.tsx:232`) already renders `Owner ` below `sm`. Keep the word where it fits; the owner's handle truncates before the word does.

The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

**The component owns this fix, and no wording or row membership changes** (`[decision-css-is-the-components]`). Controls stay visible at every width: a wrap or a truncation never hides a button, the `⋯` menu, a verb or a disabled control's reason. Do not hide the owner or the strip below `sm` to reach two lines; the assertion would pass and the row would lose facts.

**No scroll container and no `overflow-hidden` on the row.** Line 2 truncates its text parts. A clipped chip or a clipped `⋯` passes a geometry check and is unusable.

**The `sm` layout is out of scope.** `PLAN_TRACKS` and the `sm` grid do not change. A `sm:contents` wrapper is the way to leave them untouched; measure the row at 640 px and above before you push.

**Why the existing tests missed it.** The scenarios carry no Release delivery plan with a long slug and an owner. This slice adds that shape to `the-board-at-phone-width` (below). A new assertion over an old scenario proves nothing, so the new assertion must fail on `main` before the class changes: run it and see it red first.

**Do not change `every-delivery-section` or `a-whole-small-estate`.** Tests that count their rows would break. Add shapes to `the-board-at-phone-width` only. For how a Release block with plan rows is built in a catalogue state, read `test/integration/sprint-delivery-scope.browser.test.ts` and the scenarios it opens; `data-plan-row` rows come from the fleet's release blocks (`ReleaseBlockView`, `PlanRowView`).

**Rules carried over:** absent is not false (a plan with no phase renders no chip, and its `data-plan-phase` span must still not break the line); a refusal reads by name. Neither moves logic here, since this is a class change.

### Done when

The plan's slice line is the specification: an assertion added to the Delivery tab case (`it('Delivery: …')`) in `the-board-fits-a-phone.browser.test.ts` that each `[data-plan-row]`'s `[data-plan-phase]`, `[data-plan-strip]` and `[data-plan-owner]` share one line (equal box tops within 4 px). Assertions that exist because a naive implementation would pass without them:

- **Scenario shape.** Add to `the-board-at-phone-width` a Release delivery plan with a 40-character slug and an owner, with a non-empty strip. Without it the assertion has no `[data-plan-row]` to walk and passes on `main` for the wrong reason. Assert at least one `[data-plan-row]` exists, so an empty walk fails.
- **Name line is separate.** Assert the plan name's top is above the chip's top (name on line 1, group on line 2). Without it, a fix that puts everything on one overflowing line passes the shared-line check.
- **Nothing is hidden.** Assert chip, strip, owner and the `⋯` trigger each have a non-zero width at 375 and 320 px, and the row's `scrollWidth` does not exceed its `clientWidth`. A fix that hides the owner passes the shared-line check and fails this.
- **Both viewports.** The existing `it` loops 375 and 320 px; keep the new assertions inside that loop.

Plus:

- A `.changeset/*.md` for `@plot-pm/board` at `patch`, description first, no `bumps:` block (no skill changes):

  ```markdown
  ---
  '@plot-pm/board': patch
  ---

  A Release delivery plan row takes two lines at a phone width: the name on the first, and the phase, slices, owner and menu on the second.
  ```

- The board artifact is rebuilt by CI on `main`. Do not commit a generated bundle (`scripts/check-no-bundle-diff.sh` refuses it).
- For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.
- This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not apply.
- Any function you write in the test file or the scenario is an arrow function. The board is not migrated, but new code follows the rule.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work is still moving). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: the Release plan row wrapper in `AgentList.tsx` (around line 1897), `PlanName`, `PlanStrip` and `PlanOwner` classes in `ReleasePlanParts.tsx`, the added assertions in the Delivery `it` of `the-board-fits-a-phone.browser.test.ts`, the Release plan shape in `the-board-at-phone-width`, and one changeset.

Other slices and what they hold: slice 4 holds `FoldedLabel` in `TupleRow.tsx:302-303`; slice 5 holds `planHeadLines`, `sliceBody` (`AgentList.tsx:1596`) and the You plan head, so keep your `AgentList.tsx` edit to the Release plan row near line 1897; slice 6 holds `StoriesTab.tsx` and `Card.tsx:624`. Slices 3 and 5 both edit `AgentList.tsx` on different lines; if a conflict appears, keep both edits.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
