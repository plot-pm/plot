# Adoption guide — simulated second-operator run, 2026-11-30

This report records a simulated cold run of `docs/adoption-guide.md` at `origin/main` commit `e92fe7dc4`, performed by an agent in a sandbox on macOS. The sandbox has no GitHub host, no GitHub Apps, no ruleset, no passkey and no launchd unit: the origin is a local bare repository, `HOME` is a clean directory, and the plugin is an archive copy of `origin/main`. The agent follows the guide and the pages it links, and executes each slash command by reading its `SKILL.md` and running the scripts that the skill names. This run does not replace a run by a person.

## Environment

- Sandbox root: `<sandbox>/sim-run/`.
- `HOME=sim-run/home`, `TMPDIR=sim-run/tmp`, `PLOT_FLEET_LABEL=com.plot-pm.fleetd.simrun` on every command.
- Project: `sim-run/project`, origin `sim-run/origin.git` (local bare repository, so `git_host` reads empty).
- Plugin: `git archive origin/main`, placed at `home/.claude/plugins/marketplaces/plot-marketplace` (the location `plot-board-probe.sh` searches), with a symlink at `sim-run/plot`.
- Tools: git 2.56.1, Node v26.13.0, claude at `/opt/homebrew/bin/claude`, `gh` installed and not signed in under the sandbox `HOME`, python3 present.

## Summary

| Step | Title | Outcome |
|---|---|---|
| 1 | Check the machine | passed, with one check not applicable (`gh auth status` fails: no GitHub host in the sandbox) |
| 2 | Install the plugin | not run — needs host (marketplace fetch from github.com in an interactive session); substituted by the archive copy |
| 3 | Adopt the repository | passed |
| 4 | Run one plan by hand | passed, with a deviation (in-session review, slice done by direct push, because no host exists for a PR) |
| 5 | Adopt and start the board | passed (`--dry-run`, then a start on port 7799 and a stop by recorded pid) |
| 6 | Decide the cost and the risk, own the worker prompt | passed |
| 7 | Start the fleet | dry-run (`--once`, `--status`, `--start 3 --dry-run`); install and Auto-dispatch hand-off not run — would affect host services |
| 8 | Create the sprint that scopes the merge | passed, after a workaround (the sprint commit refuses a sprint with no `Release:`) |
| 9 | Create the three GitHub Apps | not run — needs host |
| 10 | Store the keys and record the ids | dry-run (junk key files in the sandbox `HOME`, one tick); `/plot-fleet --restart` not run — would affect host services |
| 11 | Prove each App before gating anything | not run — needs host |
| 12 | Switch on review, prove the two status writers, register the passkey | not run — needs host (status writers) and a platform authenticator (passkey) |
| 13 | Add the branch ruleset, last | not run — needs host |
| 14 | Let the fleet run one plan to the release | not run — needs host and a running fleet; its preconditions (an approved plan in an active sprint) were prepared |

Counts: passed 6 (steps 1, 3, 4, 5, 6, 8), dry-run 2 (steps 7, 10), not run 6 (steps 2, 9, 11, 12, 13, 14). Total time: about 7 minutes of commands and about 20 minutes of reading.

## Step details

### Step 1 — Check the machine (about 1 minute)

- Guide: confirm `git --version` is 2.42 or later, `command -v claude` answers, `gh auth status` answers; run `nvm install 26 && nvm use 26`; check that `node --version` starts with `v26`.
- Ran: `git --version` (2.56.1), `command -v claude` (answers), `gh auth status` (exit 1, "You are not logged into any GitHub hosts"), `node --version` (v26.13.0), `command -v python3` (answers). `nvm install 26` was not run because Node 26 is already active and `nvm` in a clean `HOME` downloads a new Node.
- Outcome: passed for git, claude and Node. `gh auth status` fails, as expected in a sandbox with no GitHub host.
- finding: The guide names git, claude, gh, Node, launchd/systemd and python3. `plot-board-setup`'s compatibility line also requires `bash` and `curl`; the guide does not list them.
- finding: The guide gives no path for a repository whose origin is not GitHub (for example a local or self-hosted remote). Later, `plot-host.sh` prints "no 'Git host' key and no remote names one — assuming 'github'" on every call. A reader cannot tell from step 1 whether that is acceptable.

### Step 2 — Install the plugin (about 1 minute)

