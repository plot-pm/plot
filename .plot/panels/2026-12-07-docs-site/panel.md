# Panel: Decide on a docs site for Plot

- **Subject:** `docs/plans/2026-12-07-docs-site.md` (PR #3994, Draft, eins78)
- **Date:** 2026-12-19, requested by jwloka
- **Jurors:** adopter, agent-reader, maintainer, docs
- **Result:** unanimous `amend`

## What each juror looked at

- **adopter** read the plan, the consolidation plan and the README, and fetched `plot.pm` and `docs.plot.pm` on 2026-12-19.
- **agent-reader** read the plan, the consolidation plan, `.claude-plugin/marketplace.json` and an installed plugin copy; it did not fetch `docs.plot.pm`.
- **maintainer** read the plan, the consolidation plan, `scripts/ci-job-map.jq` and the timings of plan-only PR #4312, and fetched `docs.plot.pm`.
- **docs** read the plan, the consolidation plan and the link structure of `docs/`; it did not fetch the site.

## Where all four agree

- **The plan depends on the consolidation and does not name it.** `docs/internal/docs-map.md` from the 3.2.0 plan "The docs say each thing once" is the list of pages a site needs. A second navigation list beside it drifts.
- **Three of five open questions are already answered by 3.2.0:** the readers are a developer and the agent they ask; the pages are the docs map's reader rows; pages are generated from the repository's markdown, because a hand-written page is a second home for a topic.
- **The plan's "What exists today" is out of date** once 3.2.0 lands: `docs/adoption-guide.md` and `docs/automation-spectrum.md` become pointer files.
- **Sequencing:** the brainstorm runs after the consolidation is delivered, so after 3.2.0 ships (not before 2026-12-29).
- **The consolidation can keep the door open at no cost:** CommonMark only, relative `.md` links, no host-only markup in the reader homes, and the docs map as the one list of pages.
- **A site must name the release it describes.** The install pins a release tag (`marketplace.json` `ref`), so a site built from `main` can describe commands the installed version does not have.

## What remains genuinely open for the two maintainers

- Where the build and deploy live (this repository or a separate one), and who owns the hosting account, the deploy credential and DNS.
- Whether older releases keep their own pages, or the site shows the latest release only.
- Which address is the one front door (`plot.pm`, `docs.plot.pm`, or the README), and whether the landing page is the rendered README.
- Whether the manifesto and contributor material are pages.

## One finding that cannot wait for the brainstorm

Two jurors fetched `docs.plot.pm` on 2026-12-19: its landing and explainer pages describe Plot as a tool for teams and describe a fleet of agents, which contradicts the 3.2.0 positioning (one person and their coding agent). The explainers draw with a script, so an agent that fetches them gets markup, not text. No check in this repository sees that source. Before 3.2.0 ships its new README, the placeholder should either redirect to the README or carry the one-person positioning, the install command and a link to the 30-minute path.

## Shared blind spot

All four lenses read the plan as a docs question. None asked whether a site is needed at all for 3.2.0's readers: the sprint's acceptance test is a person or an agent following the README, and no juror measured a reader who starts at `docs.plot.pm`. The brainstorm should state what a site adds over the README and the repository's `docs/` before choosing where it lives.

## Proposed amendments to the plan (for its author)

1. Name the consolidation plan as a prerequisite, and make the first site slice wait for `docs/the-docs-say-each-thing-once`.
2. Record the three answered questions as decided, with the reasons above.
3. Add the open questions on the front door, the landing page and hosting ownership.
4. Add constraints: every page renders from a file the docs map lists; each page names its release tag and links its source at that tag; no build output is committed; a link check runs over the built site.
5. Rewrite "What exists today" against the 3.2.0 homes.
6. Fix or redirect the placeholder before 3.2.0 ships, as a separate small change.
