# plot-idea

Create a plan for review: idea branch, plan file, and draft PR.

## Purpose

Spoke of the Plot workflow. Handles the first phase of git-native planning: creates an `idea/<slug>` branch, writes a plan file from template in `docs/plans/`, commits, pushes, and opens a draft PR. The plan is then refined on the branch before review.

## Tier

**Reusable / Publishable** — project-agnostic spoke of the Plot workflow. Adopting projects configure via a `## Plot Config` section in their `CLAUDE.md`.

## Testing

Validated as part of the Plot end-to-end lifecycle tests:

- **test-plot (v1):** Full lifecycle from `/plot-idea` through `/plot-ship`. Found and fixed input parsing and empty branch issues.
- **test-v2:** Full 4-phase lifecycle (Draft through Released). Verified the v2 refactoring works with the dispatcher and helper scripts.
- Used for real work: planned BDD test coverage via `/plot-idea development`.

## Provenance

Originated as part of the Plot workflow in a private project across 5 Claude Code sessions on 2026-02-07. Initially the `/idea` command (session 1), renamed to `/plot-idea` during the v2 refactoring (session 4). Migrated to a standalone skill in this repo.

See [plot/README.md](../plot/README.md) for the full development history and [plot/changelog.md](../plot/changelog.md) for commit-level details.

## Deliverable search

Step 3 searches the estate for what each slice declares it will build, through
[`plot-deliverable-search.sh`](../plot/scripts/plot-deliverable-search.sh), and
records the answer as the slice's `builds:` annotation in step 6.

**Measured over one week on the Plot repo:** five plans proposed something the
estate already had — `normalizeVersion` (10 callers),
`check-host-cli-callers.sh`, reconcile scan section 7, `readingLoss`,
`computeStatusDrift` — plus a sixth that spent two interrogation rounds on a
gate that had already moved. Every one was found by a grep and none by a round.

**It reports and refuses nothing.** A plan may legitimately propose replacing
something that exists, so the output names the file and line and the author
decides — the same posture as the title-similarity warning beside it.

**The search runs at creation rather than at approval** because the cost of a
duplicated deliverable is paid in the writing: the plan's prose, its rounds, its
brief. Two of the five were caught at approval only because somebody happened to
grep.

Contract tests: `test/reconcile/deliverable-search.test.mjs`.

## Shape and kept behaviour

Step 4 asks two questions beside the ceremony questions: the plan's shape (the letter `V`, `A`, `H`, `I` or `O`, the layer that holds the complexity, and who resolves it) and the existing behaviour the plan touches and must keep. Step 6 writes the answers on the `- **Shape:**` Status line and in a `### Kept behaviour` list under `## Design`, and then runs `plot-plan-checks.mjs duplicate-builds` over the new plan as a report. A light plan (Type `docs`, or one slice with `Impl: same branch`) gets no shape question and still writes its kept list.

The `Idea command` writes the factory's plans under `PLOT_UNATTENDED=1`, so the unattended agent answers both questions itself. Where no letter fits it writes no `Shape:` line; where it cannot locate the code it writes `Not derived: <reason>`, and it never writes `None:` for a list it did not derive. Of 296 factory PRs, 25 needed fix commits after the first review, and 11 of those 25 broke behaviour that existed before; no plan named that behaviour. Nothing reads the letter or the list mechanically: the panel's juror reads them.

Plan: [`a-plan-names-its-shape-and-what-it-keeps`](../../docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md). Contract tests: `test/reconcile/plot-idea-shape.test.mjs`.

## Known Gaps

- Input parsing is heuristic-based (slug extraction, title splitting) — unusual formats may need manual correction.
- No validation that `gh auth status` has sufficient scopes before attempting PR creation.

## Planned Improvements

- Configurable plan templates for different plan types (feature, bug, docs, infra).
- Pre-flight scope validation for GitHub CLI authentication.

## State branch

The commit this skill makes in a default-branch checkout is landed with `board/plot-state-cut.mjs --land` instead of a plain `git push`: the default branch is merged into HEAD and the record is pushed through `plot-push-main.sh`, which takes the push lock and pushes as the `Writer app` on a GitHub origin where one is declared. Where `## Plot Config` declares `State branch`, the state ref is merged in as well and the record is pushed at the state ref.
