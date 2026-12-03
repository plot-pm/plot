# Plot runs in a Bitbucket code repository

> A person adopts the fleet and the board in a Bitbucket-hosted code repository that holds its own plans, records the run step by step, and the fixes for what the run finds land in Plot. A planning repository follows in plan `a-fleet-implements-a-plan-from-a-planning-repository`.

## Status

- **State:** Approved
- **Type:** feature
- **Sprint:** plot-builds-axsy
- **Issue:** #3731, #3732
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Started:** 2026-12-01, Jan Wloka, `bug/bitbucket-checks-read-build-statuses`
- **Started:** 2026-12-02, Jan Wloka, `bug/auto-deliver-refuses-a-restricted-default-branch`
- **Started:** 2026-12-02, Jan Wloka, `docs/adoption-guide-bitbucket-code-repository`
- **Started:** 2026-12-02, Jan Wloka, `docs/bitbucket-person-run`

## Changelog

- On Bitbucket, the board and fleetd read a pull request's checks from the head commit's build statuses where no Jenkins CI is declared.
- fleetd refuses to auto-deliver to a default branch that restricts pushes where no `State branch` is declared, and names the key; a failed delivery removes its temporary worktree and local branch.
- `docs/adoption-guide.md` holds the Bitbucket path for a code repository whose plans live elsewhere, checked by one dated person's run.

<!-- Board impact: yes. The Bitbucket checks reading changes what a pull request row shows. -->

## Motivation

- Plan `a-guide-leads-from-install-to-the-first-autonomous-run` (Released) deferred its slice `docs/adoption-guide-person-run` on 2026-11-30 to a later sprint. The guide's steps were run once, by an agent in a sandbox with no host, apps, ruleset, passkey or launchd (slice `docs/adoption-guide-second-operator`, PR #3792). No run exists on Bitbucket.
- Issue #3732 (open): on Bitbucket with no `CI` key every pull request reads `checks unknown`. `plot-host.sh:4760` sets `checks:"unknown"` for each row ("Bitbucket without Jenkins: checks remain unknown"). The only Bitbucket commit-status read is the `plot/review` context in `pr-review` (`plot-host.sh:4172`).
- Issue #3731 (open): on Plot 2.36.1 fleetd auto-delivered to a protected default branch with no `State branch` key; the push was refused five times, and the local branch `plot/deliver-<slug>` stayed behind.
- Plan `the-bitbucket-client-sends-an-access-token` is Approved. Its Plot slice `bug/the-bitbucket-client-sends-an-access-token` waits on `feature/bb-sends-an-access-token`, which is deferred since 2026-11-26 because it lives in `quatico-solutions/agent-skills`. Its PR there, quatico-solutions/agent-skills#141, is open since 2026-11-24, mergeable, with three green checks and no review, last updated 2026-11-25.
- The measured case is `quatico/axsy-integrationlayer`, read on 2026-12-01. Its `## Plot Config` (`AGENTS.md:67-83`) declares `CI: jenkins`, `State branch: plot/state` and a `Worker command`. Its fleetd log reads `host reads: shell (no credentials: BB_EMAIL and BB_TOKEN are unset …)`, `Jenkins reads stay on the shell: no Jenkins credential`, `account=1112/hr` on one tick against `bb`'s 800-request ceiling, and `plot/main success was not written (unaskable)` for PR #53. Its `.plot/state/default-branch.json` reads `head: unknown`.

## Design

### Approach

