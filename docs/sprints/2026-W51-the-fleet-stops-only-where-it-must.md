# Sprint: The fleet stops only where it must

> The fleet stops for a person only where a person must decide, and every stop says who acts next.

## Status

- **State:** Planning
- **Start:** 2026-12-14
- **End:** 2026-12-18
- **Owner:** jwloka
<!-- Optional. The version this sprint is working toward, named before it is
     cut. With it, /plot-release refuses to cut past an unfinished Must Have
     and asks about unfinished Should Haves. Without it, nothing changes. -->
- **Release:** 2.45.0

## Sprint Goal

The axsy sprints made the fleet run a Bitbucket repository unattended. This week's runs still showed stops nothing acts on: spent conflict and red-CI attempts with no escalation, a merge retry with no bound, a run log 69 % of which is never read back, and gates and refusals that mislead the person who has to act. This sprint closes those, so a person is asked only where a decision is theirs. Max's amended `handoffs` plan carries the run-log repairs and the `nobody` hold once he accepts PR #3984.

### Must Have

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan
     it commits to, and only a plan slug is read as one: `- [ ] [#123](url) …`
     names an issue, so it is an item with no plan and is scored on its
     checkbox. Strike a reference — `~~[<plan-slug>]~~` — to mark an item that
     left the sprint; the plan's own state then says whether it was withdrawn. -->


### Should Have

<!-- add items here -->

### Could Have
- [ ] [jira-issue-list-reads-closed-as-issue-view-does] Jira issue-list reads closed as issue-view does (#2524) <!-- pr: #4009, branch: bug/jira-issue-list-reads-closed-as-issue-view-does -->
- [ ] [an-absent-spawn-contract-blames-no-spawner] An absent spawn contract blames no spawner (#2746) <!-- pr: #4009, branch: bug/an-absent-spawn-contract-blames-no-spawner -->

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

<!-- Session log, decisions, links -->
