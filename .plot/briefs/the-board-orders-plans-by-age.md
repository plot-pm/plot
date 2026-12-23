## Implementation brief — the-board-sorts-and-tiers-its-rows (slice: Board order by age)

- **Plan (canonical):** docs/plans/2026-12-20-the-board-sorts-and-tiers-its-rows.md on main
- **Approved:** 2026-12-20, jwloka, plan-PR #4342 merged
- **Branch:** `feature/the-board-orders-plans-by-age` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review per the plan's `Review: pr`

`feature/the-board-shows-the-moscow-tier` waits on this slice (heading order). It also changes how rows sort, so the order rule you write here is the seam it builds on. Keep the rule in one domain function with a name the tier slice can extend.

### What to build

Plans and stories sort by age, newest first, as tickets do (#4251). Today the three card kinds sort by three different dates, and all three go through `pageColumn` (`packages/board/src/app/lib/column-page.ts`), which sorts newest first by whatever `dateOf` returns:

| Column | `dateOf` today | Where |
|---|---|---|
| Tickets, open and in progress | `row.createdAt` (age) | `StoriesTab.tsx`, `pageColumn(rows, …)` in the ticket lane |
| Plans | `card.phaseDate`, the date the plan entered its phase | `Board.tsx`, `truncateColumn` |
| Stories | `story.updated \|\| story.created`, last activity | `StoriesTab.tsx`, story lanes |

Observed 2026-12-15 on plot 3.0.0: a plan that was just interrogated or approved jumps above one filed yesterday, so a card's position says nothing about its age.

After this slice:

- **Plans** sort by their creation date: the `YYYY-MM-DD` prefix of the plan file name. The card has no such field (`CardSchema` in `packages/board/src/contract/schema.ts` carries only `phaseDate`), so the card needs one. Decide it in the domain, next to the other card facts (`packages/domain/src/rules/plan-card-facts.ts`), and let the server fill it. The client reads the answer and decides nothing.
- **Stories** sort by `story.created`. `created` is already on the wire (`StorySchema`, default `''`).
- Ties keep input order and an item with no date sorts last. `pageColumn` already does both through `recencyOf`; do not change that.

Where the order is decided: the plan says "builds: the order rule in the domain". Put the choice of date (creation for plans and stories, `createdAt` for open tickets, `closedAt` for done tickets) in one domain rule with unit tests, and have `Board.tsx` and `StoriesTab.tsx` call it through `dateOf`. A `dateOf` lambda that picks a field in a `.tsx` file is the decision the repo says to move out ("every rendered state is a domain property").

### Settled decisions — do not re-derive them

- **Age is the plan's decision.** The issue (#4251) asks for it, the plan approves it, and the plan's test is "two plans changed in the opposite order of their creation sort by creation". Do not keep activity order as a fallback for plans.
- **The Done lane of tickets keeps `closedAt`.** Issue #4251 says so. Do not touch the ticket lanes' dates.
- **`phaseDate` stays.** `phaseDateOf` (`server/board.ts`) and its tests (`column-overflow.test.ts` and the fixtures that name it) remain valid. This slice adds a second date to the card and stops sorting by `phaseDate`. Removing the field is a diff with no behaviour change and is not in scope.
- **Open, not yours to settle:** whether the delivered and released plan columns should sort by delivery date instead (#4251 leaves it open). The plan names no exception, so this slice orders every plan column by creation. The `phaseDate` doc comment argues the filename date misreads a *shipping* date; the sort is not a display, so the argument does not apply to ordering. If a Released column reads wrong in your own check, say so in the PR; do not add a per-column exception.
- **The date comes from the file name prefix, not a front-matter `created:`** for plans. Issue #4251 allows a `created:` field "where present"; no plan template field exists and the plan's Board impact line says none changes. Do not add a template field.
- **Absent is not zero.** A plan whose file name carries no date prefix answers `''`, and `recencyOf('')` sorts it last. Do not default it to today or to `phaseDate`. Older servers send no new field, so default it in the schema the way `phaseDate` is defaulted (`z.string().default('')`), so an old payload still validates.

Rules carried over unchanged: arrow functions in `packages/domain`, and any function you write or rewrite elsewhere. TSDoc states what an export does, its parameters, its return and how it fails; it does not narrate history. The domain imports `zod` and nothing outside the domain. A controls or text decision belongs in the domain, not in `.tsx`.

### Done when

The plan's `## Slices` test is the specification: **fails first.** Two plans changed in the opposite order of their creation sort by creation.

Lift these assertions, each one because a naive implementation passes without it:

- **Creation order disagrees with phase-date order.** The fixture must give plan A an earlier file-name date and a later `phaseDate` than plan B, and assert B first. A fixture where both dates agree passes against the old code.
- **The same for stories**: `created` earlier and `updated` later on one story, and the newer-created story sorts first. A fixture with `updated` empty falls through to `created` and passes today.
- **A plan with no date prefix sorts last**, in a column of dated plans. This catches a default of `''` that `recencyOf` reads as `-Infinity`, versus one that sorts it first.
- **A column's total stays the whole column.** `column-overflow.test.ts` already asserts it; keep it green.
- **One test that the board shows it**, per the repo's rule that a browser test proves a property is seen, not decided. Find the nearest existing browser test for a column order and extend it; do not start a new full board server for a unit-testable fact.

Plus the repo gates:

- A changeset in `.changeset/`, package `@plot-pm/board`, description first and the `bumps:` block last (see `CLAUDE.md`, *Versioning*).
- Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.
- `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If it does, remove an equal amount of shell elsewhere, or write the rule in the domain and ask it through a bundle.
- `board-server.mjs` and the other bundles are generated: commit no bundle diff (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists. Create `feature/the-board-orders-plans-by-age` from `origin/main` yourself; nobody has claimed it.

### Scope guard

This branch owns:

- `packages/board/src/app/lib/column-page.ts` (only if the order rule needs a seam; its behaviour stays)
- `packages/board/src/app/components/Board.tsx`, `StoriesTab.tsx` (replace the `dateOf` lambdas)
- `packages/board/src/contract/schema.ts` (one new card field)
- `packages/board/src/server/board.ts` (fill that field where `phaseDate` is filled)
- `packages/domain/src/rules/plan-card-facts.ts` or a new module under `packages/domain/src/rules/`, with its test under `packages/domain/test/`
- the unit and fixture files that build a `Card` (`packages/board/test/fixtures/card-facts.ts`)

In flight: `feature/the-board-shows-the-moscow-tier`, the second slice of this plan. It waits on this one and touches the same sort and the same two components. Do not add a tier prefix or a tier sort here. No plan in `docs/plans/active/` names `column-page.ts`, `Board.tsx` or `StoriesTab.tsx` (grep, 2026-12-20, 4 active plans); a branch with no plan text can still touch them, so run `git fetch` and check before the first push.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
