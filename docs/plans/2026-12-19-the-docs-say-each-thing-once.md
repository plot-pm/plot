# The docs say each thing once

> Each topic a reader needs has one home: the README is the short way in, one guide walks the path, one reference lists the commands and keys, and contributor material stays apart.

## Status

- **State:** Released
- **Type:** docs
- **Sprint:** one-person-one-agent-path
- **Review:** pr
- **Impl:** own branches
- **Shape:** V — the reader-facing interface of the docs: where a person or an agent finds each topic, on unchanged product behaviour; acceptance from the outside (a reader finds each topic in one place, every link resolves)
- **Approved:** 2026-12-19, jwloka, plan-PR #4312 merged
- **Started:** 2026-12-20, Jan Wloka, `docs/the-docs-have-a-map`
- **Started:** 2026-12-21, Jan Wloka, `docs/one-guide-walks-the-path`
- **Started:** 2026-12-21, Jan Wloka, `docs/one-reference-lists-commands-and-keys`
- **Started:** 2026-12-21, Jan Wloka, `docs/the-skill-descriptions-say-what-each-command-does`
- **Started:** 2026-12-21, Jan Wloka, `docs/how-plot-fits-ci-and-review`
- **Started:** 2026-12-21, Jan Wloka, `docs/the-docs-say-each-thing-once`
- **Delivered:** 2026-12-21
- **Released:** 2026-12-21, v3.2.0

## Changelog

- The documentation has one home per topic: the README is the short way in, `docs/guide.md` walks the whole path and the everyday use of Plot, `docs/reference/` lists every command and every config key, and `docs/how-plot-fits.md` explains how Plot sits beside CI and review. Contributor material is indexed separately, and each command's one-line description says what it does in the same words.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes. -->

## Motivation

Plot 3.1.0 tells its own story in five places that overlap and drift: the README ("Start here", "Lifecycle", "Configuration", "Skills"), `docs/adoption-guide.md` (254 lines), `skills/plot/intro-to-using-plot.md` (246 lines, linked from the README as "New to Plot?"), `skills/plot/docs/quickstart.md`, and three pages on automation, the pipeline and the review rollout (`docs/automation-spectrum.md`, `docs/plot-in-the-pipeline.md`, `docs/review-status-rollout.md`). A reader, or an agent asked to read the docs, meets the lifecycle explained three times in three wordings and cannot tell which one is current. Measured 2026-12-19.

The plan `one-person-one-agent-path` rewrites the README around the 30-minute path and indexes the reader docs; it does not merge the overlapping texts. This plan does, after that plan's docs slices.

## Design

### Approach

One home per topic, by the reader's question:

| Reader's question | Home | Comes from |
|---|---|---|
| Is Plot for me, and how do I start? | `README.md` (short: who, why, the five steps, links) | README "Why", "Start here" |
| How do I use Plot, step by step and every day? | `docs/guide.md` | `docs/adoption-guide.md`, `skills/plot/intro-to-using-plot.md`, `skills/plot/docs/quickstart.md`, README "Lifecycle" |
| What does command X or key Y do? | `docs/reference/commands.md`, `docs/reference/configuration.md` | README "Skills", "Configuration", "Which stacks Plot drives"; skill SKILL.md front matter |
| How does Plot sit beside CI, review and a release? | `docs/how-plot-fits.md` | `docs/automation-spectrum.md`, `docs/plot-in-the-pipeline.md`, `docs/review-status-rollout.md` |
| How is Plot built? | Contributing section of `docs/README.md` | `docs/board-domain-model.md`, `docs/board-entity-properties.md`, `docs/definition-of-done.md`, `docs/shell-and-domain.md`, `docs/domain/` |

A source file whose content moved keeps a short pointer to its new home where a skill or an external link names it: `skills/plot/SKILL.md:27` loads `intro-to-using-plot.md` as its human-facing tutorial, so that file becomes a pointer to `docs/guide.md`, not a deletion. `docs/adoption-guide.md` becomes a pointer to `docs/guide.md`.

A docs map, `docs/internal/docs-map.md`, lists every reader-facing file with its audience and its one topic; a contract test reads it, so a new reader doc without a home fails.

Writing rules apply as everywhere: ASD-STE100, one line per paragraph, headings name their subject, no runtime promises, and no name of the repository the multi-agent runtime moved to.

### Kept behaviour

- The README's five-step path and positioning from `one-person-one-agent-path` stay as that plan writes them; this plan only moves detail out of the README into the guide and the reference.
- Every relative link in `README.md`, `docs/`, `skills/`, `test/`, `CLAUDE.md` and `AGENTS.md` resolves after each slice.
- `skills/plot/SKILL.md` still finds a human-facing tutorial at the path it names.
- `docs/plans/`, `docs/sprints/`, `docs/stories/`, `docs/releases/` and `.plot/panels/` keep their paths.
- Skill READMEs (`skills/*/README.md`) stay developer notes beside their skill.

