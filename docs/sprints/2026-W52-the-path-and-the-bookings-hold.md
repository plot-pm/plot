# Sprint: The path and the bookings hold

> Plot holds its path and its bookings: the five-step path is evaluated before each release, every booking decides on the text it writes onto, and the route /plot-idea recommends keeps working after the path.

## Status

- **State:** Planning
- **Start:** 2026-12-29
- **End:** 2027-01-11
- **Owner:** jwloka
- **Release:** 3.4.0

## Sprint Goal

The 3.2.0 sprint made the one-person path work and measured it twice (`docs/internal/path-measurements/2026-12-21.md`, `2026-12-21-second.md`). Both measurements took about an hour of a person's time, and most of their findings sat in what a model does with the skills' prose. This sprint turns the measurement into evals that run before each release, fixes the booking defects the formal models' audit filed (#4327, #4328, #4329), and closes the gaps the route `/plot-idea` recommends still has after the path (#4361, #4362).

### Must Have

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan
     it commits to, and only a plan slug is read as one: `- [ ] [#123](url) …`
     names an issue, so it is an item with no plan and is scored on its
     checkbox. Strike a reference — `~~[<plan-slug>]~~` — to mark an item that
     left the sprint; the plan's own state then says whether it was withdrawn. -->

### Should Have
- [ ] [the-sprint-filter-offers-a-planned-sprint] The sprint filter offers a Planning or Committed sprint (#4409) <!-- pr: #4410, branch: feature/the-sprint-filter-offers-a-planned-sprint -->

### Could Have

### Deferred

<!-- Items moved here during sprint when they won't make the timebox -->

## Retrospective

<!-- Filled during /plot-sprint close: What went well / What could improve / Action items -->

## Notes

- 2026-12-21: scope agreed with jwloka. Must: the path evals (#4383). Should: one plan for #4327, #4328 and #4329, one plan for #4361 and #4362. Could: #4339, and the crash reruns plan (#4322). The plans join through `plot-sprint-member.mjs` once each is approved.

### Scope Changes

<!-- Log scope changes here: added/removed items, tier changes, with date and reason -->
