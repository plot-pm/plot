## Implementation brief — bookkeeping-commits-leave-main-settled (slice: CI skip)

- **Plan (canonical):** docs/plans/2026-12-05-bookkeeping-commits-leave-main-settled.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3928 merged
- **Branch:** `bug/a-bookkeeping-push-starts-no-main-ci` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review, `Review: pr`)

This is slice 3 of 3. Slice 1 (`bug/a-bookkeeping-line-settles-at-any-depth`, #3931) and slice 2 (`bug/a-run-less-bookkeeping-commit-names-no-culprit`, #3936) have merged; this slice waited on both on purpose. Nothing waits on this one.

### What to build

A push to `main` that changes only plan, sprint, release, brief or hold files still starts a `CI` run. `ci.yml` puts every push to `main` in one concurrency group, `main-push`, with `cancel-in-progress: false`: one run executes, one waits, and a newer push replaces the waiting one. Measured 2026-12-05: the run on `cbdc46316` (`plot: record PR #3924`) held the slot from 15:40:51 to 15:47:24 (6.5 min, 3.4 of them `corpus`), and the run that tested #3919's merge (merged 15:41:50) waited behind it. Make such a push start no run.

- Add `paths-ignore` to `on.push` in `.github/workflows/ci.yml`, beside `branches: [main]`, with the paths `syncPathSet` gives for this repository's `## Plot Config`: `docs/plans/**` (this covers `active/` and `delivered/`), `docs/sprints/**`, `docs/releases/**`, `.plot/briefs/**` and `.plot/hold`. GitHub skips the workflow when every path a push changes matches. Leave `on.pull_request` alone.
- Rewrite the `ci.yml` comment that reads *"The workflow is never skipped on a push: a head with no run reads `unknown`, and fleetd merges nothing past it"* (about line 121, inside the block that starts *"A `main` PUSH OF PLAN DATA ONLY MAPS AS A PULL REQUEST"*). State current behaviour: a push whose every path matches `paths-ignore` starts no run, and slices 1 and 2 are why that is safe. Keep the comment in the file's existing register and say nothing of earlier drafts.
- Add `test/reconcile/ci-push-paths-ignore.test.mjs`: it reads `on.push.paths-ignore` from `ci.yml`, builds the expected list from `syncPathSet` over this repository's `Plan directory`, `Active index`, `Delivered index`, `Sprint directory` and the release key (`docs/releases/`, `DEFAULT_RELEASE_DIR`), and asserts the two lists are equal as sets of directories and files (`dir/` ↔ `dir/**`, a file name as is). Read the config through `skills/plot/scripts/plot-config.sh get <key> [default]` or the domain's own reader, as neighbouring tests in `test/reconcile/` do. Model the file on `ci-selection-jobs.test.mjs` and `ci-scheme.test.mjs`.

### Decisions the plan settles — do not re-derive them

- **An earlier brief said "no `paths-ignore` on the push trigger", and this slice reverses it deliberately.** That decision (`main-ci-runs-only-for-the-newest-head`, slice 2, 2026-11-21) rested on: a head with no run reads `unknown`, `advanceSettled` keeps the old settled part, and a person passes it only after `Checks wait` while fleetd never does. That held while `settledPast` refused a line of more than 5 commits. Slice 1 lifted the limit to `ANCESTOR_WALK_DEPTH` = 50 for a line whose every first-parent diff lies inside the Plot path set, and slice 2 made the revert arm and the default-branch refresh read a run-less bookkeeping head as quiet. Without slice 1, a burst of 6 run-less records would hold every merge until the next code push, and no code push comes while no merge lands. **Do not start this slice's PR before both are on `main`; verify that at the start.**
- **The bundle paths are not ignored.** `plot: build the board artifact` changes shipped code under `skills/plot/scripts/board/`. A bundle push follows its merge within about 40 s; in the 10 bundle commits on `main` from 2026-12-04 to 2026-12-05 that carried a full run, the merge's own run had waited in `main-push` and the bundle's run replaced it and tested the merge. Ignoring them gains nothing there and stops `scripts/main-bundles.sh main` from running on the build commit, which is what catches a non-deterministic build. `plotPathSetOf` (`packages/fleet/src/shared/auto-merge.ts`) already counts the bundles as Plot paths for `settledPast`; that is unrelated to this filter.
- **`.plot/panels/` stays out**, as in `syncPathSet` (operator decision 2026-11-21). A panel-only push runs CI.
- **`paths-ignore`, not a job-level skip.** A job-level `if` still creates a run, takes the `main-push` slot and reports a conclusion. Only the trigger filter removes the run.
- **A record push no longer gets gates of its own.** The next run that tests code runs every gate over the whole tree, so a malformed plan file turns `main` red one code push later. The plan accepts this. A pull request touching plan files still runs the gates in full: this slice does not touch `pull_request`.
- **A person's `unknown`-head bound in `mergeAt` is unchanged.** It needs the tip to stand for `Checks wait` (3600 s), and a record push moves the tip and resets `headSince`. Do not touch it.
- **`syncPathSet` stays the single source.** The test, not a second hand-kept list in another file, holds the equality. A moved `Plan directory` must fail the test rather than start runs again.
- **A skipped push has no run, so `gh run list` shows nothing for that head.** Do not add a workflow that fills the gap, and do not change `default-branch-refresh.ts`; slice 2 did.
- Carried rules: absent is not false — a head with no run reads `unknown`, never `green`; read the exit code, not the emptiness.

### Done when

The plan's slice 3 test line is the specification: `test/reconcile/ci-push-paths-ignore.test.mjs` fails before the fix because the key is absent, passes after, and fails on a fixture config that moves `Plan directory`. Assertions that exist because a naive implementation would pass without them:

- The test must fail on a fixture config with a moved `Plan directory`, not only compare against the live config. A test that reads the same constant it asserts passes whatever the workflow says. Prove it with a second case that builds the expected list from the fixture.
- The test must fail when `paths-ignore` is absent, not skip: a missing key is the pre-fix state.
- A row that no bundle path (`skills/plot/scripts/board/**`) and no `.plot/panels/**` entry appears in the list. Catches a broad glob such as `docs/**` or `skills/**`.
- A row that `on.pull_request` has no `paths-ignore`. Catches a filter added to the wrong trigger, which would stop gates on plan-file pull requests.

Plus: a changeset for `plot` that names the plan, description first and the `plan:` / `bumps:` comment last (`./scripts/check-changeset-packages.sh`; the description is at least 20 characters). The change is to CI configuration, so no skill bump is needed unless a skill file changes; then `bumps:` names it. If you edit CLAUDE.md, run `./scripts/check-agents-md.sh --write`; the plan expects none for this slice. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI and a failure there comes back as a correction. Run no full suite and not `test:e2e`. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base; this slice should touch no `.sh` file, and any growth is paid for in the same change, by removing shell elsewhere or writing the rule in the domain and asking it through a bundle. The gate counts commands, not lines, and has no override. Do not commit generated bundles (`scripts/check-no-bundle-diff.sh`). A workflow edit selects every job in CI; expect the full run.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`; it records `→ #<number>` on this branch's line in the plan's `## Slices`. Never edit the plan by hand. Push the first real commit as soon as it exists. Post-merge, the operator checks that a push of one plan file to `main` starts no `CI` run (`gh run list --workflow ci.yml --branch main`) and records that in the delivery.

### Scope guard

This branch owns: the `on.push` block and the comment near line 121 of `.github/workflows/ci.yml`, `test/reconcile/ci-push-paths-ignore.test.mjs`, and a changeset. Leave alone: `on.pull_request`, the `main-push` concurrency group, `select` and `gates` jobs, `scripts/ci-job-map.jq`, `syncPathSet` membership, `settled-past.ts`, `unsettled-line.ts`, `revert-start.ts`, `default-branch-refresh.ts` and the bundle paths. Other slices of this plan are merged, so no sibling branch holds these files. Other open PRs that edit `ci.yml` rebase onto whichever lands second; check `gh pr list --search "ci.yml in:path"` before the first push.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
