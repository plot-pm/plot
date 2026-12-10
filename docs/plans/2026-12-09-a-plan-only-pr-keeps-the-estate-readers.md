# A plan-only PR keeps the estate readers

> `ciSelection` names one list of estate readers, `parser.test.mjs` and eight corpus tests, and a plan-only change that touches the plan or sprint directory still runs them, so a plan the parser or the plan walk cannot read fails `validate` on its PR and not on `main`.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #4089
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-09, jwloka, plan-PR #4090 merged
- **Started:** 2026-12-09, Jan Wloka, `bug/a-plan-only-pr-keeps-the-estate-readers`
- **Delivered:** 2026-12-10
- **Released:** 2026-12-10, v2.45.0

## Changelog

- A pull request that changes `docs/plans/**` or `docs/sprints/**` and nothing outside the plan, sprint, story and panel directories runs `gates`, `test/reconcile/parser.test.mjs` and the eight corpus tests that read the repository's own plans or sprints. It skips the rest of the corpus, `helper-contracts` and the board suites.
- A pull request limited to `docs/stories/**` and `.plot/panels/**` runs `gates` only.
- `plot-local-checks.mjs` prints the reader tests for a plan change and states that CI runs them.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. A plan PR's check rollup shows `corpus` and `helper-contracts-*` as run with the reader tests only; `board-integration` and `checks` stay skipped, and `validate` stays the one required check. -->

## Motivation

#4052 (`a-plan-only-pr-skips-the-code-suites`) merged on 2026-12-09 at `aa91aa761`. `ciSelection` now answers `planOnly: true` for a change whose every path lies under the plan, sprint, story or panel directories (`packages/domain/src/rules/local-checks.ts:376`, `planOnlyChange`), and `scripts/ci-job-map.jq:15` maps that answer to every job false, with empty `corpus_tests` and `contracts_tests`. Issue #4089 records the effect: a plan the parser or the plan walk cannot read passes `validate` on its PR and fails on `main`.

Verified on `origin/main` at `e3e68864e` on 2026-12-09:

- **The selection drops readers it already computes.** `ciSelection` fills `estateTests` from `estateReaders` (`local-checks.ts:758`), and the branch of `ci-job-map.jq` for `planOnly == true` ignores it (`:15-21`). `plot-local-checks` drops the same field for a plan-only change (`packages/board/src/server/entry/local-checks.ts:406-411`, `tests: planOnly ? [] : tests`).
- **`parser.test.mjs` is the one marked contract reader.** Line 10 declares `// plot-reads: docs/plans`, and `scripts/check-estate-readers.sh` fails a `test/reconcile` test that lists a plan directory with no marker. It parses every plan in the repository.
- **Eight corpus tests read the repository's own plans or sprints.** Each sets `ROOT` to the repository and reads through `packages/domain/corpus/production.ts` (`readEstatePlanMeta` at `:309`, which reads `origin/<main>` and every prefixed branch; `listPlanFiles`; `listSprintSlugs`; `readSprintRelease`) or through the plan walk: `branch-claims`, `plan-shape-blind`, `plan-store`, `plan-walk-estate`, `sprint-item`, `sprint-score`, `slice-chain` and `slice-pr-annotation`. The other corpus files build a sandbox or a fixture and read no plan of the repository: `plan-walk-readings`, `plan-walk-cache` and `sprint-item-fixture` among them.
- **No marker names a corpus reader today.** `plotReads` reads `// plot-reads:` lines from test files that `tests` carries, and the corpus files arrive as `corpusFiles`, which `estateReaders` does not read.

The maintainer decided on 2026-12-09 that a plan-only change keeps the estate readers. This plan implements that decision and closes `[question-estate-readers]` of `2026-12-08-a-plan-only-pr-skips-the-code-suites.md`.

## Design

### Approach

