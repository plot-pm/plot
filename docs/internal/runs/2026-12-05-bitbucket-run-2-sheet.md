# Bitbucket run sheet, second run

The second person's run takes one slice in `quatico/axsy-integrationlayer` from an approved plan to a merged pull request with no person writing its brief, reviewing it or merging it. It is the Must of sprint `the-axsy-run-proves-unattended` (2026-12-08 to 2026-12-11), which carried it over from `plot-proves-axsy-unattended` and `plot-runs-axsy-unattended`, and answers the three open questions of plan [`plot-runs-in-a-bitbucket-code-repository`](../../plans/2026-12-02-plot-runs-in-a-bitbucket-code-repository.md). The first run's sheet is [2026-12-02-bitbucket-run-sheet.md](2026-12-02-bitbucket-run-sheet.md); its record is in that plan's Notes, "Bitbucket run 2026-12-03".

Follow the guide's section [A Bitbucket code repository](../../adoption-guide.md#a-bitbucket-code-repository) as written. When a step fails, record it and go on where you can, and do not repair Plot by hand.

## What changed since the first run

Plot 2.41.0 (2026-12-05) carries these fixes from the first run:

| First run | Now |
|---|---|
| No Bitbucket PR row carried `base`, so fleetd never reviewed or fixed a PR | Both PR readers keep `base`; the review and fixer passes log any row they drop |
| `jen` 0.4.0 read every PR as `checks unknown`, and the message named the wrong version | The guide requires `jen` 0.5.0 and names `JEN_SECRET_BACKEND=file`; the message names 0.5.0 |
| `develop` had no CI reading | The guide names `Default branch job` |
| No brief, and neither command key was named | The guide names `Implement command` and `Brief command` |
| A changeset gate the repository does not have | No changeset is asked for without `.changeset/config.json` |
| The board read `no PR yet` minutes after the PR opened | fleetd asks the host for a recorded PR within one pass; the board shows `PR #N recorded` |
| `--status` read a normal stop as `install=interrupted` and a merged slice as `failed` | A stop reads as stopped; a merged slice reads as merged and is offered no restart |
| Every request used the person's own API token | `BB_ACCESS_TOKEN` is supported, once `quatico-bb` with access-token support is installed |

Plot 2.42.0 and 2.43.0 (2026-12-07 and 2026-12-08) add these changes that touch this run:

