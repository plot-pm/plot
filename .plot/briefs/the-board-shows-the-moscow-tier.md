## Implementation brief — the-board-sorts-and-tiers-its-rows (slice: MoSCoW tier on the board)

- **Plan (canonical):** docs/plans/2026-12-20-the-board-sorts-and-tiers-its-rows.md on main
- **Approved:** 2026-12-20, jwloka, plan-PR #4342 merged
- **Branch:** `feature/the-board-shows-the-moscow-tier` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the PR, reviewed through the Review app (`plot/review`)

This slice follows `feature/the-board-orders-plans-by-age` (#4345, merged). It touches `rules/row-order.ts` only if the sort needs it; read what #4345 left there before you add a second ordering.

### What to build

A sprint filter shows no tier, so a Must row reads like a Could row (#4295). Under a sprint filter, each row shows its MoSCoW tier as a one-letter prefix `M` / `S` / `C`, and rows sort by tier. Without a filter no prefix shows. #4295 holds the full proposal and its touch points, read against `fb22dd6`; re-read the line numbers against `origin/main` before you trust them. The four defects it names, with the fix for each:

1. **The release table shows a tier with no sprint selected.** `releaseRowTier` (`packages/domain/src/rules/sprint-tier.ts`) reads the release block's sprints, not the user's selection. It returns `null` where the selection is empty, as `tierOfRow` already does for Work items.
2. **The label repeats its heading.** With exactly one sprint selected (`tierGrouping === 'tiers'`), Work items group under tier headings and every row still repeats the word. Drop the per-row prefix there: the heading names the tier.
3. **The label is long where space is short.** With two or more sprints it reads `<sprint title> · Must`, and `delivery.css` hides it on rows narrower than 36rem. Render a fixed-width one-letter column at the start of the row. The full word, and the sprint title where several sprints are selected, go into `title` and `aria-label` (`Must — week-12-checkout`). Rows with no tier keep the empty column so plan names stay aligned. Delete the hide-on-narrow rule.
4. **Release-table rows are not sorted by tier.** Inside a sprint block they follow the sprint's plan order, so an open Must sits below Could rows. Sort by tier (Must, Should, Could, no tier), then by the existing stage order.

Touch points (verify on `origin/main`): `sprint-tier.ts` (`tierOfRow`, `releaseRowTier`: return the tier key with the text), `sprint-tier-groups.ts` (`TierLabel`: add the key), `delivery-view.ts` (item `tier:`, release `planRow`, release block sort), `AgentList.tsx` and `TupleRow.tsx` (render the column), `styles/delivery.css`.

### Settled decisions — do not re-derive

- **The tier is a domain property, and the letter too.** `AGENTS`/CLAUDE.md rule: every rendered state is a domain property. The letter, the empty-column case, the `title` text and the sort key come from the domain and are asserted in domain unit tests. A component that computes `'M'` from the word `'Must'` fails the rule. One browser test proves the prefix shows; it does not decide anything.
- **One letter, not a legend.** The initials of MoSCoW need no legend. A word tag was the old shape and it vanished at narrow widths: the 36rem container query hid it exactly where space was short. A ~1ch column needs no such query.
- **Work items keep stage order with no or several sprints selected.** Only a single selected sprint sorts by tier (it already does, through the tier groups). Sorting Work items under several sprints would make rows jump when the filter changes (#4295, proposal 4). The release table sorts by tier inside each sprint block in every case where a tier shows.
- **Tier group headings stay as they are** (`tierGroupHeading`, «Must · 1 of 2 merged»), and `SprintModal`'s MoSCoW sections stay as they are.
- **No hidden UI.** The prefix column always occupies its space; a row with no tier shows an empty cell, never a missing one.
- **Content stays in its box.** Nothing crosses its card's edge at any width. Assert the column at 375 px.
- **Absent is not false.** `null` from the tier rule means "no tier shows", not "tier `could`". A member with `known: false`, a deferred member and a bare item give no tier and sort last.

### Done when

The plan's `## Done when`-equivalent is its slice line: under a sprint filter a Must plan sorts before a Should plan and shows `M`; without a filter no prefix shows. The tests fail first, then pass. Lift these assertions, because a naive implementation passes without them:

- **Empty selection gives no prefix in the release table** (catches `releaseRowTier` still reading the block's sprints, defect 1).
- **One selected sprint gives no per-row prefix; two give one with the sprint title in `aria-label`** (catches the heading repeating its tier, and catches the sprint vanishing when the word shortens to a letter).
- **A release block with a Could row listed before a Must row renders the Must first** (catches a sort that keeps plan order).
- **Two selected sprints keep stage order in Work items** (catches an over-broad sort).
- **A row with no tier keeps its empty column** (catches misaligned plan names).
- **At 375 px the column stays inside the card** (catches an overflowing prefix).

Plus: add a changeset in `.changeset/` for `@plot-pm/board`, description first and the `bumps:` block last, with `plan: docs/plans/2026-12-20-the-board-sorts-and-tiers-its-rows.md`; run `./scripts/check-changeset-packages.sh`. Do not commit a rebuilt `board-server.mjs` (`scripts/check-no-bundle-diff.sh` refuses it). Domain code is arrow functions, with factual TSDoc and no decision history. Do not add `Wave` to any new name; use `Slice`. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the `CI suites` run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to charge.

### Bookkeeping

Create `feature/the-board-shows-the-moscow-tier` from `origin/main` and push it first. Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand.

### Scope guard

This branch owns the files in the touch-point list, their tests under `packages/domain/test/` and `packages/board/test/`, and one changeset. #4345 (`the-board-orders-plans-by-age`) merged and changed `Board.tsx`, `StoriesTab.tsx`, `contract/schema.ts`, `server/board.ts` and `rules/row-order.ts`; leave those alone unless the tier needs a field in the schema. At dispatch no other open PR touched `sprint-tier*`, `delivery-view.ts`, `AgentList.tsx`, `TupleRow.tsx` or `delivery.css`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
