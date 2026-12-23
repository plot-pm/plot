# The sprint filter offers a Planning or Committed sprint

> The board's sprint filter offers only Active sprints, so a person cannot select the next sprint and see the plans it takes before it starts; the filter offers every Planning, Committed and Active sprint, labels a non-Active one with its state, and selects that sprint's plans, while the chip row keeps reading Active sprints only.

## Status

- **State:** Draft
- **Type:** feature
- **Issue:** #4409
- **Review:** pr
- **Impl:** own branches
- **Shape:** V — the board's sprint filter and the domain rule that labels its options; nobody special

## Changelog

- The board's sprint filter offers the next sprint before it starts. A Planning or Committed sprint appears in the filter with its state, and selecting it shows the plans that sprint lists.

<!-- Board impact: the board's filter options and the membership that the Planning tab and the swimlanes filter by. No plan format, template, helper script or docs/plans layout change. -->

## Motivation

Issue #4409, measured 2026-12-23: the Planning tab's "All sprints" filter offered one sprint, `path-to-release`, the only Active sprint. The next sprint, `the-path-and-the-bookings-hold` (State: Planning, Start: 2026-12-29, Release: 3.4.0), was not offered. The person asked why the board shows a single sprint.

The board has read every Planning, Committed and Active sprint since #4314 (`docs/plans/2026-12-19-the-board-shows-a-planned-sprint.md`). That plan kept the filter on Active sprints and named a labelled option as its own change (`[question-filter]`). This plan is that change.

- `sprintFilterOptions` (`packages/board/src/app/lib/filters.ts:151`) offers only the sprints `activeSprintCards` keeps (`filters.ts:15`), through `sprintIsActive` (`packages/domain/src/rules/sprint-shown.ts:25`).
- `activeSprintMembership` (`filters.ts:63`) builds the membership `passesSprintFilter` (`filters.ts:216`) and `withSprintCounts` read, from Active sprints only. `App.tsx:1017`, `Board.tsx:155` and `Swimlanes.tsx:143` call it. A Planning sprint added to the options alone would select no plan, because its slug has no membership entry and `passesSprintFilter` then falls back to `card.sprint`.

## Design

### Approach

- **`[decision-shown-options]` The filter offers every sprint the board shows.** `sprintFilterOptions` takes the sprints `sprintIsShown` accepts (`sprint-shown.ts:13`): Planning, Committed and Active. `board.sprints` already holds no Closed sprint, so the change is the rule the options read, not the board read.
- **`[decision-label-in-domain]` The domain decides the label.** A rule beside `sprintIsShown` in `packages/domain/src/rules/sprint-shown.ts` takes a sprint's title and state and answers the option's label: the title alone for an Active sprint, and `<title> (Planning)` or `<title> (Committed)` otherwise. The component prints the label it is given. This follows the layering rule's "every rendered state is a domain property".
- **`[decision-order]` Active sprints come first.** The options sort by state, Active, then Committed, then Planning, and by slug within a state. Today's slug order is kept within the Active group.
- **`[decision-filter-membership]` The filter's membership covers every shown sprint.** A `shownSprintMembership` beside `activeSprintMembership` builds `sprintMembershipLookup` over the shown sprints. `App.tsx`, `Board.tsx` and `Swimlanes.tsx` pass it to `withSprintCounts` and `passesSprintFilter`, so a selected Planning sprint selects the plans its file lists, and its count is right.
- **`[decision-chips-stay]` The chip row keeps Active sprints.** The Mine and My-sprint chips read sprints through `chip-row.ts:262`, which filters by `sprintIsActive`. That reading is unchanged, as #4314 decided (`[question-membership]`).

### Kept behaviour

- The chip row makes one chip per Active sprint — `packages/domain/src/rules/chip-row.ts:262`, through `sprintIsActive`.
- Sprint membership comes from the sprint file's `- [ ] [slug]` lines and excludes Deferred and bare members — `sprintMembershipLookup`, `filters.ts:34`.
- An inline-only sprint, with no file, filters by `card.sprint` — `passesSprintFilter`, `filters.ts:216`.
- A URL `?sprint=` value that matches no option is dropped — `sanitizeSelection` in `App.tsx`. A URL that names a Planning sprint now matches an option.
- The board reads no Closed sprint — `sprintIsShown`, `sprint-shown.ts:13`, through the three sprint reads #4314 changed.
- The `active/` index, `activeSprintFiles` and the release gates keep meaning Active — #4314's `[decision-active-stays]`. This plan reads no index.
- `SprintModal` prints the sprint's `phase` — `packages/board/src/app/components/SprintModal.tsx:105`.

### Open Questions

- [ ] `[question-no-sprint]` A plan that only a Planning sprint lists then counts as in a sprint, so it leaves the "No sprint" option. Recommendation: yes. The filter offers that sprint, so the plan has a sprint to be found under, and "No sprint" keeps meaning "no option selects this plan".
- [ ] `[question-other-tabs]` The Discovery and Delivery tabs show no sprint filter today (`App.tsx:1162` renders it on `planning` only). Recommendation: leave them unchanged in this plan.

## Slices

### The filter offers the planned sprint

- `feature/the-sprint-filter-offers-a-planned-sprint` — the sprint filter offers every Planning, Committed and Active sprint with a domain-decided label and order, and filters by the membership of every shown sprint; the chip row keeps Active sprints <!-- builds: sprintFilterLabel and the option order in packages/domain/src/rules/sprint-shown.ts, shownSprintMembership in filters.ts, sprintFilterOptions over shown sprints, the App, Board and Swimlanes membership callers, the TSDoc of each changed reader --> <!-- tests: tests that fail before the change. packages/domain/test: the label rule answers the title for Active and `<title> (Planning)` and `<title> (Committed)` otherwise; the order puts Active before Committed before Planning. packages/board/test/unit: sprintFilterOptions over a board with one Active and one Planning sprint offers both, Active first, the Planning one labelled with its state (fails before: one option); passesSprintFilter with shownSprintMembership and the Planning sprint selected passes a plan that only the Planning sprint lists (fails before: the plan is hidden); the chip row over the same board still makes one chip, for the Active sprint -->

## Notes

- 2026-12-23: the person asked on the board why it shows a single sprint, after the 3.3.0 release finish. Filed as #4409. The person asked for the plan to join the next sprint, `the-path-and-the-bookings-hold` (Release 3.4.0).