- Guide: `/plugin marketplace add plot-pm/plot` and `/plugin install plot@plot-marketplace`; check that `/plugin` lists `plot` at the latest release tag.
- Ran: not run. The marketplace entry points at `https://github.com/plot-pm/plot.git`, ref `v2.38.0`, and the install needs an interactive Claude Code session. Substitute: the `origin/main` archive at `home/.claude/plugins/marketplaces/plot-marketplace`. `plugin.json` reads 2.38.0, and the newest tag is `v2.38.0`.
- Outcome: not run — needs host.
- finding: The guide does not say where the plugin lands on disk. Every later skill names scripts as `../plot/scripts/...`, relative to the skill directory. A person who runs a script by hand (as the checks in steps 3, 6 and 10 ask: `plot-config.sh get ...`) needs the installed path, and `plot-config.sh` is not on `PATH`. The guide gives neither the path nor a way to find it.
- finding (sandbox fidelity, low): with the plugin reached through a symlink, `plot-fleetctl.sh --once` exits 0 and prints nothing at all. Through the real path it prints the tick line. A silent exit 0 is the same shape as a passing check.

### Step 3 — Adopt the repository (about 4 minutes)

- Guide: `/plot-init`; check that `plot-config.sh get "Plan directory" "docs/plans/"` echoes the value, `.plot/worker-prompt.sh` exists, `.claude/agents/` holds `reviewer.md`, `fixer.md`, `unblocker.md`, `main-repair.md`, and the role JSON lists no `gaps`.
- Ran (from the `plot-init` skill): `plot-detect-repo.sh`, `plot-detect-repo.sh | plot-propose-stack.mjs`, `plot-write-config.sh --answers $TMPDIR/plot-answers.json`, the skeleton `mkdir`/`touch`, the plan template copy, `plot-install-prompt.sh`, `node board/plot-adopt.mjs roles`, `plot-install-hooks.sh --check`, `plot-install-hooks.sh`, `plot-install-hooks.sh --verify`, `plot-config.sh get "Plan directory" "docs/plans/"`, `plot-board-probe.sh`.
- Outcome: passed. The config write first refused `answer-missing` ("Which gates make the Definition of Done?") with an empty Definition of Done, then wrote eight keys with the answer `git diff --check`. `plot-config.sh get` echoes `docs/plans/`. The roles step wrote the four agent files and three settings files with `"gaps":[]`. `--verify` reports 4 gates verified and 4 unprobed.
- finding: The installed gate entry in `.claude/settings.json` is `"$CLAUDE_PROJECT_DIR"/skills/plot/scripts/plot-gates.sh`. The adopting project has no `skills/` directory, so in this project the hook command points at a file that does not exist. `--verify` still reports "verified", because it runs its own copy. The guide's step 3 check does not catch this.
- finding: The worker prompt (`.plot/worker-prompt.sh`) tells an agent to open its PR with `skills/plot/scripts/plot-open-pr.sh`, a path relative to the project. That path does not exist in an adopting repository.
- finding: The `plot-init` skill's examples write the answers file to `/tmp/plot-answers.json`, outside `TMPDIR`.
- finding: Neither the guide nor the skill tells the person to commit and push the adoption. Step 4's lifecycle commands read `origin/<default>`, so an uncommitted adoption breaks them. The run committed and pushed "Adopt Plot" by hand.
- finding: `.gitignore` gets only `.worktrees/`. Later steps create `.plot/state/` and `.plot/logs/`, which then show as untracked in `git status`.
- finding: `/plot-init`'s probe reports `artifact_source: none` unless the plugin copy sits under `~/.claude/plugins/marketplaces/`. A plugin loaded any other way (for example `--plugin-dir`) reads as "no board".

### Step 4 — Run one plan by hand (about 6 minutes)

- Guide: `/plot-idea`, `/plot-approve`, `/plot-implement`, `/plot-deliver`; check that the plan's state line reads Delivered and `/plot` reports it delivered.
- Ran: a plan `readme-quickstart` (Type docs, `Review: in-session`, `Impl: own branches`) written from the template and landed with `plot-state-cut.mjs --land`; `plot-approve-command.mjs --who simop readme-quickstart`; `plot-fleet-scan.sh --next readme-quickstart`, claim push of `docs/readme-quickstart`, brief and `Started:` record landed; the change committed on the branch and merged to `main` with `--no-ff`; `plot-impl-status.sh`, `plot-deliver.sh --dry-run`, `plot-deliver-command.mjs readme-quickstart`; `plot-reconcile-scan.sh --offline`.
- Outcome: passed with a deviation. The plan reads `State: Delivered` with `Delivered: 2026-11-30`, and `docs/plans/delivered/readme-quickstart.md` exists. Errors on the way:
  - `plot-approve: plan 'readme-quickstart' names a branch under no slice heading ... add '### <name> (Branch: docs/readme-quickstart)'`.
  - `plot-approve: 'Sim Operator' is not a handle this project declares — add it to the 'People' config key`.
  - `plot-deliver: cannot tell whether 1 branch(es) merged: docs/readme-quickstart. The host did not answer` — resolved by the template's `→ commit <sha>` form on the slice line.
