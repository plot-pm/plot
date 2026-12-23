# Panel moderation — the-path-is-evaluated

- **Date:** 2026-12-23
- **Lenses:** estate, testability, user
- **Reconcile:** `unanimous amend` (estate, testability, user)
- **Gate:** all three verdicts committed (`plot-panel.mjs check`, exit 0)

## Agreement

All three jurors read the plan against `main` and the documentation of `claude plugin eval`. None ran an eval that spends tokens.

- **Reuse the e2e scaffold.** The tracer builds a sandbox, a host stub and a board teardown that already exist: `makeSandbox` and `stubHost` in `test/e2e/helpers.ts`, and the free port and the `plot-boardctl.sh --stop` teardown in `test/e2e/path.test.ts`. The tracer's `builds:` must name them, and `[decision-board-teardown]` must name `plot-boardctl.sh --stop --port <port>` and forbid a kill by process name.
- **Name the eval flags.** By default `claude plugin eval` publishes the report to claude.ai, writes `evals/results/` (not in `.gitignore`), runs a scaffold only with `--scaffold`, and runs a no-plugin baseline arm that fails by construction. Every run passes `--scaffold`, `--no-publish`, `--ablation none`, `--json <path>` and the tools it allows; the tracer adds `evals/results/` to `.gitignore`.
- **Define the pass and the fall.** `[decision-pass-rates]` sets no threshold. With the default `--threshold 1.0`, one flaky run of three fails a case. The plan must define a pass (3/3), a fail-first (at most 1/3), and the fall that counts as a finding (for example, two runs of three, confirmed by the five-run rerun).
- **Fix the fails-first reference.** The no-CI fixture fails "before `bug/plot-ask-merges-without-ci` merges". Name the commit `aee6de99c`, the first parent of PR #4387's merge commit `b5e7535f1`, and say that the run uses a worktree at that commit with this branch's `evals/path/` copied in.
- **Tighten graders a naive run passes.** A `file_exists` check on `CLAUDE.md`, a regex for "Approved" in the session text, and a single-turn prompt with every answer inlined all pass without the work. Graders read the files (`## Plot Config` and a key; exactly one `Approved:` and one `Started:` line), and the tracer proves that a single-turn prompt fails the question grader.
- **Make the release step testable.** The fourth slice's script takes the eval command as an input, and its test replaces it with a stub that writes a fixed result, so the test spends no tokens. The contract test checks the command `RELEASING.md` names, not a single grep hit.

## Disagreement

**When do the evals run?**

- **Estate and testability:** before each release, as written, with the step placed in `RELEASING.md` § Pipeline step 4 and in `skills/plot-release/SKILL.md`.
- **User:** when a path skill's `SKILL.md` changed since the last row in `evals/path-results.md`, and on request. The measurement: Plot cut 17 releases in 30 days, and `evals/promptfoo-results.md`, the precedent the plan copies, got no row in the 66 releases since 2026-07-31. A step "before each release" that nobody runs is the measured outcome. The release step then becomes a check that names each changed path skill with no row.

This is a disagreement about cadence and cost, not about the harness. Both readings keep the release step; the user juror makes it conditional and visible. A person decides. The user juror also asks for a cost decision (`-j`, `--max-cost-usd`, and the total cost and wall time recorded per run), and for the manual one-hour measurement to run once per minor release, not each release.

**Whether `claude plugin eval` can grade the path at all.** The testability juror alone states that the documented grader types (`regex`, `tool_used`, `tool_order`, `file_exists`, `llm`, `baseline`) include no command grader, that a case takes one prompt, that `env` keys are limited to `EVAL_*`, and that no teardown hook exists. So the readings of `/api/board`, the pushed branch, uncommitted paths and the freed port, and the scripted multi-turn person, have no documented way to run. The estate juror treats teardown as a scaffold precondition of the next case. The plan must mark these points as unknowns the tracer settles, and name the fallback: a wrapper that runs the case with `--scaffold --keep-temp`, then asserts the readings and stops the board in the kept directory. This is the risk the plan's Shape `A` names, and it is the reason the tracer comes first.

## Shared blind spot

No juror asks who owns a falling rate. The plan records rates and reruns a fall, but no juror asks whether a fall blocks the release, opens an issue, or only adds a row. The user juror asks the plan to state it; the plan must answer it in Design.
