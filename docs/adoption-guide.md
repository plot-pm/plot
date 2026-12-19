# From install to the first release

This guide lists every step from the plugin install to the first release, in the order a person performs them. Each step has a `Do:` line with the command or the settings page, and a `Check:` line that shows the step worked. The guide covers GitHub with Claude Code on macOS or Linux. Bitbucket is covered only by [the Bitbucket section](#a-bitbucket-code-repository), which one person ran on Bitbucket on 2026-12-03, from install to one merged slice pull request. Jira is out of scope, and Jenkins is covered only as that section's `CI` source. [Which stacks Plot drives](../README.md#which-stacks-plot-drives) names what Plot supports there. Windows, WSL and Cursor are out of scope. The guide is not yet run end to end by a second person: each blockquote that starts with "Open question:" marks a step that a second operator still has to prove.

> Open question: How long does the path take from install to the first release? Tier two adds the Apps, the ruleset and the passkey. (`question-path-duration`)

The steps fall into two tiers. This guide owns only the order of the steps and their checks. [Rolling out the `plot/review` required check](review-status-rollout.md) owns the App permissions, the key resolution and the refusals.

## Tier one: plans and the board

This tier needs the plugin and `/plot-init`, and no GitHub App, key, ruleset or passkey.

### Level 1: plans only

1. **Check the machine.**

   Do: confirm that `git --version` reports git 2.42 or later, that `command -v claude` answers, and that `gh auth status` answers for the repository's host. Plot's shipped scripts and bundles run on Node 22.18 or newer. The board needs Node from step 5 on. `python3` is optional.

   ```
   nvm install 26 && nvm use 26
   ```

   Check: each command answers, and `node --version` starts with `v26`.

   Person: install what is missing. Sources: [the plot-board-setup skill](../skills/plot-board-setup/SKILL.md).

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

   Do: run `/plot-init` in the repository root. It proposes a `## Plot Config` block and writes it with the plan skeleton. It also writes `.plot/worker-prompt.sh`, the key `Worker command: PLOT_UNATTENDED=1 plot-worker-loop.sh`, which nothing in this repository reads, and the role definitions `.claude/agents/<role>.md`, with `.claude/settings/<role>.json` for each role that holds a `Bash` or write tool ([the plot-init skill](../skills/plot-init/SKILL.md); `composeRoleFiles` in `packages/domain/src/rules/adoption-roles.ts`).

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

## Tier two: the review gate (operator)

This tier adds the GitHub Apps, the passkey and the branch ruleset. The operator administers the repository's settings (the Apps and the ruleset) and opens the board on the machine that holds the passkey. One person can hold both roles. A team can stop before this tier. Plot's planning core starts no agent and merges nothing by itself: a person merges every pull request. An extension can add automation, and [What runs by itself](automation-spectrum.md) describes the stations an extension runs.

> Open question: Can a team split the operator roles (repository settings, the board with the passkey) across people? (`question-operator-roles`)

6. **Create the three GitHub Apps.**

   Do: for each of the Review, Writer and Merger Apps, open GitHub's settings (Developer settings, GitHub Apps, New GitHub App). Set the permissions that the rollout page names in [One-time setup](review-status-rollout.md#one-time-setup-for-a-repository-adopting-the-gate) for the Review App and in [Setting up the Writer App and the Merger App](review-status-rollout.md#setting-up-the-writer-app-and-the-merger-app) for the other two. Clear the webhook, and install each App on this repository only.

   Check: each App's installation page lists this repository, and the Merger App's id differs from the Writer App's.

   Person: all of it.

   > Open question: What does GitHub's "New GitHub App" form need besides the permissions and no webhook? The rollout page gives permissions only. The homepage URL and the "Where can this App be installed" choice are not stated. (`question-app-form-fields`)

   > Open question: Can a personal account own the Apps for an organization's repository, and who must install them? (`question-app-owner`)

7. **Store the keys and record the ids.**

   Do: for each App, generate a private key in the App's settings. Save it as `~/.config/plot/plot-<role>.<app id>.private-key.pem`, where `<role>` is `review`, `writer` or `merger`, and run `chmod 600` on it. Add `Review app: <app id>`, `Writer app: <app id>` and `Merger app: <app id>` to `## Plot Config`, each as a bold list item like the other keys. The rollout page owns the key resolution and its refusals ([One-time setup](review-status-rollout.md#one-time-setup-for-a-repository-adopting-the-gate), step 3).

   Check: `$PLOT_SCRIPTS/plot-config.sh get "Review app"` echoes the id. This check does not prove the keys: only step 8 proves each key.

   Person: keep every key outside the repository.

   Note: once `Review app` is set, `plot-ask.mjs merge` refuses `review-not-passed` for every head without a passing `plot/review`, and release approval refuses `review-missing`. This repository writes `plot/review` on a plan pull request only. Steps 8(c) and 11 therefore need an extension that writes `plot/review` on a slice pull request and a release pull request, and that extension is not part of this repository. A reader with no such extension merges the scratch pull request in step 8(c), the slice pull request and the release pull request in step 11 with `gh pr merge --match-head-commit <sha>`, and skips the `plot/review` condition of their checks.

   > Open question: Does a repository need the Writer App, or is `State branch: plot/state` enough when the default branch is protected? [The plot-init skill](../skills/plot-init/SKILL.md) offers `State branch` where the default branch restricts pushes, and [the rollout page](review-status-rollout.md#setting-up-the-writer-app-and-the-merger-app) calls the Writer App the one that legitimately bypasses branch protection. Which one does a new adopter choose, and can both exist? (`question-writer-app-or-state-branch`)

8. **Prove each App before gating anything.**

   Do, in this order, on scratch work: (a) run `/plot-approve` on a scratch plan whose plan pull request is open, and read the `plot/review` status on its head; (b) read the author of the new commit on the default branch; (c) merge a scratch pull request with `plot-ask.mjs merge <pr> <sha>` and read its merged-by field.

   Check: the status author is `<review-app-slug>[bot]`, the pushed commit's author is `<writer-app-slug>[bot]`, and the merge shows `<merger-app-slug>[bot]`. With no Writer key, `/plot-approve` pushes as the ambient git identity and prints a line that says so.

   Person: run the three proofs and read the three identities.

9. **Register the passkey.**

   Do: open the board at `http://localhost:<port>`, not at `127.0.0.1`, or at an `https://` origin that `PLOT_BOARD_ORIGINS` declares and that registered its own passkey with an enrolment code from the local board. Open the settings view, press "Register" on the passkey line, and confirm with the platform authenticator (`packages/domain/src/rules/passkey-settings.ts`). On any other origin the board disables every passkey control and names the limit.

   Check: the settings line reads "Passkey registered on" and a time.

   Person: the authenticator prompt.

   > Open question: Does each operator need their own key file and their own passkey? The key path is per user, and `.plot/state/passkey.json` is machine-local, so a second machine registers its own passkey. Can one App hold several private keys at once? (`question-per-operator-key-and-passkey`)

10. **Add the branch ruleset, last.**

    Do this only after every kind of pull request that the ruleset will gate carries a `plot/review` status. The planning core writes it on a plan pull request through `/plot-approve`; a slice pull request and a release pull request need a writer that an extension provides ([What writes the status today](review-status-rollout.md#what-writes-the-status-today)). A required status with no writer blocks merges it was meant to admit ([One-time setup](review-status-rollout.md#one-time-setup-for-a-repository-adopting-the-gate), steps 5 and 6).

    Do: in the repository's Settings, Rules, Rulesets, New branch ruleset, target the default branch. Require a pull request. Require the status check `plot/review`, pinned to the Review App, and the repository's own CI check. Block deletion and non-fast-forward. Add the repository admin role, for break-glass merges ([One-time setup](review-status-rollout.md#one-time-setup-for-a-repository-adopting-the-gate), step 7), and the Writer App to the bypass list. Do not add the Merger App or the Review App to the bypass list: a bypass-listed Merger App repeats incident #1730, a pull request merged four seconds after it opened with no `validate` run and no `plot/review` status ([Setting up the Writer App and the Merger App](review-status-rollout.md#setting-up-the-writer-app-and-the-merger-app)).

    Check: read the rules back with `gh api repos/<owner>/<repo>/rulesets`. Open a scratch pull request with green CI and no `plot/review` status, and confirm that the merge button stays blocked. `/plot-reconcile` reports no unexplained bypass in its section 20a ([the bypass-detection report](review-status-rollout.md#plot-reconciles-bypass-detection-report)).

    Person: all of it.

    > Open question: What are the exact settings-page steps and labels for the ruleset, and how does an operator read the rules back? The guide gives the rules of Plot's own ruleset and reads them back with `gh api repos/<owner>/<repo>/rulesets`, a read that no Plot document names. (`question-ruleset-steps`)

11. **Merge one slice and release it.**

    Do: approve a small plan, run `/plot-implement`, and merge its slice pull request with `plot-ask.mjs merge <pr> <sha>`, the only route for a slice pull request, once CI and `plot/review` pass on its head. Run `/plot-deliver`, then approve the release with the board's passkey approval (`packages/board/src/app/components/ReleaseApprove.tsx`), or merge the release pull request with `gh pr merge --match-head-commit <sha>` after `validate` is green ([RELEASING.md](../RELEASING.md)).

    Check, in order: the merge refuses while a check is pending and merges once the head is green; the plan reaches Delivered; after the release merges, the release finish books the sprint's plans as Released, and the board's Book as Released button repeats the finish for a plan it missed.

    Person: every merge and the release approval.

    > Open question: How does a second or a headless machine approve a release? Release approval verifies a passkey against `localhost` or against a declared `https://` origin that registered its own passkey with an enrolment code, and registration needs a platform authenticator. The documented alternatives are an SSH tunnel to the board's port and `gh pr merge` on the release pull request ([RELEASING.md](../RELEASING.md)). Does the enrolment route work from a second operator's machine? (`question-headless-release-approval`)

    > Open question: Which route approves a release in a repository that uses no changesets? `release-approve` merges only a pull request from a `changeset-release/` branch (`packages/domain/src/rules/release-branch.ts`, `packages/domain/src/workflows/release-approve.ts`). (`question-release-approval-without-changesets`)

    > Open question: Which identity does the merge of a passkey approval run as, the person's or the Merger App's? (`question-approval-merge-identity`)

## Back to a person

Removing the `Merger app` line makes `plot-host.sh pr-merge` merge as the person's own `gh` identity. Removing `plot/review` from the ruleset's required checks lifts the gate.

## A Bitbucket code repository

One person ran this section on Bitbucket on 2026-12-03, from install to one merged slice pull request. Each `Open question:` blockquote in it marks a step that the run did not reach. It covers a Bitbucket-hosted code repository whose plans live in the same repository. Do steps 1 to 5 as written. Then follow this section in place of steps 6 to 10, which name GitHub Apps, a GitHub ruleset and GitHub statuses.

### Credentials

Do: set two credentials, in the environment the board starts with or in the main checkout's `.env`.

- **The read credential.** The Bitbucket client (`packages/domain/src/adapters/host/bitbucket-api.ts`) reads `BB_EMAIL` and `BB_TOKEN`, an Atlassian account's email and its API token. With neither set, the board reads through the shell and its log says so: `host reads: shell (no credentials: …)`. A user's API token allows 800 requests an hour, and `bb` refuses a request above that ceiling until the hour turns. Plan `the-bitbucket-client-sends-an-access-token` is not delivered, so an access token is not a credential this client sends.
- **The status credential.** `skills/plot/scripts/plot-bitbucket-commit-status.ts` reads `BITBUCKET_REVIEW_USER` and `BITBUCKET_REVIEW_APP_PASSWORD`, a dedicated account's name and its App password, or its email and an Atlassian API token. Where neither is set, it writes the status as the operator with the read credential above, says so on stderr and ends the status's description with `(operator account)`, so a team with no second account still gets a review status. `Review identity: separate` in the Plot Config turns that off: the script then exits 4 and names both variables where one of them is missing, and the writer check refuses a status written as the operator.

Check: the board log's `host reads:` line names no missing credential.

One run spent at most 182 Bitbucket requests in a rolling hour on 2026-12-03, against the 800 ceiling. The person's own `bb` calls spend from the same ceiling when the read credential is their own token.

### The `CI` key

The checks of a pull request come from one of two sources. Where `CI: jenkins` is declared and Jenkins answers its build map, the checks are Jenkins's. Otherwise the checks are the head commit's build statuses on Bitbucket, and that includes a declared Jenkins that does not answer. `CI: jenkins` with no Jenkins instance configured is a configuration error: `plot-host.sh pr-list` exits 3 and names the repair.

Do: declare `CI: jenkins` only where a Jenkins instance is configured for this repository. Otherwise leave `CI` out, and the build statuses that the CI posts on each commit decide the checks.

Check: a pull request whose CI finished reads `green` or `failing` on the board, not `checks unknown`.

With `CI: jenkins`, the head commit's sha read runs `jen api`, which `jen` 0.5.0 has and 0.4.0 does not. With 0.4.0 every row reads `checks unknown`, and the build statuses do not decide, because Jenkins answered the build map. The board reads the Jenkins credential from `JEN_TOKEN` or from the files under `~/.config/jen/`, and not from the macOS keychain where `jen` stores it by default. `JEN_SECRET_BACKEND=file` makes `jen auth login` write the file store. `jen` reads this variable and the board does not. A file store that `jen` no longer uses reads as a dead session, and the refusal names the same login command.

Do: with `CI: jenkins`, install `jen` 0.5.0 or later.

Do: with `CI: jenkins`, run `JEN_SECRET_BACKEND=file jen auth login`, or set `JEN_TOKEN` in the environment the board starts with.

Check: `jen --version` prints 0.5.0 or later, and `~/.config/jen/` holds `keycloak-token.secret` with mode 600 where `JEN_TOKEN` is not set.

Check: `plot-host.sh pr-state <number> --with-checks` answers `"checks":"green"` or `"checks":"failing"` for a pull request whose CI finished.

The `Jenkins instance` key names one multibranch job. Where the default branch builds in another job, Plot reads no CI result for the default branch. `Default branch job` names that job as a `<folder>/<job>` path, and Plot reads the default branch from it.

Do: where the default branch builds outside the multibranch job, declare `Default branch job: <folder>/<job>` in `## Plot Config`.

Check: `$PLOT_SCRIPTS/plot-config.sh get "Default branch job"` echoes the job path.

### The board's command keys

The board runs a person's action through a command key, and an absent key makes the action refuse and name the key. The key starts no automatic pass.

- **`Implement command`.** The board's Write brief and Start work run `/plot-implement <slug>` through it.

Do: declare `Implement command` in `## Plot Config` as the agent command that runs one prompt, the prompt appended as its last argument.

Check: the board's Write brief on an approved plan starts a run, and does not refuse with the name `Implement command`.

### The `State branch` key

Where the default branch restricts pushes, a delivery or approval record cannot be pushed to it directly. The `State branch` key names a branch that takes those records instead, and the board reads the plans from the union of the default branch and that branch.

Do: where the default branch restricts pushes, declare `State branch: plot/state` in `## Plot Config`.

Check: `$PLOT_SCRIPTS/plot-config.sh get "State branch"` echoes `plot/state`.

> Open question: Does a delivery on a Bitbucket repository whose default branch restricts pushes book its record on `plot/state`? (`question-bitbucket-state-branch`)

### The `plot/review` status

Bitbucket has no Review App. `plot-host.sh commit-status` writes the `plot/review` status on Bitbucket as a build status, through the status credential above, as the dedicated account and not as the identity `bb` is signed in as. That account is a Bitbucket user that the team creates for Plot's statuses, with write access to the repository, so a status names that account and not a person. A Bitbucket merge check that requires the status is untested ([Rolling out the `plot/review` required check](review-status-rollout.md#bitbucket), section "Bitbucket").

Do: create the account, give it write access to the repository, and set the status credential to its name and App password.

Check: after `/plot-approve` merges a plan pull request, that pull request's head commit carries a `plot/review` build status written by the account.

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
