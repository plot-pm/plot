# Sprint: One person, one agent

> A developer, or the agent a developer asks, goes from an existing project to a plan in Development on the board in 30 minutes, following the README.

## Status

- **State:** Closed
- **Actual End:** 2026-12-21
- **Start:** 2026-12-19
- **End:** 2026-12-28
- **Owner:** jwloka
- **Release:** 3.2.0

## Sprint Goal

Plot 3.1.0 is the planning core for one person and their coding agent. This sprint makes that true for a first-time adopter: measure the 30-minute path (`/plot-init` with the board, `/plot-idea`, `/plot-approve`, `/plot-implement`, the plan in Development on the board), fix what stops it, lock it with a test, rewrite the README and the reader docs around it, and measure it again. Release 3.2.0.

### Must Have
- [x] [one-person-one-agent-path] One person, one agent: the 30-minute path (#4288) <!-- pr: #4306, branch: bug/a-lost-passkey-can-be-replaced -->
- [x] [the-board-sorts-and-tiers-its-rows] The board sorts and tiers its rows (#4251) <!-- pr: #4342, branch: feature/the-board-orders-plans-by-age -->
- [x] [the-board-refuses-what-it-cannot-prove] The board refuses what it cannot prove (#4305) <!-- pr: #4343, branch: bug/a-lost-passkey-can-be-replaced -->
- [x] [delivery-and-the-bundle-leave-no-residue] Delivery and the bundle leave no residue (#4253) <!-- pr: #4344, branch: bug/delivery-moves-the-dated-active-link -->


### Should Have
- [x] [the-docs-say-each-thing-once] The docs say each thing once <!-- pr: #4312, branch: docs/how-plot-fits-ci-and-review -->
- [x] [the-board-shows-a-planned-sprint] The board shows a planned sprint (#4308) <!-- pr: #4309, branch: bug/the-board-shows-a-planned-sprint -->
- [x] [pr-merged-reads-only-the-asked-branch] pr-merged reads only the asked branch (#4241) <!-- pr: #4311, branch: bug/pr-merged-reads-only-the-asked-branch -->
- [x] [adopt-formal-models] Plot's protocols have formal models (#4303) <!-- pr: #4304, branch: bug/needs-design-decides-on-what-it-books -->

<!-- add items here -->

### Could Have
- [x] [reconcile-asks-no-desk-rule] The reconcile scan asks no desk rule (#4307) <!-- pr: #4310, branch: bug/reconcile-asks-no-desk-rule -->
- [x] [the-plan-header-names-its-status] The plan header names its status (#4317) <!-- pr: #4318, branch: bug/the-plan-header-names-its-status -->

<!-- add items here -->

### Deferred

<!-- Items moved here during sprint when they won't make the timebox -->

## Retrospective

<!-- Filled during /plot-sprint close: What went well / What could improve / Action items -->

## Notes

### Scope Changes

<!-- Log scope changes here: added/removed items, tier changes, with date and reason -->
<!-- Format: - YYYY-MM-DD: Added/Moved/Removed [slug] reason -->
- 2026-12-19: Started early, on the day it was planned, so the board shows it (it lists Active sprints only); the path measurement stays on 2026-12-21.
- 2026-12-19: Added [the-docs-say-each-thing-once] to Should — the docs consolidation, jwloka 2026-12-19
- 2026-12-19: Added [the-board-shows-a-planned-sprint] to Should — triage of the open tickets for the 3.2.0 sprint, 2026-12-19
- 2026-12-19: Added [pr-merged-reads-only-the-asked-branch] to Should — triage of the open tickets for the 3.2.0 sprint, 2026-12-19
- 2026-12-19: Added [reconcile-asks-no-desk-rule] to Could — triage of the open tickets for the 3.2.0 sprint, 2026-12-19
- 2026-12-19: Added [the-plan-header-names-its-status] to Could — jwloka asked for it in the 3.2.0 sprint as Could, 2026-12-19
- 2026-12-19: Added [adopt-formal-models] to Should — #4303: reproduced bugs in the public planning core, two on the single-agent path; interrogated with jwloka 2026-12-19
- 2026-12-20: Added [the-board-sorts-and-tiers-its-rows] to Must — split from the Must plan one-person-one-agent-path so its slices run in parallel; jwloka 2026-12-20
- 2026-12-20: Added [the-board-refuses-what-it-cannot-prove] to Must — split from the Must plan one-person-one-agent-path so its slices run in parallel; jwloka 2026-12-20
- 2026-12-20: Added [delivery-and-the-bundle-leave-no-residue] to Must — split from the Must plan one-person-one-agent-path so its slices run in parallel; jwloka 2026-12-20
