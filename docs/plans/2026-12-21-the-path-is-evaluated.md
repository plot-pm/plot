# The path is evaluated

> The five-step path runs as model evals in sandbox repositories before each release, so a change to a skill's prose that breaks the path shows as a falling pass rate instead of in the next manual measurement.

## Status

- **State:** Draft
- **Type:** infra
- **Review:** pr
- **Impl:** own branches
- **Shape:** A — the technology is the risk: an agentic eval harness (`claude plugin eval`) driving the plugin's skills through tool calls in a sandbox repository; the first slice puts that harness in place in its simplest form, and every later slice is an increment of cases on it

## Changelog

- The five-step path from the README runs as a model eval in sandbox repositories (`evals/path/`), including the repository shapes the 2026-12-21 measurements met: no CI, a protected default branch, a held board port, a second Plot install and a reused branch name. Its pass rates are recorded before each release.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes. -->

## Motivation

Two measured walks of the path on 2026-12-21 (`docs/internal/path-measurements/2026-12-21.md`, `2026-12-21-second.md`) found nine defects. Most of them sat in what a model does with the skills' prose, which `test/e2e/path.test.ts` cannot see because it drives each step through its scripts and bundles: the ceremony `/plot-idea` recommends, a plan written without its slice heading, fleet words in `/plot-init`'s questions, and a session that answered a refused merge by writing a CI workflow. Each measurement took a person about an hour. The existing promptfoo suites (`evals/promptfoo/`) score single decisions of single skills and run no tool calls.

## Design

### Approach

- **`[decision-plugin-eval]` The harness is `claude plugin eval`**, which loads the plugin, runs `evals/**/case.yaml` cases with tool calls in a sandbox, scores them with graders, and runs a no-plugin baseline arm. promptfoo stays for single-decision suites.
- **`[decision-outcomes-not-wording]` Graders read outcomes, not prose:** the files and commits in the sandbox repository, the `/api/board` payload, the plan's `## Status` records, the refusals the scripts printed, and the uncommitted paths. A grader that reads the session's text is allowed only for a question the step must ask (for example the board question at init).
- **`[decision-scripted-person]` The person is scripted.** Each case carries the answers a person gives (the ceremony, the approval, yes to the board). The approval runs with a person identity and without `PLOT_UNATTENDED`, because the path's approval is a person's act.
- **`[decision-pass-rates]` A case is scored as a pass rate over several runs**, because model runs vary. The run before a release records each case's rate in `evals/path-results.md`, as `evals/promptfoo-results.md` does; a falling rate is a finding.
- **`[decision-not-per-pr]` The evals run before a release and on request, not on every pull request**, because each run spends model tokens. `test/e2e/path.test.ts` stays the per-PR gate for the mechanics.
- **`[decision-manual-once]` The manual measurement stays, once per release**, for the time and the person's impression, which an eval does not judge.

### Kept behaviour

- `test/e2e/path.test.ts` keeps running in CI as it does.
- The promptfoo suites under `evals/promptfoo/` keep their configuration and their results file.
- No eval runs in the `CI suites` a pull request selects.

### Open Questions

- [ ] `[question-host-in-eval]` Does an eval case reach a real GitHub test repository (as the measurements did) or a stubbed host? A stub is cheaper and repeatable; a real host is what the person meets. Recommendation: a stubbed host for every case, and one real-host case per release run.
- [ ] `[question-runs-per-case]` How many runs make a pass rate? Recommendation: three per case before a release, five for a case whose rate fell.

## Slices

### Eval harness tracer

- `infra/the-path-eval-runs-one-case` — `evals/path/init/case.yaml` runs `/plot-init` through `claude plugin eval` in a scaffolded sandbox repository (a small project with history, a local bare remote, a stubbed host), the person's answers scripted; graders assert the `## Plot Config` written, the board answering `/api/board`, and no uncommitted path; the run command and its cost per run are documented in `evals/path/README.md` <!-- builds: evals/path/ scaffold, one case, its graders --> <!-- tests: the case passes against main; with the board step removed from /plot-init's skill in a scratch copy it fails -->

### Each path step has an eval

- `infra/each-path-step-has-an-eval` — cases for `/plot-idea`, the in-session approval, `/plot-implement` and the board on the measured route, each starting from the previous step's end state; graders assert the plan's slice heading, one `Approved:` and one `Started:` record, the pushed work branch, and the card in Development <!-- builds: four cases and their graders --> <!-- tests: each case passes against main; each fails against the merge base of #4359 or #4353 where it covers that defect -->

### The measured repository shapes

- `infra/the-path-eval-meets-the-measured-shapes` — fixtures for the shapes the 2026-12-21 measurements met: no CI, a default branch that requires a pull request, a held board port, a second Plot install, a reused branch name and Node 22; each runs the path and its graders assert the outcome the README promises for that shape <!-- builds: six fixtures in the scaffold --> <!-- tests: each fixture passes against main; the no-CI fixture fails before the merge-without-CI fix -->

### Release pass rates

- `infra/the-path-eval-runs-before-a-release` — one command runs every path case the agreed number of times and appends each case's pass rate to `evals/path-results.md`; `RELEASING.md` names it as a step before a release, and the manual measurement once per release <!-- builds: the run script, the results file, the release step --> <!-- tests: the script writes one row per case with its rate; a contract test checks RELEASING.md names the step -->

## Notes

- 2026-12-21: planned at jwloka's request after the second measured walk, for the sprint after 3.2.0.
