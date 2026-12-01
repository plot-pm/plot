# Sprint: The fleet runs safely alone

> The fleet runs a sprint and its release with no person repairing it by hand: every hand repair of the week of 2026-11-23 becomes code.

## Status

- **State:** Closed
- **Actual End:** 2026-12-01
- **Start:** 2026-11-27
- **End:** 2026-12-11
- **Owner:** jwloka
<!-- Optional. The version this sprint is working toward, named before it is
     cut. With it, /plot-release refuses to cut past an unfinished Must Have
     and asks about unfinished Should Haves. Without it, nothing changes. -->
- **Release:** 2.39.0

## Sprint Goal

In the week of 2026-11-23 a person repaired the fleet by hand again and again: releases that booked no plan, a slice claimed in the wrong repository, a release PR whose head every merge moved, a review left pending for nine hours, a PR that passed its CI and broke main, and flaky tests that turned main red. This sprint turns each of those repairs into code, so the fleet runs a sprint and its release alone.

### Must Have

<!-- An item is `- [ ] <description>`. A leading `[<plan-slug>]` names the plan
     it commits to, and only a plan slug is read as one: `- [ ] [#123](url) …`
     names an issue, so it is an item with no plan and is scored on its
     checkbox. Strike a reference — `~~[<plan-slug>]~~` — to mark an item that
     left the sprint; the plan's own state then says whether it was withdrawn. -->

