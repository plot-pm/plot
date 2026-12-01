# The helper contracts fit their limit

> The helper contract suite runs as two CI jobs of about equal measured duration, each under a step limit with stated headroom, and a gate refuses a CI step whose limit is lower than the `bounded.sh` bound it runs.

## Status

- **State:** Released
- **Type:** infra
- **Sprint:** fleet-runs-safely-alone
- **Issue:** #3778
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-11-29, jwloka, plan-PR #3779 merged
- **Started:** 2026-11-29, Jan Wloka, `infra/the-helper-contracts-run-in-two-halves`
- **Started:** 2026-11-29, Jan Wloka, `infra/a-step-limit-covers-its-bound`
- **Delivered:** 2026-11-29
- **Released:** 2026-12-01, v2.39.0

## Changelog

- CI runs the helper contract tests in two jobs, `helper-contracts-1` and `helper-contracts-2`, and `validate` requires both. A slow runner no longer turns `main` red while every test passes.
- A new gate refuses a CI step whose `timeout-minutes` is lower than the `bounded.sh` bound that the step runs.

<!-- Board impact: none. The plan format, the template, the helper scripts and the docs/plans layout do not change. -->

## Motivation

Issue #3778: the `Helper contract tests` step (`.github/workflows/ci.yml:1350-1362`) has `timeout-minutes: 16`, and it timed out twice with every test passing: main at `4b7756f97` on 2026-11-28, and release PR 3755 on 2026-11-29. The step runs the suite under `bounded.sh 1500` (25 minutes), so the step limit fires before the suite's own bound.

Measured 2026-11-29 over the 40 most recent CI runs on `main`: 19 runs ended `success`. Of these, 7 ran the whole suite, 11 ran a selected subset (a plan-data push; for example run 46267301158 printed `Selected 1 contract test files`), and 1 reused an earlier result (job `skipped`). On the 7 full runs the test step took a median of 733 s and a maximum of 844 s against its 960 s limit; the job took a median of 768 s and a maximum of 885 s against its 18-minute limit. `test/reconcile/` holds 215 `*.test.mjs` files.

The 2026-10-26 raise of the limits (ci.yml:1237-1243) already names sharding as the lasting fix. The suite grows, so a third raise only moves the date of the next timeout.

## Design

### Approach

- **Two halves, one partition rule.** A script, `scripts/contract-half.sh <1|2> [files...]`, prints the files of one half. With no file arguments it reads `test/reconcile/*.test.mjs`. A new file lands in a half with no CI edit. The partition must give halves of about equal measured duration, so the slice measures each file's `duration_ms` from the TAP output of one full CI run and states the two sums in the PR.
- **Both jobs keep the current shape.** Each half is a copy of the `helper-contracts` job with its own `runs-on`, the dispatch guard first, the board build, `owned-run.sh` and `bounded.sh`, and the diagnostic step. The selected subset (`contracts_tests`) passes through the same script, so a half with no selected file ends `success` with no test run.
- **Limits from the measurement.** Each step limit is the half's measured maximum plus the headroom of `[question-headroom]`, and each job limit stays 2 minutes above its step limit, as ci.yml:1222-1235 argues. The `bounded.sh` bound of each half is not higher than its step limit.
- **`validate` requires both.** `validate` needs both jobs and calls `require` for each with the same `contracts` selection and the same `reuse_contracts` value. `scripts/ci-job-map.jq`, the reuse read and `plot-local-checks.mjs` keep one `contracts` key; only the CI jobs split.
- **`test:contracts` is unchanged.** A local run stays one command over the whole suite.
- **A gate for the bound.** `scripts/check-step-bounds.sh` reads `.github/workflows/ci.yml`, finds each step whose `run:` calls `bounded.sh <n>` directly or through a `package.json` script, and refuses the step when its `timeout-minutes` times 60 is lower than `n`. The refusal names the job, the step, the limit and the bound.
- **The gate follows the halves.** On `main` today the gate refuses the `Helper contract tests` step (16 minutes against 1500 s), and the halves rewrite that step. So the gate slice is its own wave and starts after the halves merge.

### Open Questions

- [ ] `[question-partition]` A committed list or a deterministic hash? Recommended: a committed list of the slow files (the ones above the median file duration), alternated by measured duration between the halves, and a hash of the file name for every other file. A pure hash cannot keep two slow files such as `dispatch.test.mjs` and `fleet.test.mjs` apart; a full committed list needs an edit for each new file.
- [ ] `[question-headroom]` How much headroom over a half's measured maximum? Recommended: 50 %, rounded up to a whole minute. The 7 full runs show a 15 % spread between median and maximum, and the two timeouts came from runners slower than any of the 7.
- [ ] `[question-macos]` Does `macos-shell-contract` need the same split? Recommended: no. Its run measured 136 s and 144 s against a 15-minute limit (ci.yml:722-724), and its step calls no `bounded.sh`; the gate covers it if it ever does.
- [ ] `[question-local-checks]` Does `scripts/check-step-bounds.sh` join the `Local checks` key in `## Plot Config`? Recommended: yes, as `&& ./scripts/check-step-bounds.sh` in the `**` entry, so a change to `ci.yml` runs it before a push.

## Slices

### Halves

- `infra/the-helper-contracts-run-in-two-halves` — the helper contract suite runs as two jobs of about equal measured duration, each with its own step limit, and `validate` requires both with one reuse rule <!-- builds: contract-half.sh, a stable partition of test/reconcile into two halves --> <!-- tests: a contract test that every test/reconcile file falls in exactly one half; that a new file name lands in a half with no list edit; that a selected subset splits into the two halves with nothing lost; that validate fails when either half fails and passes when both are reused; the PR states each half's measured duration from one full CI run --> → #3780

### Gate

- `infra/a-step-limit-covers-its-bound` — a gate refuses a CI step whose `timeout-minutes` is lower than the `bounded.sh` bound it runs <!-- builds: check-step-bounds.sh, a gate on step limits against their bounded.sh bound --> <!-- tests: a contract test that the gate refuses a step with timeout-minutes 16 over bounded.sh 1500, passes 25 over 1500, follows a pnpm run script to its package.json bound, names the job and step in the refusal, and passes on the current ci.yml after the halves merge --> → #3782

## Notes

Created on 2026-11-29 from issue #3778, for the sprint fleet-runs-safely-alone.
