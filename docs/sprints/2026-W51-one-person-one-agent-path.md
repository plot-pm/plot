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

### What Went Well

- The goal holds: the second path measurement (`docs/internal/path-measurements/2026-12-21-second.md`) reached a plan in Development in 17m39s against the 30-minute target, with one stop. #4387 fixed that stop (`plot-ask merge` refused a repository with no CI) on the same day.
- All 10 items, 4 Must, 4 Should and 2 Could, shipped in 3.2.0 on 2026-12-21, 7 days before the planned end.
- The Must plan `one-person-one-agent-path` was split on 2026-12-20 into four plans, so their slices ran in parallel. The plan itself carried 23 slices, #4319 to #4388, and all 23 merged.
- The release approval on the board merged #4316, booked the 10 plans as Released and closed this sprint in one commit (`df390c38e`).

### What Could Improve

- The first measurement stopped three times: the board did not start at `/plot-init`, and approval refused a slice with no `### ` heading. Each stop cost a person's time before a fix existed.
- The delivery of `one-person-one-agent-path` (`a620a43bf`) was pushed to `main` under the person's account, and GitHub waived the pull-request rule and both required checks. The commit landed before CI ran on it.
- The `cc-plugin-privacy` hook refused three controller calls from the agent: `plot-review`, `plot-ask merge` and `plot-deliver-command`. The person ran the delivery by hand with `!`.
- After the release merged, the boards on ani and jyn showed the approve button disabled with "no open release PR into the default branch" and no line that the release had merged. Jyn's board also reported "Fleet scan blind: the git host could not be reached" while `gh` on jyn read the PR.

### Action Items

- Find which read in the controller scripts trips the privacy hook, and let the person supply the author through an environment variable.
- Make the deliver command push through the Writer app, as `plot-push-main.sh` does, so a delivery does not bypass branch protection.
- Make the release cell say "Released" once its PR has merged, instead of the disabled approve reason.
- Find why jyn's board reads the git host as unreachable while `gh` works in the person's shell.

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
