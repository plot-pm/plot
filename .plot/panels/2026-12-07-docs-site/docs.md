# Documentation architect

Position: amend

Lens: information structure. The juror judges whether the homes that the consolidation plan creates can render as a site without a rewrite, what a static-site generator needs from the files, and whether the site's own pages duplicate the guide.

## 1. Contact with the consolidation plan

The docs-site plan depends on the consolidation plan, and it collides with it in one place. It does not complement it as written, because it names none of the consolidation's homes.

**Dependency: the page set.** The consolidation plan fixes the reader-facing set: `README.md`, `docs/guide.md`, `docs/reference/commands.md`, `docs/reference/configuration.md`, `docs/how-plot-fits.md`, and a contributor section in `docs/README.md`. Its slice `docs/the-docs-have-a-map` adds `docs/internal/docs-map.md`, which lists every reader-facing file with its audience and its one topic, under a contract test. That map is already the page manifest that a generator needs. The docs-site plan's question `[question-which-docs-become-pages]` lists "the files in `docs/`, the skills' docs, the README" (`docs/plans/2026-12-07-docs-site.md`, Open Questions) and does not name the map.

**Dependency: sequencing.** None of the target files exists in this worktree today: `docs/README.md`, `docs/guide.md`, `docs/reference/` and `docs/internal/` are all absent. A site design made now would be built on the 3.1.0 layout (`docs/adoption-guide.md`, `skills/plot/intro-to-using-plot.md`, `skills/plot/docs/quickstart.md`), which the consolidation turns into pointer files. Every page decision made before the consolidation lands would be made again after it.

**Collision: the placeholder's explainers.** The plan says docs.plot.pm holds "a landing page and three explainer pages (overview, as built, station by station)" whose source lives outside this repository (Motivation, "What exists today"). "Overview" answers the guide's question, and "station by station" answers the question that `docs/automation-spectrum.md` answers today ("Each station from an approved plan to a release", line 3) and that `docs/how-plot-fits.md` will answer. These are second homes for two topics. The consolidation's contract test reads only files in this repository, so it cannot see them. The docs-site plan must say what happens to them: retire them, or regenerate them from the repository's homes.

**Structural hazard the consolidation must not deepen: `docs/` is not a reader directory.** `docs/` holds 27 entries, and most are records: `plans/`, `sprints/`, `stories/`, `sessionlogs/`, `runs/`, `research/`, `superpowers/`, `notes/`, `prompts/`, `releases/`, six `release-*-test-list.md` and `release-2.7.0-acceptance.md`, `reaped-2026-09-04.md`, `process-census.md`, `fleet-user-test.md`. A generator pointed at `docs/` publishes all of them. The consolidation keeps those paths on purpose ("Kept behaviour"), so the site must take an allow-list, and the docs map is the right allow-list.

