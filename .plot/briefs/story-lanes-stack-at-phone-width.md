## Implementation brief — the-board-fits-a-phone-screen (slice: Story lanes stack)

- **Plan (canonical):** docs/plans/2026-12-06-the-board-fits-a-phone-screen.md on main
- **Approved:** 2026-12-06, jwloka, plan-PR #3953 merged
- **Branch:** `bug/story-lanes-stack-at-phone-width` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** per repo convention (`Review: pr`); the PR is reviewed as code.

This is the last slice of the plan and it waits on none. The five slices above it touch other files (`App.tsx`, `DeliveryRows.tsx`, `TupleRow.tsx`, `AgentList.tsx`, `FleetAgentRow.tsx`) and the same test file and scenario that this slice extends.

### What to build

At 375 px the Discovery tab's Stories group draws its three lanes (Draft, Active, Done) side by side at about 104 px each. Measured 2026-12-06 on the live board: document `scrollWidth` 438, story titles clip to one letter, a status line breaks inside words ("release d"), and the state pill, work count and work bar run 5-63 px past their card and lane. The Tickets group above it stacks correctly.

The cause is `StoriesTab.tsx:370-375`: `gridTemplateColumns: repeat(<lanes>, minmax(0, 1fr))` is an inline style at every width, so no class can stack the lanes. Replace it with a `--story-lanes` custom property (set inline to the lane count) and apply the columns from `sm` up only: `sm:[grid-template-columns:repeat(var(--story-lanes),minmax(0,1fr))]`. Below 640 px the grid is one column, like `grid gap-4 sm:grid-cols-3` at `StoriesTab.tsx:298`.

Also add `flex-wrap` to status line 1 of a card (`Card.tsx:624`, `flex min-w-0 items-center gap-2.5`, `data-status-line="1"`). At 375 px the stacked lane is about 320 px wide and the line fits; the wrap covers a card narrower than its pill, count and bar (about 112 px of content that cannot shrink: the work text is `shrink-0` at `Card.tsx:354`, the bar is `min-w-8` at `:358` and `:369`).

The plan is canonical; this is orientation. Line numbers come from the plan and may have moved: re-find them with grep before editing.

### Settled decisions — do not re-derive them

- **Stack, do not scroll.** `[decision-story-lanes-stack]`: the Discovery lanes are cards read one at a time, so they stack as the ticket lanes do. A horizontal scroll container is rejected for every tab in this plan: a tab or lane behind a scroll is reachable only by a gesture a reader has to discover.
- **The Planning tab's Story lanes keep their scroll container.** `[decision-story-lanes-scroll]`: `Swimlanes.tsx:157-159` puts a `min-w-[900px]` grid in `overflow-x-auto` on purpose, because that grid is a table (rows are stories, columns are phases) and stacking it breaks the alignment. Do not touch `Swimlanes.tsx`. Measured at 375 px, the page does not scroll there.
- **A card keeps its own facts.** `[decision-a-card-says-its-own-facts]`: every card repeats its state pill, `unassigned`, its controls and, in Testing, its release line. These are not defects (`docs/domain/card-grammar.md:23`, `:32`, `:39`, `:95`). Remove no line from a Planning or Discovery card, and hide no control: controls stay visible at every width.
- **The grid change is CSS only.** The lane count moves from an inline `gridTemplateColumns` to an inline custom property; nothing decides wording or membership in a component. Do not compute the lane count in a new place: keep `filteredLaneGroups.length`.
- **No `useMediaQuery`.** The stacking is a Tailwind breakpoint class, the same `sm` (640 px) that the Tickets group uses. A JS width check would be a second breakpoint that can disagree with the CSS.
- **The scenario already exists.** `the-board-at-phone-width` (`packages/board/test/catalogue/states.ts:1141`) and `the-board-fits-a-phone.browser.test.ts` are on main with the Header, Planning and Delivery cases. The scenario carries **no stories or tickets yet**: this slice adds the Discovery shapes. Do not change `every-delivery-section` or `a-whole-small-estate`, so the tests that count their rows stay untouched.

