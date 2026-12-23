# Juror: first-time adopter

Position: amend

Lens: a developer with an existing project who found Plot and wants to try it with one Claude Code session within 30 minutes. This juror judges what that person meets first (the README, docs.plot.pm, plot.pm) and whether two entry points help or confuse them.

## What the adopter meets today

Measured on 2026-12-19:

- `https://plot.pm` answers `302` to `https://github.com/plot-pm/plot/tree/main#readme`. The adopter reads the README of `main`.
- `https://docs.plot.pm/` is a landing page with three explainer links (`/explain/overview/`, `/explain/as-built/` and a third explainer). Its overview says Plot is "a planning workflow for teams that work with coding agents" and that one sheet shows "what the fleet of agents does when nobody is watching". The overview page source contains the word `fleet` 84 times and `fleetd` 42 times. The as-built page says "a planning workflow for teams that work with AI coding agents" and pins its facts to commit `3b5d3a1eda59`.
- The explainer pages draw with a script. Without scripts they say "read the tables in the page source". An agent that fetches the page gets CSS and key-value tables, not the path.
- Neither entry point names the other, and docs.plot.pm has no install command and no link to the five-step path.
- The install command in the README installs the release tag, not `main`: `.claude-plugin/marketplace.json` on `origin/main` lines 12 and 16 pin `version 3.1.0` and `ref v3.1.0`. The README that plot.pm shows is the text of `main`.

The 3.2.0 sprint positions Plot as planning for one person and their coding agent, with no promise of a runtime in this repository (`docs/plans/2026-12-19-one-person-one-agent-path.md`, *Approach* and *Kept behaviour*). So after 3.2.0 the README tells the adopter one story and docs.plot.pm tells a different one: teams, a fleet and a supervisor. The adopter cannot tell which one is current. That is the exact failure the consolidation plan names in its Motivation ("the lifecycle explained three times in three wordings"), moved from inside the repository to a second domain.

## 1. Contact with the consolidation plan

The docs-site plan depends on the consolidation plan and can collide with it. It does not complement it as written, because it was drafted on 2026-12-07, twelve days before the consolidation plan, and names none of its homes.