- finding: The guide's open question `question-first-plan-example` is real: the guide and the README give four command names and no example plan. The template's slice comment does not say that `/plot-approve` requires a `### <name> (Branch: ...)` heading above each branch; the template shows a bare list item as the default shape.
- finding: An in-session approval requires a `People` key. `/plot-init` does not propose one, and the guide does not mention it. The refusal names the repair.
- finding: The README's "Start here" describes only the PR flow ("a plan file on an idea branch, with a draft PR"). The guide does not say which ceremony answers to pick for a first plan, or that the in-session and direct-push routes exist.
- finding: `plot-fleet-scan.sh` (the pulse) printed "No plans found in docs/plans/" for a repository whose only plan was Delivered. A first-time reader can read that as a failure of step 4.

### Step 5 — Adopt and start the board (about 2 minutes)

- Guide: `/plot-board-setup`, `/plot-board --start`; check that `--start` prints the URL, `/plot-board --status` answers, and the setup's proof finds the plan's card.
- Ran: `plot-board-probe.sh`; `plot-board-verify.sh <artifact>`; `plot-boardctl.sh --start --dry-run`; `plot-boardctl.sh --start --port 7799`; `plot-boardctl.sh --status --port 7799`; `curl http://localhost:7799/api/board`; `plot-boardctl.sh --stop --port 7799`.
- Outcome: passed. The verify run returned columns Design, Development, Testing (1 card: "Add a quickstart section to the README"), Released. The start printed `Plot board: http://localhost:7799`, the status answered "serving THIS repository", and the stop ended pid 15599 and its child. The log shows `channel: not reachable (connect ENOENT .../.plot/fleet.sock); retrying`, which is expected with no fleet.
- finding: The setup step (`/plot-board-setup` step 3) proposes `Git host`. With a non-GitHub origin the probe reads `git_host` empty, and the guide gives no advice for that case (see step 1).

### Step 6 — Decide the cost and the risk, own the worker prompt (about 1 minute)

- Guide: read `.plot/worker-prompt.sh`; set `Slice max tokens`; check that `plot-config.sh get "Slice max tokens"` echoes the value.
- Ran: read the prompt; added `- **Slice max tokens:** 2000000`; `plot-config.sh get "Slice max tokens"` echoed `2000000`.
- Outcome: passed.
- finding: The guide gives no token number and no way to estimate one (its own open question `question-first-run-cost`). A new operator chooses a number with no basis.
- finding: The check command `plot-config.sh` is not on `PATH`; the guide does not give its location (see step 2).

### Step 7 — Start the fleet (about 3 minutes)

- Guide: `/plot-fleet --once`, `/plot-fleet --start 3`, `/plot-fleet --status`; check that `--once` prints a `plot-fleetd tick agents=… held=…` line and `--status` exits 0. Then switch on `Auto-dispatch`; check that the next tick hands a slice to an agent.
- Ran: `plot-fleetctl.sh --once`; `plot-fleetctl.sh --status`; `plot-fleetctl.sh --start 3 --dry-run`. A second plan `contributing-file` was approved in-session, `Auto-dispatch: true` was seeded, and `--once` ran again. `plot-fleet-scan.sh` showed the pulse.
- Outcome: dry-run. `--once` printed `plot-fleetd tick agents=0 ... held=0 ... merged-set=unaskable(failed) ...`. `--status` printed `supervisor: not installed (com.plot-pm.fleetd.simrun)` and exited 1. `--start 3 --dry-run` printed the node, harness, fleetd and repo it would use and `would then start agents: plot-dispatch.sh --start 3`. `--start 3` itself was not run — would affect host services.
- finding: After `Auto-dispatch: true` with one eligible slice (the pulse reports `eligible=1 claimable=1`), the tick reports `handed=0 held=0 no-free-agent=0`. Its counts do not show the eligible slice at all, so `--once` cannot show an operator that dispatch would happen once agents exist.
- finding: The guide offers two ways to switch on dispatch (the board switch, stored in `.plot/state/fleet-controls.json`, and the config key) and does not say which wins when both are set.

