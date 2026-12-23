# One person, one agent: the 30-minute path

> A developer, or the agent a developer asks, goes from an existing project to a plan in Development on the board in 30 minutes, following the README.

## Status

- **State:** Released
- **Type:** feature
- **Sprint:** one-person-one-agent-path
- **Issue:** #4288, #4289, #4290, #4249, #4301, #4335, #4351, #4352, #4353, #4354, #4355, #4356, #4357, #4359, #4360, #4381
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Shape:** V — the interface at the component boundary: the init, approve and board steps a first-time adopter drives, and the README that guides them, on the existing planning logic; acceptance from the outside (the measured path and the path test)
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Started:** 2026-12-19, Jan Wloka, `docs/the-30-minute-path-is-measured`
- **Started:** 2026-12-19, Jan Wloka, `bug/the-stack-rule-names-the-node-floor`
- **Started:** 2026-12-19, Jan Wloka, `bug/the-board-shows-an-unpushed-plan`
- **Started:** 2026-12-20, Jan Wloka, `docs/the-approve-skill-says-it-readies-a-draft`
- **Started:** 2026-12-20, Jan Wloka, `feature/plot-init-offers-the-board`
- **Started:** 2026-12-20, Jan Wloka, `bug/plot-init-writes-the-agent-commands`
- **Started:** 2026-12-20, Jan Wloka, `docs/the-docs-index-serves-readers`
- **Started:** 2026-12-20, Jan Wloka, `bug/the-agent-settings-name-their-scripts`
- **Started:** 2026-12-20, Jan Wloka, `bug/plan-state-leaves-no-hand-step`
- **Started:** 2026-12-21, Jan Wloka, `bug/plot-init-starts-the-board-like-plot-board`
- **Started:** 2026-12-21, Jan Wloka, `bug/plot-init-speaks-to-one-person`
- **Started:** 2026-12-21, Jan Wloka, `bug/an-approved-plan-holds-one-approval-record`
- **Started:** 2026-12-21, Jan Wloka, `bug/the-approval-dry-run-says-already`
- **Started:** 2026-12-21, Jan Wloka, `bug/the-board-probe-prefers-its-own-install`
- **Started:** 2026-12-21, Jan Wloka, `bug/the-board-stop-reads-its-own-port`
- **Started:** 2026-12-21, Jan Wloka, `bug/the-board-respects-a-turned-off-extension`
- **Started:** 2026-12-21, Jan Wloka, `bug/plot-idea-writes-an-approvable-plan`
- **Started:** 2026-12-21, Jan Wloka, `bug/plot-init-ignores-the-runtime-state`
- **Started:** 2026-12-21, Jan Wloka, `infra/the-30-minute-path-is-tested`
- **Started:** 2026-12-21, Jan Wloka, `docs/the-readme-leads-with-the-path`
- **Started:** 2026-12-21, Jan Wloka, `docs/the-30-minute-path-is-measured-again`
- **Started:** 2026-12-21, Jan Wloka, `bug/plot-ask-merges-without-ci`
- **Started:** 2026-12-21, Jan Wloka, `feature/plot-init-asks-who-owns-sprints`
- **Delivered:** 2026-12-21
- **Released:** 2026-12-21, v3.2.0

## Changelog

- Plot is planning for one person and their coding agent: the README leads with who Plot is for and a five-step path from an existing project to a plan in Development on the board, written so a person or an agent can follow it.
- `/plot-init` offers to set up and start the board, and writes the agent command keys the board's Create plan and Start work buttons need.
- The board shows a plan that sits on a branch not yet pushed.
- The reader documentation has an index; internal material no longer sits among it.

<!-- Board impact: yes. #4289 changes which plans the board's cards read. It lands as a domain property with unit tests. -->

## Motivation

