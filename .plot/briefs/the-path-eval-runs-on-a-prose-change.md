## Implementation brief — the-path-is-evaluated (slice: Release pass rates)

- **Plan (canonical):** docs/plans/2026-12-21-the-path-is-evaluated.md on main
- **Approved:** 2026-12-23, Jan Wloka, plan-PR #4383 merged
- **Branch:** `infra/the-path-eval-runs-on-a-prose-change` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` check and a person, per repo convention

This slice is the fourth and last under `## Slices`. The three before it merged: **Eval harness tracer** (#4418), **Each path step has an eval** (#4420) and **The measured repository shapes** (#4423). Read `evals/path/README.md` on `main` first: it lists every case, its readings and its measured cost, and the shapes the sandbox cannot run. When this slice merges, the plan can be delivered.

### What to build

The path cases exist and each passes 3/3, but nothing runs them on a schedule, records a rate, or tells a release that a path skill changed with no measurement since. Build the three parts the slice line names:

1. **The run script.** One command runs every path case on the stubbed host three times, reruns five times each case whose rate fell against its previous row, runs one real-host case, and appends one row per case to `evals/path-results.md`: the case, its pass rate and run count, plus the run's total cost in USD and its wall time. It exits 0 when a rate fell, names each falling case, and opens an issue with the `ai-generated` label for a confirmed fall. It takes the eval command as an input, so a test can pass a stub that writes a fixed `--json` result.
2. **The results file**, `evals/path-results.md`, committed, in the spirit of `evals/promptfoo-results.md`: a short header that states the fall rule, then one dated row set per run.
3. **The release check.** It names each path skill (`plot-init`, `plot-idea`, `plot-approve`, `plot-implement`, `plot-board`) whose `SKILL.md` changed since the date of the last row in `evals/path-results.md` and has no row after it. It prints nothing when no path skill changed. `RELEASING.md` § Pipeline and `skills/plot-release/SKILL.md` name that check, and name the manual measurement once per minor release (`[decision-manual-once]`).

### The decisions the plan settles — do not re-derive them

- **`[decision-pass-rates]`** Three runs per case, five for a case whose rate fell. A fall is two runs or more of three below the previous row's rate. It is confirmed when the five-run rerun also scores at least two runs of five below the previous rate. Write the rule once, in the script, and quote it in the results file's header; do not restate it differently in two places.
- **`[decision-run-cost]`** Each row set records the run's total cost in USD and its wall time, read from the eval's `--json` result. `-j 2` bounds the concurrent sessions.
- **`[decision-fall-owner]`** A falling rate opens an issue and does not block anything: the script exits 0, and the release process reads no rate. The issue names the case, the two rates and the path-skill commits since the previous row. Open it through `skills/plot/scripts/plot-host.sh`, never `gh` directly (`scripts/check-host-cli-callers.sh`). A fall that the rerun does not confirm opens nothing and is named in the output.
- **`[decision-stubbed-host]`** Every case runs on the stub; one real-host case per recorded run reaches a real GitHub test repository. No test repository is configured today. Read it from an environment variable that the run script names in its usage line. Where it is unset, the script runs no real-host case, writes the row set with a line saying so, and still exits 0. Do not create a repository, and do not use a repository of the operator's.
- **`[decision-not-per-pr]`** The script is not in the `CI suites` and runs in no workflow. The release check is the trigger: it tells the person running a release that a path skill changed with no row.
- **`[decision-manual-once]`** The manual measurement stays, once per minor release; the docs say so where they name the check.

**Carried over from the earlier slices:**
- `evals/path/run.ts` already runs the cases and reads the `--json` result; build the run script on top of it, or have the script call it, instead of driving `claude plugin eval` a second way. Its default `--max-cost-usd` is 3 USD per selected case at three runs; a five-run rerun needs a ceiling scaled to five (open as #4422 F5). Pass an explicit ceiling from the script rather than fixing #4422 here.
- The eval session cannot bind or connect to a local port (`listen EPERM`), and three shapes are documented as not runnable in the sandbox (#4424, #4425, #4426). The script runs the cases that exist; it adds none.

### Done when

The slice's `<!-- tests: -->` annotation is the specification. A naive implementation passes without each of these assertions:

- **Against a stubbed eval command that writes a fixed `--json` result**, the script writes one row per case with its rate and run count, and the run's cost and wall time. A test that reads only "a row was appended" passes a row with the wrong rate.
- **A case whose previous rate is higher runs five times; a case whose rate did not fall runs three times.** Assert the run counts the stub received, not the script's own message.
- **A confirmed fall opens one issue through `plot-host.sh` with the `ai-generated` label**, and an unconfirmed fall opens none; both exit 0. Use the host stub pattern from `test/e2e/helpers.ts` (`stubHost`) to read the call.
- **The release check names a path skill changed after the last row and names none when no path skill changed.** Build the history in a sandbox repository; a test that reads the real repository's history changes its answer with every commit.
- **A contract test checks that `RELEASING.md` names the command the check's usage line prints.** This catches a renamed script that the docs still name.
- No eval runs in CI, and no test calls a real model or a real host.
- The script and the check are `.ts`, or `.sh` launchers (`scripts/check-js-allowlist.sh`). A new script under `skills/plot/scripts/` gets a row in `skills/plot/scripts/README.md` (`scripts/check-helper-table.sh`); a script under `scripts/` or `evals/` does not.

Plus:
- Add a changeset: `'plot': patch` (or `minor` with a `bumps:` block if you change `skills/plot-release/SKILL.md` beyond naming the check), the description first, then a block with `plan: docs/plans/2026-12-21-the-path-is-evaluated.md`.
- Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push, and run what it prints. Do not run `pnpm run test:e2e` locally.
- `scripts/check-shell-lines.sh` refuses a PR whose shipped shell under `skills/` grows. Prefer `.ts`. Where a `.sh` under `skills/` grows, remove as many commands elsewhere in the same change; joining statements with `;` or `&&` is not a payment.
- Do not put a generated bundle in the diff (`scripts/check-no-bundle-diff.sh`).
- A changed skill keeps its `## Model Guidance` table in step with the steps it changed.
- Write a new function as an arrow function.

**Budget.** The tests use a stubbed eval command and cost nothing. One real recorded run of all cases at three runs, to write the first row set, costs about $12 at the measured $0.25 to $0.89 per run. Make that run, commit its row set, and state the actual total in the PR body. Where the real-host variable is unset, say so in the row set and the PR body.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #N` in the plan. Never run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

**This branch owns:**
- the run script, `evals/path-results.md`, and the release check
- the lines in `RELEASING.md` § Pipeline, `skills/plot-release/SKILL.md` and `evals/path/README.md` that name them
- their tests

**It changes nothing in:**
- the path cases and their readings in `evals/path/` (beyond what the script needs to call `run.ts`)
- the promptfoo suites and `evals/promptfoo-results.md`
- `test/e2e/`, the plan files, and any CI workflow

**These belong elsewhere:** #4422 (the ceiling and `--runs`, the persona's unprefixed questions), #4424 (the shell host's workflow read, plan `the-shell-host-reads-the-workflows`), #4425 and #4426 (shapes the sandbox cannot run).

**Branches in flight on 2026-12-27:** `bug/the-shell-host-reads-the-workflows` (plan `the-shell-host-reads-the-workflows`, once approved) edits `packages/domain/src/adapters/host/`; nothing here touches it.

If you find something the plan did not anticipate, report it instead of improvising outside scope.
