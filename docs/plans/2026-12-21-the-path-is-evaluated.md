# The path is evaluated

> The five-step path runs as model evals in sandbox repositories when a path skill's `SKILL.md` changed since the last recorded row, and on request, so a change to a skill's prose that breaks the path shows as a falling pass rate instead of in the next manual measurement.

## Status

- **State:** Released
- **Type:** infra
- **Sprint:** the-path-and-the-bookings-hold
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 2
- **Shape:** A — the technology is the risk: an agentic eval harness (`claude plugin eval`) driving the plugin's skills through tool calls in a sandbox repository; the first slice puts that harness in place in its simplest form, and every later slice is an increment of cases on it; the tracer's implementer, as a technology expert in `claude plugin eval`, resolves the harness risk in the first slice before a later slice starts.
- **Approved:** 2026-12-23, Jan Wloka, plan-PR #4383 merged
- **Started:** 2026-12-23, Jan Wloka, `infra/the-path-eval-runs-one-case`
- **Started:** 2026-12-24, Jan Wloka, `infra/each-path-step-has-an-eval`
- **Started:** 2026-12-27, Jan Wloka, `infra/the-path-eval-meets-the-measured-shapes`
- **Started:** 2026-12-27, Jan Wloka, `infra/the-path-eval-runs-on-a-prose-change`
- **Delivered:** 2026-12-27
- **Released:** 2026-12-28, v3.3.1

## Changelog

- The five-step path from the README runs as a model eval in sandbox repositories (`evals/path/`), including the repository shapes the 2026-12-21 measurements met: no CI, a protected default branch, a held board port, a second Plot install, a reused branch name and Node 22. Every case runs on a stubbed host, and one case per recorded run reaches a real host. Each case's pass rate comes from three runs, or five for a case whose rate fell, and `evals/path-results.md` records it with the run's total cost and wall time. The evals run when a path skill's `SKILL.md` changed since the last row in `evals/path-results.md`, and on request; the release process names each path skill that changed with no row.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes. -->

## Motivation

