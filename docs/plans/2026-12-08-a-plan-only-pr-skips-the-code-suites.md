# A plan-only PR skips the code suites

> `ciSelection` answers `planOnly: true` for a change whose every path lies under the plan, sprint, story or panel directories, and CI's `select` job then runs `gates` alone, so a plan PR reaches `validate` without the `corpus`, `helper-contracts-*`, `checks`, board and e2e jobs.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #4048
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, Jan Wloka, plan-PR #4049 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/a-plan-only-pr-skips-the-code-suites`
- **Delivered:** 2026-12-09
- **Released:** 2026-12-10, v2.45.0

## Changelog

- A pull request that changes only `docs/plans/**`, `docs/sprints/**`, `docs/stories/**` and `.plot/panels/**` selects `gates` and nothing else, and `validate` passes when `gates` and `select` pass.
- `plot-local-checks.mjs` names a plan-only change in its output, and prints the CI suites that the change skips.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. A plan PR's check rollup shows `corpus`, `helper-contracts-1`, `helper-contracts-2`, `board-integration` and `checks` as skipped, and `validate` stays the one required check. -->

## Motivation

Verified on `origin/main` at `f37d68c7e` on 2026-12-08. Issue #4048 measured plan PR #4021 (`idea/handoffs`, a plan file and panel files only): `select` 31 s, `gates` 98 s, `helper-contracts-1` 46 s, `helper-contracts-2` 78 s, `corpus` 337 s, `checks` 110 s, `validate` 4 s. `corpus` starts after `gates` (`ci.yml:554`), so the critical path is 31 + 98 + 337 = 466 s, about 8 minutes of wall time, and the sum of the job times is 704 s. Five feature-shapes plan PRs (#4041 to #4047) re-ran the set after each plan-text push.

What `origin/main` does today, each point read from the file named:

- **Plan data already narrows the selection, and it narrows it to the wrong tier.** `ciSelection` (`packages/domain/src/rules/local-checks.ts:675`) sets `corpus` for any path under `corpusGlobs` (`:436`: the plan directory, the sprint directory and `.plot/**`) and adds the test files that carry a `// plot-reads: <dir>` marker to `estateTests`. `ci-job-map.jq` turns `corpus: true` into the whole `corpus` job (337 s) and `estateTests` into `helper-contracts` with only those tests. The 46 s and 78 s of #4021 are therefore the estate readers alone, not the full contract suite.
- **`checks` runs for every change.** `validate` requires it with `require checks "$CHECKS" true` (`ci.yml:3128`), and its steps `Gate tests` (`:2732`), the two systemd steps and `Board build + artifact freshness` carry no `select` condition. Its three suites carry conditions (`:2744`, `:2983`, `:3012`, `:3023`) that read `false` for a plan PR, so the 110 s is gate tests, systemd and the board build.
- **The typechecks already live in `gates`.** `Domain typecheck`, `Board typecheck` and `Fleet typecheck` sit at `ci.yml:2574-2580`, in the job that starts at `:1709`, so skipping `checks` drops no typecheck.
- **`docs/stories/**` selects no job by path today.** It lies under no `corpusGlobs` glob, and a markdown file outside `skills/` is dropped from `$wide` (`ci-job-map.jq`), so a stories-only PR already runs `gates` and `checks` only.
- **`planDataOnly` is another rule.** It answers whether every path lies in `syncPathSet` (`local-checks.ts:706`), a set that holds neither `docs/stories/` nor `.plot/panels/` and that decides how a `main` push maps (`ci.yml:298`). The name stays and this plan adds a second field.

Where the issue's claim holds and where it does not: `gates` holds every check a plan change can fail by shape (`check-plan-headings`, `check-plan-routes`, `check-sprint-members`, `check-decision-count`, `check-prose-says-slice`), and the typecheck, board and e2e suites read no plan file. Two readers do read plan files. `test/reconcile/parser.test.mjs:10` declares `plot-reads: docs/plans` and parses every plan in the repository, and the corpus tests `plan-walk-estate`, `plan-walk-readings`, `plan-walk-cache` and eight others read the estate from `origin/<main>` and from every `origin/<prefix>*` branch (`packages/domain/corpus/production.ts:299-360`), which includes the PR's own branch. Skipping both means a plan the parser or the walk cannot read passes `validate` on the PR and fails on `main`. Open question `[question-estate-readers]` records this.

## Design

### Approach

