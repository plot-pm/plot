# The sprint filter offers a Planning or Committed sprint

> The Planning tab's sprint filter offers only Active sprints, so a person cannot select the next sprint and see the plans it takes before it starts; the Planning tab offers every open sprint (Planning, Committed and Active), labels a non-Active one with its state, and selects that sprint's plans, while the Delivery tab keeps showing every Active sprint, whoever owns it, and no other.

## Status

- **State:** Released
- **Type:** feature
- **Sprint:** the-path-and-the-bookings-hold
- **Issue:** #4409
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Shape:** V — the board's sprint filter and the domain rule that labels its options; nobody special
- **Approved:** 2026-12-23, Jan Wloka, plan-PR #4410 merged
- **Started:** 2026-12-23, Jan Wloka, `feature/the-sprint-filter-offers-a-planned-sprint`
- **Delivered:** 2026-12-23
- **Released:** 2026-12-28, v3.3.1

## Changelog

- The Planning tab's sprint filter offers every open sprint, so a person can select the next sprint before it starts. A Planning or Committed sprint appears with its state, and selecting it shows the plans that sprint lists. The Delivery tab keeps showing Active sprints only.

<!-- Board impact: the board's filter options and the membership that the Planning tab and the swimlanes filter by. No plan format, template, helper script or docs/plans layout change. -->

## Motivation

Issue #4409, measured 2026-12-23: the Planning tab's "All sprints" filter offered one sprint, `path-to-release`, the only Active sprint. The next sprint, `the-path-and-the-bookings-hold` (State: Planning, Start: 2026-12-29, Release: 3.4.0), was not offered. The person asked why the board shows a single sprint.

The board has read every Planning, Committed and Active sprint since #4314 (`docs/plans/2026-12-19-the-board-shows-a-planned-sprint.md`). That plan kept the filter on Active sprints and named a labelled option as its own change (`[question-filter]`). This plan is that change.

- `sprintFilterOptions` (`packages/board/src/app/lib/filters.ts:151`) offers only the sprints `activeSprintCards` keeps (`filters.ts:15`), through `sprintIsActive` (`packages/domain/src/rules/sprint-shown.ts:25`).
- `activeSprintMembership` (`filters.ts:63`) builds the membership `passesSprintFilter` (`filters.ts:216`) and `withSprintCounts` read, from Active sprints only. `App.tsx:1017`, `Board.tsx:155` and `Swimlanes.tsx:143` call it. A Planning sprint added to the options alone would select no plan, because its slug has no membership entry and `passesSprintFilter` then falls back to `card.sprint`.

## Design

### Approach

- **`[decision-tabs-differ]` The two tabs read different sprints, by purpose.** The Planning tab is where a person shapes future work, so its filter offers every open sprint: a sprint that is not Closed. The Delivery tab is where a person follows work in flight, so its per-sprint chips keep every Active sprint and no other, including a sprint another team member owns. Only the `My sprint` chip narrows to the reader's own sprints, as today. The person who asked for this stated the split on 2026-12-23.
- **`[decision-shown-options]` The Planning tab's filter offers every open sprint.** `sprintFilterOptions` takes the sprints `sprintIsShown` accepts (`sprint-shown.ts:13`): Planning, Committed and Active. `board.sprints` already holds no Closed sprint, so the change is the rule the options read, not the board read.
- **`[decision-label-in-domain]` The domain decides the label.** A rule beside `sprintIsShown` in `packages/domain/src/rules/sprint-shown.ts` takes a sprint's title and state and answers the option's label: the title alone for an Active sprint, and `<title> (Planning)` or `<title> (Committed)` otherwise, for example `The path and the bookings hold (Planning)`. The label carries no start date: a sprint's `Start:` can still hold the template placeholder, and the state word is enough to tell a future sprint from the running one. The component prints the label it is given. This follows the layering rule's "every rendered state is a domain property".
- **`[decision-order]` Active sprints come first.** The options sort by state, Active, then Committed, then Planning, and by slug within a state. Today's slug order is kept within the Active group.
- **`[decision-filter-membership]` The filter's membership covers every shown sprint.** A `shownSprintMembership` beside `activeSprintMembership` builds `sprintMembershipLookup` over the shown sprints. `App.tsx`, `Board.tsx` and `Swimlanes.tsx` pass it to `withSprintCounts` and `passesSprintFilter`, so a selected Planning sprint selects the plans its file lists, and its count is right. A plan that only a Planning or Committed sprint lists counts as in a sprint, so it leaves the `No sprint` option: `No sprint` means that no option selects the plan, and every plan is found under exactly the options that list it.
- **`[decision-chips-stay]` The Delivery tab's chip row keeps Active sprints.** The per-sprint, Mine and My-sprint chips read sprints through `activeOnly` (`chip-row.ts:262`), which filters by `sprintIsActive` and by no owner. That reading is unchanged, as #4314 decided (`[question-membership]`).
- **`[decision-tiers-in-modal]` A future sprint's tiers show where they show today.** The Delivery tab's Work items list groups a selected sprint's rows under Must, Should and Could with progress, and that tab offers Active sprints only, so it is unchanged. On the Planning tab, a person reads a Planning sprint's tiers in `SprintModal`, which groups the members of any sprint by tier (`SprintModal.tsx:29`).
- **`[decision-open-is-not-closed]` An open sprint is a sprint that is not Closed.** A sprint that a person closed before its release was cut is Closed, and the board reads no Closed sprint (`sprintIsShown`). This plan does not offer it: closing a sprint is a person's decision, and the sprint reads stay as #4314 built them.
- **`[decision-tests-reverse]` Two tests of #4314 change their expectation.** `packages/board/test/unit/planned-sprints.test.ts:96` asserts that `sprintFilterOptions` offers only the Active sprint, and `:100` that the membership App, Board and Swimlanes read holds only the Active sprint. The slice rewrites both to the new answer. `:104`, the chip row over the same sprints, stays as it is and proves the Delivery tab is unchanged.