### Done when

The plan's slice is the specification: the Discovery tab's story lanes stack below 640 px, and a card's status line 1 wraps.

Failing first, in `packages/board/test/integration/the-board-fits-a-phone.browser.test.ts`, add the Discovery `it` (`tab: 'discovery'`, 375 px, `cat.open('the-board-at-phone-width', …)`) and watch it fail on main before the fix:

1. `document.documentElement.scrollWidth - clientWidth <= 0`. Catches the page scroll (438 vs 375 measured).
2. `overflowingChildren(page, 'article[data-card]')` is `[]` over the Tickets and Stories groups. Reuse the helper already in the file. It catches the pill, count and bar past the card; the page-scroll check alone cannot, because a card's `overflow-hidden` hides the overflow from the page.
3. Every `[data-story-lane]` is at least 300 px wide. Catches a fix that stacks nothing but shrinks the content to fit 104 px columns.
4. Every card title that `line-clamp-2` cuts carries its full text in `title`, the same check the Planning case runs.
5. Guard the scenario: wait for three `[data-story-lane]` and for the story with the alert before asserting. An empty walk passes every check above, so assert the shapes exist first.

Extend `theBoardAtPhoneWidth` with the Discovery shapes the plan lists: three story lanes (Draft, Active, Done) with one story each, a story whose status line carries the `status-behind` alert and a work count of `60/62`, and a ticket with a 60-character title. Model them on `aStoryWithAndWithoutAFile` (`states.ts:618`) and the tickets in `states.ts:928-1006`. The scenario function is a `Scenario` with `board`, `fleet`; add `stories` and the tickets' `issues` / `waiting` fields the way those two scenarios do, without changing the existing Planning and Delivery shapes, which the other cases count (the Planning case expects exactly 2 `article[data-card]`: check that Discovery cards do not leak into that count, since `tab: 'planning'` renders its own tab only).

Plus these gates:

- Add `.changeset/<name>.md` for `@plot-pm/board` at `patch`: description first (at least 20 characters, it is the published line), the `bumps:` block last if any. `./scripts/check-changeset-packages.sh` checks it.
- Do not commit a rebuilt board artifact (`board-server.mjs`, bundles). `scripts/check-no-bundle-diff.sh` refuses it; CI rebuilds on main.
- Any function you write is an arrow function, including test helpers.
- For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite, and not `test:e2e`.
- This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` is not in play. If that changes, remove shell elsewhere in the same change; the gate counts commands, stores no number and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves). It takes the title from the plan's slice heading, records `→ #<number>` in the plan and commits it from a disposable worktree: never edit the plan by hand, never run `gh pr create`. Push the first real commit as soon as it exists. Before a hand fix of a pull request, read `inFlight` in `.plot/state/fixer-attempts/<pr>.json`.

### Scope guard

This branch owns `packages/board/src/app/components/StoriesTab.tsx`, `packages/board/src/app/components/Card.tsx` (status line 1 only), `packages/board/test/integration/the-board-fits-a-phone.browser.test.ts`, `packages/board/test/catalogue/states.ts` (the `theBoardAtPhoneWidth` scenario and its Discovery helpers only) and one `.changeset/*.md`.

Other slices of this plan, all merged or in flight on other branches: `bug/delivery-content-stays-in-its-card` (merged, #3958), `bug/a-release-plan-row-takes-two-lines` (#3960), `bug/a-branch-name-truncates-at-phone-width` (#3961), `bug/a-plan-says-its-slice-state-once` (#3963). They add cases to the same test file and shapes to the same scenario, so expect a textual merge conflict in `states.ts` and in the test file's tail: keep both sides, and never take a side whole. Verified at dispatch on 2026-12-06: none of the three open branches holds `StoriesTab.tsx` or `Card.tsx`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