- [x] [a-foreign-slice-is-never-claimed-here] A foreign slice is never claimed here (#3735) <!-- pr: #3740, branch: bug/a-foreign-slice-is-never-claimed-here -->
- [x] [a-release-between-two-sprints-books-its-plans] A release between two sprints books its plans (#3736) <!-- pr: #3740, branch: bug/a-release-no-sprint-names-books-its-changesets -->
- [x] [a-release-holds-merges-while-it-waits] A release holds merges while it waits <!-- pr: #3740, branch: bug/a-waiting-release-holds-merges -->
- [x] [a-launcher-change-selects-its-tests] PR CI selects the contracts that run a changed bundle <!-- pr: #3740, branch: bug/a-bundle-names-its-input-sources -->
- [x] [the-release-head-is-reviewed-before-its-scope-is-delivered] The release head is reviewed before its scope is delivered (#3752) <!-- pr: #3753, branch: bug/the-release-head-is-reviewed-while-its-scope-waits -->

### Should Have
- [x] [supersede-names-a-plan-in-another-repository] Supersede names a plan in another repository (#3710) <!-- pr: #3740, branch: feature/supersede-takes-a-foreign-successor -->
- [x] [a-stale-pending-review-is-asked-again] A stale pending review is asked again <!-- pr: #3740, branch: bug/a-held-stale-review-names-its-reason -->
- [x] [a-desk-reads-quiet-from-its-live-signals] A desk reads quiet from its live signals (#3745) <!-- pr: #3747, branch: bug/a-desk-reads-quiet-from-its-live-signals -->

<!-- add items here -->
- [x] [a-foreign-slice-reads-its-own-pr] A foreign slice reads its own PR (#3762) <!-- pr: #3763, branch: bug/a-foreign-slice-reads-its-own-pr -->
- [x] [a-merged-slice-reads-the-store-first] A merged slice reads the store first (#3769) <!-- pr: #3772, branch: bug/a-merged-slice-reads-the-store-first -->
- [x] [a-remote-board-names-its-passkey-limit] A remote board names its passkey limit (#3750) <!-- pr: #3774, branch: bug/the-approve-button-names-its-origin -->
- [x] [plots-documents-describe-the-automation-that-runs] Plot's documents describe the automation that runs (plan PR #3631) <!-- pr: #3631, branch: docs/automation-spectrum-page -->
- [x] [a-guide-leads-from-install-to-the-first-autonomous-run] A guide leads from install to the first autonomous run (plan PR #3633) <!-- pr: #3633, branch: docs/adoption-guide-page -->
- [ ] [#3634](https://github.com/plot-pm/plot/pull/3634) The `Worker bound` and `Slice max runs` comments match the code
- [ ] [#3637](https://github.com/plot-pm/plot/pull/3637) The root-entry gate lists the entries the repository root may hold
- [ ] [#3635](https://github.com/plot-pm/plot/pull/3635) The board environment documentation covers the environment and remote access
- [x] [the-helper-contracts-fit-their-limit] The helper contracts fit their limit (#3778) <!-- pr: #3779, branch: infra/a-step-limit-covers-its-bound -->
- [x] [one-button-approves-a-release] One button approves a release <!-- pr: #3800, branch: bug/one-button-approves-a-release -->
- [x] [a-merge-into-main-waits-hours] A merge into main waits hours for a settled tip while fleetd delivers (#3724) <!-- pr: #3796, branch: feature/a-merge-into-main-waits-hours-fix -->
- [x] [the-board-reads-an-operator-stop] The board reads an operator stop as a worker crash (#3725) <!-- pr: #3795, branch: bug/the-board-reads-an-operator-stop -->
- [x] [the-shipped-prose-says-slice] The shipped prose says slice (#3797) <!-- pr: #3798, branch: docs/a-gate-keeps-the-prose-on-slice -->
- [x] [a-written-gate-is-verified-where-it-runs] A written gate is verified where it runs (#3793) <!-- pr: #3799, branch: bug/a-written-gate-is-verified-where-it-runs -->
- [x] [the-skills-name-script-paths-that-exist] The skills name script paths that exist (#3794) <!-- pr: #3799, branch: bug/the-skills-name-script-paths-that-exist -->

### Could Have

<!-- add items here -->

### Deferred

<!-- Items moved here during sprint when they won't make the timebox -->

## Retrospective

### What went well

- The sprint closed on 2026-12-01, ten days before its planned end on 2026-12-11, with all 20 plans Released across 2.38.0 (PR 3755, `08f9f1faa`, 2026-11-29) and 2.39.0 (PR 3781, `f049aa88e`, 2026-12-01).
- No plan was booked by hand. The 2.38.0 finish booked one plan from the tag, and the 2.39.0 finish booked the sprint's plans and closed six issues.
- The 2.39.0 approval used the single "Approve release" button from `one-button-approves-a-release`; the 2.37.0 approval had needed a stopped fleet and three attempts.
- Panels changed designs before code: two rounds on the release hold found that it would not fire in `waiting-scope`, which led to PR 3752's plan, and round 2 on `a-merge-into-main-waits-hours` found both of its levers stale.
- A simulated second-operator run of the adoption guide found two product defects in adopting repositories (issues 3793 and 3794); both shipped in 2.39.0.

### What could improve

- Hand merges outside the fleet merged a pre-panel design (PR 3746, reverted by PR 3766) and duplicated a planned slice (PR 3765 against PR 3767). Each needed a revert, a renamed branch or a closed PR and a plan edit.
- Update comments posted under the operator's account blocked their own merges with `human-comment-open` (PRs 3634, 3635, 3637) until the operator approved them.
- fleetd stopped ticking for about 2 h 18 min overnight on 2026-11-30 with its process alive; a `--restart` recovered it, and the cause is not known.
- Two batch jobs in this session failed silently on shell syntax (zsh does not split `set -- $var`): one approved nothing for four hours, one removed two sprint items early.
- Main and a release PR went red twice from a 16-minute CI step limit with every test passing (issue 3778, fixed in this sprint).

### Action items

- Merge through the fleet or `plot-ask.mjs merge` while a plan has a slice in flight; a hand merge on GitHub skips the plan's order. Owner: jwloka.
- File an issue if fleetd stops ticking again, with `fleetd.log`, `fleetd.err` and the tick age at the time. Owner: the operator's session.
- Plan the person's run of the adoption guide (`docs/adoption-guide-person-run`, deferred) in the next sprint. Owner: jwloka and Max Albrecht.

## Notes

### Scope Changes

<!-- Log scope changes here: added/removed items, tier changes, with date and reason -->

- 2026-11-30: added issues #3793 and #3794 as Should Haves, from the simulated second-operator run of the adoption guide.
- 2026-11-29: Max Albrecht's five Shoulds (PRs 3631, 3633, 3634, 3635, 3637) have until Tuesday 2026-12-01; an item with no change by then moves to Deferred, so the sprint can close on 2026-12-11.
- 2026-11-29: added issue #3778 as a Should Have: the 16-minute limit of the helper contract tests turned main and the release PR red with no failing test.
- 2026-11-29: moved the five items of Max Albrecht (#3631, #3633, #3634, #3635, #3637) from Must to Should; all five are drafts with no change since 2026-11-21/23, so the release gate would refuse 2.39.0 on them.
- 2026-11-27: committed and started on 2026-11-27, a week early, beside plot-describes-itself, so the board shows the plans the fleet already builds. The End stays 2026-12-11.
- 2026-11-27: added issue #3752 as a Must Have: the hold plan reads readiness from the stage this issue changes.
- 2026-11-27: added issue #3750 as a Should Have, from the panel on a-release-holds-merges-while-it-waits.
- 2026-11-27: added the five Must Haves of Max Albrecht (#3631, #3633, #3634, #3635, #3637) from plot-describes-itself.
- 2026-11-27: added issue #3745 as a Should Have: the status read three working agents as quiet for 2 h.
- 2026-11-28: Added [a-foreign-slice-reads-its-own-pr] to Should — the plan for issue #3762
- 2026-11-28: Added [a-merged-slice-reads-the-store-first] to Should — the plan for issue #3769
- 2026-11-29: Added [a-remote-board-names-its-passkey-limit] to Should — the plan for issue #3750 replaces its issue item
- 2026-11-29: Added [the-helper-contracts-fit-their-limit] to Should — the plan for issue #3778 replaces its issue item
- 2026-12-01: Added [one-button-approves-a-release] to Should — approved 2026-12-01 from the operator's report of 2026-11-30
- 2026-12-01: Added [a-merge-into-main-waits-hours] to Should — approved 2026-12-01 after panel round 2
- 2026-12-01: Added [the-board-reads-an-operator-stop] to Should — approved 2026-12-01
- 2026-12-01: Added [the-shipped-prose-says-slice] to Should — approved 2026-12-01
- 2026-12-01: Added [a-written-gate-is-verified-where-it-runs] to Should — approved 2026-12-01
- 2026-12-01: Added [the-skills-name-script-paths-that-exist] to Should — approved 2026-12-01
<!-- Format: - YYYY-MM-DD: Added/Moved/Removed [slug] reason -->

<!-- Session log, decisions, links -->
