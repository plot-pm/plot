# The path eval's ceiling follows the run count

> The path eval's default cost ceiling counts the runs, every case tells the scripted person which command asks, and the README names the scaffold where it causes a fails-first count.

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** holds-and-releases-run-clean
- **Issue:** #4422
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — the path eval's wrapper, its scripted person and its README; nobody special
- **Approved:** 2026-12-31, Jan Wloka, plan-PR #4463 merged
- **Started:** 2027-01-01, Jan Wloka, `bug/the-path-eval-ceiling-follows-runs`

## Changelog

- The path eval (`node evals/path/run.ts`) sets its default cost ceiling to 1 USD per run of each selected case, so `--runs 5` no longer stops partway and `--runs 1` no longer allows three times the need. The `/plot-init` cases now ask the scripted person with a `[/plot-init]` prefix, and the person answers a question with no prefix with "Take the default." `node evals/path/run.ts` exits 2 and names the case where a case's `name:` differs from its directory.

<!-- Board impact: none. The change is under evals/path/ and one test file under test/reconcile/; no plan format, template, helper script or docs/plans layout changes. -->

## Motivation

#4422 holds two LOW findings and one open question from the `plot/review` of #4420 (plan `the-path-is-evaluated`), merged at `7ca957484`. No fixer starts on a passing review, so both findings merged as they were.

**The default ceiling ignores `--runs`.** `evals/path/run.ts:45` sets the default `--max-cost-usd` to `3 * cases`, a figure that assumes three runs per case. The highest measured run costs $0.89 (`evals/path/README.md:107`). With `--runs 5`, five such runs cost $4.45 per case, above the 3 USD, so the harness stops partway. With `--runs 1`, the ceiling is three times what the run needs. `evals/path/record.ts:51` already derives its ceiling from the run count, `USD_PER_RUN * runs * cases` with `USD_PER_RUN = 1`, so the two scripts disagree for any run count but three.

**An unprefixed question gets a `/plot-init` answer.** The persona `evals/path/mocks/person/_server.md` reads a question with no `[...]` prefix as one from `/plot-init`, and those answers include "Plans are reviewed in a pull request." Six cases tell the session to prefix every question; `init` and `node22` do not (`init/case.yaml:15-23`, `node22/case.yaml:14-22`). A later case's session that leaves out the prefix gets an answer that steers `/plot-idea` away from `in-session` review and the same branch. `readIdea` (`run.ts:268`) reads the pushed plan's slices, not its `Review:` or `Impl:` lines, so nothing catches it.

**The README's fails-first reason is partly wrong.** `README.md:90` says the implement case fails at `6b7614b3b` because the template's `Started:` and `Approved:` placeholders stay beside the records. At `6b7614b3b` the template holds an `- **Approved:** <date>, <who>, <channel>` placeholder (`.plot/templates/plan.md:25` at that commit), and `recordApproval` (`test/e2e/helpers.ts:135-141`, the same at `6b7614b3b` and on `main`) adds a record after `Type:` and leaves the placeholder. The `approved` scaffold state (`evals/path/lib/state.ts:191`) therefore writes two `Approved:` lines before the skill runs. The `Approved:` count fails because of the scaffold; the `Started:` count fails because of the skill, so the case still fails first.

**A case name and its directory must agree.** `run.ts:42` counts the cases its `--case` glob selects by directory with `path.matchesGlob`, and `claude plugin eval --case` may match the same glob against a case's `name`. Every case's `name` equals its directory today, and nothing keeps it so.

## Design

### Approach

- `[decision-the-ceiling-counts-runs]` `USD_PER_RUN = 1` moves from `record.ts:51` to `evals/path/lib/results.ts`, beside a `defaultCeiling(runs, cases)` arrow that returns `USD_PER_RUN * runs * max(cases, 1)`. `run.ts` uses it for the default `--max-cost-usd`, and `record.ts` uses the same constant. The home is `lib/results.ts` because `test/reconcile/path-record.test.ts:432-439` copies only `record.ts` and `lib/results.ts` into a temporary `evals/path/`, so a new module would not load there. At `--runs 3` the default stays 3 USD per case. An explicit `--max-cost-usd` still wins. `README.md:107` states the default as 1 USD per run of each selected case and gives the figures for all eight cases: 24 USD at three runs and 40 USD at five.
- `[decision-every-case-names-its-command]` The `append_system_prompt` of `init/case.yaml` and `node22/case.yaml` gains the sentence the other cases carry, with `[/plot-init]` as the example. The persona's `/plot-init` section is headed `From [/plot-init]`, and the persona answers a question with no prefix with "Take the default." The persona's sentence that maps an unprefixed question to `/plot-init` is removed, and so is the README sentence at `:113` that says the same.
- `[decision-the-readme-names-the-scaffold]` The implement row at `README.md:90` says that the `Started:` count fails because the skill leaves the template's placeholder, and that the scaffold's `recordApproval` adds the second `Approved:` line at that commit. The row's result, 0 of 3, stays.
- `[decision-the-name-is-the-directory]` `run.ts` reads the `name:` line of each case it selects and exits 2 where a `name` differs from its directory, naming both. The case list (`run.ts:42`) does not depend on the export, so it and the check move above the export of `HEAD` to a temporary directory (`run.ts:35-37`). A refusal then comes before the export, the shims under `~/.cache/plot-eval-path/bin` and the results directory, and leaves nothing behind. It runs no session and spends nothing.

