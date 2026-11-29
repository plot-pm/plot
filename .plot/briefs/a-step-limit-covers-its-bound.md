## Implementation brief — the-helper-contracts-fit-their-limit (wave 2: Gate)

- **Plan (canonical):** `docs/plans/2026-11-29-the-helper-contracts-fit-their-limit.md` on main
- **Approved:** 2026-11-29, jwloka, plan-PR #3779 merged
- **Branch:** `infra/a-step-limit-covers-its-bound` (base: `main`)
- **Ends as:** one PR to `main`. This PR closes #3778 (`Closes #3778` in the PR body), because wave 1 (`infra/the-helper-contracts-run-in-two-halves`, #3780) merged on 2026-11-29 and this wave is the last.
- **Review of the code:** `Review: pr`, so the PR review is the review channel

Wave 1 merged, so `ci.yml` on `main` already holds `helper-contracts-1` and `helper-contracts-2` (step `timeout-minutes: 11`, `bounded.sh 660`). Nothing waits on this branch.

### What to build

Issue #3778: the `Helper contract tests` step had `timeout-minutes: 16` over `bounded.sh 1500`, so the step limit fired 9 minutes before the suite's own bound and a run ended with every test passing. Wave 1 rewrote that step. This wave adds the gate that stops the same shape from coming back.

Write `scripts/check-step-bounds.sh`. It reads `.github/workflows/ci.yml`, finds each step whose `run:` calls `bounded.sh <n>` — directly, or through `pnpm run <script>` / `pnpm <script>` where the `package.json` script holds `bounded.sh <n>` — and refuses the step when its `timeout-minutes` times 60 is lower than `n`. The refusal names the job, the step, the limit in minutes and the bound in seconds.

Wire it in four places, because a gate that only exists as a file is a rule:

1. A CI step in the `gates` job of `ci.yml`, next to the other `scripts/check-*.sh` steps (for example `A state declares its lifecycle`, `check-state-declarations.sh`).
2. The `**` entry of `## Plot Config` › `Local checks` in `CLAUDE.md`, as `&& ./scripts/check-step-bounds.sh` (`[question-local-checks]`, recommended answer: yes). Then run `./scripts/check-agents-md.sh --write`, because `AGENTS.md` mirrors `CLAUDE.md` and CI refuses a mirror that differs.
3. A contract test `test/reconcile/step-bounds-gate.test.mjs`, modelled on `test/reconcile/bash32-gate.test.mjs` (throwaway trees from `mkdtempSync`, the gate run as `bash <gate> <root>`).
4. A row in `skills/plot/scripts/README.md` only if `scripts/check-helper-table.sh` demands one for a file under `scripts/`. Run it to find out; do not guess.

### Settled — do not re-derive

**`macos-shell-contract` is not split and not special-cased (`[question-macos]`).** It calls no `bounded.sh`, so the gate does not see it. The gate covers it if it ever does.

**The gate reads the step's own `timeout-minutes`, not the job's.** The 2026-11-28 failure was the step limit. A job limit above the step limit is the repo's existing convention (the job runs 2 minutes longer so a wedged step ends `failure` and reaches the diagnostic step). A step with a `bounded.sh` call and no `timeout-minutes` of its own is a refusal too, naming the step: with no step limit the job limit decides and the gate cannot compare. Do not fall back to the job limit silently.

**`bounded.sh` has two call shapes in this repo today, measured at `1ff794e3b`:** the direct call in the two `helper-contracts` steps (`./scripts/owned-run.sh ./scripts/bounded.sh 660 node --test ...`), and the two `package.json` scripts, `test:board` (1200) and `test:contracts` (1500). No CI step calls either `package.json` script today (`grep -nE "test:board|test:contracts" ci.yml` returns only comments). The plan still requires "follows a pnpm run script to its package.json bound", so the parser handles it and the test proves it on a fixture. Do not delete the `package.json` branch because the real tree never hits it.

**Parse the YAML with a real parser, not a line regex over `run: |` blocks.** A `run:` block is multi-line, a `bounded.sh` mention in a `#` comment is not a call (the two `helper-contracts` jobs carry comments naming `bounded.sh` and `660 s`), and `timeout-minutes` sits at the step's indent, not the job's. Measured: `ci.yml` at `1ff794e3b` has 22 `timeout-minutes:` lines at step indent and 12 at job indent, so a grep for the nearest `timeout-minutes` above a `bounded.sh` line picks the wrong one in some shape. The script is bash, runs on the macOS and ubuntu runners, and `scripts/check-bash32-syntax.sh` gates it. If bash cannot do the parse in a readable way, the gate may call `node -e` on a small inline program (the repo already ships `node`, 34 ms to start per `docs/shell-and-domain.md`). Do not add a dependency; `yq` is not on a stock macOS.

