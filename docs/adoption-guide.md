# From install to the first autonomous run

This guide lists every step from the plugin install to the first autonomous run, in the order a person performs them. Each step has a `Do:` line with the command or the settings page, and a `Check:` line that shows the step worked. The guide covers GitHub with Claude Code on macOS or Linux. Bitbucket is covered only by [the Bitbucket section](#a-bitbucket-code-repository), which one person ran on Bitbucket on 2026-12-03, from install to one merged slice pull request. Jira is out of scope, and Jenkins is covered only as that section's `CI` source. [Which stacks Plot drives](../README.md#which-stacks-plot-drives) names what Plot supports there. Windows, WSL and Cursor are out of scope. The guide is not yet run end to end by a second person: each blockquote that starts with "Open question:" marks a step that a second operator still has to prove.

> Open question: How long does the path take from install to the first autonomous run? [docs/fleet-user-test.md](fleet-user-test.md) budgets 60 to 90 minutes for a guided first fleet run on a project that has the prerequisites, and level 4 adds the Apps, the ruleset and the passkey. (`question-path-duration`)

The steps fall into two tiers, and [What runs by itself](automation-spectrum.md) defines them. That page also names which station runs by itself in each tier and the key that switches it. This guide owns only the order of the steps and their checks. [Rolling out the `plot/review` required check](review-status-rollout.md) owns the App permissions, the key resolution and the refusals, and [the plot-fleet skill](../skills/plot-fleet/SKILL.md) owns the supervisor's verbs and refusals.

## Tier one: plans and the board

This tier is [Plot without a fleet](automation-spectrum.md#plot-without-a-fleet). It needs the plugin and `/plot-init`, and no fleet process, GitHub App, key, ruleset, passkey or unit.

### Level 1: plans only

1. **Check the machine.**

   Do: confirm that `git --version` reports git 2.42 or later, that `command -v claude` answers, and that `gh auth status` answers for the repository's host. Plot's shipped scripts and bundles run on Node 22.18 or newer. The board needs Node from step 5 on: use Node 26, the major in Plot's `.nvmrc`, because dispatch and `/plot-fleet --start` in step 7 refuse any other major. From step 7 on, the machine must run launchd (macOS) or systemd (Linux). `python3` is optional.

   ```
   nvm install 26 && nvm use 26
   ```

   Check: each command answers, and `node --version` starts with `v26`.

   Person: install what is missing. Sources: [the plot-board-setup skill](../skills/plot-board-setup/SKILL.md) and [the plot-fleet skill](../skills/plot-fleet/SKILL.md), "compatibility".

2. **Install the plugin.**

   Do: in Claude Code, add the marketplace and install the plugin, as the README's [Start here](../README.md#start-here) shows.

   ```
   /plugin marketplace add plot-pm/plot
   /plugin install plot@plot-marketplace
   ```

   Check: `/plugin` lists `plot`, and its version equals the latest release tag. The marketplace installs from the tag `vX.Y.Z`. An update between the release merge and the tag push fails with "Remote branch vX.Y.Z not found" and succeeds a minute later ([RELEASING.md](../RELEASING.md)). The installed copy is the `installPath` that `~/.claude/plugins/installed_plugins.json` records, `~/.claude/plugins/cache/plot-marketplace/plot/<version>/`, and `skills/plot/scripts/plot-board-probe.sh` resolves the board artifact from it. `~/.claude/plugins/marketplaces/plot-marketplace/` is the marketplace's git checkout, which can carry unreleased commits. Plot's scripts are not on `PATH`, so the checks in steps 3, 6 and 10 name `plot-config.sh` through a shell variable that points at the installed copy. Replace `<version>` with the version `/plugin` lists:

   ```
   PLOT_SCRIPTS=~/.claude/plugins/cache/plot-marketplace/plot/<version>/skills/plot/scripts
   ```

   Person: confirm the prompts.

3. **Adopt the repository.**

   Do: run `/plot-init` in the repository root. It proposes a `## Plot Config` block and writes it with the plan skeleton. It also writes `.plot/worker-prompt.sh`, the key `Worker command: PLOT_UNATTENDED=1 plot-worker-loop.sh`, and the role definitions `.claude/agents/<role>.md`, with `.claude/settings/<role>.json` for each role that holds a `Bash` or write tool ([the plot-init skill](../skills/plot-init/SKILL.md); `composeRoleFiles` in `packages/domain/src/rules/adoption-roles.ts`).

   ```
   /plot-init
   ```

   Do: commit the files that `/plot-init` wrote and push them to the default branch. The lifecycle commands of step 4 read `origin/<default>`, so an adoption that is not pushed breaks them.

   Check: the proof that `/plot-init` prints, `$PLOT_SCRIPTS/plot-config.sh get "Plan directory" "docs/plans/"`, echoes the configured value. `.plot/worker-prompt.sh` exists. `.claude/agents/` holds `reviewer.md`, `fixer.md`, `unblocker.md` and `main-repair.md`. The JSON that the role step prints lists no entry under `gaps`.

   Person: confirm each proposal, answer the questions that the repository cannot answer, and accept or decline the offered `PreToolUse` gates.

4. **Run one plan by hand.**

   Do: write, approve, implement and deliver a small change, as the README's [Start here](../README.md#start-here) shows.

   ```
   /plot-idea
   /plot-approve
   /plot-implement
   /plot-deliver
   ```

   Two facts of the first plan are not in the template's defaults. Each branch of the plan sits under a `### <name>` heading under `## Slices`; `/plot-approve` refuses a branch under no slice heading and names the heading to add. An approval in the session (`Review: in-session`) needs the approver's handle in the `People` key, as `<handle> = <name>` pairs separated by `;`; `/plot-init` does not propose the key, and `/plot-approve` refuses a handle the key does not declare.

   Check: the plan file's state line reads Delivered, and `/plot` reports the plan as delivered.

   Person: approve the plan. No agent can do it: the board-free approve and deliver commands refuse a caller that runs with `PLOT_UNATTENDED=1`.

   > Open question: Which first plan do the guide and step 14 recommend? A small plan with one docs-only slice and no CI risk is the working guess, and no file confirms it. (`question-first-plan-example`)

### Level 2: the board

5. **Adopt and start the board.**

   Do: adopt the board once, then start it. The key `Board port` sets the port, and the default is 7777 ([the plot-board skill](../skills/plot-board/SKILL.md)).

   ```
   /plot-board-setup
   /plot-board --start
   ```

   Check: `--start` prints the URL, `/plot-board --status` answers, and the setup's own proof fetches the board's data and finds the plan's card ([the plot-board-setup skill](../skills/plot-board-setup/SKILL.md)).

   Person: confirm the proposals and open the URL.

Tier one ends here. The reader has plans and a board, and a team can stop here and still use Plot completely.

## Tier two: the fleet (operator)

This tier is [the fleet](automation-spectrum.md#the-fleet), and the operator runs it. The operator administers the repository's settings (the Apps and the ruleset), owns the machine that runs the supervisor (the keys and the unit), and opens the board on that machine to register the passkey. One person can hold all three roles. Tier two sets up the cost and risk decision, the supervisor unit, the sprint, the three GitHub Apps and their keys, the passkey and the branch ruleset. A team can stop before this tier. To stop the fleet at once, run `/plot-fleet --stop`, or switch `Auto-dispatch` off to stop new dispatches.

> Open question: Can a team split the three operator roles (repository settings, the supervisor machine, the board with the passkey) across people? (`question-operator-roles`)

### Level 3: the fleet, a person merges

6. **Decide the cost and the risk, and own the worker prompt.**

   This step comes before `/plot-fleet --start`.

   Do: open `.plot/worker-prompt.sh`. It starts `claude -p` with `--permission-mode bypassPermissions` on this machine, because a detached worker cannot answer a prompt (`skills/plot/templates/worker-prompt.sh`). Then read these four facts and decide:

   - **Cost.** With every spend key blank, which is the default, the fleet has no spend cap. Set `Slice max tokens: <tokens>` in `## Plot Config`: it caps each slice on either runner, the default `command` runner included. `Agent max spend` and `Slice max spend` add dollar caps for the SDK runner only. `Worker bound`, `Correction budget` and `Slice max runs` bound time, hand-backs and runs, not spend (`skills/plot/scripts/plot-config.sh`). No file of the repository recommends a token number, so this guide gives none.
   - **Risk.** An agent in bypass mode runs as the operator's user and can read every file that user can read. That includes the Merger and Writer App keys under `~/.config/plot/` from step 10 and any secret in the repository. The Writer App sits on the ruleset's bypass list from step 13, so its key can bypass the ruleset. Run the fleet as a separate OS user or on a separate machine.
   - **Availability.** On macOS the unit loads into the `gui/<uid>` domain, so it needs a logged-in session ([Keeping `plot-fleetd` alive](../skills/plot/units/README.md)). A machine that sleeps stops fleetd and the board until it wakes. The release approval in step 14 needs the board at `localhost`, or at a declared `https://` origin that holds its own passkey.
   - **Stop.** `/plot-fleet --stop` stops the fleet, and `Auto-dispatch` off stops new dispatches.

   Check: `$PLOT_SCRIPTS/plot-config.sh get "Slice max tokens"` echoes the value the operator chose. The worker prompt says what the operator wants an agent to be told. Where the operator uses plugins that fleet agents must not start, the key `Agent settings` names a settings file that turns them off. The operator has chosen the user and the machine that run the fleet.

   Person: decide to accept bypass mode on this user and machine, and choose the spend cap. Nobody else can decide this.

   > Open question: What does the first run cost, and which `Slice max tokens` value should a new operator set? `skills/plot/scripts/plot-config.sh` documents `Slice max tokens` for either runner and `Agent max spend` and `Slice max spend` for the SDK runner, and Plot's own configuration sets none of the three. How does an operator whose agents run through `Worker command` read the spend? (`question-first-run-cost`)

7. **Start the fleet.**

   Do: tick once, which installs nothing; then install the unit and start three agents; then read the status ([the plot-fleet skill](../skills/plot-fleet/SKILL.md), "Steps"). On Linux, `sudo loginctl enable-linger "$USER"` keeps the supervisor alive after logout ([Keeping `plot-fleetd` alive](../skills/plot/units/README.md)).

   ```
   /plot-fleet --once
   /plot-fleet --start 3
   /plot-fleet --status
   ```

   Check: `--once` prints a `plot-fleetd tick agents=… held=…` line, and `--status` exits 0. On macOS, `launchctl print "gui/$(id -u)/com.plot-pm.fleetd"` shows the unit and `tail -f .plot/logs/fleetd.log` shows ticks. On Linux, `systemctl --user status plot-fleetd` shows the unit and `journalctl --user -u plot-fleetd -f` shows ticks.

   Person: read any refusal to the end, because each of the five refusals names its repair. On Linux, run the one `sudo` command.

   Do: switch on dispatch. Set `Auto-dispatch` on in the board's fleet controls, or seed `Auto-dispatch: true` in `## Plot Config`. The default is off, and `Parallel agents` defaults to 3 (`packages/fleet/src/shared/fleet-settings-store.ts`). The board's switch is stored in `.plot/state/fleet-controls.json`.

   Check: the next tick hands an eligible slice of an approved plan to a free agent, and `/plot-fleet --status` shows an agent with a `branch:`.

   Person: approve a plan to give the fleet something to do.

   > Open question: Can two machines run fleetd on one repository? The `Agent registry` key names an absolute path on one machine, and `Fleet label` separates two checkouts on one machine. No document says what two machines do. Do both merge? (`question-two-machines-one-fleet`)

   > Open question: After `/plugin update`, does the installed unit still start a fleetd that exists? The unit bakes an absolute path into the plugin copy, which carries the version, and an installed unit does not update itself ([the plot-fleet skill](../skills/plot-fleet/SKILL.md), "Read the refusal"). (`question-unit-after-plugin-update`)

   > Open question: Does the systemd path work end to end? CI asserts only that the units fill and parse ([the plot-fleet README](../skills/plot-fleet/README.md)). (`question-linux-end-to-end`)

Level 3 ends here. The fleet works, and a person reviews and merges every pull request. A team can stop here before it creates any App.

### Level 4: the full loop

8. **Create the sprint that scopes the merge.**

   Do: create the sprint, add each approved plan, commit the scope and start the sprint ([the plot-sprint skill](../skills/plot-sprint/SKILL.md), the usage table). A repository whose tracker is not Plot needs `Sprint owner: plot` in `## Plot Config` first.

   ```
   /plot-sprint <slug>: <goal>
   /plot-sprint <slug> add
   /plot-sprint <slug> commit
   /plot-sprint <slug> start
   ```

   Before the commit, set the sprint file's `Start:` and `End:` lines to real dates, because the template ships `YYYY-MM-DD`. Also set its `Release:` line, which the template ships commented out: `/plot-sprint <slug> commit` refuses a sprint that names no release.

   Check: `docs/sprints/active/` holds exactly one file.

   Person: choose the scope. A commit named `sprint: scope change` moves it later. The sprint scopes the merge and the release. Review acts on every open pull request into the default branch, inside the sprint or not, and fleetd dispatches an approved plan outside the sprint as before ([What runs by itself](automation-spectrum.md#the-two-global-levers), "Scope").

9. **Create the three GitHub Apps.**

   Do: for each of the Review, Writer and Merger Apps, open GitHub's settings (Developer settings, GitHub Apps, New GitHub App). Set the permissions that the rollout page names in [One-time setup](review-status-rollout.md#one-time-setup-for-a-repository-adopting-the-gate) for the Review App and in [Setting up the Writer App and the Merger App](review-status-rollout.md#setting-up-the-writer-app-and-the-merger-app) for the other two. Clear the webhook, and install each App on this repository only.

   Check: each App's installation page lists this repository, and the Merger App's id differs from the Writer App's.

   Person: all of it.

   > Open question: What does GitHub's "New GitHub App" form need besides the permissions and no webhook? The rollout page gives permissions only. The homepage URL and the "Where can this App be installed" choice are not stated. (`question-app-form-fields`)

   > Open question: Can a personal account own the Apps for an organization's repository, and who must install them? (`question-app-owner`)

10. **Store the keys and record the ids.**

    Do: for each App, generate a private key in the App's settings. Save it as `~/.config/plot/plot-<role>.<app id>.private-key.pem`, where `<role>` is `review`, `writer` or `merger`, and run `chmod 600` on it. Add `Review app: <app id>`, `Writer app: <app id>` and `Merger app: <app id>` to `## Plot Config`, each as a bold list item like the other keys. Add `Merge checks: <the CI job that aggregates your required checks>`. The rollout page owns the key resolution and its refusals ([One-time setup](review-status-rollout.md#one-time-setup-for-a-repository-adopting-the-gate), step 3).

    ```
    /plot-fleet --restart
    ```

    Check: after the restart, read the supervisor's log (macOS: `.plot/logs/fleetd.log` and `.plot/logs/fleetd.err`; Linux: `journalctl --user -u plot-fleetd`). No line `App key '…' is not usable` appears. This check does not prove the keys: a key file that holds no key can leave the log without that line, and only step 11 proves each key.

    Person: keep every key outside the repository.

    > Open question: Does a repository need the Writer App, or is `State branch: plot/state` enough when the default branch is protected? [The plot-init skill](../skills/plot-init/SKILL.md) offers `State branch` where the default branch restricts pushes, and [the rollout page](review-status-rollout.md#setting-up-the-writer-app-and-the-merger-app) calls the Writer App the one that legitimately bypasses branch protection. Which one does a new adopter choose, and can both exist? (`question-writer-app-or-state-branch`)

11. **Prove each App before gating anything.**

    Do, in this order, on scratch work: (a) run `plot-review.mjs <pr>` on a scratch pull request and read the `plot/review` status on its head; (b) run `/plot-approve` on a scratch plan and read the author of the new commit on the default branch; (c) merge a scratch pull request through the normal path and read its merged-by field. The rollout page names each proof ([One-time setup](review-status-rollout.md#one-time-setup-for-a-repository-adopting-the-gate), step 4, and [Setting up the Writer App and the Merger App](review-status-rollout.md#setting-up-the-writer-app-and-the-merger-app), step 4 of each App).

    Check: the status author is `<review-app-slug>[bot]`, the pushed commit's author is `<writer-app-slug>[bot]`, and the merge shows `<merger-app-slug>[bot]`. With no Writer key, `/plot-approve` pushes as the ambient git identity and prints a line that says so.

    Person: run the three proofs and read the three identities.

12. **Switch on review, prove the two status writers, and register the passkey.**

    This step comes before the ruleset in step 13. A required status with no running writer "blocks merges it was meant to admit" ([One-time setup](review-status-rollout.md#one-time-setup-for-a-repository-adopting-the-gate), steps 5 and 6, and [Rollout order](review-status-rollout.md#rollout-order)).

    Do: set `Auto-review` on, with the board's switch or `Auto-review: true` in `## Plot Config`. With `Auto-review` off, fleetd's release step logs `skipped: auto-review-off` and writes no `plot/review` on the release head (`packages/fleet/src/shared/release-tick.ts`). fleetd also writes the `plot/main` status on every open pull request into the default branch on each pass, as the Review App, and no key switches it ([The `plot/main` check](review-status-rollout.md#the-plotmain-check); `packages/fleet/src/shared/auto-main-status.ts`).

    Do: open the board at `http://localhost:<port>`, not at `127.0.0.1`, or at an `https://` origin that `PLOT_BOARD_ORIGINS` declares and that registered its own passkey with an enrolment code from the local board. Open the settings view, press "Register" on the passkey line, and confirm with the platform authenticator (`packages/domain/src/rules/passkey-settings.ts`). On any other origin the board disables every passkey control and names the limit.

    Check: the settings line reads "Passkey registered on" and a time. A slice pull request in the sprint's scope gets a `plot/review` status after CI turns green on its head. The release pull request (a `changeset-release/` branch) carries a `plot/review` status on its head, which fleetd writes also while the sprint still holds an undelivered plan. Every open pull request into the default branch carries a `plot/main` status authored by `<review-app-slug>[bot]`. Where no release pull request is open yet, step 13 waits until the first one carries the status.

    Person: the authenticator prompt, and the choice to let the fleet review.

    > Open question: Does each operator need their own key file and their own passkey? The key path is per user, and `.plot/state/passkey.json` is machine-local, so a second machine registers its own passkey. Can one App hold several private keys at once? (`question-per-operator-key-and-passkey`)

13. **Add the branch ruleset, last.**

    Do this only after step 12 has shown a `plot/review` status on a slice pull request and on the release pull request, and a `plot/main` status on every open pull request into the default branch.

    Do: in the repository's Settings, Rules, Rulesets, New branch ruleset, target the default branch. Require a pull request. Require the status checks `plot/review` and `plot/main`, both pinned to the Review App, and the repository's own CI check. Block deletion and non-fast-forward. Add the repository admin role, for break-glass merges ([One-time setup](review-status-rollout.md#one-time-setup-for-a-repository-adopting-the-gate), step 7), and the Writer App to the bypass list. Do not add the Merger App or the Review App to the bypass list: a bypass-listed Merger App repeats incident #1730, a pull request merged four seconds after it opened with no `validate` run and no `plot/review` status ([Setting up the Writer App and the Merger App](review-status-rollout.md#setting-up-the-writer-app-and-the-merger-app)). Then set `Review required since: <the ISO date of this step>` in `## Plot Config`.

    The required check `plot/main` is a person's addition: only a person with admin rights can make the setting, and fleetd's status holds nothing until the ruleset requires it ([The `plot/main` check](review-status-rollout.md#the-plotmain-check)). A commit status does not expire, so a fleetd that stops while main is red leaves every open pull request with a failing `plot/main` ([A stopped fleetd](review-status-rollout.md#a-stopped-fleetd)). The undo is to delete `plot/main` from the required checks ([Removing the check](review-status-rollout.md#removing-the-check)).

    Check: read the rules back with `gh api repos/<owner>/<repo>/rulesets`. Open a scratch pull request with green CI and no `plot/review` status, and confirm that the merge button stays blocked. `/plot-reconcile` reports no unexplained bypass in its section 20a ([the bypass-detection report](review-status-rollout.md#plot-reconciles-bypass-detection-report)).

    Person: all of it.

    > Open question: What are the exact settings-page steps and labels for the ruleset, and how does an operator read the rules back? The guide gives the rules of Plot's own ruleset and reads them back with `gh api repos/<owner>/<repo>/rulesets`, a read that no Plot document names. (`question-ruleset-steps`)

14. **Let the fleet run one plan to the release.**

    Do: approve a small plan, add it to the sprint with `/plot-sprint <slug> add`, and watch the board.

    Check, in order: a slice pull request opens; CI turns green; `plot/review` turns `success`; the Merger App merges the pull request, and the run log `.plot/state/run-log.tsv` records a `merge` line with the outcome `merged as app`; the plan reaches Delivered; fleetd reviews the release pull request's head, and when every plan of the sprint is Delivered it sends one notice where `Notify command` is set; the plan reads Released after the release merges.

    Person: where other merges into the default branch must wait, press "Hold merges, I am approving now" on the board, which holds them for at most `Checks wait`. `Release hold: auto` lets fleetd hold on its own, and it is off by default. Approve the release with the board's passkey approval (`packages/board/src/app/components/ReleaseApprove.tsx`), or merge the release pull request with `gh pr merge` after `validate` is green ([RELEASING.md](../RELEASING.md)). After the merge, the release finish books the sprint's plans as Released. Where no sprint names the version, it books the plans that the release's changesets and its tag name. The Delivery tab's "Book as Released" button repeats the finish for a plan it missed. Answer an escalated question: an `ESCALATE:` line from the unblocker, or a `PLOT-BLOCKED` marker.

    > Open question: How does a second or a headless machine approve a release? Release approval verifies a passkey against `localhost` or against a declared `https://` origin that registered its own passkey with an enrolment code, and registration needs a platform authenticator. The documented alternatives are an SSH tunnel to the board's port and `gh pr merge` on the release pull request ([RELEASING.md](../RELEASING.md)). Does the enrolment route work from a second operator's machine? (`question-headless-release-approval`)

    > Open question: Which route approves a release in a repository that uses no changesets? `release-approve` merges only a pull request from a `changeset-release/` branch (`packages/domain/src/rules/release-branch.ts`, `packages/domain/src/workflows/release-approve.ts`). (`question-release-approval-without-changesets`)

    > Open question: Which identity does the merge of a passkey approval run as, the person's or the Merger App's? (`question-approval-merge-identity`)

## Back to a person

`/plot-fleet --stop` stops the fleet. Removing the `Merger app` line makes the merge a person's act on GitHub, and fleetd then holds `merger-app-missing`. Removing a plan from the active sprint takes it out of scope. [The two global levers](automation-spectrum.md#the-two-global-levers) name what each lever stops.

## A Bitbucket code repository

One person ran this section on Bitbucket on 2026-12-03, from install to one merged slice pull request: the fleet built the slice, and a person wrote its brief, reviewed the pull request and merged it. Each `Open question:` blockquote in it marks a step that the run did not reach. It covers a Bitbucket-hosted code repository whose plans live in the same repository. Do steps 1 to 6 as written, step 6's cost and risk included where the agents run through `Worker command`. Then follow this section in place of steps 7 to 14, which name GitHub Apps, a GitHub ruleset and GitHub statuses. Step 7's `/plot-fleet --once` and `/plot-fleet --status` start and read the fleet here too, after the credentials below are set.

### Credentials

Do: set two credentials, in the environment fleetd starts with or in the main checkout's `.env`.

- **The read credential.** fleetd's Bitbucket client (`packages/domain/src/adapters/host/bitbucket-api.ts`) reads `BB_EMAIL` and `BB_TOKEN`, an Atlassian account's email and its API token. With neither set, fleetd reads through the shell and its log says so: `host reads: shell (no credentials: …)`. A user's API token allows 800 requests an hour, and `bb` refuses a request above that ceiling until the hour turns. Plan `the-bitbucket-client-sends-an-access-token` is not delivered, so an access token is not a credential this client sends.
- **The status credential.** `skills/plot/scripts/plot-bitbucket-commit-status.ts` reads `BITBUCKET_REVIEW_USER` and `BITBUCKET_REVIEW_APP_PASSWORD`, a dedicated account's name and its App password, or its email and an Atlassian API token. Where neither is set, it writes the status as the operator with the read credential above, says so on stderr and ends the status's description with `(operator account)`, so a team with no second account still gets fleet review. `Review identity: separate` in the Plot Config turns that off: the script then exits 4 and names both variables where one of them is missing, and the writer check refuses a status written as the operator.

Check: the fleetd log's `host reads:` line names no missing credential. The run records which credential it used and the spend per hour.

One fleet with one agent spent at most 182 Bitbucket requests in a rolling hour on 2026-12-03, against the 800 ceiling. The person's own `bb` calls spend from the same ceiling when the read credential is their own token. `~/.plot/state/budget.tsv` holds the spend.

### The `CI` key

The checks of a pull request come from one of two sources. Where `CI: jenkins` is declared and Jenkins answers its build map, the checks are Jenkins's. Otherwise the checks are the head commit's build statuses on Bitbucket, and that includes a declared Jenkins that does not answer. `CI: jenkins` with no Jenkins instance configured is a configuration error: `plot-host.sh pr-list` exits 3 and names the repair.

Do: declare `CI: jenkins` only where a Jenkins instance is configured for this repository. Otherwise leave `CI` out, and the build statuses that the CI posts on each commit decide the checks.

Check: a pull request whose CI finished reads `green` or `failing` on the board, not `checks unknown`.

With `CI: jenkins`, the head commit's sha read runs `jen api`, which `jen` 0.5.0 has and 0.4.0 does not. With 0.4.0 every row reads `checks unknown`, and the build statuses do not decide, because Jenkins answered the build map. fleetd reads the Jenkins credential from `JEN_TOKEN` or from the files under `~/.config/jen/`, and not from the macOS keychain where `jen` stores it by default. `JEN_SECRET_BACKEND=file` makes `jen auth login` write the file store. `jen` reads this variable and fleetd does not. A file store that `jen` no longer uses reads as a dead session, and the refusal names the same login command.

Do: with `CI: jenkins`, install `jen` 0.5.0 or later.

Do: with `CI: jenkins`, run `JEN_SECRET_BACKEND=file jen auth login`, or set `JEN_TOKEN` in the environment fleetd starts with.

Check: `jen --version` prints 0.5.0 or later, and `~/.config/jen/` holds `keycloak-token.secret` with mode 600 where `JEN_TOKEN` is not set.

Check: `plot-host.sh pr-state <number> --with-checks` answers `"checks":"green"` or `"checks":"failing"` for a pull request whose CI finished.

The `Jenkins instance` key names one multibranch job. Where the default branch builds in another job, fleetd reads no CI result for the default branch, and no default-branch hold applies. `Default branch job` names that job as a `<folder>/<job>` path, and fleetd reads the default branch from it.

Do: where the default branch builds outside the multibranch job, declare `Default branch job: <folder>/<job>` in `## Plot Config`.

Check: `$PLOT_SCRIPTS/plot-config.sh get "Default branch job"` echoes the job path.

### The board's command keys

The board runs a person's action through a command key, and an absent key makes the action refuse and name the key. These keys start no automatic pass.

- **`Implement command`.** The board's Write brief and Start work run `/plot-implement <slug>` through it.
- **`Brief command`.** It writes a missing hand-off brief. It briefs every approved plan that has no brief, one run for each missing brief, and no key limits the number of runs.

Do: declare `Implement command` in `## Plot Config` as the agent command that runs one prompt, the prompt appended as its last argument.

Do: declare `Brief command` only where each approved plan with no brief can get one agent run.

Check: the board's Write brief on an approved plan starts a run, and does not refuse with the name `Implement command`.

### The `State branch` key

Where the default branch restricts pushes or merges and no `State branch` is declared, fleetd holds each auto-delivery and logs one line that names the key: `auto-deliver: holding <slug> (restricted …) — the default branch refuses a direct push; declare the State branch key in ## Plot Config`. fleetd does not open a pull request for the records.

Do: declare `State branch: plot/state` in `## Plot Config`.

Check: `$PLOT_SCRIPTS/plot-config.sh get "State branch"` echoes `plot/state`, and the fleetd log holds no `auto-deliver: holding` line with `restricted`.

> Open question: Does fleetd auto-deliver a plan on a Bitbucket repository whose default branch restricts pushes, once `State branch: plot/state` is declared? (`question-bitbucket-state-branch`)

### The `plot/review` status

Bitbucket has no Review App. `plot-host.sh commit-status` writes the `plot/review` and `plot/main` statuses on Bitbucket as build statuses, through the status credential above, as the dedicated account and not as the identity `bb` is signed in as. That account is a Bitbucket user that the team creates for Plot's statuses, with write access to the repository, so a status names that account and not a person. A Bitbucket merge check that requires the status is untested ([Rolling out the `plot/review` required check](review-status-rollout.md#bitbucket), section "Bitbucket").

Do: create the account, give it write access to the repository, and set the status credential to its name and App password.

Check: after fleetd reviews a slice pull request, the pull request's head commit carries a `plot/review` build status written by the account.

> Open question: Does Bitbucket accept the account's App password for the status write, or does the account need an API token? (`question-bitbucket-status-account`)

> Open question: Can a Bitbucket merge check require the `plot/review` build status before a merge, and which setting does it take? (`question-bitbucket-merge-check`)

### What the board shows

A pull request row on Bitbucket shows these check words:

- A head commit with no build status reads `checks unknown`.
- A `SUCCESSFUL` status on every key reads `green`.
- A `FAILED` status on any key reads `failing`, whatever stands beside it.
- An `INPROGRESS` status with no `FAILED` beside it reads `pending`.
- A `STOPPED` status reads `unknown`, because a row has no word for a cancelled build. A `FAILED` or `INPROGRESS` status beside it still decides the row.
- The `plot/review` status is not a build and never counts as a check.

The board does not name which source it read the checks from.
