## Implementation brief — a-plan-only-pr-skips-the-code-suites (slice: Plan-only selection)

- **Plan (canonical):** `docs/plans/2026-12-08-a-plan-only-pr-skips-the-code-suites.md` on `main`
- **Approved:** 2026-12-08, Jan Wloka, plan-PR #4049 merged
- **Branch:** `bug/a-plan-only-pr-skips-the-code-suites` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`plot/review` and `validate`)

The plan has only this slice. Nothing waits on it, and it has no `waits:` line.

### What to build

Plan PR #4021 (a plan file and panel files only) ran `select` 31 s, `gates` 98 s, `helper-contracts-1` 46 s, `helper-contracts-2` 78 s, `corpus` 337 s, `checks` 110 s and `validate` 4 s. The critical path was 466 s, and the five feature-shapes plan PRs #4041 to #4047 ran the whole set again after each push. The fix has four parts:

1. `Selection.planOnly: boolean` in `packages/domain/src/rules/local-checks.ts`, set by `ciSelection` (`:675`), beside `planDataOnly` (`:706`).
2. A `planOnly` branch in `scripts/ci-job-map.jq` that sets every job false and every test list empty, plus a new `checks: false`.
3. A `checks` output from `select` in `.github/workflows/ci.yml`, the `if:` of the `checks` job (`:2637`) reading it, and `validate` reading `require checks "$CHECKS" "$CHECKS_SELECTED"` where it reads `require checks "$CHECKS" true` today (`:3128`).
4. A plan-only line in `plot-local-checks.mjs`, and `planOnly` in its `--ci` JSON.

The plan is canonical. This brief is orientation only.

### Settled decisions — do not re-derive them

- **The rule lives in the domain, and `ci.yml` and `ci-job-map.jq` decide nothing.** They read `planOnly`. Do not add a path glob to the workflow or the jq file. The repo forbids that kind of second implementation (CLAUDE.md, The Layering Rule).
- **Add a second field. Do not widen `planDataOnly`.** `planDataOnly` reads `syncPathSet`, which holds neither `docs/stories/` nor `.plot/panels/`. It also decides how a `main` push maps (`ci.yml:298`), so a change to it changes the push run. Leave its name and its behaviour as they are.
- **The directories:** the plan and sprint directories come from the `Plan directory` and `Sprint directory` config values (the same readings that `corpusGlobs`, `:436`, uses). `docs/stories/` and `.plot/panels/` are constants of the rule. A test with a custom `Plan directory` of `plans/` must answer false for `docs/plans/x.md`, so do not hardcode `docs/plans/`.
- **Edge cases, each with a planned test:** a path with a `..` segment lies under no directory (the same rule as `syncPathVerdict`). Generated paths are left out of the test, but at least one non-generated path must remain: an empty change answers false, and a change of generated paths only answers false. A plan file plus a generated path answers true.
- **The map reads `planOnly` first, before `estateTests` and `untested`.** A plan-only change must never widen. If the map reads it after those fields, `parser.test.mjs` comes back through `estateTests`.
- **Skip `checks`, and leave the typechecks where they are.** The typechecks already run in `gates` (`ci.yml:2574-2580`). Do not move them, and do not split `checks`. A skip of `checks` passes `validate` only when the selection named `checks` false. A skipped `checks` while the selection says true must fail.
- **This applies only to `pull_request` runs.** A `main` push keeps today's mapping, and the full run on `main` stays the safety net. `planOnly` must not reach the push path.
- **Fail open.** A failed `select` step selects every job (`ci.yml:107`). An answer with no `planOnly` field reads false.
- **Symlinks under `docs/plans/active/` are paths.** Read paths, never link targets.
- **Rules carried over:** absent is not false. A missing field or a failed ask keeps the whole set. Read the exit code, not the emptiness of the output.

### Open questions the plan leaves unchecked — report them, do not decide them

The plan is Approved, but its three open questions are still unticked:

- `[question-estate-readers]`: the plan's text follows issue #4048 and skips the estate readers. Its own recommendation is to keep `estateTests` and skip only the corpus, and to decide this with the issue's author. Build what the Approach section and the slice's `tests:` comment say (every list empty). Name this question in the PR body so that a person decides it at review.
- `[question-corpus-subset]`: out of scope.
- `[question-checks-required]`: before the PR leaves draft, read the branch ruleset again (`gh api repos/plot-pm/plot/rulesets/24412719` or through `plot-host.sh`) and confirm that it names `validate` and `plot/review` only, not `checks`. Put the result in the PR body.

### Done when

The plan's `## Done when` is the slice's `tests:` comment. Write these tests first, and each one must fail before the change:

- `packages/domain/test/local-checks.test.ts`: `ciSelection` answers `planOnly` true for `docs/plans/x.md` with `.plot/panels/y.md`, for `docs/plans/active/x.md` alone, for `docs/stories/s/DESIGN.md` alone, and for a plan file with a generated path. It answers false for a plan file with `skills/plot/scripts/a.sh`, for generated paths only, for no path, for `docs/plans/../x`, and for `docs/plans/x.md` under a `Plan directory` of `plans/`.
- `test/reconcile/ci-selection-jobs.test.mjs`: the map of a `planOnly` answer gives `corpus`, `contracts`, `board`, `domain`, `fleet`, `e2e`, `macos`, `census` and `checks` all false, with empty test lists. A `planDataOnly` answer with `planOnly` false maps the same as today. This second test catches a map that reads the wrong field.
- `test/reconcile/ci-tiers.test.mjs`: `validate` requires `checks` against the select output, and it fails a skipped `checks` job while the selection names it true. This catches a `require` that only loosens.
- `test/reconcile/local-checks.test.mjs`: over a plan-only change, `plot-local-checks` prints `plan-only change` and no test command.

Update these docs too: the job-map comment above `select` in `ci.yml` (`:130-142`) must name `checks` and the plan-only row. The TSDoc of `ciSelection` and `Selection.planOnly` states the rule, with no history. The CLAUDE.md Testing paragraph on CI's `select` job names the plan-only case. After that edit, run `./scripts/check-agents-md.sh --write`.

Gates: add a changeset (`'plot': patch`, description first, `plan:` line and `bumps:` last). Commit no generated bundle (`scripts/check-no-bundle-diff.sh`). Build with `pnpm build:board` only to test locally. Write new functions as arrow functions. Use Node 26 (`nvm use`).

Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run a full suite locally, and do not run `test:e2e`.

`scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file under `skills/`. If it does, pay for the growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, so joining statements with `;` or `&&` is no payment.

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work still moves). Never use `gh pr create`. The opener records `→ #<number>` in the plan. Do not edit the plan by hand.
- In the PR body, name the open `[question-estate-readers]` and the ruleset reading.

### Scope guard

This branch owns these files: `packages/domain/src/rules/local-checks.ts`, `packages/domain/test/local-checks.test.ts`, `scripts/ci-job-map.jq`, `.github/workflows/ci.yml` (the `select` outputs and comment, the `checks` job `if:` and the `validate` require), `skills/plot/scripts/board/plot-local-checks.mjs` and its source entry, `test/reconcile/ci-selection-jobs.test.mjs`, `test/reconcile/ci-tiers.test.mjs`, `test/reconcile/local-checks.test.mjs`, the CLAUDE.md Testing paragraph with its `AGENTS.md` mirror, and one changeset.

Verified at dispatch on 2026-12-08: none of the 40 most recently updated remote branches changes `ci.yml`, `ci-job-map.jq`, `local-checks.ts` or `plot-local-checks`. The feature-shapes slices in flight (`fs-checks`, `fs-gates`, `fs-routes`) work on their plan files and shape gates. A shape-gate check could add a `scripts/check-*.sh` step to `gates` in `ci.yml`. If a conflict appears there, rebase onto `main`. Do not merge another branch's work into this one.

If you find something the plan did not anticipate, report it. Do not improvise outside scope.