- **The run is the product.** A person on a second machine follows `docs/adoption-guide.md` in the measured case and records each step as passed, failed or not run with its reason. Each failure becomes a slice of this plan or an issue; the guide gains a Bitbucket section from what the run needed.
- **What Plot must provide before the run.** The Bitbucket checks reading (#3732) and the auto-deliver refusal (#3731). The measured code repository already holds its own plans (`AGENTS.md:67`, six plans, `CI: jenkins`, `State branch: plot/state`), so the run needs no plan source; the operator decided on 2026-12-02 that this plan does not wait on plan `a-fleet-implements-a-plan-from-a-planning-repository`. The run also sets the fleet's Bitbucket and Jenkins credentials, missing on 2026-12-01, when one fleetd tick spent 1112 requests per hour against bb's ceiling of 800. The `plot/review` status on Bitbucket is written by `plot-bitbucket-commit-status.mjs` with the Bitbucket credential, so no review App exists on Bitbucket; the guide says so and names the credential variables.
- **The run does not wait for the access token.** A user's API token at 800 requests an hour is the spend cap the token plan itself names; the guide records which credential the run used.

### Open Questions

- [x] `[question-checks-source]` Build statuses or Jenkins where both exist? Decided: Jenkins where `CI: jenkins` is declared and its build map answers `ok`; the head commit's build statuses otherwise, `CI: jenkins` declared and unreadable included. `CI: jenkins` with no Jenkins instance still exits 3 on `pr-list`. The board does not name which source it read: a PR row stores no source field, and adding one is outside the Checks slice.
- [ ] `[question-deliver-refusal]` Refuse or open a records pull request on a restricted default branch? Recommended: refuse and name `State branch`; a records pull request is a second write path.
- [ ] `[question-budget-overrun]` The measured tick spent 1112 requests an hour against an 800 ceiling. Recommended: the run records the spend per hour from the budget record, and an overrun becomes an issue with that figure.
- [ ] `[question-run-person]` Who runs it? Recommended: a person who did not write the guide, on a machine with no Plot state.

Bitbucket run (each answer comes from the person's run in slice `docs/bitbucket-person-run`; `docs/adoption-guide.md` holds one `Open question:` blockquote per open box):

- [ ] `[question-bitbucket-read-spend]` Does the fleet's spend stay under the 800 requests an hour of one user's API token once `BB_EMAIL` and `BB_TOKEN` are set?
- [ ] `[question-bitbucket-checks-reading]` Do the board's pull request rows read the checks that the repository's CI reports, from Jenkins or from the build statuses?
- [ ] `[question-bitbucket-state-branch]` Does fleetd auto-deliver a plan on a Bitbucket repository whose default branch restricts pushes, once `State branch: plot/state` is declared?
- [ ] `[question-bitbucket-status-account]` Does Bitbucket accept the dedicated account's App password for the status write, or does the account need an API token?
- [ ] `[question-bitbucket-merge-check]` Can a Bitbucket merge check require the `plot/review` build status before a merge, and which setting does it take?

## Slices

### Checks

- `bug/bitbucket-checks-read-build-statuses` — on Bitbucket with no readable Jenkins CI, `pr-list` and `pr-state` fold the head commit's build statuses (`SUCCESSFUL`, `FAILED`, `INPROGRESS`, `STOPPED`) into `green`, `failing`, `pending`, capped per pass as the Jenkins overlay is <!-- builds: the Bitbucket build-status checks reading --> <!-- tests: a contract test over a stubbed bb answer for each state; a row with no status reads unknown; the cap holds over 50 open rows --> → #3821

### Delivery

- `bug/auto-deliver-refuses-a-restricted-default-branch` — fleetd asks `Host.branchRestrictions` before an auto-delivery and skips it with one log line naming `State branch` where the default branch is restricted and the key is absent; a failed delivery removes its worktree and its local branch <!-- builds: the restricted-branch refusal of auto-deliver --> <!-- tests: a restricted default branch with no State branch starts no delivery and logs the key; a refused push leaves no worktree and no plot/deliver branch --> → #3832

### Guide

- `docs/adoption-guide-bitbucket-code-repository` — a Bitbucket section in `docs/adoption-guide.md`: credentials, `CI`, `State branch`, the `plot/review` status without an App, and what the board shows for each <!-- waits: bug/bitbucket-checks-read-build-statuses, bug/auto-deliver-refuses-a-restricted-default-branch --> <!-- builds: the Bitbucket section of the adoption guide --> <!-- tests: test/reconcile/adoption-guide.test.mjs passes with every key of the section known to plot-config.sh --> → #3835

### Run

- `docs/bitbucket-person-run` — a person runs the guide in the measured case from install to one merged slice pull request, and this plan's Notes hold the dated record: each step passed, failed or not run with its reason, the merged pull request, and the spend per hour <!-- waits: docs/adoption-guide-bitbucket-code-repository --> <!-- builds: the dated Bitbucket run record --> <!-- tests: the Notes hold the record; the guide's open-question count matches --> → #3857

### Fixes

- `bug/fixes-from-the-bitbucket-run` — the fixes for each failed step of the run record that no other plan owns, each with a contract or unit test that fails before the fix <!-- waits: docs/bitbucket-person-run --> <!-- builds: the fixes the run names --> <!-- tests: one failing-first test per fixed step -->

## Notes

Created on 2026-12-02 for the sprint plot-builds-axsy.

- A build status `STOPPED` reads `unknown`, because a row's `checks` has no `cancelled` word; a `FAILED` or `INPROGRESS` status beside it still decides the row. Jenkins `ABORTED` reads `unknown` for the same reason.
- A head commit with no build status reads `unknown` with `checksSha: ''`. The `plot/review` status is not a build and never counts.