**The comparison is `timeout-minutes * 60 < n`.** Equal passes: wave 1's steps are 11 minutes (660 s) over `bounded.sh 660`, and the gate must pass on them. A bound that is not an integer, or a `bounded.sh` call whose first argument is a variable (`$BOUND`), is an unreadable bound. Refuse it by name rather than skipping it: absent is not false, and a silent skip is how the gate would pass on the shape it exists to catch.

**An absent `ci.yml` fails the gate.** `bash32-gate.test.mjs` already asserts "an absent tree is a gate failure rather than a silent pass"; copy that case.

**Exit-code contract:** `0` pass, `1` at least one refusal, `2` usage or unreadable input. Print each refusal on its own line to stderr, the `check-*.sh` scripts' shape. A test reads the exit code, not whether stdout is empty.

**Rules carried over unchanged:**

- A gate has no override and stores no number. Do not add an allow-list for a step that fails; fix the step or the bound.
- `scripts/` gates are outside the `scripts/check-shell-lines.sh` count (it counts shell under `skills/`). If the slice touches a `.sh` file under `skills/`, pay for the growth in the same change.
- `scripts/check-script-names.sh`, `check-temp-paths.sh` (tests remove the directory `mkdtempSync` returned, by exact name) and `check-bash32-syntax.sh` apply to the new script and its test.
- Do not commit generated bundles (`scripts/check-no-bundle-diff.sh`).

### Done when

The plan's tests list is the specification: a contract test that the gate

1. refuses a step with `timeout-minutes: 16` over `bounded.sh 1500`;
2. passes `timeout-minutes: 25` over `bounded.sh 1500`;
3. follows a `pnpm run` script to its `package.json` bound;
4. names the job and the step in the refusal;
5. passes on the current `ci.yml` after the halves merge.

Assertions that exist because a naive implementation passes without them:

- **Boundary:** `timeout-minutes: 11` over `bounded.sh 660` passes, `timeout-minutes: 10` over `bounded.sh 660` is refused. Catches `<=` written for `<`, and a minutes-versus-seconds mix-up that passes both 16/1500 cases above.
- **The repo's own `ci.yml` passes, read from the file, not a copy.** Case 5 against an inlined fixture of today's steps would stay green after someone edits a half's limit down. Run the gate on `repoRoot`.
- **A mutated copy of the real `ci.yml` fails.** Copy `.github/workflows/ci.yml` into a tmp tree, lower `helper-contracts-1`'s step `timeout-minutes` from 11 to 10 with a targeted replace, and assert the refusal names `helper-contracts-1` and `Helper contract tests`. Catches a gate that passes on the real file because it finds no step at all.
- **The gate finds both halves.** Assert the refusal count on a copy with both steps lowered is 2. Catches a parser that stops at the first match.
- **A `bounded.sh` mention in a comment is not a call.** Fixture: a `#` comment naming `bounded.sh 1500` above a step with `timeout-minutes: 5` and no call. It passes.
- **A step with a `bounded.sh` call and no `timeout-minutes` is refused, and a bound read from a variable is refused.** See the settled paragraph above.
- **The gate is in `Local checks` and in CI.** `test/reconcile/local-checks-coverage-gate.test.mjs` fails when a CI gate is missing from `CLAUDE.md`'s `Local checks`; it already covers items 1 and 2 of the wiring, and runs in the gate tests.

Plus the repo's gates. A changeset is needed because `ci.yml`, a script and `CLAUDE.md` change — follow `## Versioning` in `CLAUDE.md`: description first, `bumps:` block last, package `plot` or `@plot-pm/board`. Do not hand-edit versions. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally and list no full suite.

### Bookkeeping

- Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). Never `gh pr create`.
- When the PR exists, append `→ #<number>` to this branch's line under `### Gate` in the plan's `## Slices`.
- Put `Closes #3778` in the PR body. Wave 1 deliberately left the issue open for this PR.
- Push the first real commit as soon as it exists.
- Do not write `State:` lines.

### Scope guard

This branch owns `scripts/check-step-bounds.sh`, `test/reconcile/step-bounds-gate.test.mjs`, one new step in the `gates` job of `.github/workflows/ci.yml`, the `Local checks` line in `CLAUDE.md` with its `AGENTS.md` mirror, a README row if `check-helper-table.sh` requires one, and one changeset.

It does not touch the two `helper-contracts` jobs, their limits or their bounds, `package.json`'s `test:contracts` or `test:board`, `scripts/bounded.sh`, `scripts/contract-half.sh`, `ci-job-map.jq`, or `macos-shell-contract`. If the gate refuses a step other than the two `helper-contracts` steps on the real `ci.yml`, that is a finding: report it in the PR and name the step. Do not raise the limit or lower the bound in this slice to make the gate pass.

In flight at dispatch: none that this plan names. Fetch `origin/main` before the first push; a collision would be in `.github/workflows/ci.yml` or `CLAUDE.md`, so rebase rather than merge a conflicted file.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
