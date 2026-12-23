# Sprint: Path to release

> A person and their agent take a plan from Development through delivery to a release, as they did in the 30-minute path, with no stop.

## Status

- **State:** Closed
- **Actual End:** 2026-12-23
- **Start:** 2026-12-22
- **End:** 2027-01-04
- **Owner:** jwloka
- **Release:** 3.3.0

## Sprint Goal

Sprint W51 (3.2.0) made the 30-minute path hold: a person and their agent reach a plan in Development in 17m39s. This sprint covers the rest of that plan's life: the agent implements it, the person delivers it and approves the release with the passkey, and nothing stops either of them. The items come from the second path measurement, the W51 retro and the open issues of 2026-12-21.

### Must Have
- [x] [controllers-read-no-email] A controller reads no email address (#4391) <!-- pr: #4394, branch: bug/controllers-read-no-email -->
- [x] [a-merged-release-reads-released] A merged release reads Released on its card (#4392) <!-- pr: #4394, branch: bug/a-merged-release-reads-released -->
- [x] [a-blind-scan-names-its-error] A blind scan names its error (#4393) <!-- pr: #4394, branch: bug/a-blind-scan-names-its-error -->

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan
     it commits to, and only a plan slug is read as one: `- [ ] [#123](url) …`
     names an issue, so it is an item with no plan and is scored on its
     checkbox. Strike a reference — `~~[<plan-slug>]~~` — to mark an item that
     left the sprint; the plan's own state then says whether it was withdrawn. -->

### Should Have
- [x] [local-checks-read-the-definition-of-done] The local checks read the Definition of Done (#4361) <!-- pr: #4396, branch: bug/local-checks-read-the-definition-of-done -->
- [x] [a-lost-localhost-passkey-can-be-replaced] A lost localhost passkey can be replaced (#4389) <!-- pr: #4390, branch: bug/a-lost-localhost-passkey-can-be-replaced -->
- [x] [every-booking-decides-on-the-booked-plan] Every booking decides on the booked plan (#4327) <!-- pr: #4385, branch: bug/approve-decides-on-the-booked-plan -->

<!-- add items here -->

### Could Have
- [x] [the-deny-rules-match-a-script-call] The deny rules match a script call (#4339) <!-- pr: #4384, branch: bug/the-deny-rules-match-a-script-call -->

<!-- add items here -->

### Deferred

<!-- Items moved here during sprint when they won't make the timebox -->

## Retrospective

<!-- Filled during /plot-sprint close: What went well / What could improve / Action items -->

## Notes

### Scope Changes

<!-- Log scope changes here: added/removed items, tier changes, with date and reason -->
<!-- Format: - YYYY-MM-DD: Added/Moved/Removed [slug] reason -->

### Candidates

Chosen by jwloka on 2026-12-21. Each one joins its tier through `plot-sprint-member.mjs` once its plan is on `main`.

Must Have:

- `a-same-branch-plan-works-after-the-path`: plan PR #4386, issue #4362
- `the-deny-rules-match-a-script-call`: plan PR #4384, issue #4339
- `the-path-is-evaluated`: plan PR #4383
- `a-lost-localhost-passkey-can-be-replaced`: plan PR #4390, issue #4389
- Controller scripts read the person's email address: issue #4391, no plan yet
- The release cell says no open release PR after the release merged: issue #4392, no plan yet
- The board reads the git host as unreachable while gh works: issue #4393, no plan yet

Should Have:

- The local-checks command names no check in an adopting project: issue #4361, no plan yet
- `every-booking-decides-on-the-booked-plan`: plan PR #4385, issues #4327, #4328 and #4329
- `a-rerun-finishes-what-a-crash-left`: plan PR #4322