| Before | Now |
|---|---|
| A Jenkins pipeline that loads a shared library hid the default branch's build, so `develop` read `unknown` | The shared library's checkout no longer hides the repository's own build record (#3944) |
| A default-branch read that failed, recovered and failed again logged nothing the second time | Each failed read after a recovery logs again (#2677), so Part 1 step 2's `default-branch` lines are complete |
| Each pending or failing PR re-asked the host on its own schedule | One listing answers every pending PR at most once per interval (#2605), which lowers item 7's request count |
| A booking killed mid-run blocked every later booking for the same plan | A booking removes a leftover booking worktree whose process is dead, after pinning its tip (#2741) |
| A claim release could delete a branch with an open PR while the host was throttled | A claim release reads the PR index first and pins the tip before any delete (#3909) |
| A person who had to stop the fleet acting on a PR could only act by hand | `plot-ask.mjs pr-hold <pr>` holds one PR against every merge path, and `edit-hold <branch>` keeps fleetd off a branch, until a person lifts the hold (#3946, #3978) |

## Before you start

Tick each box before step 1. A box you cannot tick is a finding: write it down and say whether you went on.

- [ ] Plot 2.43.0 or later: `/plugin` lists `plot` at 2.43.0 or later, and the Claude Code session is restarted after the update so it loads the new skills.
- [ ] `jen` 0.5.0 or later: `jen --version`.
- [ ] `bb` with access-token support, where you use an access token: `bb --version` names a release after 1.15.3. With bb 1.15.3, leave `BB_ACCESS_TOKEN` unset.
- [ ] The read credential is not your own account: a workspace or repository access token in `BB_ACCESS_TOKEN`, or the email and API token of a separate Atlassian account in `BB_EMAIL`/`BB_TOKEN`.
- [ ] The dedicated review account exists, has write access to the repository, and its name and App password are ready for `BITBUCKET_REVIEW_USER` and `BITBUCKET_REVIEW_APP_PASSWORD`.
- [ ] The `plot/state` branch exists on the remote (the first run's PR #78 deleted it on merge): `git ls-remote --heads origin plot/state`.
- [ ] One approved plan in `axsy-integrationlayer` with exactly one unstarted slice that the fleet can finish in one run, so the plan reaches Delivered within the run. Note its slug.
- [ ] An active Plot sprint in `axsy-integrationlayer` that lists that plan: fleetd merges only pull requests in an active sprint's scope (guide step 8).
- [ ] No other approved plan without a brief, or you accept that `Brief command` writes a brief for each of them (one agent run each).
- [ ] Admin rights on the repository, or an admin beside you, for the merge-check part.
- [ ] A run file `bitbucket-run-<date>.md`. Head each paste with the step and the time.

## Part 1: configure

1. **Credentials.** Set the read credential and the status credential in the main checkout's `.env` or in the environment fleetd starts with. Save the fleetd log's `host reads:` line and which credential it names. Keep every secret out of the run file.
2. **`CI`, `jen`, `Default branch job`.** Save `jen --version`, the `CI` and `Jenkins instance` lines, and the `Default branch job` line. After fleetd starts, save its `default-branch` lines: the first run logged `default-branch read skipped — CI did not answer for 'develop'` on every pass.
3. **Command keys.** Declare `Implement command` and `Brief command` (guide, "The board's command keys"). Save both lines.
4. **`State branch`.** Save the output of `$PLOT_SCRIPTS/plot-config.sh get "State branch"`.
5. **Switches.** Start the fleet with `/plot-fleet --start 1`, then switch `Auto-dispatch` and `Auto-review` on in the board's fleet controls. Save `/plot-fleet --status`.

## Part 2: hands off

From here, do nothing in the repository: no brief, no review, no merge, no restart. Watch and note the time at each point.

1. fleetd writes the slice's brief through `Brief command`: save the brief commit and its author.
2. fleetd hands the slice to an agent: save the `/plot-fleet --status` line with its `branch:`.
3. The agent opens the pull request: save its number and URL, and the time the board first shows it.
4. CI finishes on the head: save the check word the board shows.
5. fleetd reviews the pull request: save the `plot/review` build status on the head commit and the account that wrote it. If the write fails, save the error, then try an API token for the same account and save that result (`question-bitbucket-status-account`).
6. fleetd merges the pull request: save who merged it and when. A merge by a person ends the hands-off part; record why.
7. fleetd delivers the plan: save the plan's state line and the commit that booked it, and any fleetd line with `auto-deliver: holding` (`question-bitbucket-state-branch`).

If the fleet stops and waits for a person, record the board's reason and the fleetd log lines around it before you act. Each such stop is a finding. If you must stop the fleet from acting on a pull request, hold it with `$PLOT_SCRIPTS/board/plot-ask.mjs pr-hold <pr> --reason "<why>"` instead of acting on the pull request yourself, and record the hold as a stop; lift it with `pr-hold-lift <pr>`.

## Part 3: the merge check

With admin rights, add a merge check that requires the `plot/review` build status before a merge. Save the setting's name and its exact wording, then open a pull request with no `plot/review` status and record whether the merge button is blocked (`question-bitbucket-merge-check`).

## Run end

1. Stop the fleet with `/plot-fleet --stop` and save `/plot-fleet --status` after it.
2. Copy `.plot/logs/fleetd.log`, `.plot/logs/fleetd.err`, `.plot/logs/board.log`, `.plot/logs/pr-reader.log` and `~/.plot/state/budget.tsv` (with `budget.tsv.1` where it exists).
3. From the budget record, save the requests per hour, the highest rolling hour, the hour it covers, and the credential every row used.

## What to send back

Send the run file and the logs to Jan directly, not through this repository. An item you could not collect is a finding: name it and say why.

| # | Item | Answers |
|---|---|---|
| 1 | Date, your name, and a statement that you did not write the guide | the run record |
| 2 | Part 1, each step passed or failed with its output | the guide's Bitbucket section |
| 3 | Part 2, each point with its time, and every stop that needed a person | the sprint goal |
| 4 | The `plot/review` write and its account | `question-bitbucket-status-account` |
| 5 | The delivery of the plan, or the `auto-deliver: holding` line | `question-bitbucket-state-branch` |
| 6 | The merge-check setting and whether it blocked a merge | `question-bitbucket-merge-check` |
| 7 | Requests per hour, the highest rolling hour, and the credential used | the request budget |
| 8 | The fleetd log and the other logs | the run record |
