# One person, one agent: the 30-minute path

> A developer, or the agent a developer asks, goes from an existing project to a plan in Development on the board in 30 minutes, following the README.

## Status

- **State:** Draft
- **Type:** feature
- **Issue:** #4288, #4289, #4290, #4249, #4247, #4244, #4253, #4251, #4295, #4301, #4305, #4267
- **Review:** pr
- **Impl:** own branches
- **Shape:** H — the onboarding path across init, board and docs; a domain user (a first-time adopter)

## Changelog

- Plot is planning for one person and their coding agent: the README leads with who Plot is for and a five-step path from an existing project to a plan in Development on the board, written so a person or an agent can follow it.
- `/plot-init` offers to set up and start the board, and writes the agent command keys the board's Create plan and Start work buttons need.
- The board shows a plan that sits on a branch not yet pushed, and marks a plan whose implementation started.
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

### Kept behaviour

- `/plot-board-setup` and `/plot-board --start|--stop|--status` stay as commands for a later or separate setup (`skills/plot-board-setup`, `skills/plot-board`).
- `/plot-init` asks rather than writes a config it was not told (`skills/plot-init/SKILL.md`), and under `PLOT_UNATTENDED=1` names every skipped question in a `PLOT-UNASKED:` line.
- `docs/plans/`, `docs/sprints/`, `docs/stories/` and `.plot/panels/` keep their paths; the `## Plot Config` keys that name them stay unchanged.
- A plan is in Development from approval on (`Workflow phases`, `plan:approved`).
- No public text names any repository, plugin or product outside this one.

### Open Questions

- [ ] `[question-started-mark]` Does a card already show anything after `/plot-implement` writes its Started record? The measurement slice answers it; if yes, the started-mark slice is deferred.

## Slices

### Path measurement

- `docs/the-30-minute-path-is-measured` — walk the five-step path in a fresh GitHub test repository with Plot installed, timed from `/plot-init`, a person approving; record each step's command, time, expected and actual result, and every stop, in `docs/internal/path-measurements/2026-12-21.md`; file an issue for each stop no slice below covers <!-- builds: the measurement record with one row per step and one entry per stop; an issue per uncovered stop --> <!-- tests: none (a record); the record names the Plot version, the host, the Node version and the total time -->

### Init writes the agent commands

- `bug/plot-init-writes-the-agent-commands` — `/plot-init` proposes `Idea command` and `Implement command` with the single-session defaults and writes them on confirmation, so a fresh board's Create plan and Start work buttons start (#4288) <!-- builds: the two keys in the proposed config; the board's buttons enabled on a freshly initialised repository --> <!-- tests: fails first. A repository initialised by plot-init's config writer carries both keys, and the board's action rule enables Create plan and Start work for it -->

### Unpushed plan card

