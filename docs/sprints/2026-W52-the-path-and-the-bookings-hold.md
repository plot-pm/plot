# Sprint: The path and the bookings hold

> Plot holds its path: the five-step path is evaluated before each release, and the route /plot-idea recommends keeps working after the path.

## Status

- **State:** Closed
- **Actual End:** 2026-12-29
- **Start:** 2026-12-29
- **End:** 2027-01-11
- **Owner:** jwloka
- **Release:** 3.4.0

## Sprint Goal

The 3.2.0 sprint made the one-person path work and measured it twice (`docs/internal/path-measurements/2026-12-21.md`, `2026-12-21-second.md`). Both measurements took about an hour of a person's time, and most of their findings sat in what a model does with the skills' prose. This sprint turns the measurement into evals that run before each release (#4383), closes the gap that the route `/plot-idea` recommends still has after the path (#4362, plan PR #4386), and makes the board's Planning tab offer the next sprint (#4409).

### Must Have
- [x] [the-path-is-evaluated] The path is evaluated <!-- pr: #4383, branch: infra/each-path-step-has-an-eval -->

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan
     it commits to, and only a plan slug is read as one: `- [ ] [#123](url) …`
     names an issue, so it is an item with no plan and is scored on its
     checkbox. Strike a reference — `~~[<plan-slug>]~~` — to mark an item that
     left the sprint; the plan's own state then says whether it was withdrawn. -->

### Should Have
- [x] [the-sprint-filter-offers-a-planned-sprint] The sprint filter offers a Planning or Committed sprint (#4409) <!-- pr: #4410, branch: feature/the-sprint-filter-offers-a-planned-sprint -->
- [x] [a-same-branch-plan-works-after-the-path] A same-branch plan is read on its work branch (#4362) <!-- pr: #4386, branch: bug/a-same-branch-plan-is-read-on-its-branch -->

### Could Have
- [x] [a-rerun-finishes-what-a-crash-left] A rerun finishes what a crash left (#4303) <!-- pr: #4322, branch: bug/a-rerun-finishes-what-a-crash-left -->

### Deferred

<!-- Items moved here during sprint when they won't make the timebox -->

## Retrospective

<!-- Filled during /plot-sprint close: What went well / What could improve / Action items -->

### Metrics

- **Must-haves completed:** 1/1
- **Should-haves completed:** 2/2
- **Could-haves completed:** 1/1
- **Deferred items:** 0
- **Scope changes during sprint:** 0
- **Duration:** planned 14 days, actual 1 day

## Notes

- 2026-12-21: scope agreed with jwloka. Must: the path evals (#4383). Should: one plan for #4327, #4328 and #4329, one plan for #4361 and #4362. Could: #4339, and the crash reruns plan (#4322). The plans join through `plot-sprint-member.mjs` once each is approved.
- 2026-12-23: the booking fixes (#4327, #4328, #4329), the local checks (#4361) and the deny rules (#4339) shipped in 3.3.0 with the sprint `path-to-release`. The goal now names the path alone. Scope agreed with jwloka: Must #4383 (plan PR #4383), Should #4386 and #4409, Could #4322 (plan PR #4322).
- 2026-12-28: the four plans of this sprint shipped in 3.3.1 (release PR #4413, tag v3.3.1), not in the 3.4.0 the Release line names. 3.4.0 was not cut.

### Scope Changes

<!-- Log scope changes here: added/removed items, tier changes, with date and reason -->