### Kept behaviour

- An explicit `--max-cost-usd <usd>` sets the ceiling as given (`run.ts:45`).
- At the default `--runs 3`, the default ceiling stays 3 USD per selected case.
- `record.ts` passes 3 USD per case at three runs and 5 USD per case at five (`record.ts:69`), and `test/reconcile/path-record.test.ts` keeps passing.
- Every prefixed answer of the persona keeps its words: the `[/plot-idea]`, `[/plot-approve]`, `[/plot-implement]` and `[/plot-board]` sections and the `/plot-init` answers themselves (accept the proposed config, plans reviewed in a pull request, start the board, decline every extension).
- `readIdea`, `readApprove` and `readImplement` read what they read today (`run.ts:268-310`); no reading of `Review:` or `Impl:` is added.
- `release-check.ts` maps each case to its skill by the first `/plot-<name>` in `execution.prompt`; no `prompt` changes.
- The README's other measured rows and the results in `evals/path-results.md` stay as they are.

### Open Questions

- [x] `[question-read-the-ceremony]` Add a `readIdea` reading for `Review: in-session` and `Impl: same branch`, as #4422 offers? No: the README lists a ceremony grader under "Cases not built" (`README.md:232`), and once every case prefixes its questions, no case reaches the `/plot-init` answers by accident. The prefix closes the cause; a reading would only report it.
- [x] `[question-no-changeset]` Does the slice need a changeset? No: `evals/` ships in no package, and #4420 carried none.

## Slices

### Path eval fixes

- `bug/the-path-eval-ceiling-follows-runs` — the default ceiling counts the runs, the init cases prefix their questions, the persona defaults an unprefixed question, the README names the scaffold, and the wrapper refuses a case whose name is not its directory <!-- builds: defaultCeiling, the path eval's default cost ceiling --> → #4464

## Done when

- **Path eval fixes:**
  - One test file under `test/reconcile/` holds every check in this list except the paid runs. It checks `defaultCeiling`: `(3, 1)` is 3, `(5, 1)` is 5, `(1, 1)` is 1, `(3, 5)` is 15 and `(3, 0)` is 3. Today `run.ts` gives 3 for `(5, 1)` and `(1, 1)`, and this catches it.
  - The same test reads every `evals/path/*/case.yaml`: its `name` equals its directory, and its `append_system_prompt` asks for the bracket prefix. Today `init` and `node22` do not ask, and this catches it.
  - The same test reads `mocks/person/_server.md`: it holds a `[/plot-init]` section and the line that answers an unprefixed question with "Take the default.", and no line maps an unprefixed question to `/plot-init`.
  - The same test copies `run.ts` and its `lib/` into `evals/path/` under a temporary directory that is not a git repository, with one case directory whose `name:` differs. It runs that copy without `--plugin`, with `HOME` and `TMPDIR` set to temporary directories, and checks that it exits 2 and names both, and that it leaves no `plot-eval-path-*` entry under that `TMPDIR`, no `.cache/plot-eval-path` under that `HOME` and no `evals/results/path-*` directory. A check placed below the export (`run.ts:35-37`) reaches `git rev-parse` in a directory that is not a repository, so the run throws, exits with a code other than 2, and the test fails.
  - `record.ts` imports `USD_PER_RUN` from `lib/results.ts` and declares no copy of its own, and `path-record.test.ts` passes unchanged.
  - The README states the default ceiling per run with the eight-case figures (24 USD and 40 USD), the implement row names the scaffold's second `Approved:` line, and the sentence at `:113` no longer says an unprefixed question comes from `/plot-init`.
  - One run each of `node evals/path/run.ts --case init --runs 1` and `--case node22 --runs 1` passes, and the PR body gives both results and costs. The prompt change reaches these two cases only.

## Notes

- 2026-12-31: plan written for #4422. The open question in #4422 is answered from the code: at `6b7614b3b` the template holds an `Approved:` placeholder and `recordApproval` adds a line after `Type:`, so the scaffold writes two `Approved:` lines.