- Files. The consolidation plan creates the reader homes: `README.md`, `docs/guide.md`, `docs/reference/commands.md`, `docs/reference/configuration.md`, `docs/how-plot-fits.md`, the index `docs/README.md` (from the path plan's slice `docs/the-docs-index-serves-readers`) and the map `docs/internal/docs-map.md` with its contract test. The docs-site plan's *What exists today* (line 27) lists `docs/adoption-guide.md` and `docs/automation-spectrum.md` as the docs to publish. Both become pointer files under the consolidation plan (*Approach*, lines 41 and the *How Plot fits* slice). A site built from line 27's list would publish two pointers.
- Structure. The docs map is the answer to the docs-site question `[question-which-docs-become-pages]`: it lists every reader-facing file with its audience and its one topic. A site that takes its page list from anywhere else is a second list that can drift from the map.
- Collision. A page written by hand for the site is a reader-facing text outside the repository. The docs-map contract test reads only this repository, so it cannot see that page, and the duplicate-topic check of slice `docs/the-docs-say-each-thing-once` cannot find a second home on the site. The live explainers are already such pages.
- Sequencing. The consolidation's last slice, `docs/the-docs-say-each-thing-once`, is the earliest point where the set of pages is stable. A site built before it renders files that move or become pointers within the same sprint.

## 2. The five open questions

- `[question-where-the-site-lives]`: the 3.2.0 work implies that the source of every reader page is markdown in this repository, because the consolidation gives each topic one home there and gates it with a test. It does not decide where the build and the deploy live. That part stays open for the two maintainers: a folder in this repository or a separate repository that renders this repository's docs. From this lens both answers work if the text stays here.
- `[question-who-reads-it]`: answered by 3.2.0. The readers are a developer and the agent (Claude or Codex) that the developer asks to read the docs; Claude Code runs Plot, and Codex only reads. Contributor material is indexed separately (the consolidation's Contributing section). An operator of a fleet is not a reader of this repository's docs after the runtime moved. Still open: whether the site shows the Contributing section at all, or links to it on GitHub.
- `[question-which-docs-become-pages]`: answered by the docs map. The pages are the five homes of the consolidation table. Still open: whether the manifesto becomes a page (that is the consolidation's own open question `[question-manifesto-home]`) and whether skill READMEs, which stay developer notes, appear.
- `[question-generated-or-hand-written]`: the consolidation implies generated. A hand-written page is a second home that no gate can see. Still open: whether the site may add anything beyond navigation, for example a landing page or the explainer drawings, and if so under which rule they stay true to the markdown.
- `[question-versioned-per-release]`: 3.2.0 does not decide it, but the install mechanism narrows it. The adopter installs `ref v3.1.0`, so a site that renders `main` can describe a command or a flag that the installed plugin does not have. The site must at least show the docs of the latest release tag, or say which version it describes. Whether older releases keep their own pages stays open.

## 3. What should happen to the plan

Amend, with these changes:

1. Sequence the plan after the consolidation's slice `docs/the-docs-say-each-thing-once` merges. Record that as a `waits:` on the first site branch when the plan is re-sliced.
2. Add a constraint to the Design: every reader page on the site is rendered from a file the docs map lists, and the site holds no reader topic of its own. The map, not a hand-kept list, is the site's navigation.
3. Rewrite *What exists today* (line 27) against the 3.2.0 homes instead of the 3.1.0 files.
4. Add an interim action that does not wait for the brainstorm: until the site exists, docs.plot.pm must not contradict the 3.2.0 README. Either redirect it to the README as plot.pm does, or replace the landing text with the one-person positioning, the install command and a link to the README path, and mark the explainers as describing an earlier, team-and-fleet scope. This is the one item from this lens that cannot wait for sequencing, because 3.2.0 ships the new README while docs.plot.pm still says "teams" and "fleet".
5. Add a sixth open question: which address is the front door. Today plot.pm leads to the README and docs.plot.pm leads to explainers. The answer must name one canonical start, and the other address must lead to it.
6. Ask the consolidation plan to keep three properties so a site can render its output later, at no cost now: relative links between docs only (no absolute GitHub URLs to files in this repository), no markup that only GitHub renders (for example GitHub-only alert syntax or HTML layout) in the five homes, and stable heading text in the guide, because a site anchors on it.

Reject is wrong: the adopter does need one place to learn Plot, and docs.plot.pm already exists and is being read. Proceed as written is wrong: it would let a second entry point drift from the first in the same release that removes drift inside the repository.

## 4. What the plan leaves out for a reader

- The front door. The plan does not say what a reader sees at plot.pm versus docs.plot.pm, or that both must lead to the same start.
- The 30-minute path as the landing content. The adopter's first need is the five steps with each command, its expected result and what to do when it differs (the path plan's README slice). A landing page of drawings does not serve that.
- A version stamp. The reader must see which Plot release the page describes and that the install command gives that release. Without it, a page rendered from `main` misleads someone who installed `v3.1.0`.
- Prerequisites on the first screen: Claude Code, git, `gh` signed in, Node 22.18 or newer. The path plan puts them in the README; the site plan names none.
- Agent readability. An agent asked to read the docs must get the text, not a script-drawn sheet whose facts sit in page-source tables. The plan should require that every page reads as plain text without scripts, and consider a plain markdown or text view of each page.
- A way back when a step fails: a link to the issue tracker and to the guide's recovery steps.
- A measurement. The path plan measures the path from the README only (slice `docs/the-30-minute-path-is-measured-again`). The site plan sets no acceptance from the outside, for example that a person who starts at docs.plot.pm reaches a plan in Development in 30 minutes with the same steps.