Plot 3.1.0 is the planning core only, but its README still argues from five agents running at once, its adoption guide leads "to the first autonomous run", and `docs/` mixes reader documentation with internal material. Two open tickets break the first-time path itself: a fresh board refuses Create plan and Start work (#4288), and the first plan, on an unpushed idea branch, shows no card (#4289). The design (approved by jwloka on 2026-12-19) sets one measured acceptance path and fixes what stops it before it rewrites the README.

## Design

### Approach

The path first: measure the path, fix what stops it, then rewrite the README around it, sort the docs, and lock the path with a test, so the README describes a path that works. The path is five steps: `/plot-init` with the board, `/plot-idea`, `/plot-approve`, `/plot-implement`, and the board shows the plan in Development. **The measured path is the route `/plot-idea` recommends for a first small plan: review `in-session`, implementation on the same branch, so the plan travels with the work and no plan PR is opened** (jwloka, 2026-12-21, after both measured runs took that route; `docs/internal/path-measurements/2026-12-21.md`). The plan-PR route (a draft plan PR that `/plot-approve` readies and merges) is the second documented route, for a plan a team reviews before work starts; it is not the measured path. In a repository whose default branch requires a pull request, the adoption and the delivery each reach it through a pull request. Readers are a developer and an agent (Claude or Codex) reading the README; Claude Code runs Plot, Codex only reads.

1. Fix the stops the panel and the plan review already found (the Node floor, the unpushed plan card, the approve skill text, `/plot-init` offering the board and writing the agent commands); jwloka moved the measurement behind them on 2026-12-19 so they start before the measured run on 2026-12-21.
2. Measure the path in a fresh GitHub test repository, timed from `/plot-init` with the prerequisites installed, a person approving. Record every stop.
3. A stop the measurement finds that no slice covers becomes a slice of this plan before the path test and the README.
4. Fix the remaining triaged tickets.
5. Rewrite the README around the path and sort `docs/`.
6. Lock the path with an automated test in a sandbox repository with a local bare remote and a stubbed host, asserting step 5 through the board's `/api/board` payload.

Positioning (jwloka): planning for one person and their coding agent; teams and several agents appear later as how it scales, with no promise of a runtime in this repository. Release 3.2.0, one changeset `'plot': minor`.

### Panel amendments (round 1, 2026-12-19)

The panel (`.plot/panels/2026-12-19-one-person-one-agent-path/`) was unanimous `amend`. This plan takes the amendments below; an amendment not listed here is left to the slice it concerns, and its implementer reads the juror files:

- Order: the path's blockers, then the path test, then the README and docs, then a second measurement; tickets that are not on the path come after it, so the README waits for none of them.
- Node: the board setup reads Node through `proposeNode` (`packages/domain/src/rules/stack.ts`), which already accepts a Node at or above the project's pin; its gap is the other direction, a pin below 22 with Node 20 or 21 read as supported although the shipped scripts need 22.18 (plan review F2). The README, the adoption guide and `skills/plot-board-setup` name the 22.18 floor.
- Approving a draft plan PR: jwloka decided on 2026-12-19 that approval readies a draft. The code already does this, attended and unattended (`packages/board/src/server/entry/approve.ts:1400-1406`, `test/reconcile/approve-entry.test.ts:343-350`); only `skills/plot-approve/SKILL.md:102,143` says it refuses. The path stays five steps.
- `/plot-init` asks whether the board's Create plan and Start work buttons may start a Claude Code session (decided by jwloka on 2026-12-19); on yes it shows and writes `Idea command` and `Implement command` as `PLOT_UNATTENDED=1 claude -p --permission-mode acceptEdits --settings <Agent settings>`, never `bypassPermissions`, and writes the `Agent settings` file with an allow list for git, `gh` and Plot's scripts, so the session can run the commands its skill calls (plan review F5). The buttons are not on the path. `/plot-init` also writes the person's `People` entry so a fresh repository's approval names its reviewer, and writes no runtime config (`Worker command`, runtime role files).
- #4289 stays scoped to the board's cards; the shared origin-ref readers (`board-card-reads.ts:86`, `plan-walk-estate.ts:88`) and the delivery check keep reading origin refs.
- `docs/releases/` stays (the default `Release directory`); `docs/fleet-user-test.md` moves with its test link updated; the move list covers every loose internal file, `docs/superpowers/` included.
- #4244 and #4247 leave this plan: #4244 is more than one branch and both came from the runtime pilot.
- The path test runs on the Node CI pins (one pin, no matrix); its fails-first is the suite run against the merge base before the path's fixes, recorded in its PR body (plan review F6).
- Amendments the plan review (F3) found missing are in their slices: the init board step's entry and helper-table row and its failure branch; the rewrite of `skills/plot-init/SKILL.md:672`; the reader-text grep and the README link title; a link check over `skills/`, `test/`, `CLAUDE.md` and `AGENTS.md`; branch protection in the measurement.

### Kept behaviour

- `/plot-board-setup` and `/plot-board --start|--stop|--status` stay as commands for a later or separate setup (`skills/plot-board-setup`, `skills/plot-board`).
- `/plot-init` asks rather than writes a config it was not told (`skills/plot-init/SKILL.md`), and under `PLOT_UNATTENDED=1` names every skipped question in a `PLOT-UNASKED:` line.
- `docs/plans/`, `docs/sprints/`, `docs/stories/` and `.plot/panels/` keep their paths; the `## Plot Config` keys that name them stay unchanged.
- A plan is in Development from approval on (`Workflow phases`, `plan:approved`).
- No public text names the repository, plugin or components that the multi-agent runtime moved to. Naming the tools a reader uses — Claude Code, Codex, `gh`, git, Node, and this plugin — is allowed.

### Open Questions

- [x] `[question-started-mark]` Answered by the panel (round 1): the card already marks a started plan (`phase.ts:86` gives `in-progress`; `plan-card-facts.ts:383-393` shows the starter), so no slice builds it.

## Slices

### Node floor in the stack rule

- `bug/the-stack-rule-names-the-node-floor` — `proposeNode` (`packages/domain/src/rules/stack.ts`) compares the installed Node's full version (major, minor, patch, not the major alone) with the 22.18 floor the shipped scripts need, and reads Node below that floor as unsupported whatever the project's pin; the floor is passed in from `plot_node_floor`'s value rather than written in the rule; `skills/plot-board-setup/SKILL.md` describes the check as the floor comparison it is <!-- builds: the floor in the rule and the skill prose --> <!-- tests: fails first. A pin of 20 with Node 20 reads unsupported naming 22.18; Node 22.5 reads unsupported; Node 22.18 against a pin of 20 reads supported; Node 26 against a pin of 26 reads supported --> → #4319

### Unpushed plan card

- `bug/the-board-shows-an-unpushed-plan` — the board's cards read plans on local branches under the configured prefixes as well as on `refs/remotes/origin/<prefix>*`, so a plan on an idea branch not yet pushed shows a card (#4289); the shared origin-ref readers and the delivery check keep reading origin refs <!-- builds: local-branch plan discovery for the board's cards only, the card marking the plan as local --> <!-- tests: fails first. A plan only on a local idea branch yields a Draft card; a local branch equal to its remote yields one card; a local branch ahead of its remote yields one card; a local idea branch whose remote was deleted after its PR merged yields no card; plan-walk-estate and the delivery check answer as before --> → #4323

### Approve skill says what approval does

- `docs/the-approve-skill-says-it-readies-a-draft` — `skills/plot-approve/SKILL.md:102,143` state that approval readies a draft plan PR and then merges it, as `approve.ts:1400-1406` does <!-- builds: the skill prose --> <!-- tests: a test reads the skill and fails where it says a draft is refused --> → #4325

### Init offers the board

- `feature/plot-init-offers-the-board` — at its end, `/plot-init` asks once "Set up the board and start it now?" with yes as the default; on yes it performs `/plot-board-setup`'s steps and `/plot-board --start` and prints the board's URL, or, where the board does not answer within its bound, prints the reason from `/plot-board --status` and the command to retry; the step runs through one entry script with a row in `skills/plot/scripts/README.md`; it writes the person's `People` entry; it writes no runtime config (`Worker command`, runtime role files); under `PLOT_UNATTENDED=1` it skips the board question and names it in a `PLOT-UNASKED:` line <!-- builds: the board question and its two paths in skills/plot-init, the People entry, the runtime keys and files removed from what init writes --> <!-- tests: fails first. A contract test drives plot-init's board step with yes and gets a running board answering /api/board; a board that does not start yields the reason and the retry command; the written config carries People and no Worker command; with PLOT_UNATTENDED=1 it starts nothing and prints the PLOT-UNASKED line --> → #4332

### Init writes the agent commands

- `bug/plot-init-writes-the-agent-commands` — `/plot-init` asks whether the board's Create plan and Start work buttons may start a Claude Code session; on yes it shows and writes `Idea command` and `Implement command` as `PLOT_UNATTENDED=1 claude -p --permission-mode acceptEdits --settings <Agent settings>`, never `bypassPermissions`, and writes the `Agent settings` file with an allow list for git, `gh` and Plot's scripts; `skills/plot-init/SKILL.md:672` states this rule instead of "writes none" (#4288) <!-- builds: the question, the two keys, the Agent settings file, the skill text --> <!-- tests: fails first. After a yes, the written config carries both keys without bypassPermissions and an Agent settings file whose allow list admits git, gh and a Plot script; the board's action rule enables Create plan and Start work; after a no, it carries neither and the buttons name the missing key --> → #4333

### Docs serve readers

- `docs/the-docs-index-serves-readers` — `docs/README.md` indexes the reader documentation and a Contributing section (`docs/domain/`, `docs/shell-and-domain.md`, `docs/definition-of-done.md`); every loose internal file moves to `docs/internal/` (release test lists, `sessionlogs/`, `runs/`, `research/`, `notes/`, `superpowers/`, `fleet-user-test.md` and the rest), with every link and test path updated; `docs/releases/` stays; `automation-spectrum.md` describes the planning core; the adoption guide follows the five-step path, names Node 22.18, and resolves #4301 <!-- builds: docs/README.md, the moves, the adoption guide, automation-spectrum.md --> <!-- tests: a link check over README.md, docs/, skills/, test/, CLAUDE.md and AGENTS.md finds no broken relative link; automation-spectrum.test.ts and the helper-table and plan-heading gates pass --> → #4336

### Agent settings name their scripts

- `bug/the-agent-settings-name-their-scripts` — the settings file `/plot-init` writes for board-started sessions replaces `Bash(<scriptsDir>/*)` and `Bash(node <scriptsDir>/*)` with the scripts a Create plan, Create story, Interrogate or Start work session runs, and denies every script that merges, deletes a branch or releases (`plot-host.sh pr-merge` among them); the rules do not depend on the machine's install path, so a plugin update or another checkout keeps them valid; `/plot-init` rewrites a settings file it wrote earlier and keeps one a person wrote; resolves #4335 <!-- builds: agentSettingsContent and agentPermissions, the init step that writes them --> <!-- tests: fails first. A test fails where the generated settings allow plot-host.sh pr-merge or any script with any arguments, or name an absolute install path; a test that a settings file written for one install path still allows the scripts after the path changes --> → #4338

### Plan state without hand steps

- `bug/plan-state-leaves-no-hand-step` — plan state, reconcile and open-pr finish what they start, so the single-agent path needs no hand step between them (#4249) <!-- builds: each hand step named in #4249 done by its command --> <!-- tests: fails first. A contract test per hand step in #4249 shows the command completes it --> → #4341

### Path measurement

- `docs/the-30-minute-path-is-measured` — walk the five-step path in a fresh GitHub test repository with Plot installed, timed from `/plot-init`, a person approving; record each step's command, time, expected and actual result, and every stop, in `docs/internal/path-measurements/2026-12-21.md`, including whether the test repository's branch protection or required checks stop the plan PR's merge; file an issue for each stop no slice below covers <!-- builds: the measurement record with one row per step and one entry per stop; an issue per uncovered stop --> <!-- tests: none (a record); the record names the Plot version, the host, the Node version and the total time --> → #4358

### Init starts the board like plot-board

- `bug/plot-init-starts-the-board-like-plot-board` — `/plot-init`'s board step runs the start route `/plot-board --start` runs, so a default port held by another project's board gives this project's board a free port and its URL; stop 1 of the measured path (#4351) <!-- builds: init's board step --> <!-- tests: fails first. With 7777 held by another checkout's board, init answering yes ends with this project's board answering /api/board on a free port --> → #4365

### Init speaks to one person

- `bug/plot-init-speaks-to-one-person` — on a repository with no signal for several agents, `/plot-init` writes no `Worktree root` key, no dispatch-worktree `.gitignore` entry and asks no commit-record question; with the signal present it still offers them; stop 2 of the measured path (#4352) <!-- builds: init's proposal and offers --> <!-- tests: fails first. A fresh single-person repository gets none of the three; a repository with an existing worktree root gets them --> → #4366

### One approval record

- `bug/an-approved-plan-holds-one-approval-record` — a new plan carries no placeholder `Approved:` line, and an approval leaves exactly one `Approved:` record (#4353) <!-- builds: the plan template and the approval write --> <!-- tests: fails first. Approving a plan created from the template leaves one Approved: line and no <date> placeholder --> → #4367

### Approval dry run says already

- `bug/the-approval-dry-run-says-already` — the approval script's dry run on an Approved plan answers `already` and announces no write (#4354) <!-- builds: the dry-run path of the approval script --> <!-- tests: fails first. Dry run on an Approved plan prints already and no write; on a Draft plan it prints the writes the real run makes --> → #4368

### Board probe prefers its own install

- `bug/the-board-probe-prefers-its-own-install` — with no `Board artifact` declared, the board probe answers the board beside the script asking, and the registry's plugin only when that board is missing (#4355) <!-- builds: plot-board-probe.sh and pluginArtifact --> <!-- tests: fails first. Probe from install A with the registry naming B answers A; with A's board absent it answers B --> → #4369

### Board stop reads its own port

- `bug/the-board-stop-reads-its-own-port` — `/plot-board --start` records the port it bound with the pid, and `--stop` and `--status` check that port (#4356) <!-- builds: plot-boardctl.sh start, stop and status --> <!-- tests: fails first. Board A on 7777 and board B on a free port: --stop in B's checkout stops B and leaves A; --status in B names B's port --> → #4370

### Board respects a turned-off extension

- `bug/the-board-respects-a-turned-off-extension` — the board loads an extension only where the project's `enabledPlugins` does not turn its plugin off (#4357) <!-- builds: applicableRoots and loadAndStartExtensions --> <!-- tests: fails first. A user-scope extension set to false in the project's local settings is not loaded; without that setting it is --> → #4371

### Idea writes an approvable plan

- `bug/plot-idea-writes-an-approvable-plan` — `/plot-idea` writes every slice under a `### ` heading, so the plan it creates passes `/plot-approve`'s slice check; stop 3 of the measured path (#4359) <!-- builds: plot-idea's plan write --> <!-- tests: fails first. A one-slice plan created the way plot-idea does passes the approval script's slice check --> → #4372

### Init ignores Plot's runtime state

- `bug/plot-init-ignores-the-runtime-state` — `/plot-init`'s `.gitignore` write covers every path Plot writes as machine-local runtime state (`.plot/state/` and the like), so starting the board and an in-session approval leave `git status` clean (#4360) <!-- builds: init's ignore list --> <!-- tests: fails first. After init, the paths the board and the approval write are ignored --> → #4373

### Path test

- `infra/the-30-minute-path-is-tested` — an e2e suite runs the five-step path in a sandbox repository with a local bare remote and a stubbed host on the Node CI pins, driving each step through its scripts and bundles on the measured route (review `in-session`, same branch), the plan approved through the approve command with a person identity, and asserts that `/api/board` shows the plan in Development with its starter <!-- builds: the e2e suite in test/e2e and its CI selection --> <!-- tests: the suite passes; run against the merge base before the path's fixes it fails, and that run's output is recorded in the PR body --> → #4374

### README leads with the path

- `docs/the-readme-leads-with-the-path` — the README states who Plot is for (one person and their coding agent), the prerequisites with a command that checks each (git, `gh` signed in, Node 22.18 or newer, the plugin installed), and the five steps with each command, its expected result, and what to do when the result differs, on the measured route (review `in-session`, same branch); a short section names the plan-PR route as the second route and when to choose it, and what a repository that requires pull requests adds (the adoption PR, the state-sync PR at delivery); steps only a person can do (installing the plugin, approving) are marked so an agent hands them to the person; runtime mentions leave the README (its link titles included), the stories table and `skills/plot/intro-to-using-plot.md`; teams and several agents appear later as how it scales; the plugin and marketplace descriptions match; the one changeset, `'plot': minor` <!-- builds: README.md, skills/plot/intro-to-using-plot.md, .claude-plugin descriptions, the changeset --> <!-- tests: check-planning-core.sh rule 3 and the README skill-table check pass; a test reads each command and check the README's path names and finds its skill or script; a grep over the README and the reader docs finds no runtime skill name --> → #4375

### Second measurement

- `docs/the-30-minute-path-is-measured-again` — walk the path again in a fresh repository, following only the new README, timed; the slice is done when the record shows every step passing and a total time of 30 minutes or less; a stop found instead becomes an issue and a slice of this plan before delivery <!-- builds: docs/internal/path-measurements/<date>.md --> <!-- tests: none (a record); total time 30 minutes or less with no stop --> → #4382 — accepted by jwloka on 2026-12-21 with one stop: 17m39s, every finding of the first measurement fixed, and the one stop (#4381, no CI) covered by the slice below (`docs/internal/path-measurements/2026-12-21-second.md`)

### Merge without CI

- `bug/plot-ask-merges-without-ci` — in a repository that declares no CI (no `CI` key and no workflow on the default branch), `plot-ask.mjs merge` merges on the person's request with the host's own protection as the gate and says so, and the README names what changes once CI exists; a repository with CI still refuses `no checks`; the stop of the second measurement (#4381) <!-- builds: the merge's check reading and the README's merge step --> <!-- tests: fails first. A fixture repository with no CI merges a PR through plot-ask merge; a fixture with CI and no reported checks refuses no-checks --> → #4387

### Init asks who owns sprints

- `feature/plot-init-asks-who-owns-sprints` — where the repository declares an external `Tracker`, `/plot-init` asks whether Plot owns its sprints and writes `Sprint owner: plot` on yes (#4290) <!-- builds: the question and the key --> <!-- tests: fails first. With an external Tracker and the answer yes, the written config makes the sprint-owner gate pass --> → #4388

## Notes

Design: approved by jwloka on 2026-12-19; its decisions are stated in this plan. Triage of the open tickets on 2026-12-19: the tickets in `Issue:` are this plan's; #4244 and #4247 left it after the panel (round 1); fleet and runtime tickets are tracked outside this repository; #4296, #4303 and #4241 are deferred; #2650, #2690, #2733, #2756 and #2801 close as stale.
- 2026-12-20: the slices for #4251, #4253, #4267, #4295 and #4305 moved to three small plans (`the-board-sorts-and-tiers-its-rows`, `the-board-refuses-what-it-cannot-prove`, `delivery-and-the-bundle-leave-no-residue`) so they run in parallel; slices of one plan run one after another. Decided by jwloka.
