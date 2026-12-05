# Sprint: Plot builds axsy

> The fleet takes a change in axsy from an approved plan to a merged pull request in axsy-integrationlayer with no person repairing it.

## Status

- **State:** Closed
- **Actual End:** 2026-12-05
- **Start:** 2026-12-01
- **End:** 2026-12-12
- **Owner:** jwloka
<!-- Optional. The version this sprint is working toward, named before it is
     cut. With it, /plot-release refuses to cut past an unfinished Must Have
     and asks about unfinished Should Haves. Without it, nothing changes. -->
- **Release:** 2.41.0

## Sprint Goal

Plot has run its own repository alone for two sprints. The factory goal needs Plot to build other software, starting with a second repository. axsy-workspace (Bitbucket, Jira tracker `AXSB2B`, `Plan PRs: never`) holds the plans, and axsy-integrationlayer holds the code. Since PR 3743 a fleet never claims a slice in another repository, so a fleet cannot yet implement a plan that lives in a planning repository. This sprint closes that gap, adopts the fleet and the board in axsy, and fixes what stops a fleet on a Bitbucket host or in a second repository.

### Must Have

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan
     it commits to, and only a plan slug is read as one: `- [ ] [#123](url) …`
     names an issue, so it is an item with no plan and is scored on its
     checkbox. Strike a reference — `~~[<plan-slug>]~~` — to mark an item that
     left the sprint; the plan's own state then says whether it was withdrawn. -->

