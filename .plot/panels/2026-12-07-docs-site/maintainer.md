# Maintainer verdict: Decide on a docs site for Plot

Juror lens: a maintainer who pays for every choice (required checks on each docs edit, a second repository's deploy and credentials, release tracking, link checks, the docs map gate) and judges cost, ownership and sequencing against the 3.2.0 sprint, which ends 2026-12-28.

Position: amend

## Summary

The docs-site plan (`docs/plans/2026-12-07-docs-site.md`, PR #3994) complements the consolidation plan (`docs/plans/2026-12-19-the-docs-say-each-thing-once.md` on `origin/main`) and depends on it. It must not run before the consolidation lands. Four of its five open questions are mostly answered by the 3.2.0 work. The plan needs three changes: sequencing after 3.2.0, a rewritten "What exists today", and one constraint on the consolidation that lets a site render the docs later at no extra cost. One fact makes the cost question urgent now: the live placeholder at docs.plot.pm describes "the fleet of agents", and no check in this repository sees it.

## 1. Point of contact with the consolidation plan

The two plans touch the same files and the same structure, at different times.

- **Same source files.** The docs-site plan lists today's docs as `docs/adoption-guide.md`, `docs/automation-spectrum.md` and `docs/domain/` (plan, "What exists today"). The consolidation turns `adoption-guide.md` and `automation-spectrum.md` into pointer files (slices `docs/one-guide-walks-the-path` and `docs/how-plot-fits-ci-and-review`), and `docs/the-docs-index-serves-readers` in `2026-12-19-one-person-one-agent-path.md` moves every loose internal file to `docs/internal/`. A brainstorm held on today's file list decides on files that stop existing in 3.2.0.
- **Same page list.** The consolidation's `docs/internal/docs-map.md` lists every reader-facing file with its audience and its one topic, and a contract test fails on a reader file the map omits (slice `docs/the-docs-have-a-map`). That is exactly the list a site needs for its pages and its navigation. A site that keeps its own navigation list is a second list, and the two drift. The site must read the docs map.
- **Same link check.** `docs/the-docs-index-serves-readers` adds a relative-link check over `README.md`, `docs/`, `skills/`, `test/`, `CLAUDE.md` and `AGENTS.md`. A site build in the same repository reuses it. A site in a second repository needs its own check, run against a release tag, and pays for it twice.
- **Sequencing.** The consolidation is a Should item of the active sprint `docs/sprints/2026-W51-one-person-one-agent-path.md` (Start 2026-12-19, End 2026-12-28, Release 3.2.0). The docs-site plan is in no sprint. It collides only if someone starts it before 3.2.0 ships. It complements the consolidation once the homes exist.

## 2. The five open questions

**`question-where-the-site-lives`.** 3.2.0 implies this repository, and the cost reading supports it. The CI job map (`scripts/ci-job-map.jq:14`, described at `.github/workflows/ci.yml:125-128`) runs only the `always` checks for a markdown file outside `skills/`. Measured on PR #4312 (two plan files, 2026-12-19): `select` 21 s, `gates` 70 s, `validate` 3 s, about 4.5 minutes in total because plan data also selects `corpus` and the helper contracts. A pure `docs/*.md` change selects fewer jobs. So the plan's stated cost ("every site edit waits for this repository's required checks") is about two minutes of gates plus the `plot/review` pass required since 2026-10-15, not the full suite. The expensive case is markdown under `skills/`, which selects every job; the consolidation moves the reader texts out of `skills/plot/` into `docs/`, so 3.2.0 lowers this cost. A second repository adds a Cloudflare deploy credential, a tag-tracking job, a second link check and a second review route, and it needs an owner for each. What stays open for the two maintainers: whether the deploy job runs on a push to `main` that touches reader docs, or on the release tag (`release.yml:29` already reacts to tags), and who holds the Cloudflare account and the DNS for plot.pm.

**`question-who-reads-it`.** Answered by the 3.2.0 design: a developer who reads the README, and a person who asks Claude or Codex to read it. An agent is a reader, so the pages must stay plain markdown that an agent can fetch from the repository as well. Contributors already have a separate home (the Contributing section of `docs/README.md`). Teams and several agents appear only as "how it scales" (slice `docs/the-readme-leads-with-the-path`). Open: whether the contributor section is published on the site at all.

**`question-which-docs-become-pages`.** Answered by the docs map: the pages are the files the map marks as reader-facing (README, `docs/guide.md`, `docs/reference/`, `docs/how-plot-fits.md`). Skill READMEs stay developer notes (consolidation "Kept behaviour"), so they are not pages. `docs/plans/`, `docs/sprints/`, `docs/stories/`, `docs/internal/` and `.plot/panels/` are not pages. Open: whether `skills/plot/MANIFESTO.md` is a page, which hangs on the consolidation's own `question-manifesto-home`.

**`question-generated-or-hand-written`.** 3.2.0 implies generated. The consolidation exists because Plot told its story in five places that drifted (its Motivation, measured 2026-12-19). A hand-written site is a sixth place. Open: only the landing page and any drawings, which have no markdown home today.

**`question-versioned-per-release`.** Answered for now: latest only. Plot ships one major line, 3.2.0 makes the README the path, and `docs/releases/` plus the changelog already record per-release changes. Versioned pages multiply the link check and the deploy per tag. Genuinely open only if an adopter pins an old major, and no adopter is named who does.

**Genuinely open for the two maintainers:** where the deploy runs (main push or tag), who owns the Cloudflare account and the DNS, whether contributor docs are published, and the landing page content.

## 3. What should happen

Amend the plan, then hold it until 3.2.0 ships. Change these points:

1. **Sequencing.** Add to Notes: the brainstorm runs after the 3.2.0 release and after `the-docs-say-each-thing-once` is Delivered, not before 2026-12-29. Keep the plan out of the 3.2.0 sprint. The 3.2.0 Must item (the 30-minute path) still has open slices, and a second docs effort in the same nine days competes for the same two reviewers.
2. **"What exists today".** Rewrite it to name the 3.2.0 homes (`README.md`, `docs/guide.md`, `docs/reference/`, `docs/how-plot-fits.md`, `docs/README.md`, `docs/internal/docs-map.md`) and the link check, instead of `adoption-guide.md` and `automation-spectrum.md`.
3. **Pre-answers.** Record the answers above for `question-who-reads-it`, `question-which-docs-become-pages`, `question-generated-or-hand-written` and `question-versioned-per-release` as recommendations, so the brainstorm spends its time on where the site lives and who owns the deploy.
4. **A constraint the consolidation must keep, noted in the consolidation plan.** Reader docs stay CommonMark with relative links and no raw HTML, and `docs/internal/docs-map.md` is the one list of reader pages. A site that renders later reads the map and adds no second navigation list. This costs the consolidation nothing and keeps the site option cheap.
5. **The live placeholder.** Add one immediate action outside the brainstorm: the placeholder at docs.plot.pm says "what the fleet of agents does on its own" and its station-by-station page shows "what the fleet does" (read 2026-12-19). That contradicts the 3.2.0 positioning and the `public-plot-narrows-to-planning` sprint. Either take those pages down or point the landing page at the README until the site is built. This is also the measured cost of a site whose source lives outside the repository: it drifted, and no gate here saw it.
6. **Ownership.** Name the owner of the Cloudflare account, the deploy credential and the DNS in the plan, not only the plan's Assignee.

## 4. What the plan leaves out

- **Ownership of the running site**: who holds the deploy credential, who rotates it, who is told when a deploy fails, and what happens to docs.plot.pm and plot.pm while the site is down.
- **A build check**: a site build that fails on a broken link, an unmapped page or a missing anchor, run where the docs change. Without it the site breaks after a docs PR merges green.
- **The URL contract**: page paths on the site against file paths in the repository. When the consolidation turns a file into a pointer, the site URL must redirect too, or external links break. `plot.pm` today redirects to the README, so that redirect needs a decision as well.
- **The agent reader**: an agent asked to read the docs reads the repository's markdown or fetches the site. The plan must say which one is canonical and whether the site serves raw markdown or an index an agent can fetch.
- **Generated output**: the build output must not be committed. `scripts/check-no-bundle-diff.sh` already refuses generated bundles in a diff; the site's output needs the same rule or a place outside the tree.
- **Sizing**: the plan names no budget. One deploy job, one build check and one redirect table are the minimum, and the plan should say who reviews each.