### Step 8 — Create the sprint that scopes the merge (about 2 minutes)

- Guide: `/plot-sprint <slug>: <goal>`, `/plot-sprint <slug> add`, `/plot-sprint <slug> commit`, `/plot-sprint <slug> start`; check that `docs/sprints/active/` holds exactly one file.
- Ran (from the `plot-sprint` skill): `plot-sprint-release-gate.sh --stdin` (exit 0); the sprint file from `templates/sprint.md`; `plot-sprint-member.mjs add first-run contributing-file --tier must --no-commit`; commit and `plot-state-cut.mjs --land`; `plot-sprint-state.sh first-run Committed`; `plot-sprint-state.sh first-run Active`.
- Outcome: passed after a workaround. The first commit attempt refused: `plot-sprint-state: sprint 'first-run' names no release — the release is the gate's key, and a commitment nothing is judged at is not one.` After `- **Release:** 0.1.0` was added, Committed and Active both succeeded, and `docs/sprints/active/` holds `first-run.md`.
- finding: The skill says the `Release:` field is optional ("Ask whether the sprint has one; do not assume"), and the template has it commented out. `plot-sprint-state.sh ... Committed` refuses a sprint without it. The guide does not mention the field. A repository with no versioned releases has no obvious value to give.
- finding: The sprint skill's commands use project-relative paths (`bash skills/plot/scripts/plot-sprint-state.sh`, `node skills/plot/scripts/board/plot-state-cut.mjs`), which do not exist in an adopting repository.
- finding: The commit step requires a real `End:` date, and the template ships `YYYY-MM-DD`. The guide does not say to set dates.

### Step 9 — Create the three GitHub Apps (about 2 minutes of reading)

- Guide: create the Review, Writer and Merger Apps with the permissions the rollout page names, no webhook, installed on this repository only.
- Ran: not run — needs host. The rollout page gives the Review App permissions (Commit statuses write, Pull requests read, Contents read, no webhook).
- Outcome: not run — needs host.
- finding: The guide's own open questions `question-app-form-fields` and `question-app-owner` stand; the run cannot answer them.

### Step 10 — Store the keys and record the ids (about 1 minute)

- Guide: save each key as `~/.config/plot/plot-<role>.<app id>.private-key.pem`, `chmod 600`, add `Review app`, `Writer app`, `Merger app`, `Merge checks`; `/plot-fleet --restart`; check that the supervisor log has no line `App key '…' is not usable`.
- Ran: three files holding the text `not a key` under the sandbox `HOME/.config/plot/`, mode 600; the four keys added to `## Plot Config` (not committed, reverted afterwards); `plot-fleetctl.sh --once`.
- Outcome: dry-run. The tick printed no `not usable` line for three invalid key files. `/plot-fleet --restart` was not run — would affect host services.
- finding: On this tick, invalid key files produce no `not usable` line. If the restarted supervisor behaves the same, step 10's check passes with invalid keys, and only step 11 proves the keys. The guide presents the absence of the line as proof.
- finding: `Merge checks: <the CI job that aggregates your required checks>` assumes such a job exists. The guide does not say what to write when the repository has several required checks and no aggregating job.

### Step 11 — Prove each App before gating anything

- Guide: (a) `plot-review.mjs <pr>` on a scratch PR; (b) `/plot-approve` on a scratch plan; (c) merge a scratch PR through the normal path; check the three bot identities.
- Ran: not run — needs host. `plot-review.mjs` exists at `skills/plot/scripts/board/plot-review.mjs` in the plugin.
- Outcome: not run — needs host.
- finding: The guide names `plot-review.mjs` with no path and no `node` prefix. Proof (c), "the normal path", does not say whether the person merges or the fleet merges, and a person's merge does not run as the Merger App.

### Step 12 — Switch on review, prove the two status writers, register the passkey

- Guide: set `Auto-review` on; open the board at `http://localhost:<port>`, press "Register", confirm with the platform authenticator; check the passkey line and the `plot/review` and `plot/main` statuses.
- Ran: not run — needs host (status writers) and a platform authenticator (passkey).
- Outcome: not run — needs host.

### Step 13 — Add the branch ruleset, last

- Guide: create the ruleset with the required checks `plot/review` and `plot/main` pinned to the Review App, the repository's CI check, the bypass list, then set `Review required since`.
- Ran: not run — needs host.
- Outcome: not run — needs host.
- finding: The guide's open question `question-ruleset-steps` stands.

