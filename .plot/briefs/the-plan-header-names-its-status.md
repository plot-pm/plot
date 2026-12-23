## Implementation brief — the-plan-header-names-its-status

- **Plan (canonical):** `docs/plans/2026-12-19-the-plan-header-names-its-status.md` on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4318 merged
- **Branch:** `bug/the-plan-header-names-its-status` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** repo convention (CI green + review)

The plan's only slice. Nothing waits on it and it waits on nothing.

### What to build

Issue #4317: opening `one-person-one-agent-path` on the board showed Path and Approver in the plan window's header, and the person read the plan's properties as missing until they found `## Status` in the body. The header must also name State, Sprint, Issue(s) and Shape, each only where the plan declares it.

Three parts change together, because the browser test needs all three:

1. `planHeaderRows` in `packages/domain/src/rules/plan-header.ts`, exported from the package index. It takes the plan's state, sprint, issues, shape read, path and approver, and answers the rows in the fixed order Path, State, Sprint, Issue(s), Shape, Approver. A value the plan does not declare gives no row: an empty sprint gives no Sprint row, no issue gives no Issue row, a shape read of `NONE` or `UNKNOWN` gives no Shape row. The Issue label is `Issue` for one and `Issues` for several. It is an arrow function with factual TSDoc.
2. `CardSchema` (`packages/board/src/contract/schema.ts`) gains `shape`, a `ShapeLetter` or absent. The server fills it from `planShape(planText).shape` in the plan-card build (`packages/board/src/server/board.ts`).
3. `PlanModal` (`packages/board/src/app/components/PlanModal.tsx`) maps each answered row to a `<dt>`/`<dd>` pair with `data-plan-<row>`: `data-plan-state`, `data-plan-sprint`, `data-plan-issues`, `data-plan-shape`; `data-plan-path` and `data-plan-approver` keep their names. The component decides no row. Cost still comes from `presentDetails`.

### Settled decisions — do not re-derive them

- **The decision leaves the component.** Today `PlanModal.tsx:45` calls `presentDetails` for path and cost and decides the Approver row itself from `card.approver`. CLAUDE.md ("Every rendered state is a domain property") rules out a row decided in `.tsx`: a row decided there can only be tested by rendering it. The unit test on `planHeaderRows` carries the behaviour; the one browser test shows it.
- **The card carries the shape for every plan, in every state.** The existing read runs only for a Draft or Design plan inside the loop at `board.ts:2479`, behind `Shape gates`, and that loop `continue`s for the other states. Hooking the new read there leaves an Approved plan, which is this very plan, with no shape row. Read `planShape` where every plan's text is read, independent of `Shape gates`: the header names what the plan declares and decides no approval. Leave `cardShapeOf` (`board.ts:989`) unchanged.
- **The State row is the plan's `State:` word, not the board column.** `card.phase` is the column from the declared phase map: an Approved plan reads `Development` there. The word comes from `facts.progress.state` (`PlanStateSchema`, `packages/domain/src/entities/card-facts.ts`).
- **Plain text, letter alone.** The Issue row does not link to the tracker (the card holds keys only, no URL rule) and the Shape row shows the letter without its name (the domain holds no word list). Both are open questions in the plan with this recommendation; do not widen the slice.
- **Absent is not false.** A plan that declares nothing gets no row. Do not render an empty `<dd>` or a placeholder dash.
- **Reuse the existing reader.** `planShape` (`rules/plan-shape.ts`) is the one reader of the `- **Shape:**` line; write no second parser. `ShapeLetter` and `ShapeLetterSchema` already exist (`card-facts.ts`) — reuse the schema where it is exported, and keep the wire type and the domain type tied with the same `same<>` check style the file uses.
- **Layering.** The domain imports nothing but `zod` outside `adapters/`; `plan-header.ts` imports types only.

### Done when

The plan's `## Slices` tests comment is the specification. Three assertions exist because a naive implementation passes without them:

- **An Approved plan carries its shape on the card.** The unit test builds the card from a plan whose state is Approved with `- **Shape:** V` and asserts shape `V`. It catches a fill placed inside the Draft/Design-only loop. A plan with no Shape line carries none.
- **The row order is asserted, not just the rows' presence.** The domain test compares the whole answered list for a plan declaring all four.
- **The browser test opens a plan with an empty Sprint and asserts no `data-plan-sprint` element.** It catches a component that renders an empty row.

Tests per the plan: `packages/domain/test` for `planHeaderRows` (all four declared; empty sprint; two issues give `Issues`; `NONE` and `UNKNOWN` give no Shape row), `packages/board/test/unit` for the card's shape, `packages/board/test/integration/plan-card-grammar.browser.test.ts` for the dialog.

Docs: update the TSDoc of `PlanModal` and `presentDetails`, which still name the header as Path, Approver and Cost.

Plus the repo gates: this slice adds a changeset (`.changeset/*.md`, description first, `bumps:` block last, package `@plot-pm/board`; see CLAUDE.md "Versioning"), and the domain addition needs the package-index export. Commit generated bundles never (`scripts/check-no-bundle-diff.sh`). For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not bind it.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/plan-header.ts` (new) and its index export, the `shape` field on `CardSchema` and its fill in `packages/board/src/server/board.ts`, `PlanModal.tsx`, the TSDoc of `presentDetails`, the three tests above and one changeset. It does not touch the plan format, the template, the helper scripts, the `docs/plans` layout or the sprint file. Other branches in flight on these files were not checked at dispatch; if `PlanModal.tsx` or `board.ts` conflicts at merge, report it rather than resolving it by taking a side.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
