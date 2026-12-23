## Implementation brief — the-sprint-filter-offers-a-planned-sprint (slice: The filter offers the planned sprint)

- **Plan (canonical):** `docs/plans/2026-12-23-the-sprint-filter-offers-a-planned-sprint.md` on main
- **Approved:** 2026-12-23, Jan Wloka, plan-PR #4410 merged
- **Branch:** `feature/the-sprint-filter-offers-a-planned-sprint` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` status and a person; the worker never merges

This is the plan's only slice. Nothing waits on it, and it waits on nothing.

### What to build

Issue #4409, measured 2026-12-23: the Planning tab's sprint filter offered one sprint, `path-to-release`, the only Active sprint. The next sprint, `the-path-and-the-bookings-hold` (State: Planning), was not offered, so a person could not select it and see the plans it takes.

The board already reads every Planning, Committed and Active sprint (#4314). Only the filter narrows to Active. Change the filter, not the board read:

1. **Domain, `packages/domain/src/rules/sprint-shown.ts`:** add a label rule beside `sprintIsShown`. It takes a sprint's title and state and answers the option label: the title alone for `Active`, `<title> (Planning)` and `<title> (Committed)` otherwise. Add the option order: Active, then Committed, then Planning, then by slug within a state. Both are arrow functions with factual TSDoc (CLAUDE.md, "The Domain Package").
2. **Board, `packages/board/src/app/lib/filters.ts`:**
   - `sprintFilterOptions` (`:151`) reads the sprints `sprintIsShown` accepts instead of `activeSprintCards`, labels each through the domain rule, and sorts by the domain order.
   - Add `shownSprintMembership` beside `activeSprintMembership` (`:63`): `sprintMembershipLookup` over the shown sprints.
   - Update the TSDoc of each changed reader to state the new answer.
3. **Callers:** `App.tsx:1017`, `Board.tsx:155` and `Swimlanes.tsx:143` call `shownSprintMembership` instead of `activeSprintMembership`. Each of the three uses the value only for `withSprintCounts` and `passesSprintFilter`.

Without step 3, a Planning option selects no plan: its slug has no membership entry, so `passesSprintFilter` (`:216`) falls back to `card.sprint`. The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **The two tabs differ by purpose (`[decision-tabs-differ]`).** The Planning tab offers every open sprint. The Delivery tab keeps every Active sprint and no other, including a sprint that another team member owns. The person stated this split on 2026-12-23. Do not narrow either tab by owner. Only `My sprint` narrows, as today.
- **Open means not Closed (`[decision-open-is-not-closed]`).** `board.sprints` already holds no Closed sprint, and a sprint closed before its release was cut stays hidden. Do not change any sprint read.
- **The domain owns the label (`[decision-label-in-domain]`).** The component prints the label it is given. The label carries no start date: a `Start:` line can still hold the template placeholder `YYYY-MM-DD`. A label built in `.tsx` or in `filters.ts` breaks the layering rule "every rendered state is a domain property".
- **The chip row stays (`[decision-chips-stay]`).** `activeOnly` at `packages/domain/src/rules/chip-row.ts:262` filters by `sprintIsActive` itself. Do not change `chip-row.ts`, and keep `activeSprintMembership` and `activeSprintCards` exported for it and the tests.
- **`No sprint` follows the membership (`[decision-filter-membership]`).** A plan that only a Planning or Committed sprint lists counts as in a sprint, so it leaves `No sprint`. `withSprintCounts` and `passesSprintFilter` already compute that from the membership you pass; they need no change.
- **No tier grouping on the Planning tab (`[decision-tiers-in-modal]`).** `SprintModal.tsx:29` already groups any sprint's members by tier. Do not add tiers to the filter.
- **Two #4314 tests change their expectation (`[decision-tests-reverse]`).** In `packages/board/test/unit/planned-sprints.test.ts`, rewrite `:96` (options now offer `running` first, then `committed` and `planned` with state labels) and `:100` (the shown membership holds all three sprints). Keep `:104` as it is: it proves that the Delivery chip row still makes one chip.

### Done when

The plan's tests annotation is the specification. Each new test must fail before the change:

- `packages/domain/test/sprint-shown.test.ts`: the label rule answers the title for `Active`, `<title> (Planning)` and `<title> (Committed)` otherwise. The order puts Active before Committed before Planning, then by slug. Include a state with surrounding whitespace, as `sprintIsShown` trims.
- `packages/board/test/unit/`: `sprintFilterOptions` over a board with one Active and one Planning sprint offers both, Active first, the Planning one labelled with its state. Before the change it offers one option.
- `passesSprintFilter` with `shownSprintMembership` and the Planning sprint selected passes a plan that only the Planning sprint lists. Before the change the plan is hidden. The same plan fails the `No sprint` selection. This pair catches a change to the options without a change to the membership.
- The chip row over the same board still makes one chip, for the Active sprint (`planned-sprints.test.ts:104`, unchanged).

Plus the repo gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push, and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The domain change is under the coverage gate (`test:coverage:changed`), so cover every branch of the new rules. A PR diff carries no generated bundle (`scripts/check-no-bundle-diff.sh`); run `pnpm build:board` only to test locally. This slice touches no `.sh` file. Add a changeset for `@plot-pm/board` or `plot` (minor, a new filter option), description first.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand, and never run `gh pr create`. Push the first real commit as soon as it exists. After this PR merges, the plan is ready for `/plot-deliver the-sprint-filter-offers-a-planned-sprint`.

### Scope guard

This branch owns `packages/domain/src/rules/sprint-shown.ts` and its test, `packages/board/src/app/lib/filters.ts`, the three membership calls in `App.tsx`, `Board.tsx` and `Swimlanes.tsx`, `packages/board/test/unit/planned-sprints.test.ts`, any new unit test for the filter, and one changeset. It does not change `chip-row.ts`, `SprintModal.tsx`, the sprint reads in the server, the `active/` index or any release gate.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