- [x] [plot-runs-in-a-bitbucket-code-repository] Plot runs in a Bitbucket code repository (#3731) <!-- pr: #3820, branch: bug/auto-deliver-refuses-a-restricted-default-branch -->
- [x] [a-free-agent-reads-as-free-on-the-snapshot] A free agent reads as free on the snapshot (#3818) <!-- pr: #3820, branch: bug/board-free-desks-unknown -->
- [x] [the-fleet-reviews-a-bitbucket-pull-request] The fleet reviews a Bitbucket pull request <!-- pr: #3858, branch: bug/bitbucket-pr-rows-carry-their-base -->
- [x] [a-stopped-release-leaves-a-record] A stopped release leaves a record (#3853) <!-- pr: #3859, branch: bug/a-board-restart-frees-a-plan-release -->
- [x] [a-commit-named-slice-delivers-unattended] A commit-named slice delivers unattended (#2781) <!-- pr: #3859, branch: bug/an-unknown-auto-deliver-hold-says-it-retries -->
- [x] [the-write-probe-runs-clean-and-backs-off] The write probe runs clean and backs off (#2778) <!-- pr: #3859, branch: bug/fleetd-backs-off-a-refused-write-probe -->

### Should Have

<!-- add items here -->

- [x] [a-fleet-implements-a-plan-from-a-planning-repository] A fleet implements a plan from a planning repository <!-- pr: #3820, branch: docs/a-code-repository-implements-a-planning-repository -->
- [x] [an-in-session-plan-approves-on-its-branch] An in-session plan approves on its branch (#2528) <!-- pr: #3824, branch: bug/an-in-session-plan-approves-on-its-branch -->
- [x] [the-gates-close-three-holes] The gates close three holes (#2582) <!-- pr: #3824, branch: bug/a-heredoc-hides-no-git-write -->
- [x] [a-person-dispatch-releases-a-refused-slice] A person's dispatch releases a refused slice (#3837) <!-- pr: #3841, branch: bug/a-person-dispatch-releases-a-refused-slice -->
- [x] [an-open-slice-pr-shows-on-the-board] An open slice PR shows on the board (#3836) <!-- pr: #3841, branch: bug/opening-a-slice-pr-records-it -->
- [x] [a-bitbucket-run-reads-what-the-repository-has] A Bitbucket run reads what the repository has <!-- pr: #3858, branch: bug/a-merged-slice-offers-no-restart -->
- [x] [a-restart-keeps-its-records] A restart keeps its records (#2806) <!-- pr: #3859, branch: bug/a-failed-restart-keeps-its-branch -->
- [x] [a-runner-failure-costs-no-correction] A runner failure costs no correction attempt (#3876) <!-- pr: #3877, branch: bug/a-failed-run-names-its-cause -->
- [x] [a-recorded-slice-pr-reaches-the-index-in-one-pass] A recorded slice PR reaches the index in one pass (#3879) <!-- pr: #3880, branch: bug/a-slice-row-reads-its-recorded-pr -->
- [x] [a-conflicting-pr-with-no-holder-gets-the-fixer] A conflicting PR with no holder gets the fixer (#3642) <!-- pr: #3881, branch: bug/a-fresh-claim-with-no-holder-gets-the-fixer -->
- [x] [the-flaky-tests-depend-on-nothing-shared] The flaky tests depend on nothing shared (#3739) <!-- pr: #3881, branch: bug/the-gone-line-hop-test-names-what-it-saw -->
- [x] [the-bitbucket-release-chain-seeds-no-update-time] The Bitbucket release chain seeds no update time (#2687) <!-- pr: #3881, branch: bug/the-bitbucket-first-hop-seeds-no-update-time -->
- [x] [a-short-bitbucket-head-marks-a-pr-ready] A short Bitbucket head marks a PR ready (#2701) <!-- pr: #3881, branch: bug/a-short-bitbucket-head-marks-a-pr-ready -->
- [x] [a-page-cap-stop-names-its-cause] A page-cap stop names its cause (#2592) <!-- pr: #3881, branch: bug/a-page-cap-stop-names-its-cause -->
- [x] [a-foreign-branch-is-asked-of-its-own-host] A foreign branch is asked of its own host (#2842) <!-- pr: #3881, branch: bug/delivery-asks-the-foreign-reference-first -->

### Could Have

<!-- add items here -->

- [x] [the-fleet-controls-say-who-changed-them] The fleet controls say who changed them (#3838) <!-- pr: #3841, branch: bug/a-cap-raise-keeps-the-fleet-switches -->
- [x] [the-delivery-tab-names-the-branch-an-agent-works-on] The delivery tab names the branch an agent works on (#3839) <!-- pr: #3841, branch: bug/a-running-slice-worker-is-being-built -->
- [x] [a-released-version-reads-released-on-its-card] A released version reads released on its card (#3729) <!-- pr: #3881, branch: bug/a-released-version-reads-released-on-its-card -->
- [x] [a-deferred-branch-is-not-claimed-twice] A deferred branch is not claimed twice (#3730) <!-- pr: #3881, branch: bug/a-deferred-branch-is-not-claimed-twice -->
- [x] [the-bundle-drift-line-says-what-to-do] The bundle-drift line says what to do (#3726) <!-- pr: #3881, branch: bug/the-bundle-drift-line-says-what-to-do -->

### Deferred
- [ ] [the-bitbucket-client-sends-an-access-token] The Bitbucket client sends an access token (#3689) <!-- pr: #3699, branch: bug/the-bitbucket-client-sends-an-access-token -->

<!-- Items moved here during sprint when they won't make the timebox -->

## Retrospective

<!-- Filled during /plot-sprint close: What went well / What could improve / Action items -->

## Notes

### Scope Changes

<!-- Log scope changes here: added/removed items, tier changes, with date and reason -->
- 2026-12-01: started a day early so the board shows the plans the fleet already builds; added five Bitbucket and cross-repository findings from the 2026-12-01 issue sweep (#2687, #2701, #2592, #2842, #2888) as Shoulds.
- 2026-12-01: Added [an-in-session-plan-approves-on-its-branch] to Should — from the issue sweep of 2026-12-01
- 2026-12-01: Added [the-gates-close-three-holes] to Should — from the issue sweep of 2026-12-01
- 2026-12-02: Added [a-person-dispatch-releases-a-refused-slice] to Should — from the ticket triage of 2026-12-02
- 2026-12-02: Added [an-open-slice-pr-shows-on-the-board] to Should — from the ticket triage of 2026-12-02
- 2026-12-02: Added [the-fleet-controls-say-who-changed-them] to Could — from the ticket triage of 2026-12-02
- 2026-12-02: Added [the-delivery-tab-names-the-branch-an-agent-works-on] to Could — from the ticket triage of 2026-12-02
- 2026-12-03: Moved the release target from 2.40.0 to 2.41.0 — 2.40.0 shipped on 2026-12-02 with three Must and Should plans still open; the sprint stays open until 2026-12-12
- 2026-12-03: Added [the-fleet-reviews-a-bitbucket-pull-request] to Must — from the Bitbucket run of 2026-12-03
- 2026-12-03: Added [a-bitbucket-run-reads-what-the-repository-has] to Should — from the Bitbucket run of 2026-12-03
- 2026-12-04: Added [a-stopped-release-leaves-a-record] to Must — from this sprint's issues, triaged 2026-12-03
- 2026-12-04: Added [a-commit-named-slice-delivers-unattended] to Must — from this sprint's issues, triaged 2026-12-03
- 2026-12-04: Added [the-write-probe-runs-clean-and-backs-off] to Must — from this sprint's issues, triaged 2026-12-03
- 2026-12-04: Added [a-restart-keeps-its-records] to Should — from this sprint's issues, triaged 2026-12-03
- 2026-12-04: Added [a-runner-failure-costs-no-correction] to Should — from this sprint's issues, triaged 2026-12-03
- 2026-12-04: Added [a-recorded-slice-pr-reaches-the-index-in-one-pass] to Should — from the Bitbucket run of 2026-12-03 (#3879)
- 2026-12-04: Added [a-conflicting-pr-with-no-holder-gets-the-fixer] to Should — plans the sprint's issue item, from the planning of 2026-12-04
- 2026-12-04: Added [the-flaky-tests-depend-on-nothing-shared] to Should — plans the sprint's issue item, from the planning of 2026-12-04
- 2026-12-04: Added [the-bitbucket-release-chain-seeds-no-update-time] to Should — plans the sprint's issue item, from the planning of 2026-12-04
- 2026-12-04: Added [a-short-bitbucket-head-marks-a-pr-ready] to Should — plans the sprint's issue item, from the planning of 2026-12-04
- 2026-12-04: Added [a-page-cap-stop-names-its-cause] to Should — plans the sprint's issue item, from the planning of 2026-12-04
- 2026-12-04: Added [a-foreign-branch-is-asked-of-its-own-host] to Should — plans the sprint's issue item, from the planning of 2026-12-04
- 2026-12-04: Added [a-released-version-reads-released-on-its-card] to Could — plans the sprint's issue item, from the planning of 2026-12-04
- 2026-12-04: Added [a-deferred-branch-is-not-claimed-twice] to Could — plans the sprint's issue item, from the planning of 2026-12-04
- 2026-12-04: Added [the-bundle-drift-line-says-what-to-do] to Could — plans the sprint's issue item, from the planning of 2026-12-04
- 2026-12-04: Removed issue item #3642 — replaced by [a-conflicting-pr-with-no-holder-gets-the-fixer]
- 2026-12-04: Removed issue item #3727 — replaced by [a-conflicting-pr-with-no-holder-gets-the-fixer]
- 2026-12-04: Removed issue item #3739 — replaced by [the-flaky-tests-depend-on-nothing-shared]
- 2026-12-04: Removed issue item #2687 — replaced by [the-bitbucket-release-chain-seeds-no-update-time]
- 2026-12-04: Removed issue item #2701 — replaced by [a-short-bitbucket-head-marks-a-pr-ready]
- 2026-12-04: Removed issue item #2592 — replaced by [a-page-cap-stop-names-its-cause]
- 2026-12-04: Removed issue item #2842 — replaced by [a-foreign-branch-is-asked-of-its-own-host]
- 2026-12-04: Removed issue item #2888 — replaced by [a-foreign-branch-is-asked-of-its-own-host]
- 2026-12-04: Removed issue item #3729 — replaced by [a-released-version-reads-released-on-its-card]
- 2026-12-04: Removed issue item #3730 — replaced by [a-deferred-branch-is-not-claimed-twice]
- 2026-12-04: Removed issue item #3726 — replaced by [the-bundle-drift-line-says-what-to-do]
- 2026-12-05: Deferred [the-bitbucket-client-sends-an-access-token] from Must — its bb slice (quatico-solutions/agent-skills#141) merged 2026-12-05, and the Plot client slice waits for a quatico-bb release; moves to the next sprint
<!-- Format: - YYYY-MM-DD: Added/Moved/Removed [slug] reason -->

<!-- Session log, decisions, links -->
