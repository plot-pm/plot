# One person, one agent: the 30-minute path

> A developer, or the agent a developer asks, goes from an existing project to a plan in Development on the board in 30 minutes, following the README.

## Status

- **State:** Draft
- **Type:** feature
- **Issue:** #4288, #4289, #4290, #4249, #4253, #4251, #4295, #4301, #4305, #4267
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Shape:** V — the interface at the component boundary: the init, approve and board steps a first-time adopter drives, and the README that guides them, on the existing planning logic; acceptance from the outside (the measured path and the path test)

## Changelog

- Plot is planning for one person and their coding agent: the README leads with who Plot is for and a five-step path from an existing project to a plan in Development on the board, written so a person or an agent can follow it.
- `/plot-init` offers to set up and start the board, and writes the agent command keys the board's Create plan and Start work buttons need.
- The board shows a plan that sits on a branch not yet pushed.
- `/plot-approve` offers to mark a draft plan PR ready and approves it in one step.
- The reader documentation has an index; internal material no longer sits among it.

<!-- Board impact: yes. #4289 changes which plans the board reads; the started mark changes a card. Both land as domain properties with unit tests. -->

## Motivation

Plot 3.1.0 is the planning core only, but its README still argues from five agents running at once, its adoption guide leads "to the first autonomous run", and `docs/` mixes reader documentation with internal material. Two open tickets break the first-time path itself: a fresh board refuses Create plan and Start work (#4288), and the first plan, on an unpushed idea branch, shows no card (#4289). The design (approved by jwloka on 2026-12-19) sets one measured acceptance path and fixes what stops it before it rewrites the README.

## Design

### Approach

The path first (approach A of the design). The path is five steps: `/plot-init` with the board, `/plot-idea`, `/plot-approve`, `/plot-implement`, and the board shows the plan in Development. Readers are a developer and an agent (Claude or Codex) reading the README; Claude Code runs Plot, Codex only reads.

1. Measure the path in a fresh GitHub test repository, timed from `/plot-init` with the prerequisites installed, a person approving. Record every stop.
2. Fix the stops on the path, in the order the measurement shows. The slices below name the known ones; a stop the measurement finds that no slice covers becomes a slice of this plan before the README work.
3. Fix the remaining triaged tickets.
4. Rewrite the README around the path and sort `docs/`.
5. Lock the path with an automated test in a sandbox repository with a local bare remote and a stubbed host, asserting step 5 through the board's `/api/board` payload.

Positioning (jwloka): planning for one person and their coding agent; teams and several agents appear later as how it scales, with no promise of a runtime in this repository. Release 3.2.0, one changeset `'plot': minor`.

### Panel amendments (round 1, 2026-12-19)

The panel (`.plot/panels/2026-12-19-one-person-one-agent-path/`) was unanimous `amend`. This plan takes every amendment:

- Order: the path's blockers, then the path test, then the README and docs, then a second measurement; tickets that are not on the path come after it, so the README waits for none of them.
- The board probe accepts any Node at or above the 22.18 floor instead of the adopting project's own `.nvmrc` major; the README, the adoption guide and the probe say the same.
- `/plot-approve` offers to mark a draft plan PR ready (decided by jwloka on 2026-12-19): it asks once, default yes, marks it ready, then approves; under `PLOT_UNATTENDED=1` it refuses a draft as today. The path stays five steps.
- `/plot-init` asks whether the board's Create plan and Start work buttons may start a Claude Code session (decided by jwloka on 2026-12-19); on yes it shows and writes `Idea command` and `Implement command` with `claude -p --permission-mode acceptEdits`, never `bypassPermissions`. The buttons are not on the path. `/plot-init` also writes the person's `People` entry so a fresh repository's approval names its reviewer, and writes no runtime config (`Worker command`, runtime role files).
- #4289 stays scoped to the board's cards; the shared origin-ref readers (`board-card-reads.ts:86`, `plan-walk-estate.ts:88`) and the delivery check keep reading origin refs.
- `docs/releases/` stays (the default `Release directory`); `docs/fleet-user-test.md` moves with its test link updated; the move list covers every loose internal file, `docs/superpowers/` included.
- #4244 and #4247 leave this plan: #4244 is more than one branch and both came from the runtime pilot.

### Kept behaviour

- `/plot-board-setup` and `/plot-board --start|--stop|--status` stay as commands for a later or separate setup (`skills/plot-board-setup`, `skills/plot-board`).
- `/plot-init` asks rather than writes a config it was not told (`skills/plot-init/SKILL.md`), and under `PLOT_UNATTENDED=1` names every skipped question in a `PLOT-UNASKED:` line.
- `docs/plans/`, `docs/sprints/`, `docs/stories/` and `.plot/panels/` keep their paths; the `## Plot Config` keys that name them stay unchanged.
- A plan is in Development from approval on (`Workflow phases`, `plan:approved`).
- No public text names any repository, plugin or product outside this one.

### Open Questions

- [x] `[question-started-mark]` Answered by the panel (round 1): the card already marks a started plan (`phase.ts:86` gives `in-progress`; `plan-card-facts.ts:383-393` shows the starter), so no slice builds it.

## Slices

### Path measurement

- `docs/the-30-minute-path-is-measured` — walk the five-step path in a fresh GitHub test repository with Plot installed, timed from `/plot-init`, a person approving; record each step's command, time, expected and actual result, and every stop, in `docs/internal/path-measurements/2026-12-21.md`; file an issue for each stop no slice below covers <!-- builds: the measurement record with one row per step and one entry per stop; an issue per uncovered stop --> <!-- tests: none (a record); the record names the Plot version, the host, the Node version and the total time -->

### Board probe accepts the Node floor

- `bug/the-board-probe-accepts-the-node-floor` — `plot-board-probe.sh` accepts any Node at or above the 22.18 floor `plot_node_floor` names, instead of the adopting project's own `.nvmrc` major, so a project pinned to Node 20 with Node 22.18 or newer installed passes `/plot-board-setup` <!-- builds: the probe's Node check against the floor --> <!-- tests: fails first. The probe passes with Node 22.18 against a project whose .nvmrc says 20, and refuses Node 20.x naming the floor -->

### Unpushed plan card

- `bug/the-board-shows-an-unpushed-plan` — the board's cards read plans on local branches under the configured prefixes as well as on `refs/remotes/origin/<prefix>*`, so a plan on an idea branch not yet pushed shows a card (#4289); the shared origin-ref readers and the delivery check keep reading origin refs <!-- builds: local-branch plan discovery for the board's cards only, the card marking the plan as local --> <!-- tests: fails first. A plan only on a local idea branch yields a Draft card; a local branch equal to its remote yields one card; plan-walk-estate and the delivery check answer as before -->

### Approve readies a draft plan PR

- `feature/plot-approve-readies-a-draft-plan-pr` — where the plan PR is a draft, `/plot-approve` asks once "Mark the plan PR ready and approve it?" (default yes), marks it ready through `plot-host.sh pr-ready`, then approves; under `PLOT_UNATTENDED=1` it refuses the draft as today <!-- builds: the question and the ready step in skills/plot-approve and its bundle path --> <!-- tests: fails first. A contract test approves a plan whose PR is a draft after a yes and finds the PR ready and the plan Approved; with PLOT_UNATTENDED=1 it refuses the draft -->

### Init offers the board

- `feature/plot-init-offers-the-board` — at its end, `/plot-init` asks once "Set up the board and start it now?" with yes as the default; on yes it performs `/plot-board-setup`'s steps and `/plot-board --start` and prints the board's URL; it writes the person's `People` entry; it writes no runtime config (`Worker command`, runtime role files); under `PLOT_UNATTENDED=1` it skips the board question and names it in a `PLOT-UNASKED:` line <!-- builds: the board question and its two paths in skills/plot-init, the People entry, the runtime keys and files removed from what init writes --> <!-- tests: fails first. A contract test drives plot-init's board step with yes and gets a running board answering /api/board; the written config carries People and no Worker command; with PLOT_UNATTENDED=1 it starts nothing and prints the PLOT-UNASKED line -->

### Path test

- `infra/the-30-minute-path-is-tested` — an e2e suite runs the five-step path in a sandbox repository with a local bare remote and a stubbed host, on the Node floor rather than this repository's pin, driving each step through its scripts and bundles, the draft plan PR readied and approved through the approve command with a person identity, and asserts that `/api/board` shows the plan in Development with its starter <!-- builds: the e2e suite in test/e2e and its CI selection --> <!-- tests: the suite fails on the commit before the path's fixes and passes after them -->

### README leads with the path

- `docs/the-readme-leads-with-the-path` — the README states who Plot is for (one person and their coding agent), the prerequisites with a command that checks each (git, `gh` signed in, Node 22.18 or newer, the plugin installed), and the five steps with each command, its expected result, and what to do when the result differs; steps only a person can do (installing the plugin, approving) are marked so an agent hands them to the person; runtime mentions leave the README, the stories table and `intro-to-using-plot.md`; teams and several agents appear later as how it scales; the plugin and marketplace descriptions match; the one changeset, `'plot': minor` <!-- builds: README.md, docs/intro-to-using-plot.md, .claude-plugin descriptions, the changeset --> <!-- tests: check-planning-core.sh rule 3 and the README skill-table check pass; a test reads each command and check the README's path names and finds its skill or script -->

### Docs serve readers

- `docs/the-docs-index-serves-readers` — `docs/README.md` indexes the reader documentation and a Contributing section (`docs/domain/`, `docs/shell-and-domain.md`, `docs/definition-of-done.md`); every loose internal file moves to `docs/internal/` (release test lists, `sessionlogs/`, `runs/`, `research/`, `notes/`, `superpowers/`, `fleet-user-test.md` and the rest), with every link and test path updated; `docs/releases/` stays; `automation-spectrum.md` describes the planning core; the adoption guide follows the five-step path, names Node 22.18, and resolves #4301 <!-- builds: docs/README.md, the moves, the adoption guide, automation-spectrum.md --> <!-- tests: a link check over README.md and docs/ finds no broken relative link; automation-spectrum.test.ts and the helper-table and plan-heading gates pass -->

### Second measurement

- `docs/the-30-minute-path-is-measured-again` — walk the path again in a fresh repository, following only the new README, timed; the record shows every step passing within 30 minutes, or names the stop and its issue <!-- builds: docs/internal/path-measurements/<date>.md --> <!-- tests: none (a record); the total time is under 30 minutes with no stop -->

### Init asks who owns sprints

- `feature/plot-init-asks-who-owns-sprints` — where the repository declares an external `Tracker`, `/plot-init` asks whether Plot owns its sprints and writes `Sprint owner: plot` on yes (#4290) <!-- builds: the question and the key --> <!-- tests: fails first. With an external Tracker and the answer yes, the written config makes the sprint-owner gate pass -->

### Init writes the agent commands

- `bug/plot-init-writes-the-agent-commands` — `/plot-init` asks whether the board's Create plan and Start work buttons may start a Claude Code session; on yes it shows and writes `Idea command` and `Implement command` with `claude -p --permission-mode acceptEdits`, never `bypassPermissions` (#4288) <!-- builds: the question and the two keys --> <!-- tests: fails first. After a yes, the written config carries both keys without bypassPermissions and the board's action rule enables Create plan and Start work; after a no, it carries neither and the buttons name the missing key -->

### Plan state without hand steps

- `bug/plan-state-leaves-no-hand-step` — plan state, reconcile and open-pr finish what they start, so the single-agent path needs no hand step between them (#4249) <!-- builds: each hand step named in #4249 done by its command --> <!-- tests: fails first. A contract test per hand step in #4249 shows the command completes it -->

### Delivery moves the dated link

- `bug/delivery-moves-the-dated-active-link` — delivery moves an `active/` link whose name carries a date prefix, so a delivered plan is linked in one index only (#4253) <!-- builds: the link rule reading dated names --> <!-- tests: fails first. Delivering a plan whose active link is dated leaves no link in active/ and one in delivered/ -->

### Board order by age

- `feature/the-board-orders-plans-by-age` — the board orders plans and stories by age, as it orders tickets (#4251) <!-- builds: the order rule in the domain --> <!-- tests: fails first. Two plans changed in the opposite order of their creation sort by creation -->

### MoSCoW tier on the board

- `feature/the-board-shows-the-moscow-tier` — under a sprint filter, a row shows its MoSCoW tier as a one-letter prefix and rows sort by tier (#4295) <!-- builds: the tier property and its prefix --> <!-- tests: fails first. Under a sprint filter, a Must plan sorts before a Should plan and shows `M`; without a filter no prefix shows -->

### Replace a lost passkey

- `bug/a-lost-passkey-can-be-replaced` — Replace on a declared origin accepts the enrolment code that `POST /api/passkey/enrol` issues to localhost, and the localhost settings offer Remove for each declared origin's credential (#4305) <!-- builds: Replace by enrolment code; Remove on localhost --> <!-- tests: fails first. With a stored credential no browser holds, an enrolment code replaces it; Replace without a valid code refuses; Remove deletes only the named origin's credential -->

### Bundled dependencies without advisories

- `infra/bundled-dependencies-without-advisories` — the board bundle carries `fast-uri` and `zod` versions with no published advisory (#4267) <!-- builds: updated dependencies; main rebuilds the bundles --> <!-- tests: the audit step reports no advisory for the bundled copies -->

## Notes

Design: approved by jwloka on 2026-12-19 (kept outside this repository). Triage of the open tickets on 2026-12-19: the tickets in `Issue:` are this plan's; #4244 and #4247 left it after the panel (round 1); fleet and runtime tickets are tracked outside this repository; #4296, #4303 and #4241 are deferred; #2650, #2690, #2733, #2756 and #2801 close as stale.