Two measured walks of the path on 2026-12-21 (`docs/internal/path-measurements/2026-12-21.md`, and `2026-12-21-second.md` from PR #4382) filed ten issues: #4351–#4357, #4359, #4360 and #4381. Four of them lie in what a model does with the skills' prose, which `test/e2e/path.test.ts` cannot see because it drives each step through its scripts and bundles: the board step in `/plot-init`'s skill (#4351), fleet words in `/plot-init`'s questions (#4352), a plan written without its slice heading (#4359), and a session that answered the refused merge of #4381 by writing a CI workflow. The other six lie in scripts, the template and the board, and `test/e2e/path.test.ts` is the gate for that kind of defect. The measurements also record the ceremony `/plot-idea` recommends, which opens no plan PR; no issue names it. Each measurement took a person about an hour. The existing promptfoo suites (`evals/promptfoo/`) score single decisions of single skills and run no tool calls.

## Design

### Approach

- **`[decision-plugin-eval]` The harness is `claude plugin eval`**, which loads the plugin, runs `evals/**/case.yaml` cases with tool calls in a sandbox and scores them with graders. Every run passes `--scaffold`, `--no-publish`, `--ablation none`, `--json <path>`, `--allow-tools Bash Write Edit`, `-j 2` and `--max-cost-usd <ceiling>`, where the tracer derives the ceiling from its measured cost per run and records it in `evals/path/README.md`. `--ablation none` removes the no-plugin baseline arm: without the plugin `/plot-init` does not exist, so that arm fails by construction and doubles the cost. The documented grader types are `regex`, `tool_used`, `tool_order`, `file_exists`, `llm` and `baseline`. Four points are unknowns that the tracer settles: a grader that runs a command after the session, a multi-turn scripted person, control of `PATH` for the host stub (case `env` keys are limited to `EVAL_*`), and a per-case teardown. Where the harness has no form for one of them, the fallback is a wrapper that runs the case with `--scaffold --keep-temp`, then asserts the readings and stops the board in the kept directory; `evals/path/README.md` records which readings moved to the wrapper. promptfoo stays for single-decision suites.
- **`[decision-outcomes-not-wording]` Graders read outcomes, not prose:** the files and commits in the sandbox repository, the `/api/board` payload where the harness lets the case bind a local port, the plan's `## Status` records, the refusals the scripts printed, and the uncommitted paths. A grader that reads the session's text is allowed only for a question the step must ask (for example the board question at init). A grader reads a file's content, never only its existence: the `## Plot Config` heading and at least one key in `CLAUDE.md`, and exactly one `Approved:` line and one `Started:` line in the plan file.
- **`[decision-scripted-person]` The person is scripted.** Each case carries the answers a person gives (the ceremony, the approval, yes to the board). The approval runs with a person identity and without `PLOT_UNATTENDED`, because the path's approval is a person's act. The tracer proves how the answers reach the session (in the one prompt, through `context.history_file`, or through a scaffolded file the skill reads), and proves that a single-turn prompt with every answer written into it fails the question grader.
- **`[decision-pass-rates]` A case is scored as a pass rate over three runs**, because model runs vary. A case passes at 3/3 (`--threshold 1.0`). A fails-first check holds when the case scores at most 1/3 against the named commit. A case whose rate fell against its previous row in `evals/path-results.md` runs five times. A finding is a fall of two runs or more of three against the previous row, confirmed when the five-run rerun also scores at least two runs of five below the previous rate. Each recorded run appends each case's rate and run count to `evals/path-results.md`, as `evals/promptfoo-results.md` does.
- **`[decision-run-cost]` Each recorded run states its cost.** Each row set in `evals/path-results.md` records the run's total cost in USD and its wall time, read from the `--json` result. `-j 2` bounds the concurrent `claude` children, because each child is a full session on the person's own credential and shares one rate limit.
- **`[decision-fall-owner]` A falling rate opens an issue and does not block a release.** The run script exits 0 when a rate falls and names each falling case. A confirmed fall opens an issue with the `ai-generated` label that names the case, the two rates and the path skill commits since the previous row. The release process reads no rate.
- **`[decision-stubbed-host]` Every case runs on a stubbed host.** The stub answers the host calls from a local bare remote, so a case is cheap and repeatable. One case per recorded run reaches a real GitHub test repository, because a real host is what the person meets.
- **`[decision-board-teardown]` Each case stops the board it started.** A case starts its board on a free port it reserves for that run, as `test/e2e/path.test.ts` reserves it, and its teardown stops that board with `plot-boardctl.sh --stop --port <port>`, which checks the recorded pid against the holder of the port. No case kills a board by process name. A grader asserts that no board process of the case remains and that the port is free. The held-port fixture holds a second port itself and releases it in its teardown. A board left over from one run therefore cannot change the next run's pass rate.
- **`[decision-not-per-pr]` The evals run when a path skill's `SKILL.md` changed since the last row in `evals/path-results.md`, and on request, not on every pull request and not before every release**, because each run spends model tokens and Plot cut 17 releases between 2026-11-23 and 2026-12-23. The path skills are `plot-init`, `plot-idea`, `plot-approve`, `plot-implement` and `plot-board`. `test/e2e/path.test.ts` stays the per-PR gate for the mechanics.
- **`[decision-manual-once]` The manual measurement stays, once per minor release**, for the time and the person's impression, which an eval does not judge. It costs a person about one hour.

### Kept behaviour

- `test/e2e/path.test.ts` keeps running in CI as it does, and keeps its board teardown.
- `test/e2e/helpers.ts` keeps its exports, which the eval scaffold reuses.
- The promptfoo suites under `evals/promptfoo/` keep their configuration and their results file. `evals/promptfoo/` holds no `case.yaml` or `prompt.md`, so `claude plugin eval` does not discover it.
- No eval runs in the `CI suites` a pull request selects.
- The run script and any code grader are `.ts` or `.sh` (`scripts/check-js-allowlist.sh`).
- A path eval run leaves no untracked path in the repository (`evals/results/` is in `.gitignore`) and publishes no report (`--no-publish`).
- A release does not wait for a pass rate.

### Open Questions

- [x] `[question-host-in-eval]` Does an eval case reach a real GitHub test repository (as the measurements did) or a stubbed host? A stub is cheaper and repeatable; a real host is what the person meets. Recommendation: a stubbed host for every case, and one real-host case per release run. Answered 2026-12-21 by jwloka: every case runs on a stubbed host, and one real-host case runs per release run (`[decision-stubbed-host]`).
- [x] `[question-runs-per-case]` How many runs make a pass rate? Recommendation: three per case before a release, five for a case whose rate fell. Answered 2026-12-21 by jwloka: three runs per case, five for a case whose rate fell (`[decision-pass-rates]`).
- [x] `[question-eval-trigger]` Do the path evals run before each release, or when a path skill's prose changed? Answered 2026-12-23 by jwloka: when a path skill's `SKILL.md` changed since the last row in `evals/path-results.md`, and on request (`[decision-not-per-pr]`).

## Slices

### Eval harness tracer

- `infra/the-path-eval-runs-one-case` — `evals/path/init/case.yaml` runs `/plot-init` through `claude plugin eval` in a scaffolded sandbox repository (a small project with history, a local bare remote, a stubbed host), the person's answers scripted; graders assert the `## Plot Config` heading and at least one key read from `CLAUDE.md`, a trace reading that the session ran `plot-board-offer.mjs --answer yes` against the reserved port, no uncommitted path apart from the files `/plot-init` reports that it wrote, that the case answered at least one question `/plot-init` asked, that `/plot-init`'s questions hold no fleet words, that `PLOT_UNATTENDED` is unset in the child, and after teardown no board process of the case and a free port; where the harness runs no command grader or teardown, the wrapper of `[decision-plugin-eval]` runs these readings in the kept directory; the run command with its flags, the cost per run and the derived `--max-cost-usd` ceiling are documented in `evals/path/README.md` <!-- builds: an evals/path/ scaffold that reuses `makeSandbox` and `stubHost` from test/e2e/helpers.ts, a free port as test/e2e/path.test.ts reserves it, and a teardown through `plot-boardctl.sh --stop --port <port>`; one case and its graders; an `evals/results/` entry in .gitignore --> <!-- tests: the case passes 3/3 against main; with the board step removed from /plot-init's skill in a scratch copy it scores at most 1/3; a single-turn prompt with every answer written into it fails the question grader; evals/path/README.md records which readings run in the harness and which in the wrapper --> → #4418

### Each path step has an eval

- `infra/each-path-step-has-an-eval` — cases for `/plot-idea`, the in-session approval, `/plot-implement` and the board on the measured route, each starting from the previous step's end state; graders assert the plan's slice heading, exactly one `Approved:` and one `Started:` line read from the plan file, the pushed work branch, and the card in Development <!-- builds: four cases and their graders --> <!-- tests: each case passes 3/3 against main; each scores at most 1/3 where it covers that defect against `f74e085f6`, the first parent of PR #4372's merge commit (#4359), or `6b7614b3b`, the first parent of PR #4367's merge commit (#4353); each fails-first run targets a worktree at the named commit with this branch's evals/path/ copied in --> → #4420

### The measured repository shapes

- `infra/the-path-eval-meets-the-measured-shapes` — fixtures for the shapes the 2026-12-21 measurements met: no CI, a default branch that requires a pull request, a held board port, a second Plot install, a reused branch name and Node 22; each runs the path and its graders assert the outcome the README promises for that shape <!-- builds: six fixtures in the scaffold --> <!-- tests: each fixture passes 3/3 against main; the no-CI fixture scores at most 1/3 against `aee6de99c`, the first parent of PR #4387's merge commit `b5e7535f1`, in a worktree at that commit with this branch's evals/path/ copied in --> → #4423

### Release pass rates

- `infra/the-path-eval-runs-on-a-prose-change` — one command runs every path case on the stubbed host three times, five times for a case whose rate fell against the previous row, runs one real-host case, and appends each case's pass rate and run count, the run's total cost and its wall time to `evals/path-results.md`; it exits 0, names each falling case, and opens an issue with the `ai-generated` label for a confirmed fall; a release check names each path skill whose `SKILL.md` changed since the last row in `evals/path-results.md` with no row after it, and `RELEASING.md` § Pipeline and `skills/plot-release/SKILL.md` name that check and the manual measurement once per minor release <!-- builds: the run script, which takes the eval command as an input; the results file; the release check in RELEASING.md § Pipeline and skills/plot-release/SKILL.md --> <!-- tests: against a stubbed eval command that writes a fixed `--json` result, the script writes one row per case with its rate and run count and the run's cost and wall time, runs five times a case whose previous rate is higher, and runs three times a case whose rate did not fall; the release check names a path skill changed after the last row and names none when no path skill changed; a contract test checks that RELEASING.md names the command the check's usage line prints --> → #4428

## Notes

- 2026-12-21: planned at jwloka's request after the second measured walk, for the sprint after 3.2.0.
- 2026-12-23: panel round (estate, testability, user), unanimous amend; amendments applied.
- 2026-12-23: jwloka decided the trigger: a path skill's prose change, not every release.
- 2026-12-24: the tracer measured that `claude plugin eval` 2.1.352 refuses a local port bind (`listen EPERM ::1:<port>`), so `/api/board` cannot answer in a case. jwloka chose the trace reading: the init case reads that the session ran `plot-board-offer.mjs --answer yes` against the reserved port, in place of an `/api/board` answer. The case does not prove that the board serves.
- 2026-12-24: `/plot-init` leaves its writes uncommitted on `main` (#4416), so the init case reads no uncommitted path apart from the files `/plot-init` reports that it wrote. #4416 decides whether init commits them.
