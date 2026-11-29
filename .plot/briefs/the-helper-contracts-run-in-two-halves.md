## Implementation brief — the-helper-contracts-fit-their-limit (wave 1: Halves)

- **Plan (canonical):** `docs/plans/2026-11-29-the-helper-contracts-fit-their-limit.md` on main
- **Approved:** 2026-11-29, jwloka, plan-PR #3779 merged
- **Branch:** `infra/the-helper-contracts-run-in-two-halves` (base: `main`)
- **Ends as:** one PR to `main`, closing nothing: issue #3778 stays open until wave 2 (`infra/a-step-limit-covers-its-bound`) merges
- **Review of the code:** `Review: pr`, so the PR review is the review channel

Wave 2 (`infra/a-step-limit-covers-its-bound`) waits on this branch. Its gate refuses the current 16-minute step, so it can only pass on the `ci.yml` this branch leaves.

### What to build

Issue #3778: the `Helper contract tests` step (`.github/workflows/ci.yml:1350-1362`, `timeout-minutes: 16`) timed out twice with every test passing (main at `4b7756f97` on 2026-11-28, release PR 3755 on 2026-11-29). It runs under `bounded.sh 1500` (25 min), so the step limit fires first. On the 7 full CI runs of the last 40 on `main`, the step took a median of 733 s and a maximum of 844 s against 960 s. `test/reconcile/` holds 215 `*.test.mjs` files.

Split the one `helper-contracts` job into `helper-contracts-1` and `helper-contracts-2`:

1. `scripts/contract-half.sh <1|2> [files...]` prints the files of one half, one per line. With no file arguments it reads `test/reconcile/*.test.mjs`. A new file lands in a half with no CI edit.
2. Two jobs, each a copy of today's job: own `runs-on`, the `Guard the dispatched run` step first, the board build, `owned-run.sh` and `bounded.sh`, and the `What was still running` diagnostic step. The selected subset (`contracts_tests`) goes through the same script, so a half with no selected file ends `success` with no test run (test that: `node --test` with no files must not run).
3. `validate` needs both jobs, adds both to its `needs:` list, and calls `require` for each with the same `contracts` selection and the same `reuse_contracts` value (`ci.yml` around line 3039; `needs: [select, gates, checks, helper-contracts, board-integration]` around line 2972).
4. `test:contracts` in `package.json` stays one command over the whole suite. `scripts/ci-job-map.jq`, the reuse read and `plot-local-checks.mjs` keep one `contracts` key. Only the CI jobs split.
5. Rewrite the two comment blocks that argue the 16/18-minute limits (ci.yml:1222-1243) to state the new limits and measurement. Update the `helper-contracts` mentions in comments of `ci.yml` and `packages/domain/src/rules/checks-verdict.ts:175`.

### Settled — do not re-derive

**Open questions take the plan's recommended answers.** The plan lists four; the implementer does not reopen them.