- `bug/the-board-shows-an-unpushed-plan` — the board reads plans on local branches under the configured prefixes as well as on `refs/remotes/origin/<prefix>*`, so a plan on an idea branch that was not pushed yet shows a card (#4289) <!-- builds: local-branch plan discovery in the domain's plan reading, with the card marking the plan as local --> <!-- tests: fails first. A repository with a plan only on a local idea branch yields a Draft card in the board payload; a local branch that equals its remote yields one card, not two -->

### Init offers the board

- `feature/plot-init-offers-the-board` — at its end, `/plot-init` asks once "Set up the board and start it now?" with yes as the default; on yes it performs `/plot-board-setup`'s steps and `/plot-board --start` and prints the board's URL; under `PLOT_UNATTENDED=1` it skips the question and names it in a `PLOT-UNASKED:` line <!-- builds: the question and its two paths in skills/plot-init; the board setup and start reused, not copied --> <!-- tests: fails first. A contract test drives plot-init's board step with yes and gets a running board answering /api/board; with PLOT_UNATTENDED=1 it starts nothing and prints the PLOT-UNASKED line -->

### Started mark

- `feature/a-started-plan-shows-on-its-card` — a plan whose `## Status` carries a Started record shows a started mark on its card in Development (deferred by `[question-started-mark]` if the card already shows it) <!-- builds: a domain property for the started mark and its rendering --> <!-- tests: fails first. A plan with a Started record yields the started property in the board payload; one without yields none; one browser test proves the card shows it -->

### Init asks who owns sprints

- `feature/plot-init-asks-who-owns-sprints` — where the repository declares an external `Tracker`, `/plot-init` asks whether Plot owns its sprints and writes `Sprint owner: plot` on yes (#4290) <!-- builds: the question and the key --> <!-- tests: fails first. With an external Tracker and the answer yes, the written config makes the sprint-owner gate pass -->

### Scripts take a repository argument

- `infra/plot-scripts-take-a-repo-argument` — the scripts a permission rule allows accept the repository as an argument, so a rule can name a Plot script by a fixed path instead of a `cd` (#4247) <!-- builds: a repo argument on the named scripts; the README's permission example --> <!-- tests: fails first. Each named script run from another directory with the repo argument answers as from inside the repository -->

### One entry for lifecycle pushes

- `infra/one-entry-for-lifecycle-pushes` — Plot's own lifecycle pushes go through one sanctioned entry point (#4244) <!-- builds: the entry point and its callers switched --> <!-- tests: fails first. Every lifecycle push site calls the entry point; a gate refuses a new direct push -->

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

- `infra/bundled-dependencies-without-advisories` — the board bundle carries `fast-uri` and `zod` versions with no published advisory (#4267) <!-- builds: updated dependencies and rebuilt bundles on main --> <!-- tests: the audit step reports no advisory for the bundled copies -->

### README leads with the path

- `docs/the-readme-leads-with-the-path` — the README states who Plot is for (one person and their coding agent), the prerequisites (git, `gh` signed in, Node 22.18 or newer, the plugin installed), and the five steps with each command and its expected result, written so a person or an agent can follow it; runtime mentions leave reader-facing text; teams and several agents appear later as how it scales; the plugin and marketplace descriptions match; the one 3.1.0-to-3.2.0 changeset, `'plot': minor` <!-- builds: README.md, .claude-plugin descriptions, the changeset --> <!-- tests: check-planning-core.sh rule 3 and the README skill-table check pass; a test reads each command the README's path names and finds its skill -->

### Docs serve readers

- `docs/the-docs-index-serves-readers` — `docs/README.md` indexes the reader documentation (adoption guide, configuration, lifecycle) and a Contributing section (`docs/domain/`, `docs/shell-and-domain.md`, `docs/definition-of-done.md`); loose internal files move to `docs/internal/` (release test lists, `sessionlogs/`, `runs/`, `research/`, `notes/`, `releases/`, `fleet-user-test.md`); the adoption guide follows the five-step path, names Node 22.18, and resolves #4301; plans, sprints, stories and panels stay and the index does not link them <!-- builds: docs/README.md, the moves with every link updated, the adoption guide --> <!-- tests: a link check over README.md and docs/ finds no broken relative link; the helper-table and plan-heading gates pass -->

### Path test

- `infra/the-30-minute-path-is-tested` — an e2e suite runs the five-step path in a sandbox repository with a local bare remote and a stubbed host, driving each step through its scripts and bundles, a person's approval given through the approve command with a person identity, and asserts that `/api/board` shows the plan in Development with its started mark <!-- builds: the e2e suite in test/e2e and its CI selection --> <!-- tests: the suite fails on main before the path's fixes and passes after them -->

## Notes

Design: approved by jwloka on 2026-12-19 (kept outside this repository). Triage of the open tickets on 2026-12-19: the tickets in `Issue:` are this plan's; fleet and runtime tickets are tracked outside this repository; #4296, #4303 and #4241 are deferred; #2650, #2690, #2733, #2756 and #2801 close as stale.
