# Sprint: Plot proves axsy unattended

> A second person's Bitbucket run in axsy-integrationlayer takes one slice from an approved plan to a merged pull request with no person stepping in.

## Status

- **State:** Closed
- **Actual End:** 2026-12-08
- **Start:** 2026-12-07
- **End:** 2026-12-11
- **Owner:** jwloka
<!-- Optional. The version this sprint is working toward, named before it is
     cut. With it, /plot-release refuses to cut past an unfinished Must Have
     and asks about unfinished Should Haves. Without it, nothing changes. -->
- **Release:** 2.43.0

## Sprint Goal

`plot-runs-axsy-unattended` (closed 2026-12-07, released as 2.42.0) closed what still needed a person on a Bitbucket code repository: a release finish books what shipped, a Jenkins pipeline that loads a shared library no longer hides the default branch's build (#3944), and a person can hold one PR against the fleet. Its proof, the second person's run in `quatico/axsy-integrationlayer`, did not happen, so it carries over as this sprint's Must. The run follows `docs/runs/2026-12-05-bitbucket-run-2-sheet.md` on 2.42.0. Bugfixes that would stop or mislead that run are added after triage.

### Must Have

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan
     it commits to, and only a plan slug is read as one: `- [ ] [#123](url) …`
     names an issue, so it is an item with no plan and is scored on its
     checkbox. Strike a reference — `~~[<plan-slug>]~~` — to mark an item that
     left the sprint; the plan's own state then says whether it was withdrawn. -->

- [ ] A second person runs the Bitbucket run sheet in `quatico/axsy-integrationlayer` and the fleet takes one slice from an approved plan to a merged pull request with no person writing the brief, reviewing or merging; the run answers the open questions `question-bitbucket-state-branch`, `question-bitbucket-status-account` and `question-bitbucket-merge-check` of plan `plot-runs-in-a-bitbucket-code-repository`

### Should Have
- [x] [a-claim-only-release-asks-the-pr-index] A claim-only release asks the PR index (#3909) <!-- pr: #3969, branch: bug/a-claim-only-release-asks-the-pr-index -->
- [x] [a-killed-booking-frees-its-branch] A killed booking frees its branch (#2741) <!-- pr: #3969, branch: bug/a-killed-booking-frees-its-branch -->
- [x] [a-recovered-default-branch-warns-again] A recovered default branch warns again (#2677) <!-- pr: #3969, branch: bug/a-recovered-default-branch-warns-again -->
- [x] [the-pending-re-ask-costs-one-call-per-interval] The pending re-ask costs one call per interval (#2605) <!-- pr: #3969, branch: bug/the-pending-re-ask-costs-one-call-per-interval -->
- [x] [an-implement-run-restores-only-its-own-move] An implement run restores only its own move (#2539) <!-- pr: #3969, branch: bug/an-implement-run-restores-only-its-own-move -->
- [x] [a-person-amends-a-slice-in-review] A person amends a slice in review (#3978) <!-- pr: #3979, branch: bug/a-desk-edited-after-its-ending-is-left -->
- [x] [the-caret-folds-a-plan-with-an-exception] The caret folds a plan with an exception (#3985) <!-- pr: #3986, branch: bug/the-caret-folds-a-plan-with-an-exception -->
- [x] [a-branch-only-plan-carries-its-author] A branch-only plan carries its author (#3987) <!-- pr: #3988, branch: bug/a-branch-only-plan-carries-its-author -->
- [x] [the-controller-gate-passes-a-print-only-read] The controller gate passes a print-only read of a controller's script (#3967) <!-- pr: #3995, branch: bug/the-controller-gate-passes-a-print-only-read -->

<!-- add items here -->

### Could Have
- [x] [an-unreadable-released-plan-writes-no-tracker] An unreadable released plan writes no tracker (#2589) <!-- pr: #3968, branch: bug/an-unreadable-released-plan-writes-no-tracker -->
- [x] [the-checks-wait-fetches-the-base-before-a-conflict-read] The checks wait fetches the base before a conflict read (#2620) <!-- pr: #3968, branch: bug/the-checks-wait-fetches-the-base-before-a-conflict-read -->
- [x] [a-spec-restart-refuses-an-unreadable-plan] A spec restart refuses an unreadable plan (#1836) <!-- pr: #3968, branch: bug/a-spec-restart-refuses-an-unreadable-plan -->
- [x] [an-open-row-the-open-listing-drops-is-asked-by-number] An open row the open listing drops is asked by number (#3910) <!-- pr: #3996, branch: bug/an-open-row-the-open-listing-drops-is-asked-by-number -->

<!-- add items here -->

### Deferred

<!-- Items moved here during sprint when they won't make the timebox -->

## Retrospective

<!-- Filled during /plot-sprint close: What went well / What could improve / Action items -->

## Notes

### Scope Changes

<!-- Log scope changes here: added/removed items, tier changes, with date and reason -->
<!-- Format: - YYYY-MM-DD: Added/Moved/Removed [slug] reason -->

- 2026-12-07: Carried the second Bitbucket person run over from `plot-runs-axsy-unattended`, which closed with it unticked — an item with no plan, scored on its checkbox
- 2026-12-07: Added [a-person-amends-a-slice-in-review] to Should — #3978, no channel to a slice agent in review; approved 2026-12-07
- 2026-12-07: Added [the-caret-folds-a-plan-with-an-exception] to Should — #3985, a caret that shows and does nothing; approved 2026-12-07
- 2026-12-07: Added [a-branch-only-plan-carries-its-author] to Should — #3987, a branch-only plan shows no author; approved 2026-12-07
- 2026-12-07: Added [an-open-row-the-open-listing-drops-is-asked-by-number] to Could — #3910, a missed merge stays OPEN in the PR index; approved 2026-12-07
- 2026-12-07: Added [the-controller-gate-passes-a-print-only-read] to Should — #3967, the gate refuses reading a controller's script; reversal of #2706 decided by jwloka; approved 2026-12-07

<!-- Session log, decisions, links -->
