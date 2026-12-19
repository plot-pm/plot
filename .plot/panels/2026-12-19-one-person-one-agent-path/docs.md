# Juror: documentation and positioning

Position: amend

Lens: the claim "planning for one person and their coding agent", the README for a 30-second reader, the docs index, reader versus internal material in `docs/`, the plugin and marketplace descriptions, leftover runtime promises, and external names in the plan.

## 1. Does the sliced plan make the five-step path work in 30 minutes?

Mostly, for steps 2 to 5 on GitHub. Three stops on the path have no slice:

- **The board's Node requirement contradicts the stated prerequisite.** The README slice names "Node 22.18 or newer". `plot-board-setup` requires "the Node major the repository pins in `.nvmrc`" (`skills/plot-board-setup/SKILL.md:15`), and the probe reads the adopter's own `.nvmrc` (`skills/plot/scripts/plot-board-probe.sh:123-124`). The adoption guide tells the reader to `nvm install 26` and checks `node --version` starts with `v26` (`docs/adoption-guide.md:17-23`). An adopter on Node 22, or one whose project pins 20, stops at step 1 ("/plot-init with the board"). No slice decides which Node the board needs in an adopter repository.
- **`/plot-init` writes runtime material a one-agent reader does not need.** It writes `.plot/worker-prompt.sh`, `Worker command: PLOT_UNATTENDED=1 plot-worker-loop.sh` ("which nothing in this repository reads") and four role definitions `reviewer`, `fixer`, `unblocker`, `main-repair` (`docs/adoption-guide.md:46,54`). Step 1's output therefore contradicts the README's positioning. No slice removes or gates these outputs.
- **The "New to Plot?" link leads into the removed runtime.** `skills/plot/intro-to-using-plot.md:148-160` documents `/plot-dispatch`, `/plot-fleet --start`, `Worker command` and free agents; neither skill exists in `skills/` (checked with `ls skills`). README.md:61 links it as the first-time reader's walkthrough. The README and docs slices touch neither the intro nor this link.

## 2. Slice order

Each `###` heading is its own slice, so the README slice waits for every slice above it, including `bug/a-lost-passkey-can-be-replaced`, `feature/the-board-shows-the-moscow-tier`, `feature/the-board-orders-plans-by-age`, `infra/bundled-dependencies-without-advisories`, `infra/one-entry-for-lifecycle-pushes` and `infra/plot-scripts-take-a-repo-argument`. None of these is on the five-step path (passkeys, sprints and MoSCoW are not steps 1 to 5). They delay the README for no path reason. Move them below the path test, or below the docs slice.

`infra/the-30-minute-path-is-tested` sits last, after the README. Its test line says "the suite fails on main before the path's fixes" — that cannot be observed once the fixes have merged above it. Move it to directly after the measurement slice (written red, against the five steps), so each path-fix slice turns part of it green and the README slice waits for a green suite.

`feature/plot-init-asks-who-owns-sprints` only applies with an external `Tracker`; it is not on the GitHub path and needn't block the README.

## 3. Builds/tests lines

- Measurement: "tests: none (a record)" is acceptable, but nothing forces a second walk. Add a closing re-measurement (see amendment 5).
- README: "check-planning-core.sh rule 3 and the README skill-table check pass; a test reads each command the README's path names and finds its skill". Rule 3 checks only that a public file names no skill, script or bundle of a `removed` group (`scripts/check-planning-core.sh:29-30`); it does not read prose. "runtime mentions leave reader-facing text" has no check at all, and the README test passes on today's README, so it does not fail first.
- Docs: "a link check finds no broken relative link" is checkable but does not fail first, and it cannot tell reader docs from internal ones. The listed moves are an incomplete set (see 4).
- Path test: does not fail first in its current position (see 2).

## 4. What the plan promises that the repository cannot do, or omits

