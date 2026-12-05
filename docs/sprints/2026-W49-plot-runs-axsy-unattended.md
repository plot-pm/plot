# Sprint: Plot runs axsy unattended

> The fleet takes a change in axsy-integrationlayer from an approved plan to a merged pull request with no person stepping in, and a second person's Bitbucket run proves it.

## Status

- **State:** Planning
- **Start:** 2026-12-07
- **End:** 2026-12-11
- **Owner:** jwloka
<!-- Optional. The version this sprint is working toward, named before it is
     cut. With it, /plot-release refuses to cut past an unfinished Must Have
     and asks about unfinished Should Haves. Without it, nothing changes. -->
- **Release:** 2.42.0

## Sprint Goal

`plot-builds-axsy` (closed 2026-12-05, released as 2.41.0) fixed what the first person's Bitbucket run in `quatico/axsy-integrationlayer` found on 2026-12-03: the fleet now reviews Bitbucket pull requests, reads `base` on every row, and knows a pull request it opened within one pass. In that run a person still wrote the brief, reviewed and merged. This sprint closes what still needs a person on a Bitbucket code repository and ends with a second person's run that takes one slice from an approved plan to a merged pull request unattended. The three open Bitbucket questions of plan `plot-runs-in-a-bitbucket-code-repository` (state branch, status account, merge check) are answered by that run.

### Must Have

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan
     it commits to, and only a plan slug is read as one: `- [ ] [#123](url) …`
     names an issue, so it is an item with no plan and is scored on its
     checkbox. Strike a reference — `~~[<plan-slug>]~~` — to mark an item that
     left the sprint; the plan's own state then says whether it was withdrawn. -->

- [ ] A second person runs the Bitbucket run sheet in `quatico/axsy-integrationlayer` and the fleet takes one slice from an approved plan to a merged pull request with no person writing the brief, reviewing or merging; the run answers the open questions `question-bitbucket-state-branch`, `question-bitbucket-status-account` and `question-bitbucket-merge-check` of plan `plot-runs-in-a-bitbucket-code-repository`

### Should Have

<!-- add items here -->

### Could Have

<!-- add items here -->

### Deferred

<!-- Items moved here during sprint when they won't make the timebox -->

## Retrospective

<!-- Filled during /plot-sprint close: What went well / What could improve / Action items -->

## Notes

### Scope Changes

<!-- Log scope changes here: added/removed items, tier changes, with date and reason -->
- 2026-12-05: Added the second Bitbucket person run to Must — the sprint goal's proof; an item with no plan, scored on its checkbox
<!-- Format: - YYYY-MM-DD: Added/Moved/Removed [slug] reason -->

<!-- Session log, decisions, links -->