### Site-ready markdown

A later docs site may render the reader homes without a rewrite (panel on PR #3994, 2026-12-19, `.plot/panels/2026-12-07-docs-site/panel.md`). So every reader home this plan writes keeps two rules:

- Plain CommonMark: no raw HTML, no markup only one git host renders, and no front matter.
- Links between reader docs are relative `.md` links; the docs map (`docs/internal/docs-map.md`) is the one list of reader pages, with each page's path.

### Open Questions

- [ ] `[question-manifesto-home]` Does the manifesto stay at `skills/plot/MANIFESTO.md` (the design authority a skill reads) with the docs index linking it, or move? Recommendation: stay, linked from the index's Design section.

## Slices

### Docs map

- `docs/the-docs-have-a-map` — `docs/internal/docs-map.md` lists every reader-facing markdown file (README, `docs/`, `skills/plot/*.md` that a reader opens) with its audience (reader, operator, contributor) and its one topic, and names each overlap the later slices remove; a contract test fails where a reader-facing file is missing from the map, where a reader-facing file holds raw HTML or front matter, or where a link between reader-facing files is absolute <!-- waits: docs/the-docs-index-serves-readers --> <!-- builds: docs/internal/docs-map.md, the contract test --> <!-- tests: fails first. The test lists the reader-facing files and fails on one the map does not name --> → #4337

### One guide

- `docs/one-guide-walks-the-path` — `docs/guide.md` holds the path in depth and the everyday use of Plot (plans, slices, approving, implementing, delivering, releasing, sprints, issues, the review gate as tier two, a Bitbucket repository), merged from `docs/adoption-guide.md`, `skills/plot/intro-to-using-plot.md` and `skills/plot/docs/quickstart.md`, each told once; those three files become pointers to it; the README's "Lifecycle" and "New to Plot?" link to it <!-- builds: docs/guide.md, three pointer files, README links --> <!-- tests: the link check passes; the docs-map test names guide.md as the one home of the lifecycle; a test fails where a pointer file holds more than its pointer --> <!-- waits: docs/the-readme-leads-with-the-path --> → #4376

### One reference

- `docs/one-reference-lists-commands-and-keys` — `docs/reference/commands.md` lists every public command with what it does and its key flags, read from each skill's front matter; `docs/reference/configuration.md` lists every `## Plot Config` key the public code reads, with its default and meaning, and marks the keys an installed extension reads; the README's "Skills" and "Configuration" sections shrink to a pointer and the stack table <!-- builds: the two reference pages, README pointers --> <!-- tests: fails first. A test fails where a skill under skills/ has no row in commands.md, or a key that plot-config.sh is asked for in public code has no row in configuration.md --> <!-- waits: docs/the-readme-leads-with-the-path --> → #4377

### Skill descriptions

- `docs/the-skill-descriptions-say-what-each-command-does` — the one-line `description` in each `skills/*/SKILL.md` front matter, which a person and an agent read in the command list, says what the command does for one person and their coding agent, in the words the README and the reference use, and promises nothing this repository does not ship; `docs/reference/commands.md` reads these lines <!-- builds: the description lines of every skill, the plugin and marketplace descriptions checked against them --> <!-- tests: fails first. A test fails where a skill's description names a command or component this repository does not ship, exceeds the length the command list shows, or differs from its row in commands.md --> → #4378

### How Plot fits

- `docs/how-plot-fits-ci-and-review` — `docs/how-plot-fits.md` explains how Plot sits beside CI, the review status and a release, merged from `docs/automation-spectrum.md`, `docs/plot-in-the-pipeline.md` and `docs/review-status-rollout.md`; the three become pointers, and `test/reconcile/automation-spectrum.test.ts` reads the new page <!-- builds: docs/how-plot-fits.md, three pointers, the test path --> <!-- tests: the link check and automation-spectrum.test.ts pass against the new page --> → #4379

### Each thing once

- `docs/the-docs-say-each-thing-once` — the docs index links each home once; the docs-map test also fails where two reader-facing files carry a heading for the same topic the map assigns to one home; a last read-through by an agent following only the README and the index finds each of the five reader questions answered in one place <!-- builds: the index's final links, the duplicate-topic check --> <!-- tests: fails first. A fixture with the lifecycle explained under two homes fails the check; the real docs pass --> → #4380

## Notes

Planned on 2026-12-19 at jwloka's request to consolidate the docs in the 3.2.0 sprint, as its own plan beside `one-person-one-agent-path`, whose README and docs-index slices this plan waits for.
