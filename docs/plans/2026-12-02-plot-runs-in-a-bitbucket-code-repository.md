# Plot runs in a Bitbucket code repository

> A person adopts the fleet and the board in a Bitbucket-hosted code repository that holds its own plans, records the run step by step, and the fixes for what the run finds land in Plot. A planning repository follows in plan `a-fleet-implements-a-plan-from-a-planning-repository`.

## Status

- **State:** Released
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
- **Started:** 2026-12-03, Jan Wloka, `bug/fixes-from-the-bitbucket-run`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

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
- [x] `[question-budget-overrun]` The measured tick spent 1112 requests an hour against an 800 ceiling. Recommended: the run records the spend per hour from the budget record, and an overrun becomes an issue with that figure. Decided 2026-12-03: the run recorded its spend from the budget record (Notes, Bitbucket run 2026-12-03). The highest rolling hour held 182 Bitbucket requests, under 800, so no overrun issue exists.
- [x] `[question-run-person]` Who runs it? Recommended: a person who did not write the guide, on a machine with no Plot state. Decided 2026-12-03: Ralph Bänziger ran it and did not write or edit `docs/adoption-guide.md`, whose git log names one other author. The machine held Plot state since 2026-11, so the guide's steps ran in a fresh clone.

Bitbucket run (each answer comes from the person's run in slice `docs/bitbucket-person-run`; `docs/adoption-guide.md` holds one `Open question:` blockquote per open box):

- [x] `[question-bitbucket-read-spend]` Does the fleet's spend stay under the 800 requests an hour of one user's API token once `BB_EMAIL` and `BB_TOKEN` are set? Yes, 2026-12-03, with one agent: the highest rolling hour held 182 Bitbucket requests (ending 15:36:59 CET), and the hour ending 16:15:14 held 167. Every request used Ralph's own Atlassian API token: through `bb` until 15:57, then as `BB_EMAIL` and `BB_TOKEN`, which then spent 42 requests in 18 minutes. The set credential ran for 18 minutes, not a full hour.
- [x] `[question-bitbucket-checks-reading]` Do the board's pull request rows read the checks that the repository's CI reports, from Jenkins or from the build statuses? Yes from Jenkins, 2026-12-03, with `jen` 0.5.0: PR #77 read `green`. With `jen` 0.4.0 every row read `checks unknown` with `checksLookup: broken`, and the build statuses did not decide, because Jenkins answered the branch map and only the sha read broke.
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

- `bug/fixes-from-the-bitbucket-run` <!-- deferred: 2026-12-04 the plans the-fleet-reviews-a-bitbucket-pull-request and a-bitbucket-run-reads-what-the-repository-has own every failed step of the run record, and all six of their slices merged (#3864, #3865, #3870, #3872, #3873, #3875); the two unsliced findings are an issue of their own --> — the fixes for each failed step of the run record that no other plan owns, each with a contract or unit test that fails before the fix <!-- waits: docs/bitbucket-person-run --> <!-- builds: the fixes the run names --> <!-- tests: one failing-first test per fixed step -->

## Notes

Created on 2026-12-02 for the sprint plot-builds-axsy.

- A build status `STOPPED` reads `unknown`, because a row's `checks` has no `cancelled` word; a `FAILED` or `INPROGRESS` status beside it still decides the row. Jenkins `ABORTED` reads `unknown` for the same reason.
- A head commit with no build status reads `unknown` with `checksSha: ''`. The `plot/review` status is not a build and never counts.

### Bitbucket run 2026-12-03

Ralph Bänziger ran the Bitbucket run sheet (`docs/runs/2026-12-02-bitbucket-run-sheet.md` at `ba4863632`) in `quatico/axsy-integrationlayer` on 2026-12-03, 14:28 to 16:20 CET, with Plot 2.40.0. He did not write the guide. The sources sit outside the repository and are cited by file and line: the run record `bitbucket-run-2026-12-03.md`, its summary `bitbucket-run-2026-12-03-report.md`, and the logs `fleetd.log`, `fleetd.err`, `board.log`, `pr-reader.log`, `budget.tsv` and `budget.tsv.1`.

Result: the fleet built one slice to a merged pull request. `feature/connector-none-adapter` of plan `platform-module` merged as PR #77 at 16:12:38 CET, and on 2026-12-03 `bb pr view 77` answered `"state": "MERGED"` into `develop`. A person wrote the brief, reviewed the PR and merged it with `bb pr merge 77 --merge --match-head-commit a81f434`. fleetd started no review. The plan did not reach Delivered, because 2 of its 3 slices are not built.

Deviations from the run sheet: the machine held `~/.plot/state` and a Plot install since 2026-11, so Part 1 ran in a fresh clone (run record line 10). No separate Atlassian account and no dedicated review account existed (lines 12, 14). The fleet started at 14:46, before the credentials were set (line 56). The `plot/state` PR #78 was opened with "close source branch" on, the `bb pr create` default, so its merge deleted `plot/state` (report, Deviations).

Steps:

- Step 1, check the machine: passed, 14:31 (run record lines 23 to 40). The default Node was v22; nvm held v26.13.1, the clone's `.nvmrc` pin. The step checks no `jen` version.
- Steps 2 to 6: ran in the clone's own Claude session, and their output is not in the run record (line 152). Neither passed nor failed is recorded. The fleet and the board ran afterwards (line 56).
- Credentials: ran. Read credential: none until 15:57, so fleetd read through `bb` with Ralph's own token (`fleetd.err` lines 2 and 6: `host reads: shell (no credentials: BB_EMAIL and BB_TOKEN are unset …`). From 15:57, `BB_EMAIL` and `BB_TOKEN` held Ralph's own token in the clone's `.env` (`fleetd.err` line 12: `host reads: in-process`). Status credential: not set, because no dedicated account existed.
- `CI`: failed, then passed. With `jen` 0.4.0 PR #77 read `checks unknown`, `checksLookup: broken`; with `jen` 0.5.0 from 15:46 it read `green` (run record lines 115 to 117). `develop` has no CI reading (`fleetd.err` lines 4 to 16).
- `State branch`: partly run. `plot-config.sh get "State branch"` echoed `plot/state`, and fleetd read the approval of `platform-module` from `plot/state` before it reached `develop` (line 99). Auto-delivery not run: the plan has unbuilt slices, so `auto-deliver: holding` was neither seen nor ruled out (`fleetd.log` holds no `auto-deliver` line).
- `plot/review`: not run. fleetd started no review (finding 1), so no `plot/review` status write was tried and the status account was not tested. `fleetd.err` line 15 holds `PR #77: plot/main success was not written (unaskable)`.
- Merge check: not run; nobody had admin rights for the try (run record line 16).
- What the board shows: failed. At 15:28 the slice row read `no PR yet` one minute after PR #77 opened with green CI (line 106); after the checks read green the board grouped the row `waiting-on-you`, "PR #77 green", with no reason (line 118).

Spend, from `budget.tsv` (rows dated 2026-12-03; `budget.tsv.1` holds 12 rows dated 2026-11-25 and none of this run): 266 Bitbucket requests from 14:22 to 16:15 CET. Per clock hour: 70 (14:00), 165 (15:00), 31 (16:00 to 16:15). The highest rolling hour held 182, ending 15:36:59, against the 800 ceiling. By caller: fleetd 202, board-server 34, the two PR readers 11, worker 8, Ralph's shell 5, other commands 6. Credential: Ralph's own Atlassian API token on every row, through `bb` until 15:57, then as `BB_EMAIL` and `BB_TOKEN`, with 42 requests from 15:57 to 16:15. The report's hour figure of 82 for 14:00 counts the 12 rows of 2026-11-25. The record misses part of the session's own `bb` calls (run record line 145).

Failed steps, for `bug/fixes-from-the-bitbucket-run`:

- `plot/review`: auto-review never starts on Bitbucket. `fleetScopeRow` (`fleet-scope.ts`) drops a row with no `base` as `base-unread` and logs nothing. 0 of 77 rows in `.git/.plot/state/index/bitbucket.json` carried `base` with either reader: `plot-host.sh` `bb_fold_mergeable_stream` ends with `jq -c 'del(.base)'`, and `bitbucket-pr-listing.ts:297` reads `const { base: _base, ...output } = folded;` (run record lines 118 and 123). The fixer runs the same scope check (line 127).
- `CI`: `plot-host.sh pr-state 77 --with-checks` answered `plot-host: pr-state — the sha read needs jen 0.4.0 or later with `api``, and `jen` 0.4.0 answers `unknown command: api`; `api` ships in 0.5.0 (run record line 116).
- `CI`: fleetd does not read the `jen` keychain, only `JEN_TOKEN` or `~/.config/jen/*.secret` (`fleetd.err` line 2: `no Jenkins credential: JEN_TOKEN is unset and …/.config/jen/keycloak-token.secret is absent or unreadable`). The run copied three keychain items to `~/.config/jen/` with mode 600 (line 79).
- `CI`: `develop` has no CI reading. The `Jenkins instance` key names the multibranch job, which has no `develop` branch (HTTP 404), so fleetd logs `default-branch read skipped — CI did not answer for 'develop'` on every pass (`fleetd.err` lines 4 to 16) and `default-branch-red` never applies (run record line 93).
- Steps 3 to 7: no brief and no dispatch. fleetd skips a slice without a brief (`fleetd.log` line 75: `auto-dispatch: skipping branch(es) with no brief on origin/main (run /plot-implement first)`). The board's `Start work` answered `no `Implement command` in Plot Config` (run record line 47). The guide and `/plot-init` name neither `Brief command` nor `Implement command`, and `Brief command` briefs every approved plan with `no-brief`, so the run removed it before it ran (line 80).
- Part 3: fleetd demanded a changeset gate the repository does not have: `owes a gate (the branch has a PR but adds no .changeset/*.md; it would land red on the changeset gate)` (`fleetd.log` line 596). The repository has no `.changeset/` directory.
- What the board shows: `no PR yet` for a slice with an open PR (run record line 106). After `/plot-fleet --stop`, `--status` read `install=interrupted` and the merged slice `feature/connector-none-adapter  failed (pid 3067)`, and the stop summary said "No PR exists yet" and offered `plot-restart-command.mjs` on the merged branch (lines 160 to 164). `skills/plot-fleet/SKILL.md` belongs to that page's owner.
- Texts: the no-brief message names `origin/main` where the default branch is `develop` (`fleetd.log` line 75). The board shows `parallel agents 3` beside `1 free` after `--start 1` (run record line 73). `pr-reader.log` holds only its first `host reads:` line and records no later change of mode (line 124).
- `State branch`: the `plot/state` PR #78 merged with "close source branch" on, the `bb pr create` default, and the merge deleted `plot/state` (report, Deviations).

Open after the run: `question-bitbucket-state-branch` (auto-delivery not reached), `question-bitbucket-status-account` (no review started, no dedicated account), `question-bitbucket-merge-check` (not tried), and `question-deliver-refusal` (the run met no restricted delivery).
