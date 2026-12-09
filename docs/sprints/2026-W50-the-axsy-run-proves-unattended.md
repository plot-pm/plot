# Sprint: The axsy run proves unattended

> A second person's Bitbucket run in axsy-integrationlayer takes one slice from an approved plan to a merged pull request with no person stepping in.

## Status

- **State:** Closed
- **Actual End:** 2026-12-09
- **Start:** 2026-12-08
- **End:** 2026-12-11
- **Owner:** jwloka
<!-- Optional. The version this sprint is working toward, named before it is
     cut. With it, /plot-release refuses to cut past an unfinished Must Have
     and asks about unfinished Should Haves. Without it, nothing changes. -->
- **Release:** 2.44.0

## Sprint Goal

`plot-proves-axsy-unattended` (closed 2026-12-08, released as 2.43.0) shipped every fix planned for the run; its Must, the second person's run in `quatico/axsy-integrationlayer`, did not happen and carries over here. The run follows `docs/runs/2026-12-05-bitbucket-run-2-sheet.md` on Plot 2.43.0.

### Must Have

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan
     it commits to, and only a plan slug is read as one: `- [ ] [#123](url) …`
     names an issue, so it is an item with no plan and is scored on its
     checkbox. Strike a reference — `~~[<plan-slug>]~~` — to mark an item that
     left the sprint; the plan's own state then says whether it was withdrawn. -->

- [x] A second person runs the Bitbucket run sheet in `quatico/axsy-integrationlayer` and the fleet takes one slice from an approved plan to a merged pull request with no person writing the brief, reviewing or merging; the run answers the open questions `question-bitbucket-state-branch`, `question-bitbucket-status-account` and `question-bitbucket-merge-check` of plan `plot-runs-in-a-bitbucket-code-repository`
- [x] [the-budget-rotates-on-bash-32] The budget rotates on bash 3.2 (#4034) <!-- pr: #4035, branch: bug/budget-rotates-on-bash-32 -->

### Should Have
- [x] [an-unticked-must-item-holds-its-sprint-open] An unticked Must item holds its sprint open (#4004) <!-- pr: #4005, branch: bug/an-unticked-must-item-holds-its-sprint-open -->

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
<!-- Format: - YYYY-MM-DD: Added/Moved/Removed [slug] reason -->

- 2026-12-08: Carried the second Bitbucket person run over from `plot-proves-axsy-unattended`, which closed with it unticked — an item with no plan, which does not hold a sprint open (issue to follow)
- 2026-12-08: Added [an-unticked-must-item-holds-its-sprint-open] to Should — #4004, a plan-less Must did not hold its sprint open; approved 2026-12-08
- 2026-12-08: Added [the-budget-rotates-on-bash-32] to Must — bash 3.2 has no BASHPID, so every host call fails after 24 h on macOS and stops a Bitbucket run; approved by jwloka 2026-12-08

<!-- Session log, decisions, links -->
