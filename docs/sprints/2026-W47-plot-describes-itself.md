# Sprint: Plot describes itself

> Plot can take over the software development part of the operator's home automation: a second operator follows Plot's own documents to an unattended run, and that run has a spend cap and a delivery measure.

## Status

- **State:** Closed
- **Actual End:** 2026-11-29
- **Start:** 2026-11-21
- **End:** 2026-12-04
- **Owner:** eins78
<!-- Optional. The version this sprint is working toward, named before it is
     cut. With it, /plot-release refuses to cut past an unfinished Must Have
     and asks about unfinished Should Haves. Without it, nothing changes. -->
- **Release:** 2.38.0

## Sprint Goal

A reader who did not build Plot finds in Plot's own documents what the automation does. The same reader follows the documents from install to the first autonomous run without help.

The operator hands the software development part of the home automation to Plot instead of building more infrastructure for it. Two conditions come before that hand-off: a run that nobody watches has a ceiling, and the delivery is measured so that the hand-off can be judged. The research dossier "Plot as a factory" of 2026-11-20 names both (`gap-spend-cap`, `gap-delivery-metrics`).

The sprint delivers two plans. One plan makes the documents describe the automation that runs. The other plan adds a guide from install to the first autonomous run. Three smaller changes keep the claims in the documents true. The configuration comments match the code. A gate lists the entries the repository root may hold. The board environment documentation covers the environment and remote access.

### Must Have

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan
     it commits to, and only a plan slug is read as one: `- [ ] [#123](url) …`
     names an issue, so it is an item with no plan and is scored on its
     checkbox. Strike a reference — `~~[<plan-slug>]~~` — to mark an item that
     left the sprint; the plan's own state then says whether it was withdrawn. -->


### Should Have