### Step 14 — Let the fleet run one plan to the release

- Guide: approve a small plan, add it to the sprint, watch the board; check the PR, CI, `plot/review`, Merger App merge, Delivered, release review, Released.
- Ran: not run — needs host and a running fleet. The preconditions exist in the sandbox: `contributing-file` is Approved and is a Must Have of the active sprint `first-run`.
- Outcome: not run — needs host.

## Findings

Ordered by severity. The step number is in brackets.

1. [3] The gate entry that `plot-install-hooks.sh` writes into the adopting project's `.claude/settings.json` points at `$CLAUDE_PROJECT_DIR/skills/plot/scripts/plot-gates.sh`, which does not exist outside the Plot repository; `--verify` still reports "verified". The installed gates do not fire in the project that accepted them.
2. [8] `plot-sprint-state.sh <slug> Committed` refuses a sprint with no `Release:`, while the skill and the template call the field optional. The guide's four sprint commands fail at `commit` for a reader who follows the template.
3. [3, 8] Skill and worker-prompt commands use project-relative paths (`skills/plot/scripts/plot-open-pr.sh`, `skills/plot/scripts/plot-sprint-state.sh`, `skills/plot/scripts/board/plot-state-cut.mjs`) that exist only in the Plot repository. A fleet agent in an adopting repository cannot open its PR through the route the prompt names.
4. [10] On a tick with three invalid key files, the fleetd prints no `App key … is not usable` line, so the guide's check for step 10 can pass with unusable keys; only step 11 proves the keys.
5. [2, 3, 6] The guide never gives the installed plugin path, and the checks in steps 3 and 6 call `plot-config.sh` by bare name, which is not on `PATH`.
6. [4] A first plan needs facts the guide does not give: each branch needs a `### <name> (Branch: ...)` heading, an in-session approval needs a `People` key, and the README shows only the PR flow. Each refusal names its repair, so the cost is time, not a dead end.
7. [3] Neither the guide nor `/plot-init` tells the person to commit and push the adoption before step 4.
8. [7] With `Auto-dispatch: true` and one eligible slice, `--once` reports `handed=0 held=0 no-free-agent=0`; the tick output does not show the slice, so the dry run proves nothing about dispatch.
9. [1, 5] A repository whose origin is not GitHub gets "assuming 'github'" on every host call and no guidance; the guide states GitHub as scope but does not say what breaks without it.
10. [8] The sprint template ships `YYYY-MM-DD` dates and the commit refuses them; the guide does not say to set `Start:` and `End:`.
11. [3] `.gitignore` covers `.worktrees/` only; `.plot/state/` and `.plot/logs/` appear as untracked files after steps 3 to 5.
12. [6] No basis for a `Slice max tokens` value (the guide's open question `question-first-run-cost`).
13. [11] `plot-review.mjs <pr>` is named with no path and no `node`; proof (c) "the normal path" does not say who merges.
14. [7] The guide does not say which wins when the board's `Auto-dispatch` switch and the config key disagree.
15. [1] Step 1 omits `bash` and `curl`, which `plot-board-setup` requires.
16. [4] The pulse prints "No plans found in docs/plans/" when the only plan is Delivered.
17. [2] With the plugin reached through a symlink, `plot-fleetctl.sh --once` exits 0 with no output (sandbox-specific, but a silent pass).

## What a person's run must still cover

- Step 2: install from the marketplace in an interactive Claude Code session, and confirm `/plugin` shows the latest tag.
- Step 4: the PR flow (`Review: pr`, idea branch, draft PR, merge as approval) against a real GitHub repository.
- Step 7: `/plot-fleet --start 3` with a launchd (or systemd) unit, `--status` exit 0, ticks in `.plot/logs/fleetd.log`, and a slice handed to an agent after `Auto-dispatch` is switched on.
- Step 9: the "New GitHub App" form for the Review, Writer and Merger Apps, including the fields the guide does not state.
- Step 10: real keys, `/plot-fleet --restart`, and whether an unusable key produces the `not usable` line at all.
- Step 11: the three identity proofs on scratch work.
- Step 12: `Auto-review` on, `plot/review` on a slice PR and on the release PR, `plot/main` on every open PR, and the passkey registration with a platform authenticator.
- Step 13: the ruleset on the settings page, read back with `gh api repos/<owner>/<repo>/rulesets`, and a blocked merge on a scratch PR.
- Step 14: one plan from approval to Released through the fleet, the Merger App merge, and the passkey release approval.
