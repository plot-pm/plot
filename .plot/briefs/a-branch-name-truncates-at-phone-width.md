## Implementation brief — the-board-fits-a-phone-screen (slice: Branch names)

- **Plan (canonical):** `docs/plans/2026-12-06-the-board-fits-a-phone-screen.md` on `main`
- **Approved:** 2026-12-06, jwloka, plan-PR #3953 merged
- **Branch:** `bug/a-branch-name-truncates-at-phone-width` (base: `main`)
- **Ends as:** one PR to `main`, linked to issue #3951
- **Review of the code:** per repo convention (`Auto-review: true`, reviewed through the review app)

This is the fourth slice of six. It waits on the slices above it in heading order: `bug/the-tab-bar-wraps-at-phone-width` (#3954), `bug/delivery-content-stays-in-its-card` (#3958) and `bug/a-release-plan-row-takes-two-lines` (#3960). They created `the-board-fits-a-phone.browser.test.ts` and the scenario `the-board-at-phone-width`, which this slice extends. Below it wait `bug/a-plan-says-its-slice-state-once` and `bug/story-lanes-stack-at-phone-width`.

### What to build

Two branches in Work items › Queued, `bug/main-repair-0a4fed7b6afc` and `bug/main-repair-b2da07de5f64`, measured 47 px tall (two lines) at 375 px. In Fleet the branch line middle-elides on one line. The cause is `packages/board/src/app/components/TupleRow.tsx:302-303`: `FoldedLabel` defaults to `wraps = true`, which adds `max-sm:flex-wrap max-sm:break-all`. `BranchLabel` (`:299`) takes that default, and every branch link without a segment renders through it (`:503`). The only caller that passes `wraps={false}` is `SegmentLabel` (`:311`).

The fix removes the wrap: delete the `wraps` prop and its class string, so `FoldedLabel` is always `flex min-w-0 font-mono text-[13px]` with a truncating `head` and a `shrink-0` `tail`. With one caller left passing `false`, an unused prop is dead code; remove it and update the TSDoc line (`:301`) that mentions it. The anchor already carries `title="<what>: <label>"` (`:592`), so the full name stays reachable on hover and a tap follows the link to the host's branch page. No other source file changes.

The Delivery tab `it` in `packages/board/test/integration/the-board-fits-a-phone.browser.test.ts` already holds the scenario's `bug/main-repair-0a4fed7b6afc` link in `[data-item-links]`. Add this slice's assertions to that `it`, not a new one. Add to the scenario only a shape the assertion needs and the scenario lacks. The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

**The name truncates; it does not wrap and it does not scroll** (`[decision-css-is-the-components]`). The head clips and the tail stays, as in Fleet. Do not add a tooltip component, a "more" control or a second line. A wrap or a truncation never hides a control.

**The assertion, as the plan words it.** Every `a[data-tuple-link="branch"]`, and every branch link in Work items and Fleet, is one line tall (height at most 28 px) and its `title` holds the full branch name. Verify that the branch links in Work items and Fleet carry that attribute (`TupleRow.tsx:187-261` documents `data-tuple-link`); where a branch link lacks it, select the link by `a[title^="branch: "]` and say so in the test.

**Lift two assertions a naive fix passes without:**

- A fix that sets `truncate` on the anchor and hides the tail passes the height check. The `title` check catches it: it must equal `branch: <full name>` for the scenario's long branch, and the visible text must still end in the tail (`splitBranch` keeps it).
- A fix that clips the whole label with `overflow-hidden` and no ellipsis passes both. Read the long link's `scrollWidth > clientWidth` on the head span and require `text-overflow: ellipsis` in its computed style, so truncation is visible to a reader.

**Run the assertion red first.** The 28 px bound separates one line (about 24 px with padding) from two (47 px measured). Run the `it` on `main` and see the long branch fail with a height near 47 before the class change. The test must walk 375 and 320 px, the two viewports the `it` already loops over.

**Do not touch `SegmentLabel`, `splitBranch` or the `elided` and `middle` fits.** They already stay on one line. Do not change `StatusPills`, `data-item-links` or the sprint pill: slice 2 owns them and it has merged.

**Rules carried over:** absent is not false. A branch link with no `title` fails the assertion; it is not skipped. A walk over zero links passes every check, so assert the count is at least the scenario's known number of branch links before the per-link checks.

### Done when

The plan's slice line is the specification: `FoldedLabel` no longer wraps below `sm`, and the Delivery `it` holds the one-line and `title` assertions, green after the change and red before. Plus:

- No page scroll and no element past its card at 375 and 320 px still hold: the existing assertions in the `it` stay green.
- A `.changeset/*.md` for `@plot-pm/board` at `patch`, description first, no `bumps:` block (no skill changes):

  ```markdown
  ---
  '@plot-pm/board': patch
  ---

  A branch name on a link with no segments truncates on one line at a phone width, and its full name stays in the link's title.
  ```

- Do not commit a generated bundle: `main` rebuilds the board artifact, and `scripts/check-no-bundle-diff.sh` refuses one.
- For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.
- This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not apply.
- Any function you write is an arrow function. The board is not migrated, but new code follows the rule.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/board/src/app/components/TupleRow.tsx` (`FoldedLabel` and its caller), `packages/board/test/integration/the-board-fits-a-phone.browser.test.ts`, `packages/board/test/catalogue/states.ts` (the `the-board-at-phone-width` entry only) and one changeset.

In flight: `bug/a-plan-says-its-slice-state-once` (`packages/domain/src/rules/plan-head-lines.ts`, `AgentList.tsx` `sliceBody`) and `bug/story-lanes-stack-at-phone-width` (`StoriesTab.tsx`, `Card.tsx`). Both also add to `the-board-fits-a-phone.browser.test.ts` and the scenario, which are append-only conflicts at merge. Neither touches `TupleRow.tsx`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