- [x] [the-default-runner-has-a-spend-cap] The default runner has a spend cap (plan PR #3698) <!-- pr: #3698, branch: feature/the-default-runner-has-a-spend-cap -->
- [x] [delivery-is-measured-from-the-plan-files] Delivery is measured from the plan files (plan PR #3698) <!-- pr: #3698, branch: feature/delivery-is-measured-from-the-plan-files -->
- [x] [the-board-refuses-unauthenticated-remote-writes] The board refuses unauthenticated remote writes (#3311, plan PR #3699) <!-- pr: #3699, branch: bug/the-board-refuses-the-remote-write-opt-in -->
- [x] [the-bb-pause-rule-follows-bb-1-15-2] The bb pause rule follows bb 1.15.2 <!-- pr: #3716, branch: bug/the-bb-pause-rule-follows-bb-1-15-2 -->

### Could Have
- [x] [fleet-state-is-read-whole-and-from-one-home] Fleet state is read whole and from one home (#3207) <!-- pr: #3609, branch: bug/a-new-failure-on-main-starts-a-repair -->
- [x] [reports-name-their-cause-and-ci-selects-their-tests] Reports name their cause and CI selects their tests (#3160) <!-- pr: #3611, branch: bug/a-failed-sibling-tag-read-is-cannot-tell --> <!-- reconciled: released -->
- [x] [shell-scripts-refuse-a-second-mode-and-name-the-fetch] Shell scripts refuse a second mode and name the fetch (#3138) <!-- pr: #3612, branch: bug/boardctl-and-dispatch-refuse-a-second-mode -->
- [x] [github-refuses-a-merge-into-a-red-main] GitHub refuses a merge into a red main <!-- pr: #3691, branch: docs/the-repository-requires-plot-main -->

<!-- add items here -->
- [x] [fleetctl-runs-in-a-submodule-checkout] fleetctl runs in a submodule checkout (#3043, plan PR #3699) <!-- pr: #3699, branch: bug/the-repo-root-reads-core-worktree -->
- [x] [plot-init-checks-for-the-bb-cli] /plot-init checks for the bb CLI (#2533, plan PR #3699) <!-- pr: #3699, branch: bug/plot-init-proposes-the-bb-install -->
- [x] [a-refused-bb-call-writes-no-budget-row] A refused bb call writes no budget row (#3690, plan PR #3699) <!-- pr: #3699, branch: bug/a-refused-bb-call-writes-no-budget-row -->
- [x] [a-held-board-shows-the-indexed-tickets] A held board shows the indexed tickets (#3551, plan PR #3699) <!-- pr: #3699, branch: bug/a-held-board-shows-tickets-after-its-first-render -->
- [x] [the-checklist-badge-reads-the-newest-release] The checklist badge reads the newest release (#1839, plan PR #3699) <!-- pr: #3699, branch: bug/the-checklist-badge-orders-by-version -->

### Deferred
- [ ] [the-bitbucket-client-sends-an-access-token] The Bitbucket client sends an access token (#3689, plan PR #3699) <!-- pr: #3699, branch: bug/the-bitbucket-client-sends-an-access-token -->

<!-- Items moved here during sprint when they won't make the timebox -->

## Retrospective

### What went well

- Two releases shipped from this sprint: 2.37.0 (PR 3719, `a55df0f41`, 2026-11-27) and 2.38.0 (PR 3755, `08f9f1faa`, 2026-11-29). 12 of the 13 remaining items are Released; the bitbucket access-token plan stays deferred.
- The 2.38.0 finish booked its plans itself: the release-approve pass recorded 11, and the finish booked the twelfth from the tag (`a-foreign-slice-reads-its-own-pr`). For 2.37.0 all 11 were booked by hand.
- Panels caught design defects before code: two rounds on `a-release-holds-merges-while-it-waits` found that the hold would not fire in `waiting-scope`, which led to issue 3752 and its plan.

### What could improve

- The sprint goal depended on five Must Haves that did not move after 2026-11-23 (PRs 3631, 3633, 3634, 3635, 3637). They moved to `fleet-runs-safely-alone` on 2026-11-27, where they now stand as Shoulds.
- A merge outside the fleet merged a pre-panel design (PR 3746, 2026-11-28 08:46 UTC) and needed a revert (PR 3766) and a new branch name, because the wave gate reads a merged branch as merged after a revert.
- `Helper contract tests` timed out at 16 minutes with every test passing, on main (`4b7756f97`) and on release PR 3755 (issue 3778).
- The release head moved with every fleet merge, so the operator stopped the fleet for hours to approve 2.37.0, and a remote board could not take a passkey approval (issues 3750 and 3752).

### Action items

- Merge through the fleet or `plot-ask.mjs merge` while a plan is in a panel round; a hand merge on GitHub skips the round. Owner: jwloka.
- Ship `the-helper-contracts-fit-their-limit` in `fleet-runs-safely-alone`. Owner: the fleet.
- Ask Max Albrecht for a date on his five items, or move them to Deferred, before `fleet-runs-safely-alone` closes on 2026-12-11. Owner: jwloka.

## Notes

- This sprint runs on Jan's fleet alone: one supervisor per repository, because two supervisors would both dispatch, review and merge its slices. The second operator runs the guide's first autonomous run (`a-guide-leads-from-install-to-the-first-autonomous-run`) in a separate repository, not on this sprint's slices.
- Verification of delivered plans (`/plot-deliver --verify`) runs on each plan of the sprint as a trial.
- The sprint's close judges whether verification stays on.
- Start this sprint only when no other sprint is active: the fleet reads no scope while `docs/sprints/active/` holds more than one sprint.

### Scope Changes

- 2026-11-27: moved the five Must Haves of Max Albrecht (#3631, #3633, #3634, #3635, #3637) to fleet-runs-safely-alone; none was approved before the timebox.
- 2026-11-24: Deferred [the-bitbucket-client-sends-an-access-token] from Could — its bb change in quatico-solutions/agent-skills, a quatico-bb release and an upgrade on every machine come first; no plan builds that bb change yet
- 2026-11-25: Added [the-bb-pause-rule-follows-bb-1-15-2] to Should — bb 1.15.2 caps Retry-After at one day; fleetd and bb share one ledger, so Plot's pause rule must follow

<!-- Log scope changes here: added/removed items, tier changes, with date and reason -->
<!-- Format: - YYYY-MM-DD: Added/Moved/Removed [slug] reason -->
- 2026-11-26: Moved the release target from 2.37.0 to 2.38.0, so 2.37.0 ships the work already merged while the Must Haves are still open

<!-- Session log, decisions, links -->
