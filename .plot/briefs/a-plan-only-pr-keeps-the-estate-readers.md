## Implementation brief — a-plan-only-pr-keeps-the-estate-readers

- **Plan (canonical):** `docs/plans/2026-12-09-a-plan-only-pr-keeps-the-estate-readers.md` on `main`
- **Approved:** 2026-12-09, jwloka, plan-PR #4090 merged
- **Branch:** `bug/a-plan-only-pr-keeps-the-estate-readers` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the PR review channel (`Review: pr`)

One slice, no slice above or below it, no `waits:` line. Issue #4089.

### What to build

#4052 (`a-plan-only-pr-skips-the-code-suites`) made a PR whose every path lies under the plan, sprint, story or panel directories run `gates` alone. Effect, recorded in #4089: a plan that `test/reconcile/parser.test.mjs` or the plan walk cannot read passes `validate` on its PR and fails on `main`. The maintainer decided on 2026-12-09 that a plan-only change keeps the estate readers. This slice implements that decision.

The mechanism sits on three existing seams:

- `ciSelection` in `packages/domain/src/rules/local-checks.ts` (about `:745-760`) already computes `estateTests` from `estateReaders` and answers `planOnly`. Add `Selection.planOnlyReaders: { contracts: string[]; corpus: string[] }`. It is empty unless `planOnly` is true and at least one changed path lies under the plan or sprint directory. `contracts` comes from `estateReaders` over the `plot-reads` markers (today that is `test/reconcile/parser.test.mjs`). `corpus` comes from a new arrow-function export `ESTATE_CORPUS_READERS` holding the eight corpus test paths, filtered to the entries present in `corpusFiles`.
- `scripts/ci-job-map.jq` reads `.planOnly == true` first (`:13`) and sets every job false. For a non-empty `planOnlyReaders`, set `corpus` true with `corpus_tests` from `planOnlyReaders.corpus` and `contracts` true with `contracts_tests` from `planOnlyReaders.contracts`. Keep every other job and `checks` false. An empty list keeps today's all-false map. The `planOnly` branch stays first, so a plan-only change never widens.
- `packages/board/src/server/entry/local-checks.ts` (`:393-415`) blanks `tests` for a plan-only change (`tests: planOnly ? [] : tests`). Print instead the `node --test` command for the contract reader and the `vitest` command for the corpus readers, keep the `PLAN_ONLY_LINE` wording as `# plan-only change: CI runs gates and the estate readers`, or `# plan-only change: CI runs gates only` where the list is empty. `--ci` prints `planOnlyReaders` in its JSON answer.