**Link style.** Reader docs link out of `docs/` into the repository root and into skills: `docs/adoption-guide.md` links `../README.md#which-stacks-plot-drives`, `../skills/plot-fleet/SKILL.md`, `../skills/plot-init/SKILL.md`, `../RELEASING.md` and `../skills/plot/units/README.md`. A site built from `docs/` alone breaks every one of these. The reader set crosses three roots: `README.md` at the repository root, `docs/`, and `skills/plot/MANIFESTO.md` (the consolidation's open question `[question-manifesto-home]` recommends that it stays there). Most generators can take a repository root as source with an include list, so this is solvable without moving files, but only if links between reader pages stay relative markdown links to `.md` files and links to non-reader files are recognisable.

**What already renders well.** The files have no front matter, start with one H1, and use plain CommonMark: `README.md` holds one HTML comment and no `<details>` or `<img>`; `docs/adoption-guide.md` holds none. A generator can take the H1 as the page title. The consolidation's rules ("headings name their subject", one line per paragraph) help a generated table of contents. No front matter is needed now, and none should be added to the repository's docs for the site's sake: a skill's `SKILL.md` front matter is read by the agent, and a second front-matter convention in docs would be one more thing to keep in sync.

## 2. The five open questions

`[question-where-the-site-lives]` is half answered. The content lives in this repository as markdown: the consolidation gives each topic one home here and holds it with a contract test, and a website repository that writes its own pages would be a second home. What remains open for the two maintainers is only where the build configuration and the deploy credentials live: a folder in this monorepo, or a separate repository that checks this one out at a tag. That is a deployment choice, not a content choice, and the plan should reword the question to say so.

`[question-who-reads-it]` is answered by the 3.2.0 design: a developer who reads the README, and a person who asks Claude or Codex to read it. The consolidation's table adds the operator (guide, reference) and the contributor (the `docs/README.md` contributor section). An agent reads the repository's markdown through the README's numbered steps, not the site. Open for the maintainers: whether contributor material appears on the site at all, or stays in the repository. The juror recommends that it stays in the repository, because the site's reader installs Plot, and Plot's internals change on every commit.

`[question-which-docs-become-pages]` is answered by the docs map: the reader rows of `docs/internal/docs-map.md` become pages, and nothing else does. Skill READMEs stay developer notes (consolidation, "Kept behaviour"), so they do not become pages. Open: whether `skills/plot/MANIFESTO.md` becomes a page; this follows the consolidation's `[question-manifesto-home]`.

`[question-generated-or-hand-written]` is answered: generated from the repository's files. A hand-written page for a topic that has a home is the duplication the consolidation removes. Open: the landing page only. It may be the rendered README, or a thin hand-written page that holds no topic and only links to the homes. The juror recommends the rendered README, so that the person who reads the site and the agent that reads the repository start from the same five steps.

`[question-versioned-per-release]` is genuinely open, and it has a constraint the plan does not state. Only Claude Code runs Plot, and a reader runs the plugin version that the marketplace installs, which is a release. `docs/reference/commands.md` reads each skill's front matter, so a site built from `main` describes commands and keys that the installed release does not have. The minimum answer is: build from the latest release tag, and name that version on every page. Whether older releases keep their own site is open for the maintainers.

## 3. What should happen to the plan

Amend. The plan's shape (one brainstorm, then re-slice) is right, but it asks five questions of which three are already answered by approved work, and it ignores the plan that fixes its input.

Make these changes:

1. Add a dependency on `the-docs-say-each-thing-once`: the brainstorm happens after its slices `docs/the-docs-have-a-map` and `docs/the-docs-say-each-thing-once` are merged, and the site plan is not approved before the 3.2.0 release.
2. Record the answers from section 2 in the plan as decided, each citing the consolidation plan: content stays in this repository; the docs map is the page list; pages are generated; contributor material and records under `docs/` are not pages. Leave two questions for the brainstorm: where the build and the deploy credentials live, and whether older releases keep a site.
3. Add a question on the landing page: the rendered README, or a hand-written page that links only.
4. State what happens to the placeholder's three explainers: they are retired when the site goes live, and no explainer page exists whose topic has a home in the docs map.
5. Hand two constraints to the consolidation plan as a note, so that its slices keep the docs renderable and do not need a later rewrite: reader pages link to each other with relative links to `.md` files and never to a heading anchor that the map does not own; and the docs map names each reader page's path, so a generator can read it as its include list. Neither needs a new gate now; both are cheap to keep and expensive to restore.
6. Reword the Changelog line once the brainstorm answers. "Replace the placeholder" is right; the line should also say that the site renders the repository's docs at a release.

## 4. What the plan leaves out

**Navigation.** A site needs a sidebar order. The plan does not say where it comes from. The docs map or `docs/README.md` should be its source, so that the order is not kept in a second file.

**Links to files that are not pages.** The reference will link to `skills/*/SKILL.md`, and the guide links to `RELEASING.md` and `skills/plot/units/README.md` today. The site must rewrite these to the repository's file view at the same release tag, or they become 404s.

**Redirects for moved paths.** The consolidation turns six files into pointers (`docs/adoption-guide.md`, `skills/plot/intro-to-using-plot.md`, `skills/plot/docs/quickstart.md`, and the three how-Plot-fits sources). A site needs no page for a pointer file; it needs a redirect. `plot.pm` redirects to the README today; the plan should say whether it redirects to the site after launch.

**A version banner.** Every page should name the release it describes, because the reader's installed plugin is a release and `main` is ahead of it.

**A link check on the built site.** The consolidation checks relative links in the repository. A rendered site adds link rewriting, so it needs its own check in the site's build, or a broken rewrite ships silently.

**The agent reader.** The 3.2.0 reader asks Claude or Codex to read the docs. A site that renders HTML only is harder for that reader than the repository's markdown. The plan should say whether the site also serves each page's markdown source, for example at a predictable `.md` path or in a single index file for agents, or whether agents are sent to the repository.

**Edit links and ownership.** Each page should link to its source file in this repository, so a correction lands in the one home. The plan names Cloudflare as the host but not who owns the deploy credentials; the "where" question decides that, and the plan should say so.

**Exclusion of records.** The plan must state that plans, sprints, stories, session logs, runs, research and release test lists under `docs/` are never pages, because a default generator configuration publishes them.
