# Sprint: Plot builds axsy

> The fleet takes a change in axsy from an approved plan to a merged pull request in axsy-integrationlayer with no person repairing it.

## Status

- **State:** Active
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

- [ ] [the-bitbucket-client-sends-an-access-token] The Bitbucket client sends an access token (#3689) <!-- pr: #3699, branch: bug/the-bitbucket-client-sends-an-access-token -->
- [x] [plot-runs-in-a-bitbucket-code-repository] Plot runs in a Bitbucket code repository (#3731) <!-- pr: #3820, branch: bug/auto-deliver-refuses-a-restricted-default-branch -->
- [x] [a-free-agent-reads-as-free-on-the-snapshot] A free agent reads as free on the snapshot (#3818) <!-- pr: #3820, branch: bug/board-free-desks-unknown -->
- [x] [the-fleet-reviews-a-bitbucket-pull-request] The fleet reviews a Bitbucket pull request <!-- pr: #3858, branch: bug/bitbucket-pr-rows-carry-their-base -->
- [x] [a-stopped-release-leaves-a-record] A stopped release leaves a record (#3853) <!-- pr: #3859, branch: bug/a-board-restart-frees-a-plan-release -->
- [x] [a-commit-named-slice-delivers-unattended] A commit-named slice delivers unattended (#2781) <!-- pr: #3859, branch: bug/an-unknown-auto-deliver-hold-says-it-retries -->
- [x] [the-write-probe-runs-clean-and-backs-off] The write probe runs clean and backs off (#2778) <!-- pr: #3859, branch: bug/fleetd-backs-off-a-refused-write-probe -->

### Should Have

<!-- add items here -->

- [ ] [#3727](https://github.com/plot-pm/plot/issues/3727) A conflicting PR with no worker gets a working action
- [ ] [#3642](https://github.com/plot-pm/plot/issues/3642) The fixer does not wait 24 h on a claimed branch no desk holds
- [ ] [#3739](https://github.com/plot-pm/plot/issues/3739) The three flaky tests pass on main without a rerun
- [x] [a-fleet-implements-a-plan-from-a-planning-repository] A fleet implements a plan from a planning repository <!-- pr: #3820, branch: docs/a-code-repository-implements-a-planning-repository -->
- [ ] [#2687](https://github.com/plot-pm/plot/issues/2687) A Bitbucket plan PR's updated_on no longer counts as mergedAt
- [ ] [#2701](https://github.com/plot-pm/plot/issues/2701) A short Bitbucket head marks a PR ready
- [ ] [#2592](https://github.com/plot-pm/plot/issues/2592) A Bitbucket page-cap stop in pr-list names its real cause
- [ ] [#2842](https://github.com/plot-pm/plot/issues/2842) The PR index asks a foreign branch's cross-repo reference first
- [ ] [#2888](https://github.com/plot-pm/plot/issues/2888) The docs stop calling a bare foreign branch safe
- [x] [an-in-session-plan-approves-on-its-branch] An in-session plan approves on its branch (#2528) <!-- pr: #3824, branch: bug/an-in-session-plan-approves-on-its-branch -->
- [x] [the-gates-close-three-holes] The gates close three holes (#2582) <!-- pr: #3824, branch: bug/a-heredoc-hides-no-git-write -->
- [x] [a-person-dispatch-releases-a-refused-slice] A person's dispatch releases a refused slice (#3837) <!-- pr: #3841, branch: bug/a-person-dispatch-releases-a-refused-slice -->
- [x] [an-open-slice-pr-shows-on-the-board] An open slice PR shows on the board (#3836) <!-- pr: #3841, branch: bug/opening-a-slice-pr-records-it -->
- [x] [a-bitbucket-run-reads-what-the-repository-has] A Bitbucket run reads what the repository has <!-- pr: #3858, branch: bug/a-merged-slice-offers-no-restart -->
- [x] [a-restart-keeps-its-records] A restart keeps its records (#2806) <!-- pr: #3859, branch: bug/a-failed-restart-keeps-its-branch -->
- [ ] [a-runner-failure-costs-no-correction] A runner failure costs no correction attempt (#3876) <!-- pr: #3877, branch: bug/a-failed-run-names-its-cause -->
- [ ] [a-recorded-slice-pr-reaches-the-index-in-one-pass] A recorded slice PR reaches the index in one pass (#3879) <!-- pr: #3880, branch: bug/a-slice-row-reads-its-recorded-pr -->

### Could Have

<!-- add items here -->

- [ ] [#3729](https://github.com/plot-pm/plot/issues/3729) The release card reads release-candidate tags and an external release job
- [ ] [#3730](https://github.com/plot-pm/plot/issues/3730) A branch one plan deferred to the other is not claimed twice
- [ ] [#3726](https://github.com/plot-pm/plot/issues/3726) The bundle-drift warning says what differs and what to do
- [x] [the-fleet-controls-say-who-changed-them] The fleet controls say who changed them (#3838) <!-- pr: #3841, branch: bug/a-cap-raise-keeps-the-fleet-switches -->
- [x] [the-delivery-tab-names-the-branch-an-agent-works-on] The delivery tab names the branch an agent works on (#3839) <!-- pr: #3841, branch: bug/a-running-slice-worker-is-being-built -->

### Deferred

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
<!-- Format: - YYYY-MM-DD: Added/Moved/Removed [slug] reason -->

<!-- Session log, decisions, links -->