The eight corpus readers (each reads this repository's own plans or sprints through `packages/domain/corpus/production.ts` or the plan walk): `branch-claims`, `plan-shape-blind`, `plan-store`, `plan-walk-estate`, `sprint-item`, `sprint-score`, `slice-chain`, `slice-pr-annotation`, each as `packages/domain/corpus/<name>.corpus.test.ts`.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **A plan-only change touching the plan or sprint directory runs the readers; one limited to `docs/stories/**` or `.plot/panels/**` runs none.** A story or panel file is read by no estate reader.
- **The reader set is `parser.test.mjs` plus the eight corpus tests, and nothing else.** `plan-walk-readings`, `plan-walk-cache` and `sprint-item-fixture` build a sandbox or fixture and read no plan of the repository, so they stay out. A change to the plan format lies outside the four directories, so it is not plan-only and runs everything anyway (`[question-sandbox-readers]`, no action).
- **The domain decides; the job map does not.** `ci-job-map.jq` reads `planOnlyReaders` and decides nothing. Do not add a path list or a condition to the jq.
- **The corpus list is a constant, not a `// plot-reads:` marker.** Measured: `plotReads` reads markers from files that `tests` carries, the corpus files arrive as `corpusFiles`, and `estateReaders` does not read them; `check-estate-readers.sh` reads `test/reconcile` only. A marker in a corpus file would be a second place that names the set. One list in the domain, guarded by a test, keeps one place (`[decision-no-new-marker]`).
- **`validate` stays required and `checks` stays skipped,** as #4052 built it. Board, domain, fleet, delivery, e2e, macos and census jobs stay skipped for a plan-only change.
- **Style:** `ESTATE_CORPUS_READERS` and every function you write is an arrow (`export const f = (…) => …`). The domain's TSDoc states the rule factually; reasoning goes in the commit message.
- **Absent is not false.** An empty `planOnlyReaders` means "run none", and a field missing from an older selection JSON must read as empty, not crash the jq. Read the exit code of the reader jobs, not their emptiness: `validate` fails when a reader job failed.
- **Open question `[question-reader-cost]`:** the eight corpus tests read `origin/<main>` and every prefixed branch. Measure their wall time on a plan PR and record it in the PR description. Keep all eight unless the time exceeds the 337 s of the whole tier minus a margin; then run the three cheapest only and say so in the PR.

### Done when

The plan's `## Slices` `<!-- tests: -->` block is the specification. The assertions that exist because a naive implementation would pass without them:

- `packages/domain/test/local-checks.test.ts`: `ciSelection` over `docs/plans/x.md` alone answers `planOnly` true with `planOnlyReaders.contracts` holding `test/reconcile/parser.test.mjs` and `planOnlyReaders.corpus` holding the eight paths; the same over `docs/sprints/s.md`; both lists empty over `docs/stories/s/DESIGN.md` and `.plot/panels/y.md` alone (catches a reader set that ignores the directory split); over a plan file plus a story file the plan path's readers (catches "any story path clears the list"); over a plan file plus `skills/plot/scripts/a.sh`, `planOnly` false and empty lists (catches readers leaking into a widened change).
- Guard test in the same file: every `ESTATE_CORPUS_READERS` entry names a corpus test file, and every corpus test that imports `readEstatePlanMeta`, `listPlanFiles`, `listSprintSlugs` or `readSprintRelease` is in the list. It catches a ninth reader added later and forgotten, and a renamed file left in the list.
- `test/reconcile/ci-selection-jobs.test.mjs`: the map of a `planOnly` answer with readers gives `contracts` true with `contracts_tests` `parser.test.mjs` and `corpus` true with the eight `corpus_tests`, and board, delivery, domain, fleet, e2e, macos, census and `checks` false (fails before: all false); a `planOnly` answer with empty readers gives all false.
- `test/reconcile/ci-tiers.test.mjs`: `validate` passes with `checks` skipped and `corpus` and `contracts` run, and fails when a reader job failed (catches a `validate` that treats the reader jobs as optional).
- `test/reconcile/local-checks.test.mjs`: `plot-local-checks` over `docs/plans/x.md` prints the plan-only line, the `parser.test.mjs` command and the corpus command; over `docs/stories/s/DESIGN.md` alone it prints no test command.

Plus the docs the plan names: the comment block above `select` in `.github/workflows/ci.yml`, the TSDoc of `ciSelection` and `Selection.planOnlyReaders`, the header of `scripts/ci-job-map.jq`, and CLAUDE.md's Testing paragraph on CI's `select` job (then `./scripts/check-agents-md.sh --write` for the Codex mirror). Add a changeset (`'plot': patch`, description first, `plan:` and `bumps:` block last, as in `.changeset/a-plan-only-pr-skips-the-code-suites.md`) and run `./scripts/check-changeset-packages.sh`.

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base: this slice should touch no `.sh` file; if it does, pay for growth in the same change by removing shell elsewhere. Do not commit a rebuilt board bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/local-checks.ts`, `packages/domain/test/local-checks.test.ts`, `scripts/ci-job-map.jq`, `packages/board/src/server/entry/local-checks.ts`, `test/reconcile/ci-selection-jobs.test.mjs`, `test/reconcile/ci-tiers.test.mjs`, `test/reconcile/local-checks.test.mjs`, the `ci.yml` comment block, `CLAUDE.md` (and its `AGENTS.md` mirror), and one changeset. No other slice of this plan exists. At dispatch (`origin/main` at `fb90ea7d1`) no commit since the approval touched these paths.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
