# Juror: agent reader

Lens: a coding agent (Claude or Codex) that a person asks to read Plot's docs and to set Plot up or explain it. The questions: where the agent finds the authoritative text, whether a rendered site can drift from it, and which source the agent should trust.

Position: amend

## Where an agent reads Plot today

An agent that runs inside an installed Plot already holds the docs on disk at the installed release. `.claude-plugin/marketplace.json` on `origin/main` pins the plugin to `"ref": "v3.1.0"` (line 16), and the plugin cache for that version (`~/.claude/plugins/cache/plot-marketplace/plot/3.1.0/`) carries the whole repository at the tag: `README.md`, `AGENTS.md`, `docs/`, `skills/`. `skills/plot/SKILL.md:27` loads `intro-to-using-plot.md` by a relative path, so the skill reads the tutorial from that same tagged copy.

An agent that has not installed Plot yet reads the README on GitHub (`plot.pm` redirects there, per the plan's Motivation) or fetches a URL. Both show `main`, not a release. `git diff v3.1.0 origin/main -- README.md docs/adoption-guide.md skills/plot/intro-to-using-plot.md` is empty today, but the 3.2.0 consolidation rewrites exactly these files on `main` before 3.2.0 is tagged, so during the sprint `main` and the installed release disagree.

A hosted site adds a third reading. Its text is authoritative for an agent only if it is the repository's markdown at a named tag. Hand-written site pages are a sixth home for the lifecycle, beside the five the consolidation plan counts and removes.

The trust order an agent should follow: the files of the installed version (plugin cache or a checkout at the tag) first, the repository at the release tag second, the site last and only where it names the tag it was built from.

## 1. Contact with the consolidation plan

The two plans touch the same files. The consolidation plan (Approved 2026-12-19, sprint `one-person-one-agent-path`) fixes which files a reader opens: `README.md`, `docs/guide.md`, `docs/reference/commands.md`, `docs/reference/configuration.md`, `docs/how-plot-fits.md`, and a contributing section in `docs/README.md`. Slice `docs/the-docs-have-a-map` adds `docs/internal/docs-map.md` with a contract test that lists every reader-facing file with its audience and topic. That map is the page list a site needs; the docs-site plan's `[question-which-docs-become-pages]` asks for exactly what that slice builds.

The docs-site plan lists `docs/adoption-guide.md` and `docs/automation-spectrum.md` as pages in its Motivation. The consolidation turns both into pointers (slices `docs/one-guide-walks-the-path` and `docs/how-plot-fits-ci-and-review`). A site designed on today's file list renders pointer pages.

Sequencing: the consolidation is in the active sprint; the docs-site plan is a Draft with a brainstorm only. They do not collide if the brainstorm runs after the consolidation's map slice lands, and they complement each other if the site renders the map. They collide if the placeholder's three hand-written explainer pages (overview, as built, station by station) grow into the site's content, because those pages live outside the repository and no contract test or link check in this repository reads them.

## 2. The five open questions

`[question-where-the-site-lives]`: the 3.2.0 work implies the content lives in this repository as markdown, one home per topic, under the docs map's contract test. That settles where the text lives, not where the build lives. Genuinely open for the maintainers: whether the site's build and deploy (Cloudflare credentials, cadence) sit in this repository or in a separate repository that builds from a tag. From this lens either is acceptable on one condition: the site source holds no reader text, only templates, navigation and build config.

`[question-who-reads-it]`: the sprint design names two readers, a developer reading the README and a person who asks Claude or Codex to read it, and turns the README into numbered steps an agent can follow. So an agent is a named reader, not an option. The docs map's audience column (reader, operator, contributor) gives the rest. Genuinely open: whether the site also addresses an evaluator who has not decided to adopt, which needs pages the repository does not hold.

`[question-which-docs-become-pages]`: answered by the consolidation table and `docs/internal/docs-map.md`: the README, `docs/guide.md`, `docs/reference/`, `docs/how-plot-fits.md`, and the contributing index as a separate section. `docs/plans/`, `docs/sprints/`, `docs/stories/`, `docs/releases/` and `.plot/panels/` are planning records, not pages. Skill READMEs stay developer notes (consolidation, Kept behaviour). Genuinely open: whether `skills/plot/MANIFESTO.md` gets a page; the consolidation's own `[question-manifesto-home]` recommends a link from the index.

`[question-generated-or-hand-written]`: one home per topic implies generated. A hand-written page restates a topic the repository already holds, and the consolidation exists because five restatements drifted (measured 2026-12-19 in its Motivation). From this lens this question is closed: generated from the repository at a tag. Open only: the generator and theme.

`[question-versioned-per-release]`: the installed plugin is pinned to a tag, and an agent inside a session reads that tag's files. A site that shows `main` or only the newest release disagrees with every installation that has not updated. The minimum the 3.2.0 work implies: each page names the release tag it was built from and links its source file at that tag. Genuinely open: whether older releases keep their own pages.

## 3. What to do with the plan

Amend, then keep it in Draft until the consolidation's slices `docs/the-docs-have-a-map` and `docs/one-guide-walks-the-path` have merged. Changes:

- Record the answers the 3.2.0 work already gives (questions 3 and 4 above, the agent as a reader in question 2) as decided in the Design section, so the brainstorm spends its time on the location of the build, the evaluator audience and older versions.
- Add a constraint: the site renders the repository's markdown at a release tag and holds no reader text of its own. Every page names its tag and links its source file at that tag.
- Add a constraint: the site's navigation is read from `docs/internal/docs-map.md`, so a file the map names becomes a page and a page the map does not name does not exist.
- Replace the Motivation's file list (`docs/adoption-guide.md`, `docs/automation-spectrum.md`) with the consolidation's homes, or mark it as the pre-3.2.0 state.
- Name the placeholder's three hand-written explainer pages and decide their fate: move their content into a home the docs map names, or remove them. They must not stay as a parallel source.
- Add a Kept-behaviour line to the consolidation side, as a request to its implementer: reader-facing files use relative links only and no HTML that a static generator cannot render, so a site can render them later without edits.

## 4. What the plan leaves out for an agent reader

- A statement of precedence on the site and in the README: the installed version's files win over the site. Without it an agent that fetches the site and also reads the plugin cache meets two texts and cannot tell which applies.
- A version stamp on every page, and the tag in every source link. An agent cannot detect drift from a page that does not say which release it describes.
- A plain-text entry for agents: the raw markdown at stable URLs, or an `llms.txt` index built from the docs map. An agent reads markdown more reliably than rendered HTML with navigation chrome.
- The relation of `plot.pm` (redirect to the README on `main`) to `docs.plot.pm`. Two entry points that show different revisions are the drift this lens warns about.
- The scope line the sprint design sets: only Claude Code runs Plot, and Codex reads `AGENTS.md`. A site page that implies Codex runs the commands sends an agent to set up something that does not work.
- A link check over the built site, beside the consolidation's link check over the repository, so a page that points at a removed or moved file fails before it ships.
