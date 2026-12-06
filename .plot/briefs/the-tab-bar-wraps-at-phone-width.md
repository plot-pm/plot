## Implementation brief — the-board-fits-a-phone-screen (slice: Tab bar)

- **Plan (canonical):** `docs/plans/2026-12-06-the-board-fits-a-phone-screen.md` on `main`
- **Approved:** 2026-12-06, jwloka, plan-PR #3953 merged
- **Branch:** `bug/the-tab-bar-wraps-at-phone-width` (base: `main`)
- **Ends as:** one PR to `main`, linked to issue #3951
- **Review of the code:** per repo convention (`Auto-review: true`, reviewed through the review app)

This is the first slice of six and it waits on nothing. It creates the shared test file and the catalogue scenario that slices 2 to 6 extend, so the slices below it wait on its merge: `bug/delivery-content-stays-in-its-card`, `bug/a-release-plan-row-takes-two-lines`, `bug/a-branch-name-truncates-at-phone-width`, `bug/a-plan-says-its-slice-state-once`, `bug/story-lanes-stack-at-phone-width`.

### What to build

At a 320 px viewport with a 20 px root font, the last tab of the app header ends at x=329 in a header that ends at x=300. At 375 px with a 24 px root font it ends at x=389 against x=351. The cause is `packages/board/src/app/App.tsx:1315`: `<nav className="mr-auto flex gap-1" aria-label="Views">` has no `flex-wrap` and no `min-w-0`. The header (`App.tsx:1272`, `flex flex-wrap`) wraps the nav onto its own line but cannot shrink it below its min-content width.

The fix is two classes on that nav: `flex-wrap` and `min-w-0`. The tabs then wrap inside the header at any text size.

The slice also creates what the five later slices build on:

- The test file `packages/board/test/integration/the-board-fits-a-phone.browser.test.ts`, with the **Header** `it` (failing first) and the **Planning** `it` (passes on `main`, guards the measured state).
- The catalogue scenario `the-board-at-phone-width` in `packages/board/test/catalogue/states.ts` (`SCENARIOS`, line 1078). Add only the shapes this slice's two cases need. Each later slice adds the shapes its assertions need, so do not build the whole scenario now.

Open the catalogue with `cat.open('the-board-at-phone-width', { viewport: { width: 375, height: 900 } })`. `tiny-garden.browser.test.ts` (`openBoard`, the `MOBILE` constant) and `delivery-tab-screenshots.browser.test.ts:69` show the pattern. The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

**The tab bar wraps; it does not scroll** (`[decision-css-is-the-components]`). A tab behind a horizontal scroll container is reachable only by a gesture a reader has to discover. Do not add `overflow-x-auto` or a "more" menu. Controls stay visible at every width.

**Header case, as written in the plan.** At 320 px with the root font at 20 px, every `nav[aria-label="Views"]` button's right edge is at or left of the viewport's right edge, and a click on each sets `aria-current="page"` on it. Set the root font with `page.evaluate(() => { document.documentElement.style.fontSize = '20px'; })` after the page opens. The click half is what a naive implementation passes without: a nav that is only clipped (`overflow-hidden`) satisfies the edge check and fails the click.

**Planning case, as written in the plan.** With Story lanes off, no horizontal page scroll, no element inside an `article[data-card]` past that card's right edge, and every card title that `line-clamp-2` cuts carries its full text in `title`. This case passes on `main` today (measured 2026-12-06: `scrollWidth` 375). It must pass without a source change; if it fails, report it rather than fixing outside scope. The scenario needs a Design plan and a Delivered plan with 60-character titles, six slices and a release line for this case to mean anything.

**Story lanes on Planning keep their own scroll container** (`[decision-story-lanes-scroll]`). `Swimlanes.tsx:157-159` scrolls a `min-w-[900px]` grid on purpose. Run the Planning case with Story lanes off and do not touch the lanes.

**Cards keep their own state, assignee, release line and controls** (`[decision-a-card-says-its-own-facts]`). A repeated pill or control on Planning cards is not a defect, so the Planning case asserts edges and `title`, not that lines are unique.

**Why the existing tests missed it.** Five browser tests already assert no horizontal scroll at 320 px and all pass, because their scenarios carry none of the shapes above. A new assertion over an old scenario proves nothing. The Header case must fail on `main` before the class change; run it and see it red first.

**Do not change `every-delivery-section` or `a-whole-small-estate`.** Tests that count their rows would break. The new scenario is separate.

### Done when

The plan's `## Done when` content for this slice is the Header case green and the Planning case green. Plus:

- The Header `it` fails on `main` with the cause above and passes with the two classes. Lift this assertion: the right edge of the **last** tab, not only the first, because the measured failure is the last tab past the edge.
- No other source file changes. The scope is the one nav element, the new test file and the new scenario.
- A `.changeset/*.md` for `@plot-pm/board` at `patch`, description first, no `bumps:` block (no skill changes):

  ```markdown
  ---
  '@plot-pm/board': patch
  ---

  The app header's tab bar wraps onto further lines at any text size, so every tab stays reachable at a phone width.
  ```

- Board rendering gate: the board artifact is rebuilt by CI on `main`. Do not commit a generated bundle (`scripts/check-no-bundle-diff.sh` refuses it).
- For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.
- This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not apply.
- Any function you write in the test file or the scenario is an arrow function. The board is not migrated, but new code follows the rule.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves). It records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists. Name issue #3951 in the PR body.

### Scope guard

This branch owns `packages/board/src/app/App.tsx` (line 1315 only), `packages/board/test/integration/the-board-fits-a-phone.browser.test.ts`, `packages/board/test/catalogue/states.ts` (the new scenario only) and one changeset.

The five later slices edit `DeliveryRows.tsx`, `TupleRow.tsx`, `FleetAgentRow.tsx`, `AgentList.tsx`, `ReleasePlanParts.tsx`, `StoriesTab.tsx`, `Card.tsx`, `packages/domain/src/rules/plan-head-lines.ts` and add cases to the same test file and scenario. None is open at dispatch (checked on `origin` 2026-12-06: no remote branch of those five names). They wait on this merge, so no collision exists today.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
