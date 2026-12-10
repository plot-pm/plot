# Sprint: The fleet stops only where it must

> The fleet stops for a person only where a person must decide, and every stop says who acts next.

## Status

- **State:** Closed
- **Actual End:** 2026-12-10
- **Start:** 2026-12-08
- **End:** 2026-12-18
- **Owner:** jwloka
<!-- Optional. The version this sprint is working toward, named before it is
     cut. With it, /plot-release refuses to cut past an unfinished Must Have
     and asks about unfinished Should Haves. Without it, nothing changes. -->
- **Release:** 2.45.0

## Sprint Goal

The axsy sprints made the fleet run a Bitbucket repository unattended. This week's runs still showed stops nothing acts on: spent conflict and red-CI attempts with no escalation, a merge retry with no bound, a run log 69 % of which is never read back, and gates and refusals that mislead the person who has to act. This sprint closes those, so a person is asked only where a decision is theirs. Max's amended `handoffs` plan carries the run-log repairs and the `nobody` hold once he accepts PR #3984.

### Must Have
- [x] [a-closed-pr-is-tried-once-per-head] A closed PR is tried once per head (#4007) <!-- pr: #4010, branch: bug/a-closed-pr-is-tried-once-per-head -->

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan
     it commits to, and only a plan slug is read as one: `- [ ] [#123](url) …`
     names an issue, so it is an item with no plan and is scored on its
     checkbox. Strike a reference — `~~[<plan-slug>]~~` — to mark an item that
     left the sprint; the plan's own state then says whether it was withdrawn. -->


### Should Have
- [x] [a-claim-release-prints-only-a-pin-it-wrote] A claim release prints only a pin it wrote (#4008) <!-- pr: #4010, branch: bug/a-claim-release-prints-only-a-pin-it-wrote -->
- [x] [the-brief-push-gate-reads-each-push-where-it-runs] The brief-push gate reads each push where it runs (#2647) <!-- pr: #4010, branch: bug/the-brief-push-gate-reads-each-push-where-it-runs -->
- [x] [the-reset-gate-refuses-a-head-move-without-hard] The reset gate refuses a HEAD move without --hard (#2632) <!-- pr: #4010, branch: bug/the-reset-gate-refuses-a-head-move-without-hard -->
- [x] [a-review-of-an-empty-change-writes-failure] A review of an empty change writes failure (#1833) <!-- pr: #4010, branch: bug/a-review-of-an-empty-change-writes-failure -->
- [x] [a-heading-slice-records-its-pr] A heading slice records its PR (#2624) <!-- pr: #4010, branch: bug/a-heading-slice-records-its-pr -->
- [x] [handoffs] Handoffs: the board shows whose turn a slice is <!-- pr: #4021, branch: feature/handoffs-nobody -->
- [x] [a-release-hold-lift-names-the-head-it-ends] A release-hold lift names the head it ends (#4020) <!-- pr: #4039, branch: bug/a-release-hold-lift-names-the-head-it-ends -->
- [x] [a-merge-into-the-base-re-asks-open-mergeability] A merge into the base re-asks open mergeability (#4033) <!-- pr: #4039, branch: bug/a-conflicting-merge-refuses-by-name -->
- [x] [a-plan-only-pr-skips-the-code-suites] A plan-only PR skips the code suites (#4048) <!-- pr: #4049, branch: bug/a-plan-only-pr-skips-the-code-suites -->
- [x] [the-slices-bar-stays-in-its-column] The slices bar stays in its column (#4081) <!-- pr: #4082, branch: bug/the-slices-bar-stays-in-its-column -->
- [x] [a-plan-only-pr-keeps-the-estate-readers] A plan-only PR keeps the estate readers (#4089) <!-- pr: #4090, branch: bug/a-plan-only-pr-keeps-the-estate-readers -->

<!-- add items here -->

### Could Have
- [x] [jira-issue-list-reads-closed-as-issue-view-does] Jira issue-list reads closed as issue-view does (#2524) <!-- pr: #4009, branch: bug/jira-issue-list-reads-closed-as-issue-view-does -->
- [x] [an-absent-spawn-contract-blames-no-spawner] An absent spawn contract blames no spawner (#2746) <!-- pr: #4009, branch: bug/an-absent-spawn-contract-blames-no-spawner -->
- [x] [a-held-pr-blocks-delivery-in-every-phase] A held PR blocks delivery in every phase (#4022) <!-- pr: #4024, branch: bug/a-held-pr-blocks-delivery-in-every-phase -->
- [x] [the-board-shows-a-review-while-it-runs] The board shows a review while it runs (#4023) <!-- pr: #4024, branch: bug/review-locks-read-as-reviewer-runs -->
- [x] [the-sprint-filter-groups-by-tier] The sprint filter groups by tier <!-- pr: #4024, branch: feature/the-delivery-tab-shows-tiers -->
- [x] [a-plan-names-its-shape-and-what-it-keeps] A plan names its shape and what it keeps <!-- pr: #4041, branch: feature/a-plan-names-its-shape-blind -->
- [x] [a-finding-gets-a-route-inside-its-sprint] A finding gets a route inside its sprint <!-- pr: #4042, branch: feature/fixer-reroutes -->
- [x] [a-sprint-ticket-joins-its-sprint] A sprint ticket joins its sprint <!-- pr: #4046, branch: feature/admission-line-receipt -->
- [x] [the-shape-gates-hold-approval] The shape gates hold approval <!-- pr: #4043, branch: feature/a-shape-disagreement-takes-the-person-arm -->
- [x] [a-cycle-plan-is-questioned-before-it-joins] A cycle plan is questioned before it joins <!-- pr: #4047, branch: feature/a-ticket-plan-routes-to-a-person -->

<!-- add items here -->

### Deferred

<!-- Items moved here during sprint when they won't make the timebox -->

## Retrospective

<!-- Filled during /plot-sprint close: What went well / What could improve / Action items -->

## Notes

### Scope Changes

<!-- Log scope changes here: added/removed items, tier changes, with date and reason -->
<!-- Format: - YYYY-MM-DD: Added/Moved/Removed [slug] reason -->

- 2026-12-08: Created from the triage of 2026-12-08; plans join as they are approved
- 2026-12-08: Added [handoffs] to Should — Max's amended handoffs plan: run-log repairs and the nobody hold; approved by jwloka 2026-12-08
- 2026-12-08: Added [a-held-pr-blocks-delivery-in-every-phase] to Could — board Could item from the operator's request of 2026-12-08; approved by jwloka
- 2026-12-08: Added [the-board-shows-a-review-while-it-runs] to Could — board Could item from the operator's request of 2026-12-08; approved by jwloka
- 2026-12-08: Added [the-sprint-filter-groups-by-tier] to Could — board Could item from the operator's request of 2026-12-08; approved by jwloka
- 2026-12-08: Added [a-release-hold-lift-names-the-head-it-ends] to Should — stops that needed a person on 2026-12-08 (#4020, #4033); approved by jwloka
- 2026-12-08: Added [a-merge-into-the-base-re-asks-open-mergeability] to Should — stops that needed a person on 2026-12-08 (#4020, #4033); approved by jwloka
- 2026-12-08: Added [a-plan-names-its-shape-and-what-it-keeps] to Could — feature-shapes step 2 (story feature-shapes), panelled twice; approved by jwloka 2026-12-08
- 2026-12-08: Added [a-finding-gets-a-route-inside-its-sprint] to Could — feature-shapes (story feature-shapes), panelled; approved by jwloka 2026-12-08
- 2026-12-08: Added [a-sprint-ticket-joins-its-sprint] to Could — feature-shapes (story feature-shapes), panelled; approved by jwloka 2026-12-08
- 2026-12-08: Added [the-shape-gates-hold-approval] to Could — feature-shapes (story feature-shapes), panelled; approved by jwloka 2026-12-08
- 2026-12-08: Added [a-cycle-plan-is-questioned-before-it-joins] to Could — feature-shapes (story feature-shapes), panelled; approved by jwloka 2026-12-08
- 2026-12-08: Added [a-plan-only-pr-skips-the-code-suites] to Should — plan PRs re-run the corpus on every push (#4048); approved by jwloka 2026-12-08
- 2026-12-09: Added [the-slices-bar-stays-in-its-column] to Should — Ralph's run: the slices bar overflows its column at desktop width (#4081); approved by jwloka 2026-12-09
- 2026-12-09: Added [a-plan-only-pr-keeps-the-estate-readers] to Should — plan-only PRs must keep the estate readers, decided by the maintainer 2026-12-09 (#4089); approved by jwloka

<!-- Session log, decisions, links -->