### Kept behaviour

- The Delivery tab makes one per-sprint chip for every Active sprint, whoever owns it, and none for a Planning or Committed sprint — `activeOnly`, `packages/domain/src/rules/chip-row.ts:262`, through `sprintIsActive`.
- The `My sprint` chip narrows to the sprints the reader owns — `chip-row.ts:121`.
- Sprint membership comes from the sprint file's `- [ ] [slug]` lines and excludes Deferred and bare members — `sprintMembershipLookup`, `filters.ts:34`.
- An inline-only sprint, with no file, filters by `card.sprint` — `passesSprintFilter`, `filters.ts:216`.
- A URL `?sprint=` value that matches no option is dropped — `sanitizeSelection` in `App.tsx`. A URL that names a Planning sprint now matches an option.
- The board reads no Closed sprint — `sprintIsShown`, `sprint-shown.ts:13`, through the three sprint reads #4314 changed.
- The `active/` index, `activeSprintFiles` and the release gates keep meaning Active — #4314's `[decision-active-stays]`. This plan reads no index.
- `SprintModal` prints the sprint's `phase` — `packages/board/src/app/components/SprintModal.tsx:105`.

### Open Questions

None. The interrogation of 2026-12-23 answered `[question-no-sprint]` (`[decision-filter-membership]`) and `[question-closed-unreleased]` (`[decision-open-is-not-closed]`).

## Slices

### The filter offers the planned sprint

- `feature/the-sprint-filter-offers-a-planned-sprint` — the sprint filter offers every Planning, Committed and Active sprint with a domain-decided label and order, and filters by the membership of every shown sprint; the chip row keeps Active sprints <!-- builds: sprintFilterLabel and the option order in packages/domain/src/rules/sprint-shown.ts, shownSprintMembership in filters.ts, sprintFilterOptions over shown sprints, the App, Board and Swimlanes membership callers, the TSDoc of each changed reader --> <!-- tests: tests that fail before the change. packages/domain/test: the label rule answers the title for Active and `<title> (Planning)` and `<title> (Committed)` otherwise; the order puts Active before Committed before Planning. packages/board/test/unit: sprintFilterOptions over a board with one Active and one Planning sprint offers both, Active first, the Planning one labelled with its state (fails before: one option); passesSprintFilter with shownSprintMembership and the Planning sprint selected passes a plan that only the Planning sprint lists (fails before: the plan is hidden), and the same plan fails the `No sprint` selection; the chip row over the same board still makes one chip, for the Active sprint (planned-sprints.test.ts:104 unchanged) --> → #4412

## Notes

- 2026-12-23: the person asked on the board why it shows a single sprint, after the 3.3.0 release finish. Filed as #4409. The person asked for the plan to join the next sprint, `the-path-and-the-bookings-hold` (Release 3.4.0).