- **Partition (`[question-partition]`): a committed list plus a hash.** The files above the median file duration go in a committed list and alternate between the halves by measured duration. Every other file goes by a hash of its file name. A pure hash cannot keep two slow files such as `dispatch.test.mjs` and `fleet.test.mjs` apart. A full committed list needs an edit for each new file, which the plan refuses. The hash must be deterministic across machines (use `cksum` or `sha1sum`-derived arithmetic available on the macOS and ubuntu runners; no `$RANDOM`, no locale-dependent sort — set `LC_ALL=C`). The script must run under bash 3.2 (`scripts/check-bash32-syntax.sh` gates it).
- **Measure, do not guess.** Read each file's `duration_ms` from the TAP output of one full CI run (a push to `main`, or a dispatched run on this branch), state the two sums in the PR, and choose the committed list from them. A full local run is not the measurement: the runner is slower than this machine, and the two timeouts came from runners slower than any of the 7 measured runs.
- **Headroom (`[question-headroom]`): 50 % over the half's measured maximum, rounded up to a whole minute.** The 7 full runs show a 15 % spread between median and maximum. Each job limit stays 2 minutes above its step limit, as ci.yml:1222-1235 argues, so a wedged step ends `failure` and reaches the diagnostic step rather than `cancelled`. Each half's `bounded.sh` bound is not higher than its step limit (today's 1500 s over a 960 s step is the defect). State the arithmetic in the PR.
- **`macos-shell-contract` is not split (`[question-macos]`).** It measured 136 s and 144 s against a 15-minute limit (ci.yml:722-724) and calls no `bounded.sh`.
- **`check-step-bounds.sh` joins `Local checks` (`[question-local-checks]`)** is wave 2's. Do not add the gate here.
- **A third raise of the limits is rejected.** The 2026-10-26 raise (step 12 to 16, job 14 to 18) already named sharding as the lasting fix. The suite grows, so a raise only moves the date of the next timeout.
- **One `contracts` key, two jobs.** Splitting the selection key into two keys would touch `ci-job-map.jq`, `plot-ci-reuse.mjs`, `plot-local-checks.mjs` and their tests for no gain.

**Reuse needs a decision the plan leaves implicit.** `REUSE_JOB` (`packages/domain/src/rules/ci-reuse.ts:20`) maps `contracts` to the single job name `helper-contracts`, and `ci-reuse.ts:165` and `:173` read `run.jobs[REUSE_JOB[key]] !== 'success'`. After the split no job is named `helper-contracts`, so an unchanged map reads `not green` for every earlier run and reuse silently stops. The plan says the reuse value must be the same for both halves and `validate` must pass "when both are reused". Make the reuse rule read both halves (a key reused only when both halves are `success` on the earlier run), keep it in the domain with a unit test in `packages/domain/test/ci-reuse.test.ts`, and add a case where one half is `success` and the other is not (answer: not reused). Do not hand-check this in shell. This is the one place the plan's "only the CI jobs split" needs an edit outside `ci.yml`; report it in the PR.

**Rules carried over unchanged:**

- Absent is not false. A half with no selected file and a skipped job are different answers; `require` already separates `skipped` with `selected == false` from `skipped` with a reuse value. Do not widen it.
- Read the exit code, not the emptiness. `contract-half.sh` exits non-zero on a bad half argument (`3`, say) and prints nothing; the CI step must not read an empty list as "this half has no files" when the cause was a usage error.
- `owned-run.sh` leak check: the halves run under the private `TMPDIR`, as today. Remove temp entries by the exact name `mkdtempSync` returned.
- No `ci.yml` change that selects fewer suites. `ci-selection-jobs.test.mjs`, `ci-tiers.test.mjs` and `release-pr-ci.test.mjs` name `helper-contracts` in their expectations (`TIER_2`, `GREEN_JOBS`, the `needs:` regex, the per-job result loops). Update them to the two job names; do not loosen a regex to a wildcard to make them pass.

### Done when

The plan's tests list is the specification: a contract test that

1. every `test/reconcile` file falls in exactly one half (union equals the whole set, intersection empty);
2. a new file name lands in a half with no list edit;
3. a selected subset splits into the two halves with nothing lost;
4. `validate` fails when either half fails and passes when both are reused;
5. the PR states each half's measured duration from one full CI run.

Assertions that exist because a naive implementation passes without them:

- **Both halves non-empty and within a stated ratio** (for example the longer half at most 1.25 times the shorter, by the measured durations). Each file in exactly one half also holds for "all files in half 1", which halves nothing.
- **The two sums are read from a CI run's TAP, not from a local run.** The test cannot check this; the PR body can. A reviewer must see both sums and the run URL.
- **The `needs:` list of `validate` names both new jobs and no `helper-contracts`.** A rename that leaves one old name makes `validate` skip a requirement silently.
- **Reuse with one half failed answers not reused.** Passes with the unchanged `REUSE_JOB` only by accident.
- **Each half's `bounded.sh` bound is no higher than its step's `timeout-minutes` times 60.** Wave 2's gate will assert it; this slice's test asserts it for the two new steps so the new `ci.yml` is not what makes wave 2 fail.

Plus the repo's gates. A changeset is needed because `ci.yml`, a script and `packages/domain/src` change — follow `## Versioning` in `CLAUDE.md`: description first, `bumps:` block last, package `plot` or `@plot-pm/board`. Do not hand-edit versions. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI and a failure there comes back as a correction. Do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base; `contract-half.sh` lives in `scripts/`, outside that count, but any `.sh` change under `skills/` pays for its growth in the same change. The gate counts commands, not lines, and has no override. Add a row for `contract-half.sh` where `scripts/` helpers are listed if `check-helper-table.sh` or the scripts README requires one; run `check-helper-table.sh` to find out. Also run `scripts/check-bash32-syntax.sh`. Do not commit generated bundles (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

- Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). Never `gh pr create`.
- When the PR exists, append `→ #<number>` to this branch's line under `### Halves` in the plan's `## Slices`.
- Push the first real commit as soon as it exists.
- Do not write `State:` lines. Do not close #3778; wave 2 closes it.

### Scope guard

This branch owns `scripts/contract-half.sh`, its contract test under `test/reconcile/`, the `helper-contracts` job and the `validate` aggregate in `.github/workflows/ci.yml`, `packages/domain/src/rules/ci-reuse.ts` with its test, the `helper-contracts` expectations in `test/reconcile/ci-selection-jobs.test.mjs`, `ci-tiers.test.mjs` and `release-pr-ci.test.mjs`, the comment in `checks-verdict.ts:175`, and one changeset.

It does not own `scripts/check-step-bounds.sh` or the `Local checks` key (wave 2, `infra/a-step-limit-covers-its-bound`). It does not touch `macos-shell-contract`, `board-integration`, `package.json`'s `test:contracts`, or `scripts/ci-job-map.jq`'s keys.

In flight at dispatch: `infra/root-entries-are-allow-listed` (remote ref exists; it is not named by this plan). A collision with it would be in `.github/workflows/ci.yml`; check its diff before the first push and rebase rather than merging a conflicted `ci.yml`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
