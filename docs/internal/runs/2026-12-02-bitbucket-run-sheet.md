# Bitbucket run sheet

Ralph runs Plot's [adoption guide](../../adoption-guide.md) in `quatico/axsy-integrationlayer` in the week of 2026-12-02, from a clean install to one merged slice pull request, and saves the output of every step. The run answers six open questions of plan [`plot-runs-in-a-bitbucket-code-repository`](../../plans/2026-12-02-plot-runs-in-a-bitbucket-code-repository.md), and each failed step becomes a fix in slice `bug/fixes-from-the-bitbucket-run`. Follow the guide as written: when a step fails, record it and go on where you can, and do not repair Plot by hand.

## Before you start

Tick each box before step 1. A box you cannot tick is a finding: write it down and say whether you went on.

- [ ] Plot 2.40.0 is released. The Bitbucket checks reading (#3821), the auto-deliver refusal (#3832) and the guide's Bitbucket section (#3835) merged on 2026-12-02 and ship only from 2.40.0 on.
- [ ] The machine has no Plot state: no `~/.plot`, no `plot@plot-marketplace` in `/plugin`, no earlier clone of `axsy-integrationlayer`.
- [ ] You have not written or edited `docs/adoption-guide.md`.
- [ ] The email and an API token of a separate Atlassian account, not your own, for `BB_EMAIL` and `BB_TOKEN`.
- [ ] A Jenkins credential that reads the `axsy-integrationlayer` jobs.
- [ ] The dedicated Bitbucket account for Plot's statuses, with write access to the repository, and its name and App password, for `BITBUCKET_REVIEW_USER` and `BITBUCKET_REVIEW_APP_PASSWORD`.
- [ ] One approved plan in `axsy-integrationlayer` with a small slice nobody has started, so the fleet can build it to a merge in one session.
- [ ] Optional: admin rights on the repository, or an admin beside you, for the merge-check try in Part 2.
- [ ] A text file open to paste output into, named `bitbucket-run-<date>.md`. Head each paste with the step number and the time.

## Part 1: guide steps 1 to 6

Do each step as `docs/adoption-guide.md` writes it, in a fresh clone of `axsy-integrationlayer`. After each step, mark it passed, failed or not reached, and save what the list names.

1. **Check the machine.** Save the output of `git --version`, `command -v claude`, `node --version` and `bb auth status`. The guide names `gh auth status`, which does not apply to Bitbucket; record what you used in its place.
2. **Install the plugin.** Save the version `/plugin` lists for `plot`. It must read 2.40.0 or later.
3. **Adopt the repository.** The repository already holds a `## Plot Config` in `AGENTS.md`. Run `/plot-init` anyway and save what it proposes and what it changes. Commit nothing it rewrites in the existing config without writing down why.
4. **Run one plan by hand.** Use a docs-only plan with one slice. Save the plan's file name and its final state line. Where you skip this step, mark it not run and give the reason.
5. **Adopt and start the board.** Save the URL `/plot-board --start` prints and the output of `/plot-board --status`. Take one screenshot of the board.
6. **Decide the cost and the risk.** Save the `Slice max tokens` value you set and the OS user and machine the fleet runs as.

## Part 2: the Bitbucket section

Follow "A Bitbucket code repository" in the guide in place of steps 7 to 14. Start the fleet with `/plot-fleet --once`, then `/plot-fleet --start 1`, after the credentials are set.

1. **Credentials.** Set `BB_EMAIL`, `BB_TOKEN`, `BITBUCKET_REVIEW_USER` and `BITBUCKET_REVIEW_APP_PASSWORD`. Save where you set them (shell environment or the checkout's `.env`) and the fleetd log's `host reads:` line. Keep every secret out of the file you send back.

   Give `BB_EMAIL` and `BB_TOKEN` the separate account, never your own. One user API token allows 800 requests an hour, the fleet spent 1112 an hour on 2026-12-01, and a spent hour makes `bb` refuse that account's requests until the hour turns. Record which account the run used.
2. **The `CI` key.** Save the `CI` line of `## Plot Config` and whether Jenkins answered. Save the check word the board shows on one pull request whose CI finished: `green`, `failing`, `pending` or `checks unknown`.
3. **The `State branch` key.** Save the output of `$PLOT_SCRIPTS/plot-config.sh get "State branch"`. After the plan in Part 3 reaches Delivered, save any fleetd log line with `auto-deliver: holding`.
4. **The `plot/review` status.** After fleetd reviews the slice pull request, save the build statuses on its head commit and the account that wrote `plot/review`. Where the write fails with the App password, save the error, then try an API token for the same account and save that result.
5. **What the board shows.** Take one screenshot of the slice pull request's row and write down its check word.

**Optional merge-check try.** In the repository's settings, try to add a merge check that requires the `plot/review` build status. Save the setting's name and whether a merge is blocked without the status.

## Part 3: one slice to a merged pull request

Switch `Auto-dispatch` on, then let the fleet build the approved slice from "Before you start" without help. Note the time at each point.

1. fleetd hands the slice to an agent: save the `/plot-fleet --status` line that shows its `branch:`.
2. The agent opens the pull request: save its number and URL.
3. CI finishes on the head: save the check word the board shows.
4. fleetd writes `plot/review`: save the status and its author (Part 2, item 4).
5. The pull request merges: save who merged it and when.
6. The plan reaches Delivered: save the state line, or the fleetd line that holds the delivery.

When the run ends, copy the fleetd log, `.plot/logs/fleetd.log` (and `.plot/logs/fleetd.err` on macOS), and the budget record. From the budget record, save the requests per hour, the hour it covers, and the credential the run used. Stop the fleet with `/plot-fleet --stop`.

## What to send back

Send the run file and the logs to Jan, not through this repository. Each item answers one open question of the plan; an item you could not collect is a finding, so name it and say why.

| # | Item | Answers |
| --- | --- | --- |
| 1 | Date of the run, your name, and a statement that you did not write the guide | `question-run-person` |
| 2 | Steps 1–6 and the five Bitbucket subsections, each marked passed, failed or not reached, with its output | `question-bitbucket-checks-reading`, `question-bitbucket-state-branch`, `question-bitbucket-status-account` |
| 3 | The fleetd log of the run | the run record |
| 4 | Requests per hour from the budget record, the hour it covers, and whether `BB_EMAIL` and `BB_TOKEN` were set | `question-bitbucket-read-spend` |
| 5 | The number of the merged slice pull request in `axsy-integrationlayer` | the run record |
| 6 | The merge-check result, where you tried one | `question-bitbucket-merge-check` |

The run file goes into the blocked agent's `PLOT-BLOCKED.md` on `docs/bitbucket-person-run`, and the agent writes the dated record into the plan's Notes.