- **`[decision-estate-readers]` A plan-only change that touches the plan or sprint directory runs the estate readers; one limited to `docs/stories/**` or `.plot/panels/**` runs none.** The reader set is `test/reconcile/parser.test.mjs` and the eight corpus tests named in Motivation. A plan-only change runs `gates`, the readers and nothing else: the rest of the corpus, `helper-contracts` beyond `parser.test.mjs`, the board, domain, fleet, delivery, e2e, macos and census jobs stay skipped. `validate` stays required and `checks` stays skipped, as #4052 built it.
- **`[decision-one-reader-list]` `ciSelection` names the reader set once, and the domain decides.** `Selection` gains `planOnlyReaders: { contracts: string[]; corpus: string[] }`, the readers a plan-only change runs. It is empty unless `planOnly` is true and at least one changed path lies under the plan or sprint directory. The contract reader comes from `estateReaders` over the `plot-reads` markers, as today. The corpus readers come from a list in `local-checks.ts` (`ESTATE_CORPUS_READERS`, an arrow-function export) that holds the eight corpus test paths, and `ciSelection` keeps only the entries present in `corpusFiles`. A test in `packages/domain/test` fails when an entry names no file and when a corpus test imports `readEstatePlanMeta`, `listPlanFiles`, `listSprintSlugs` or `readSprintRelease` and is missing from the list.
- **`[decision-job-map-follows]` `ci-job-map.jq` reads the field and decides nothing.** For `planOnly: true` the map sets `corpus` true with `corpus_tests` from `planOnlyReaders.corpus`, and `contracts` true with `contracts_tests` from `planOnlyReaders.contracts`, when the list is non-empty; every other job and `checks` stay false. An empty list keeps today's all-false map. `planOnly` stays the first branch, so a plan-only change never widens.
- **`[decision-local-parity]` `plot-local-checks` prints the same set.** For a plan-only change it keeps the line `# plan-only change: CI runs gates and the estate readers`, or `# plan-only change: CI runs gates only` where the reader list is empty, and it prints the `node --test` command for the contract reader and the `vitest` command for the corpus readers. `--ci` prints `planOnlyReaders` in its JSON answer.
- **`[decision-no-new-marker]` The corpus list is a constant and not a marker.** A `// plot-reads:` marker in a corpus file would give a second place that names the set, and `check-estate-readers.sh` reads `test/reconcile` only. One list in the domain, guarded by the test above, keeps one place.

### Open Questions

- [ ] `[question-reader-cost]` The eight corpus tests read `origin/<main>` and every prefixed branch, and the plan walk over this estate is the slow part of the tier. The slice measures the wall time of the eight files on a plan PR and records it in the PR. Alternative if it exceeds the 337 s of the whole tier minus a margin: run the three cheapest only. Recommendation: keep all eight until the measurement says otherwise.
- [ ] `[question-sandbox-readers]` `plan-walk-readings`, `plan-walk-cache` and `sprint-item-fixture` read sandboxes and fixtures and stay out of the set. A change to a plan's format can still break them, and the plan-format paths lie outside the four directories, so a change there is not plan-only. No action unless a plan-only change is shown to fail them.

## Slices

### Estate readers on a plan change

- `bug/a-plan-only-pr-keeps-the-estate-readers` — `ciSelection` names the estate readers for a plan-only change, `ci-job-map.jq` maps them, and `plot-local-checks` prints them <!-- builds: Selection.planOnlyReaders and ESTATE_CORPUS_READERS in local-checks.ts, the planOnly branch of scripts/ci-job-map.jq, the reader commands of plot-local-checks, the guard test over the corpus list --> <!-- tests: tests that fail before the change. packages/domain/test/local-checks.test.ts: ciSelection over docs/plans/x.md alone answers planOnly true and planOnlyReaders.contracts holding test/reconcile/parser.test.mjs and planOnlyReaders.corpus holding the eight corpus tests (fails before: undefined); over docs/sprints/s.md alone the same; over docs/stories/s/DESIGN.md and .plot/panels/y.md alone planOnly true and both lists empty; over docs/plans/x.md and docs/stories/s.md the readers of the plan path; over a plan file and skills/plot/scripts/a.sh planOnly false and empty lists; every ESTATE_CORPUS_READERS entry names a corpus test file, and every corpus test that imports readEstatePlanMeta, listPlanFiles, listSprintSlugs or readSprintRelease is in the list. test/reconcile/ci-selection-jobs.test.mjs: the map of a planOnly answer with readers gives contracts true with contracts_tests parser.test.mjs and corpus true with the eight corpus_tests, and board, delivery, domain, fleet, e2e, macos, census and checks false (fails before: all false); a planOnly answer with empty readers gives all false. test/reconcile/ci-tiers.test.mjs: validate passes with checks skipped and corpus and contracts run, and fails a reader job that failed. test/reconcile/local-checks.test.mjs: plot-local-checks over docs/plans/x.md prints the plan-only line, the parser.test.mjs command and the corpus command (fails before: no test command); over docs/stories/s/DESIGN.md alone prints no test command --> → TBD → #4091

## Notes

Created on 2026-12-09 from issue #4089. The sprint file is unchanged. The issue names the sprint `the-fleet-stops-only-where-it-must` (W51), and this plan leaves `Sprint:` empty until a person assigns it.

The maintainer decision of 2026-12-09 is the source of `[decision-estate-readers]`. The merged plan `2026-12-08-a-plan-only-pr-skips-the-code-suites.md` carries `[question-estate-readers]` ticked with a pointer here.

**Docs to update:** the comment block above `select` in `ci.yml` (the job map) names the plan-only readers; the TSDoc of `ciSelection` and `Selection.planOnlyReaders` states the rule; the header of `scripts/ci-job-map.jq`; CLAUDE.md's Testing paragraph on CI's `select` job.

**Proposed MoSCoW tier:** Should.
