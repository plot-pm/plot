## Implementation brief — bookkeeping-commits-leave-main-settled (slice: Run-less heads)

- **Plan (canonical):** docs/plans/2026-12-05-bookkeeping-commits-leave-main-settled.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3928 merged
- **Branch:** `bug/a-run-less-bookkeeping-commit-names-no-culprit` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`plot/review` on the PR head)

Order: slice 1 (`bug/a-bookkeeping-line-settles-at-any-depth`, #3931) merged 2026-12-05T19:58Z. This slice must merge before slice 3 (`bug/a-bookkeeping-push-starts-no-main-ci`), because slice 3 creates the run-less heads that this slice teaches fleetd to read as quiet.

### What to build

Today fleetd reads a `main` commit with no CI run as a fault in two places. Slice 3 will make every bookkeeping push such a commit, so both readers must change first.

1. **Revert arm.** A red episode's candidates are read oldest first and skipped while `green`, or `cancelled` with `plotDataOnly` (`packages/fleet/src/shared/revert-start.ts:210`, and the same rule in `redMainPicker`, `packages/domain/src/rules/repair.ts:~121`). A candidate with no run at all reads `unknown` (`candidateRunsOf` in `packages/domain/src/rules/default-branch.ts:130` returns `unknown` for "no runs"), so the picker answers `hold` or `unknown` and the episode ends `exhausted` instead of naming the red PR merge above or below the record commit. A Plot-data candidate with no run must be skipped the same way a cancelled one is.
2. **Default-branch refresh.** `default-branch-refresh.ts:455` warns `default-branch check '<name>' matched no run for <sha>` on every refresh of a head with no run. Warn only where the head has at least one run (a run of another workflow still warns).

Where the code-path lives: `revertWorldOf.candidate` (`packages/fleet/src/shared/revert-start-world.ts:~140`) already holds `runs.value` (the raw rows) and `plotDataOnly` when it builds a `RedMainCandidate`. That is the place that can tell "no rows" from "rows that fold to unknown".

### Decisions the plan settles — do not re-derive them

- **A run-less candidate is not an `unknown` candidate.** `unknown` with rows means a run exists and its state is unreadable, and the picker must keep holding on it. Only an empty row list, on a commit whose files all lie in the Plot-data path set, is quiet. Do not widen the skip to every `unknown`: a code commit with no run still holds. Suggested shape: a new `CandidateRuns` member (for example `none`) set only where `runs.value.length === 0`, skipped only with `plotDataOnly`. Both skip sites, `revert-start.ts:210` and `redMainPicker`, must agree — fixing one leaves the other answering `hold`.
- **`plotDataOnly` needs at least one file.** `files.value.length > 0 && syncPathVerdict(...)` stays as is: an empty diff is not a bookkeeping commit.
- **The bundle commit is not run-less and is not touched.** `plot: build the board artifact` still gets a run; this slice changes nothing about bundle paths.
- **The default-branch walk keeps its limit of 5 asks.** Slice 1 changed the line depth in `settledPast`, not the walk. Do not change `ANCESTOR_ASKS_MAX` or the walk here.
- **Rejected: treating every unmatched check as quiet.** `unmatchedChecks` exists to report a config typo (a `Default branch checks` name that matches nothing). The warning stays for a head that has runs but none of the declared name.
- **Carried-over rules:** absent is not false — "no run" never reads `green`, it is only skipped as a culprit; `unknown` never reverts; read the host answer's `ok` before its value.

### Done when

The plan's slice lists the specification:

- `packages/fleet/test/unit/revert-start.test.ts`: a red episode whose candidates are a run-less record commit and a red PR merge names the PR. It answers `exhausted` before the fix. Add the negative: a run-less candidate that changes a code path still holds, and a candidate with rows that fold to `unknown` still holds. Without these two, an implementation that skips every `unknown` passes.
- `packages/fleet/test/unit/default-branch-refresh.test.ts`: a head with no run writes no "matched no run" warning; a head with a run of another workflow still warns.
- `packages/domain/test` for `redMainPicker` with the new run state, so the two skip sites cannot drift.

Plus: a changeset (`plot` or `@plot-pm/board` package, description first, `bumps:` block last; `./scripts/check-changeset-packages.sh`). Add the `plan:` line naming the plan. Do not commit generated bundles; `scripts/check-no-bundle-diff.sh` refuses them. Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. The suites in the `CI suites` key run in CI, and a failure there returns as a correction. Do not run `test:e2e` locally. This slice should touch no `.sh` file; if it does, `scripts/check-shell-lines.sh` refuses growth, so pay for it in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. If you touch CLAUDE.md, run `./scripts/check-agents-md.sh --write`.

### Scope guard

This branch owns: `packages/fleet/src/shared/revert-start.ts`, `revert-start-world.ts`, `default-branch-refresh.ts`, `packages/domain/src/rules/repair.ts`, `rules/default-branch.ts` (the run-state type only), and their tests. Domain code uses arrow functions and factual TSDoc (history belongs in the commit message).

Not this branch: `settled-past.ts` and `unsettled-line.ts` (slice 1, merged), `.github/workflows/ci.yml` and `test/reconcile/ci-push-paths-ignore.test.mjs` (slice 3). No other slice of this plan runs at the same time.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