- **Runtime text the README and docs slices do not name.** README.md:17 ("Once five agents run at the same time"), :24 ("Parallel work needs no supervision. Agents claim branches"), :59 ("From install to the first autonomous run" — the guide's own title is now "From install to the first release"), :97-107 ("Several agents, one plan", claim-by-ref), :116 (board rows "Agents implementing now"), :207-229 (the Stories table, which links fleet stories: `the-master-agent-holds-the-fleet`, `the-fleet-delivers-a-scope-alone`, `the-supervisor-delivers-the-approved-scope`, `nothing-changed-nothing-runs`). The docs slice says the index will not link stories, but the README table still does. `docs/automation-spectrum.md`, linked twice from the README (:26, :141), has 33 lines naming fleet, fleetd or dispatch (`grep -c`).
- **Docs sorting misses files.** The move list omits `docs/superpowers/` (tracked: `git ls-files docs/superpowers` shows plans and specs), `docs/prompts/`, `docs/model-provenance.md`, `docs/review-status-rollout.md`, `docs/board-domain-model.md`, `docs/board-entity-properties.md`, `docs/plot-in-the-pipeline.md` and `docs/automation-spectrum.md`. Each needs a reader-or-internal decision. `docs/superpowers/` also carries an external plugin's name in a path.
- **External names.** "Kept behaviour" says "No public text names any repository, plugin or product outside this one." README.md:191 links `quatico-solutions/agent-skills`, and no slice removes it. The rule as written is also unsatisfiable: the README must name Claude Code to install a Claude Code plugin, and `gh`, git and Node are products. The plan itself names "Claude or Codex", "approach A of the design" and a design "kept outside this repository" — a reader of the plan cannot follow that reference.
- **Plugin and marketplace descriptions.** Today: "Git-native planning workflow for software development — idea, approve, deliver, release" (`.claude-plugin/plugin.json`), similar in `marketplace.json:3,11` and `package.json:4`. None promises a runtime, but none says "one person and their coding agent". The README slice covers them; `package.json:4` is not named and should be.
- **The started mark is pre-empted by an open question** while the path test asserts "with its started mark". If the measurement defers the started-mark slice, the path test's assertion has no owner. Say which property the test asserts in that case.

## 5. Most likely way the sprint ends with a README that promises a failing step

The README states "Node 22.18 or newer" as the prerequisite while the board, which step 1 starts, refuses any major but the one in the adopter's `.nvmrc` and the guide tells the reader to install Node 26. The path test runs inside this repository's CI on Node 26 with this repository's `.nvmrc`, so it passes and does not catch it. Second most likely: the README's "New to Plot?" link and the `automation-spectrum.md` links send the reader to `/plot-dispatch` and `/plot-fleet`, which do not exist.

## Amendments

1. Add a slice, before the README, that decides the board's Node requirement in an adopter repository (floor 22.18, or the declared pin) and makes `plot-board-probe.sh`, `plot-board-setup` and the README prerequisite agree. Test: a sandbox repository with `.nvmrc` of 22 and one with no `.nvmrc` both pass the probe's `node.supported`.
2. Extend `bug/plot-init-writes-the-agent-commands` (or add a slice) so `/plot-init` no longer writes `.plot/worker-prompt.sh`, `Worker command` or the four runtime role files on the one-agent path. Test: a freshly initialised repository holds none of them.
3. Extend the README slice to name the sections it removes or rewrites (README.md:13-29 Why, :97-107, :113-127 board rows, :207-229 Stories table, :191 external link, :59 link text), to rewrite or relabel `skills/plot/intro-to-using-plot.md` §"Working several branches at once", and to cover `package.json` `description`. Add a failing-first check: a grep over README.md, the files `docs/README.md` links, the intro and `.claude-plugin/*.json` for `fleet`, `fleetd`, `plot-dispatch`, `plot-fleet`, `Worker command`, `autonomous` and `several agents at once` finds nothing (or only in a named "how it scales" section).
4. Extend the docs slice's move list to every top-level entry in `docs/` with an explicit reader or internal decision, including `superpowers/`, `prompts/`, `automation-spectrum.md`, `review-status-rollout.md`, `model-provenance.md`, `board-*.md` and `plot-in-the-pipeline.md`; update `CLAUDE.md`/`AGENTS.md` links to moved files.
5. Reorder: measurement, then the path test (red), then the path fixes (init agent commands, unpushed card, init offers the board, Node requirement, started mark), then the README and docs slices, then a closing re-walk of the README's five steps by a person in a fresh repository, recorded beside the first measurement. Move the passkey, MoSCoW, age order, advisories, lifecycle push, repo argument and sprint-owner slices below the docs slice or into a separate wave that does not block the README.
6. Restate the external-name rule as "No public text names another repository or plugin; it names only the tools a reader must install (Claude Code, git, `gh`, Node)", and replace "approach A of the design" with the approach's content, since the design is not in this repository.