- **`[decision-plan-only-rule]` `ciSelection` answers `planOnly`, and the workflow reads the answer.** `Selection` gains `planOnly: boolean` (`local-checks.ts`, beside `planDataOnly`). It is true when at least one changed path is not generated and every such path lies under `docs/plans/`, `docs/sprints/`, `docs/stories/` or `.plot/panels/`. The plan and sprint directories come from the `Plan directory` and `Sprint directory` config values that `corpusGlobs` already reads; the story and panel directories are constants of the rule. A path with a `..` segment lies under no directory, as in `syncPathVerdict`. An empty change and a change of generated paths only answer false. `ci.yml` and `ci-job-map.jq` read the field and decide nothing.
- **`[decision-plan-only-jobs]` A plan-only selection runs `gates` and skips every other job.** `scripts/ci-job-map.jq` maps `planOnly: true` to `corpus: false`, `corpus_tests: ""`, `contracts: false`, `contracts_tests: ""`, `board`, `delivery`, `domain`, `fleet`, `e2e`, `macos` and `census` all false, and to a new `checks: false`. The map reads `planOnly` before it reads `estateTests` or `untested`, so a plan-only change never widens.
- **`[decision-checks-skipped]` `checks` is skipped for a plan-only change, and `gates` keeps the typechecks.** `checks` holds the gate tests, the systemd steps, the board build and the three code suites, and none of them reads a plan file: `scripts/check-estate-readers.sh` (`ci.yml:2225`) fails a test that reads a plan directory without a `plot-reads` marker, and the only marked reader is `parser.test.mjs`. The typechecks stay in `gates` and cost seconds there, so splitting them out gains nothing. `checks` gains a `select` output `checks`, its `if:` reads it, and `validate` reads `require checks "$CHECKS" "$CHECKS_SELECTED"` where it reads `require checks "$CHECKS" true` today, so a skip passes only when the selection named the job `false`.
- **`[decision-pull-request-only]` The rule applies to `pull_request` runs.** A `main` push keeps today's mapping, in which the push maps as a pull request only where `planDataOnly` is true (`ci.yml:298`). The full run on `main` stays the safety net for a selection miss, and `planOnly` never reaches it.
- **`[decision-fail-open]` A failed ask keeps the whole set.** `select` fails open (`ci.yml:107`): a failed install, build or selection step selects every job, and a missing `planOnly` field in the answer reads as false. `validate` keeps requiring `gates` and `select`.
- **`[decision-symlink]` A symlink under `docs/plans/active/` is a path like any other.** `git diff --name-only --no-renames` lists the link by its own path, and the rule reads paths and never targets, so a changed `docs/plans/active/<slug>.md` link selects as plan-only. A link whose target lies outside the four directories changes no code, because the diff of the target path would appear in the same list and select as today. `check-plan-headings`, `check-sprint-members` and the index checks in `gates` read the links.
- **`[decision-local-parity]` `plot-local-checks.mjs` prints the same selection.** Its output gains the line `# plan-only change: CI runs gates only` and prints no test command for such a change, and the `# CI suites:` line names `gates` as the only suite that runs. `--ci` prints `planOnly` in its JSON answer, and the local and the CI runs read one rule.

### Open Questions

- [x] `[question-estate-readers]` Should a plan-only change that touches `docs/plans/**` still run the estate readers (`parser.test.mjs`, 46 s and 78 s on #4021) and the corpus tests that read the estate? This plan follows issue #4048 and skips them. A plan the parser cannot read then reaches `main` and fails the push run. Alternative: `planOnly` keeps `contracts_tests` for a path under the plan directory, which costs about 80 s and keeps today's guarantee. Recommendation: keep `estateTests` and skip the corpus, and decide with the issue's author before approval. Decided 2026-12-09: a plan-only change keeps the estate readers; see `2026-12-09-a-plan-only-pr-keeps-the-estate-readers.md`.
- [ ] `[question-corpus-subset]` Should the corpus tier run only the files that read plan data on a plan-only change? Fourteen corpus files name `docs/plans` or the estate refs; a subset would cut 337 s to the measured time of those files, which the plan does not have.
- [ ] `[question-checks-required]` Does the branch ruleset name `checks` by itself? `ci.yml` records that the ruleset (measured 2026-10-20, ruleset 24412719) names `validate` and `plot/review` only, so skipping `checks` changes no required check. The slice reads the ruleset again before it merges.

## Slices

### Plan-only selection

- `bug/a-plan-only-pr-skips-the-code-suites` — `ciSelection` answers `planOnly`, `ci-job-map.jq` and `ci.yml` map it to `gates` alone, and `plot-local-checks.mjs` prints it <!-- builds: Selection.planOnly and its rule in local-checks.ts, the planOnly branch of scripts/ci-job-map.jq, the checks output and its require in ci.yml, the plan-only line of plot-local-checks --> <!-- tests: tests that fail before the change. packages/domain/test/local-checks.test.ts: ciSelection over docs/plans/x.md and .plot/panels/y.md answers planOnly true (fails before: undefined); over docs/plans/active/x.md alone true; over docs/stories/s/DESIGN.md alone true; over a plan file and skills/plot/scripts/a.sh false; over a plan file and a generated path true; over generated paths only false; over no path false; over docs/plans/../x false; over docs/plans/x.md with a custom Plan directory of plans/ false. test/reconcile/ci-selection-jobs.test.mjs: the map of a planOnly answer gives corpus, contracts, board, domain, fleet, e2e, macos, census and checks all false and empty test lists, and gives the same map as today for a planDataOnly answer with planOnly false (fails before: corpus true). test/reconcile/ci-tiers.test.mjs: validate requires checks against the select output and fails a checks job skipped while the selection names it true. test/reconcile/local-checks.test.mjs: plot-local-checks over a plan-only change prints the line plan-only change and no test command (fails before: the corpus and estate lines) --> → TBD → #4052

## Notes

Created on 2026-12-08 from issue #4048. The sprint file is unchanged. The issue names the sprint `the-fleet-stops-only-where-it-must` (W51), and this plan leaves `Sprint:` empty until a person assigns it.

**Docs to update:** the comment block above `select` in `ci.yml` (the job map, `ci.yml:130-142`) names `checks` and the plan-only row; the TSDoc of `ciSelection` and `Selection.planOnly` states the rule; CLAUDE.md's Testing paragraph on CI's `select` job names the plan-only case. `docs/plans/2026-11-09-ci-reuses-green-runs.md` reads the job map and needs no change, because `checks` is not a reusable job.

**Proposed MoSCoW tier:** Should.
