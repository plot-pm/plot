# Sprint: Holds and releases run clean

> A person's hold stops every merge, and a release leaves a short diff and a green `main`.

## Status

- **State:** Planning
- **Start:** 2026-12-30
- **End:** 2027-01-12
- **Owner:** jwloka
- **Release:** 3.3.3

## Sprint Goal

The 3.3.1 and 3.3.2 releases each showed the same three faults. The approve flow merges a plan PR that a person holds (#4421), so a hold stops `plot-ask.mjs merge` and not the approve merge. Each release re-indents old changelog comment blocks (#4439): `changeset version` reformats the whole changelog with prettier 2.8.8, and 77 old lines changed in 3.3.2. The Release run on the booking commit can publish the board a second time and fail with E409 (#4441). This sprint closes those three, shortens the reconcile scan that every delivery waits for (#4417, 45 min on 2026-12-24, 12 min on 2026-12-29), and decides what `/plot-init` does with the files it writes (#4416). Every item is a fix, so the target is a patch release.

### Must Have

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan
     it commits to, and only a plan slug is read as one: `- [ ] [#123](url) …`
     names an issue, so it is an item with no plan and is scored on its
     checkbox. Strike a reference — `~~[<plan-slug>]~~` — to mark an item that
     left the sprint; the plan's own state then says whether it was withdrawn. -->

- [x] [the-approve-flow-refuses-a-held-plan-pr] The approve flow refuses a held plan PR (#4421) <!-- pr: #4447, branch: bug/the-approve-flow-refuses-a-held-plan-pr -->

### Should Have

- [x] [a-release-keeps-old-changelog-lines] A release keeps old changelog lines (#4439) <!-- pr: #4449, branch: bug/a-release-keeps-old-changelog-lines -->
- [x] [the-release-run-skips-a-staged-board] The release run skips a staged board (#4441) <!-- pr: #4454, branch: bug/the-release-run-skips-a-staged-board -->
- [ ] [the-reconcile-scan-ends-in-minutes] The reconcile scan ends in minutes (#4417) <!-- pr: #4457, branch: bug/open-issues-are-read-in-one-list -->
- [ ] [init-commits-what-it-wrote] Init commits what it wrote (#4416) <!-- pr: #4459, branch: bug/init-commits-what-it-wrote -->

### Could Have

- [ ] [the-workflow-reader-names-its-refusal] The workflow reader names its refusal (#4431) <!-- pr: #4460, branch: bug/the-workflow-reader-names-its-refusal -->
- [ ] [the-path-eval-ceiling-follows-runs] The path eval's ceiling follows the run count (#4422) <!-- pr: #4463, branch: bug/the-path-eval-ceiling-follows-runs -->

### Deferred

<!-- Items moved here during sprint when they won't make the timebox -->

- [ ] [#4425](https://github.com/plot-pm/plot/issues/4425) The path eval tests a held board port — needs a decision on the `claude plugin eval` sandbox first
- [ ] [a-protected-adoption-opens-a-pr] A protected adoption opens a pull request (#4426) <!-- pr: #4465, branch: bug/a-protected-adoption-opens-a-pr -->

## Retrospective

<!-- Filled during /plot-sprint close: What went well / What could improve / Action items -->

## Notes

- 2026-12-29: tiers agreed with jwloka from the triage of the 9 open issues. Each item names its issue; the plan for it joins through `plot-sprint-member.mjs` once the plan exists.
- 2026-12-29: the Must item for #4421 now names its plan `the-approve-flow-refuses-a-held-plan-pr` (plan PR #4447); the issue line it replaces is removed.
- 2026-12-30: the Should item for #4439 now names its plan `a-release-keeps-old-changelog-lines` (plan PR #4449); the issue line it replaces is removed.
- 2026-12-30: the Should item for #4441 now names its plan `the-release-run-skips-a-staged-board` (plan PR #4454); the issue line it replaces is removed.
- 2026-12-30: the Should item for #4417 now names its plan `the-reconcile-scan-ends-in-minutes` (plan PR #4457); the issue line it replaces is removed.
- 2026-12-31: the Should item for #4416 now names its plan `init-commits-what-it-wrote` (plan PR #4459); the issue line it replaces is removed.
- 2026-12-31: the Could item for #4431 now names its plan `the-workflow-reader-names-its-refusal` (plan PR #4460); the issue line it replaces is removed.
- 2027-01-01: the Could item for #4422 now names its plan `the-path-eval-ceiling-follows-runs` (plan PR #4463); the issue line it replaces is removed.
- 2027-01-01: the Deferred item for #4426 now names its plan `a-protected-adoption-opens-a-pr` (plan PR #4465); the issue line it replaces is removed. The item stays Deferred, because its slices wait on the two slices of #4416.

### Scope Changes

<!-- Log scope changes here: added/removed items, tier changes, with date and reason -->
<!-- Format: - YYYY-MM-DD: Added/Moved/Removed [slug] reason -->

<!-- Session log, decisions, links -->
