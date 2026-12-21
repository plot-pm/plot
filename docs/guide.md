# The Plot guide

This guide is the one home of the path through Plot: from the plugin install to the first release, and the everyday use of Plot after it. Each step has a `Do:` line with the command or the settings page, and a `Check:` line that shows the step worked. The README's [five-step path](../README.md#the-five-step-path) is the short form of steps 3 to 7.

The guide covers GitHub with Claude Code on macOS or Linux. Bitbucket is covered only by [the Bitbucket section](#a-bitbucket-code-repository), which one person ran on Bitbucket on 2026-12-03, from install to one merged slice pull request. Jira is out of scope, and Jenkins is covered only as that section's `CI` source. [Which stacks Plot drives](../README.md#which-stacks-plot-drives) names what Plot supports there. Windows, WSL and Cursor are out of scope. The guide is not yet run end to end by a second person: each blockquote that starts with "Open question:" marks a step that a second operator still has to prove.

> Open question: How long does the path take from install to the first release? Tier two adds the Apps, the ruleset and the passkey. (`question-path-duration`)

The steps fall into two tiers. Each tier has one merge route, named in its merge step. This guide owns only the order of the steps and their checks. [Rolling out the `plot/review` required check](review-status-rollout.md) owns the App permissions, the key resolution and the refusals.

## Plans and their states

A plan is a markdown file in the plan directory, `docs/plans/` by default. It describes work that the team decided to do: the context, the recommendation, the files to change and the verification. Plans live on branches and merge through pull requests, like source code, and git is the source of truth.

Work moves through five phases. Each phase makes what the next phase takes:

| Phase | Takes | Makes |
|---|---|---|
| **Discovery** | a request or an idea | a story under `docs/stories/`. This phase is optional: small work starts in Design |
| **Design** | a story or a request | a plan, reviewed before any code exists |
| **Development** | an approved plan | merged branches |
| **Testing** | delivered work | a verified release |
| **Released** | a verified release | a tagged version with a changelog |

A plan has five states: Draft, Design, Approved, Delivered and Released. Design is optional. The plan records each transition itself: who, when and through which channel. The README's [Lifecycle](../README.md#lifecycle) shows the states and the command that moves the plan to each one. `/plot` reads the git state and names the next action, so the order needs no memorising.

## Tier one: the five-step path

This tier needs the plugin and `/plot-init`, and no GitHub App, key, ruleset or passkey. Steps 1 and 2 prepare the machine. Steps 3 to 7 are the five-step path: `/plot-init` with the board, `/plot-idea`, `/plot-approve`, `/plot-implement`, and the board shows the plan in Development. Steps 8 and 9 finish the plan and release it.

### Prepare the machine

1. **Check the machine.**

   Do: confirm that `git --version` reports git 2.42 or later, that `command -v claude` answers, that `gh auth status` answers for the repository's host, and that `node --version` reports Node 22.18 or newer. Plot's shipped scripts, its bundles and the board run on Node 22.18 or newer. `python3` is optional.

   Check: each command answers, and `node --version` reports `v22.18.0` or a later version.

   Person: install what is missing. Sources: [the plot-board-setup skill](../skills/plot-board-setup/SKILL.md).

2. **Install the plugin.**

   Do: in Claude Code, add the marketplace and install the plugin, as the README's [Prerequisites](../README.md#prerequisites) shows.

   ```
   /plugin marketplace add plot-pm/plot
   /plugin install plot@plot-marketplace
   ```

   Check: `/plugin` lists `plot`, and its version equals the latest release tag. The marketplace installs from the tag `vX.Y.Z`. An update between the release merge and the tag push fails with "Remote branch vX.Y.Z not found" and succeeds a minute later ([RELEASING.md](../RELEASING.md)). The installed copy is the `installPath` that `~/.claude/plugins/installed_plugins.json` records, `~/.claude/plugins/cache/plot-marketplace/plot/<version>/`, and `skills/plot/scripts/plot-board-probe.sh` resolves the board artifact from it. `~/.claude/plugins/marketplaces/plot-marketplace/` is the marketplace's git checkout, which can carry unreleased commits. Plot's scripts are not on `PATH`, so the checks in steps 3 and 11 and in the Bitbucket section name `plot-config.sh` through a shell variable that points at the installed copy. Replace `<version>` with the version `/plugin` lists:

   ```
   PLOT_SCRIPTS=~/.claude/plugins/cache/plot-marketplace/plot/<version>/skills/plot/scripts
   ```

   Person: confirm the prompts.

### Install from a clone

The plugin is the recommended install. The README's [Other ways to install](../README.md#other-ways-to-install) names the skills CLI and one skill linked by hand. To link every skill from a clone of this repository, link each directory under `skills/` into the Claude Code skills directory:

```bash
SKILLS_SRC=/path/to/plot/skills  # adjust to your clone location
for skill in "$SKILLS_SRC"/*/; do ln -s "${skill%/}" ~/.claude/skills/; done
```

A linked install has no `/plugin` entry and no `cache/` copy. Set `PLOT_SCRIPTS` to `$SKILLS_SRC/plot/scripts` for the checks below.

### The five steps

3. **Adopt the repository and start the board.**

   Do: run `/plot-init` in the repository root. It proposes a `## Plot Config` block and writes it with the plan skeleton and your `People` entry. It asks once whether the board's Create plan and Start work buttons may start a Claude Code session, and writes `Idea command`, `Implement command` and the `Agent settings` file only on a yes. At its end it asks "Set up the board and start it now?", with yes as the default ([the plot-init skill](../skills/plot-init/SKILL.md)). Answer yes.

   ```
   /plot-init
   ```

   Do: commit the files that `/plot-init` wrote and push them to the default branch. The lifecycle commands of steps 4 to 6 read `origin/<default>`, so an adoption that is not pushed breaks them.

   Check: the proof that `/plot-init` prints, `$PLOT_SCRIPTS/plot-config.sh get "Plan directory" "docs/plans/"`, echoes the configured value. `/plot-init` prints `Board: <url>`, and `/plot-board --status` answers. Where the board does not answer, `/plot-init` prints the reason and `Retry: /plot-board --start`; a board that did not start does not fail the adoption. The key `Board port` sets the port, and the default is 7777 ([the plot-board skill](../skills/plot-board/SKILL.md)).

   Person: confirm each proposal, answer the questions that the repository cannot answer, and accept or decline the offered `PreToolUse` gates. Open the board's URL.

4. **Write a plan.**

   Do: run `/plot-idea` with a short title for a small change. It writes the plan file and, where the plan has its own review channel, opens the plan pull request ([the plot-idea skill](../skills/plot-idea/SKILL.md)).

   ```
   /plot-idea
   ```

   Each branch of the plan sits under a `### <name>` heading under `## Slices`; `/plot-approve` refuses a branch under no slice heading and names the heading to add.

   Check: the board shows the plan's card in the Design lane, also while the plan's branch is not yet pushed.

   With the review answer `in-session`, the plan rides the work branch and no plan pull request opens. With the review answer `pr`, `/plot-idea` creates an `idea/<slug>` branch, writes the plan file `docs/plans/YYYY-MM-DD-<slug>.md` from the plan template, and opens a draft pull request. Edit the plan there like code: commit, push and review. When the team agrees with the plan, mark the pull request ready with `gh pr ready <number>`. The README's [plan-PR route](../README.md#the-plan-pr-route) names this route. Where the plan carries technical uncertainty, the [tracer-bullets skill](../skills/tracer-bullets/SKILL.md) proves the risky seam before the approval.

   > Open question: Which first plan does the guide recommend? A small plan with one docs-only slice and no CI risk is the working guess, and no file confirms it. (`question-first-plan-example`)

5. **Approve the plan.**

   Do: run `/plot-approve` on the plan. It records the approval through the channel that `Review:` in the plan declares: it readies a draft plan pull request and merges it, records an in-session go, or tallies a ballot ([the plot-approve skill](../skills/plot-approve/SKILL.md)). An approval in the session (`Review: in-session`) needs the approver's handle in the `People` key, which `/plot-init` wrote in step 3.

   ```
   /plot-approve
   ```

   Check: the plan file's state line reads Approved on the default branch.

   Person: approve the plan. No agent can do it: the board-free approve command refuses a caller that runs with `PLOT_UNATTENDED=1`.

   The plan reaches the default branch before any implementation starts. Each implementation branch then points at an approved document, and anyone with access to the repository can compare what was approved with what ships. `/plot-approve` records the approval and stops; step 6 starts the work.

6. **Start the work.**

   Do: run `/plot-implement` on the approved plan. It checks the plan is current, sets up the branch, writes the hand-off brief under `.plot/briefs/` and records a `Started:` line in the plan ([the plot-implement skill](../skills/plot-implement/SKILL.md)). With `Implement command` set, the board's Start work button runs the same command.

   ```
   /plot-implement
   ```

   Check: the plan carries a `Started:` line, and the brief exists.

   Person: implement the slice, or ask a coding agent to implement it from the brief.

   One plan can name several slices, each with one branch such as `feature/<slug>`, `bug/<slug>`, `docs/<slug>` or `infra/<slug>`. Run `/plot-implement <slug>` again for the next slice once the one above it has merged. [Working several branches at once](#working-several-branches-at-once) covers the order and the claim.

7. **See the plan in Development.**

   Do: open the board.

   Check: the plan's card is in the Development lane and names who started it.

### Finish the plan

8. **Merge the slice and deliver the plan.**

   Do: open the slice pull request with `$PLOT_SCRIPTS/plot-open-pr.sh`. Once CI passes on its head and on the default branch, merge it with `node $PLOT_SCRIPTS/board/plot-ask.mjs merge <pr> <sha>`, where `<sha>` is the head you read. This is tier one's merge route for a slice pull request. With no `Merger app` key, the merge runs as your own `gh` identity. The command re-reads the head and the checks, and merges pinned to `<sha>` or refuses by name. Then run `/plot-deliver`.

   ```
   /plot-deliver
   ```

   Check: the merge refuses while a check is pending and merges once the head is green; the pull request's merged-by field names your `gh` account; the plan file's state line reads Delivered, and `/plot` reports the plan as delivered.

   Person: every merge. The board-free deliver command refuses a caller that runs with `PLOT_UNATTENDED=1`.

   `/plot-deliver` refuses while an implementation pull request of the plan is open. It moves the plan's link from the active index to the delivered index and sets the state line to Delivered. For documentation and infrastructure work, delivery is the end: the change is live once it is on the default branch. Features and bug fixes go on to a release.

9. **Cut the first release.**

   Do: run `/plot-release`. It checks the sprint, writes the checklist under `docs/releases/` and prepares the changesets release pull request ([the plot-release skill](../skills/plot-release/SKILL.md), [RELEASING.md](../RELEASING.md)). In tier one, merge the release pull request with `gh pr merge --match-head-commit <sha>` after `validate` is green, with no `--admin`. `plot-ask.mjs merge` refuses a release pull request by name (`release-pr`).

   Do: after the release merges, book its plans with `node $PLOT_SCRIPTS/board/plot-ask.mjs release-finish <version>`, or press the board's Book as Released button, which runs the same finish.

   Check: every Delivered plan that the release owes reads Released, and the release's sprint is closed.

   Person: the release merge and the booking. `release-finish` refuses a caller that runs with `PLOT_UNATTENDED=1`.

   `/plot-release rc` cuts a release candidate tag and writes a verification checklist with one item per delivered feature or bug fix. Fix a bug that testing finds on a normal `bug/` branch, and cut a new candidate.

Tier one ends here. The reader has plans, a board and a release, and a team can stop here and still use Plot completely.

## Working several branches at once

Several people or agents can work at the same time when two questions have answers: which slice may start next, and how one person takes a branch so that nobody else takes it too.

### Slices and waves

A slice is not a wave. A slice holds one branch and belongs to one plan: `## Slices` lists the slices, and each slice has its own `### ` heading above its branch line. A wave is the group of eligible slices, across plans, that run at the same time:

```markdown
## Slices

### Tracer
- `feature/checkout-tracer` — thinnest slice through all layers

### Checkout API
- `feature/checkout-api` — endpoint and schema

### Checkout form
- `feature/checkout-ui` — form and validation
```

Heading order is the order rule. A slice becomes eligible when every slice above it has merged, so the tracer proves the seam before the other slices start. Within one plan, one slice is eligible at a time. A branch that waits on a branch outside that order, in this plan or in another plan, names it in a `waits:` annotation on its branch line. Slices of different plans can run at the same time, in different sessions, each on its own branch.

`/plot` reports a heading that holds more than one branch as `unsliced_waves`. Split such a heading into one heading per branch.

### Claiming a branch

`/plot-implement` takes the first eligible slice and claims its branch before any work starts. The claim is an empty commit on top of the default branch, with the subject `plot: claim <branch>` and a `claim-id:` line, pushed with an empty lease (`--force-with-lease=refs/heads/<branch>:`). The remote accepts the push only where the branch does not exist yet. So two sessions that claim the same branch cannot both win: the second push is rejected, and that session takes the next eligible slice. Nothing else needs configuration, and nothing can get out of sync: the branch exists on the remote or it does not. [The plot-implement skill](../skills/plot-implement/SKILL.md) holds the exact commands.

Claim before you work. A late claim lets two people spend an hour on the same branch before they find out.

### Merging what comes back

Each merge changes the base of the other open branches. A pull request that was green when it opened can fail after an earlier merge. Merge one pull request at a time. Let each remaining branch catch up with `main` and pass its checks again before you merge it.

### If something goes quiet

```
/plot-reconcile
```

The sweep reports each claimed branch with no work on it as "needs judgment", and how long it sat there. A claim older than the `Claim stale after` key reads `stale, needs judgment`. The sweep never offers to delete a claim, because a slow agent and a stopped agent leave the same branch. Ask the person who claimed the branch before you decide.

## Everyday use

### The next action

```
/plot
```

The dispatcher reads the git state: open plan pull requests, implementation pull requests, and sprints near their end date. It names the most useful next action. Run it whenever you do not know what comes next.

### Working in sprints

```
/plot-sprint week-1: Ship auth improvements
```

A sprint groups plans by schedule: a start date, an end date and MoSCoW tiers (Must, Should, Could, Won't). Use a sprint to set when work happens, and a plan to set what it is. Sprints live in the sprint directory, `docs/sprints/` by default, and are committed directly to the default branch. Add plan items (`[my-feature]`) and plain tasks to the tiers, then start and close the sprint as the time box moves. A plan belongs to no sprint or to one, and the states above apply either way.

### Plot and GitHub issues

Plot replaces the issue tracker for planned work: the work the team decided to build. GitHub issues, or any other tracker, stay useful as the inbox in front of Plot:

- **External bug reports.** A user files an issue about a broken feature. The team decides to fix it and runs `/plot-idea`, and the plan links back to the issue.
- **Feature requests from outside the team.** The issue is the place to discuss whether the request becomes a plan.
- **User stories and business goals.** Goals that are not yet refined into deliverables.

Keep the inbox in the tracker, and schedule and do the work in plans and sprints. An issue can become a plan.

- **Use a plan when** the team decided to build it, and review and implementation come next.
- **Use an issue when** you capture feedback that may or may not become work.

### Plan or pull request

Not every change needs a plan. A typo, a dependency bump, a one-line fix or a spike that may be thrown away can go straight to a branch and a normal pull request. Write a plan when a future reader needs to know *why* the change was built, not only *what* changed. Otherwise, open a pull request.

## Tier two: the review gate (operator)

This tier adds the GitHub Apps, the passkey and the branch ruleset. The operator administers the repository's settings (the Apps and the ruleset) and opens the board on the machine that holds the passkey. One person can hold both roles. Plot's planning core starts no agent and merges nothing by itself: a person runs every merge. [What runs by itself](automation-spectrum.md) names who runs each station and the keys that change it.

**The gate needs a writer of `plot/review` on every kind of pull request it gates.** Once `Review app` is set, `plot-ask.mjs merge` refuses `review-not-passed` for every head without a passing `plot/review`, and release approval refuses `review-missing`. The planning core writes `plot/review` on a plan pull request only, through `/plot-approve` ([What writes the status today](review-status-rollout.md#what-writes-the-status-today)). A slice pull request and a release pull request need a writer that an extension provides.

**A reader without such a writer stays in tier one.** Do not declare `Review app`, and do not add the ruleset of step 14. Keep tier one's merge routes of steps 8 and 9. A required status that nothing writes blocks the merges it was meant to admit.

> Open question: Can a team split the operator roles (repository settings, the board with the passkey) across people? (`question-operator-roles`)

10. **Create the three GitHub Apps.**

    Do: for each of the Review, Writer and Merger Apps, open GitHub's settings (Developer settings, GitHub Apps, New GitHub App). Set the permissions that the rollout page names in [One-time setup](review-status-rollout.md#one-time-setup-for-a-repository-adopting-the-gate) for the Review App and in [Setting up the Writer App and the Merger App](review-status-rollout.md#setting-up-the-writer-app-and-the-merger-app) for the other two. Clear the webhook, and install each App on this repository only.

    Check: each App's installation page lists this repository, and the Merger App's id differs from the Writer App's.

    Person: all of it.

    > Open question: What does GitHub's "New GitHub App" form need besides the permissions and no webhook? The rollout page gives permissions only. The homepage URL and the "Where can this App be installed" choice are not stated. (`question-app-form-fields`)

    > Open question: Can a personal account own the Apps for an organization's repository, and who must install them? (`question-app-owner`)

11. **Store the keys and record the ids.**

    Do: for each App, generate a private key in the App's settings. Save it as `~/.config/plot/plot-<role>.<app id>.private-key.pem`, where `<role>` is `review`, `writer` or `merger`, and run `chmod 600` on it. Add `Review app: <app id>`, `Writer app: <app id>` and `Merger app: <app id>` to `## Plot Config`, each as a bold list item like the other keys. The rollout page owns the key resolution and its refusals ([One-time setup](review-status-rollout.md#one-time-setup-for-a-repository-adopting-the-gate), step 3).

    Check: `$PLOT_SCRIPTS/plot-config.sh get "Review app"` echoes the id. This check does not prove the keys: only step 12 proves each key.

    Person: keep every key outside the repository.

    > Open question: Does a repository need the Writer App, or is `State branch: plot/state` enough when the default branch is protected? [The plot-init skill](../skills/plot-init/SKILL.md) offers `State branch` where the default branch restricts pushes, and [the rollout page](review-status-rollout.md#setting-up-the-writer-app-and-the-merger-app) calls the Writer App the one that legitimately bypasses branch protection. Which one does a new adopter choose, and can both exist? (`question-writer-app-or-state-branch`)

12. **Prove each App before gating anything.**

    Do, in this order, on scratch work: (a) run `/plot-approve` on a scratch plan whose plan pull request is open, and read the `plot/review` status on its head; (b) read the author of the new commit on the default branch; (c) merge a scratch pull request that carries a passing `plot/review` with `plot-ask.mjs merge <pr> <sha>` and read its merged-by field.

    Check: the status author is `<review-app-slug>[bot]`, the pushed commit's author is `<writer-app-slug>[bot]`, and the merge shows `<merger-app-slug>[bot]`. With no Writer key, `/plot-approve` pushes as the ambient git identity and prints a line that says so.

    Person: run the three proofs and read the three identities.

13. **Register the passkey.**

    Do: open the board at `http://localhost:<port>`, not at `127.0.0.1`, or at an `https://` origin that `PLOT_BOARD_ORIGINS` declares and that registered its own passkey with an enrolment code from the local board. Open the settings view, press "Register" on the passkey line, and confirm with the platform authenticator (`packages/domain/src/rules/passkey-settings.ts`). On any other origin the board disables every passkey control and names the limit.

    Check: the settings line reads "Passkey registered on" and a time.

    Person: the authenticator prompt.

    > Open question: Does each operator need their own key file and their own passkey? The key path is per user, and `.plot/state/passkey.json` is machine-local, so a second machine registers its own passkey. Can one App hold several private keys at once? (`question-per-operator-key-and-passkey`)

14. **Add the branch ruleset, last.**

    Do this only after every kind of pull request that the ruleset will gate carries a `plot/review` status. A reader without a writer for slice and release pull requests skips this step and stays in tier one, as the start of this tier says ([One-time setup](review-status-rollout.md#one-time-setup-for-a-repository-adopting-the-gate), steps 5 and 6).

    Do: in the repository's Settings, Rules, Rulesets, New branch ruleset, target the default branch. Require a pull request. Require the status check `plot/review`, pinned to the Review App, and the repository's own CI check. Block deletion and non-fast-forward. Add the repository admin role, for break-glass merges ([One-time setup](review-status-rollout.md#one-time-setup-for-a-repository-adopting-the-gate), step 7), and the Writer App to the bypass list. Do not add the Merger App or the Review App to the bypass list: a bypass-listed Merger App repeats incident #1730, a pull request merged four seconds after it opened with no `validate` run and no `plot/review` status ([Setting up the Writer App and the Merger App](review-status-rollout.md#setting-up-the-writer-app-and-the-merger-app)).

    Check: read the rules back with `gh api repos/<owner>/<repo>/rulesets`. Open a scratch pull request with green CI and no `plot/review` status, and confirm that the merge button stays blocked. `/plot-reconcile` reports no unexplained bypass in its section 20a ([the bypass-detection report](review-status-rollout.md#plot-reconciles-bypass-detection-report)).

    Person: all of it.

    > Open question: What are the exact settings-page steps and labels for the ruleset, and how does an operator read the rules back? The guide gives the rules of Plot's own ruleset and reads them back with `gh api repos/<owner>/<repo>/rulesets`, a read that no Plot document names. (`question-ruleset-steps`)

15. **Merge one slice and release it.**

    Do: approve a small plan, run `/plot-implement`, and merge its slice pull request with `node $PLOT_SCRIPTS/board/plot-ask.mjs merge <pr> <sha>` once CI and `plot/review` pass on its head. This is tier two's merge route for a slice pull request, and the Merger App merges. Run `/plot-deliver`, then approve the release pull request with the board's passkey approval (`packages/board/src/app/components/ReleaseApprove.tsx`) once `validate` and `plot/review` pass on its head ([RELEASING.md](../RELEASING.md)).

    Check, in order: the merge refuses while a check is pending and merges once the head is green; the slice pull request's merged-by field shows `<merger-app-slug>[bot]`; the plan reaches Delivered; after the release merges, the release finish books the sprint's plans as Released, and the board's Book as Released button repeats the finish for a plan it missed.

    Person: every merge and the release approval.

    > Open question: How does a second or a headless machine approve a release? Release approval verifies a passkey against `localhost` or against a declared `https://` origin that registered its own passkey with an enrolment code, and registration needs a platform authenticator. The documented alternatives are an SSH tunnel to the board's port and `gh pr merge` on the release pull request ([RELEASING.md](../RELEASING.md)). Does the enrolment route work from a second operator's machine? (`question-headless-release-approval`)

    > Open question: Which route approves a release in a repository that uses no changesets? `release-approve` merges only a pull request from a `changeset-release/` branch (`packages/domain/src/rules/release-branch.ts`, `packages/domain/src/workflows/release-approve.ts`). (`question-release-approval-without-changesets`)

    > Open question: Which identity does the merge of a passkey approval run as, the person's or the Merger App's? (`question-approval-merge-identity`)

## Back to a person

Removing the `Merger app` line makes `plot-host.sh pr-merge` merge as the person's own `gh` identity. Removing `plot/review` from the ruleset's required checks lifts the gate, and removing the `Review app` line returns the merge to tier one's route.

## A Bitbucket code repository

One person ran this section on Bitbucket on 2026-12-03, from install to one merged slice pull request. Each `Open question:` blockquote in it marks a step that the run did not reach. It covers a Bitbucket-hosted code repository whose plans live in the same repository. Do steps 1 to 9 as written. Then follow this section in place of steps 10 to 14, which name GitHub Apps, a GitHub ruleset and GitHub statuses.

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
