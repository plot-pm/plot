## Implementation brief — one-button-approves-a-release (wave 2: Readable cell)

- **Plan (canonical):** docs/plans/2026-12-01-one-button-approves-a-release.md on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3800 merged
- **Branch:** `bug/the-release-cell-keeps-its-text-readable` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (Auto-review on)

This branch waited on `bug/one-button-approves-a-release`, which merged as #3802. `ReleaseGroup.tsx` now renders one button, and `ReleaseHold.tsx` is gone. Nothing waits on this branch.

### What to build

The operator report of 2026-11-30 (screenshot): the header release cell reads "2…" for the version, and the status line "The merge reading for this release is missing." (`RELEASE_READING_MISSING`, `release-card.ts:41`) wraps one word per line. Cause: the cell's grid is `grid-template-columns: minmax(0, 1fr) auto` (`packages/board/src/app/styles/delivery-header.css`, `.delivery-release-group`), and the `auto` slot column took the width of three buttons. Wave 1 removed two buttons, so the slot is narrower, but the layout still gives the text column whatever the slot leaves, with no floor.

Change the layout only:

1. **A minimum width on the text column.** The version, the scope line and the status line get a floor, so a wide slot or a narrow viewport cannot squeeze them to one word per line. Pick the floor from a measurement at the screenshot's viewport (below), not from a guess.
2. **The button sits under the title.** Move `.delivery-release-slot` from column 2, row 1 to a position under the title line, inside the text column's flow (`ReleaseGroup.tsx:97-108`: the slot is the last child of `.delivery-release-group`; the title is the first child of `.delivery-release-group-body`). Drop the two-column grid if nothing else needs it.
3. **The reason is the button's reason.** `releaseStatusLine` (`packages/domain/src/rules/release-group.ts:213`) builds `text` as `` `${readyLine} · ${button.reason}` `` or `button.reason`, so the status line and the button's `title` carry the same sentence. The status line stops repeating it: `text` keeps the release-ready fact (`Release PR #N ready`, or the reading-missing sentence), and the reason shows as the button's `title` and as a visible disabled caption beside or under the button (`ReleaseApprove.tsx`). Do this in the domain property, not in the `.tsx`: a view state that needs a browser to assert is a domain property not yet extracted (CLAUDE.md, *Every rendered state is a domain property*).

### Settled decisions — do not re-derive

- **No change to routes, the click sequence, `releaseApproveButton` or the hold.** Wave 1 owns them. Alternative rejected: touch the button's states here — wave 1's unit tests per state already pin them, and a second edit re-opens a merged decision.
- **A disabled caption is visible text, not only a `title`.** A `title` shows on hover and never on touch or in a screenshot. The operator's report is a screenshot, so the reason must be in the DOM text.
- **No hidden UI.** The button always shows; a disabled state names the missing criterion (memory: no-hidden-ui). Do not hide the caption at narrow widths.
- **The width floor is a CSS value, measured.** Open the Delivery tab at the report's viewport and read the cell's bounding box before and after. The screenshot's width is not in the plan: take it from the report, or if it is unavailable, test at the widths the existing browser tests use (`delivery-tab-screenshots.browser.test.ts` opens 1280 px; `release-approve.browser.test.ts:165` uses 320 px) and name the width you chose in the PR body.

### Done when

The plan's `<!-- tests: -->` line is the specification: one browser test at the viewport width of the operator's 2026-11-30 screenshot that the version is not truncated and the reason does not wrap one word per line. The assertions a naive implementation passes without:

- **Truncation is measured, not eyeballed.** Assert the version element's `scrollWidth <= clientWidth` (no ellipsis) and that the status line's rendered height is under N line-heights for its text. A test that only checks the text content passes on the broken layout.
- **The test fails on `main`.** Run it once on the unchanged layout and see it fail before the CSS change. A browser test that passes on both proves nothing.
- **Two existing tests in `packages/board/test/integration/release-approve.browser.test.ts` assert the old layout and must be rewritten, not deleted.** (a) *"keeps the slot in one place whatever the length of the status line"* (`:144`) asserts the slot's top-right offset from the group; with the button under the title, assert the slot's position relative to the title and its stability across status-line lengths instead. (b) the line at `:89`, `expect(title).toBe(status text)`, asserts the status line repeats the reason; after this change the title carries the reason and the status line does not. Keep `:165`, the 320 px no-horizontal-scroll test, and keep it green: a minimum width that forces a scrollbar at 320 px breaks it.
- **A domain unit test** for `releaseStatusLine`: the `text` of a disabled button no longer contains `button.reason`, and the reading-missing case still returns `RELEASE_READING_MISSING`.
- `delivery-tab-screenshots.browser.test.ts` and `release-plan-parts.test.ts` name the release cell's classes; run the local checks to see which need updating.

Plus: the repo's gates. Add a changeset for `@plot-pm/board` (description first, `bumps:` block last, per CLAUDE.md *Versioning*). Do not commit `skills/plot/scripts/board/board-server.mjs` or any generated bundle (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e`. No `.sh` file changes are expected; if the slice touches one, `scripts/check-shell-lines.sh` refuses growth, so remove shell elsewhere or ask the domain through a bundle.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists. New functions are arrows; TSDoc states what an export does and returns, not the history of the decision.

### Scope guard

This branch owns `packages/board/src/app/styles/delivery-header.css`, `ReleaseGroup.tsx`, `ReleaseApprove.tsx`, `packages/domain/src/rules/release-group.ts` (`releaseStatusLine` text only), their tests, and a changeset. Do not touch `release-approve-button.ts`, `release-approvable.ts`, `release-hold-person.ts`, `passkey.ts` or `lib/release-approve.ts`: wave 1 merged them. No other branch of this plan is in flight; `changeset-release/main` is the only other open release branch and holds no source change here.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
