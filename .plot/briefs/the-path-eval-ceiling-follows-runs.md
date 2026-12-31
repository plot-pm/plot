## Implementation brief — the-path-eval-ceiling-follows-runs (slice: Path eval fixes)

- **Plan (canonical):** `docs/plans/2026-12-31-the-path-eval-ceiling-follows-runs.md` on `main`
- **Approved:** 2026-12-31, Jan Wloka, plan PR #4463 merged
- **Issue:** #4422
- **Branch:** `bug/the-path-eval-ceiling-follows-runs` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the PR's `plot/review` status; a person merges

This is the plan's only slice. Nothing waits on it.

### What to build

The path eval (`evals/path/`) has four defects, all from the `plot/review` of #4420:

- **The default ceiling ignores `--runs`.** `run.ts:45` sets the default `--max-cost-usd` to `3 * cases`. The highest measured run costs $0.89, so `--runs 5` costs up to $4.45 per case and the harness stops partway. `--runs 1` allows three times the need.
- **An unprefixed question gets a `/plot-init` answer.** `init/case.yaml` and `node22/case.yaml` do not ask the session to prefix its questions. The persona `mocks/person/_server.md` maps a question with no prefix to its `/plot-init` answers, which include "Plans are reviewed in a pull request".
- **The README's implement row gives a partly wrong reason** (`README.md:90`). At `6b7614b3b` the scaffold's `recordApproval` writes the second `Approved:` line, not the skill.
- **Nothing keeps a case's `name` equal to its directory.** `run.ts:42` selects by directory, and `claude plugin eval --case` can match against `name`.

Build these:

1. Move `USD_PER_RUN = 1` from `record.ts:51` to `evals/path/lib/results.ts`, and add a `defaultCeiling(runs, cases)` arrow there that returns `USD_PER_RUN * runs * max(cases, 1)`. `run.ts` uses it for the default `--max-cost-usd`. `record.ts` imports `USD_PER_RUN` and declares no copy.
2. In `run.ts`, move the case list (`:42`) above the export of `HEAD` (`:35-37`). Directly after the list, read each selected case's `name:` line and exit 2 where it differs from the directory, naming both.
3. Add the bracket-prefix sentence the other six cases carry to the `append_system_prompt` of `init/case.yaml` and `node22/case.yaml`, with `[/plot-init]` as the example.
4. In the persona, head the `/plot-init` section `From [/plot-init]`. Add a line that answers a question with no prefix with "Take the default.", and remove the sentence that maps an unprefixed question to `/plot-init`.
5. In `README.md`:
   - `:107` states the default ceiling as 1 USD per run of each selected case, with the figures for all eight cases: 24 USD at three runs and 40 USD at five.
   - The implement row at `:90` says the `Started:` count fails because of the skill, and that the scaffold's `recordApproval` adds the second `Approved:` line. Its result, 0 of 3, stays.
   - The sentence at `:113` that maps an unprefixed question to `/plot-init` goes.
6. In the plan's `## Changelog`, add one sentence: `node evals/path/run.ts` exits 2 and names the case where a case's `name:` differs from its directory. The review of the plan's third revision asked for this (F6, LOW).

The plan is canonical. This brief is orientation.

### Settled decisions — do not re-derive them

**The constant lives in `lib/results.ts`, and in no new module.** `test/reconcile/path-record.test.ts:432-439` copies only `record.ts` and `lib/results.ts` into a temporary `evals/path/`. A `record.ts` that imports from any other file fails to load there, and that test must pass unchanged.

**The name check sits above the export, not below the case list where it is today.** `run.ts` exports `HEAD` at `:35-37`, writes shims under `~/.cache/plot-eval-path/bin` and creates `evals/results/path-<stamp>` (`:91`) before the harness starts. A check placed anywhere below `:35` leaves the export behind. The case list reads only `here`, so it can move up.

**The prefix closes the cause; no `readIdea` reading for `Review:` or `Impl:` is added.** The README lists a ceremony grader under "Cases not built" (`README.md:232`). `readIdea`, `readApprove` and `readImplement` (`run.ts:268-310`) read what they read today.

**No `prompt` changes.** `release-check.ts` maps each case to its skill by the first `/plot-<name>` in `execution.prompt`.

**No changeset.** `evals/` ships in no package; #4420 carried none.

**A new function is an arrow**, in `lib/results.ts` and in the test (CLAUDE.md, "And anywhere else, a function you write or rewrite is an arrow"). No gate checks this outside `packages/domain/src/`.

### Done when

The plan's `## Done when` list is the specification. One test file under `test/reconcile/` holds every check but the paid runs. These criteria exist because a naive implementation passes without them:

- `defaultCeiling` gives 3 for `(3, 1)`, 5 for `(5, 1)`, 1 for `(1, 1)`, 15 for `(3, 5)` and 3 for `(3, 0)`. Today's formula gives 3 for `(5, 1)` and `(1, 1)`; `(3, 0)` catches a missing `max(cases, 1)`.
- Every `evals/path/*/case.yaml` has a `name` equal to its directory and an `append_system_prompt` that asks for the bracket prefix. Today `init` and `node22` fail the second part.
- The persona holds a `[/plot-init]` section and the "Take the default." line, and no line maps an unprefixed question to `/plot-init`.
- The refusal test copies `run.ts` and its `lib/` into `evals/path/` under a temporary directory that is **not a git repository**, with one case whose `name:` differs. It runs the copy **without `--plugin`**, with `HOME` and `TMPDIR` set to temporary directories. It checks exit 2, both names in the output, no `plot-eval-path-*` entry under that `TMPDIR`, no `.cache/plot-eval-path` under that `HOME` and no `evals/results/path-*` directory. With `--plugin`, `run.ts` makes no export, so the test cannot see a check placed below it. Without `--plugin`, a check below the export reaches `git rev-parse` outside a repository, the run throws, and the exit code is not 2.
- `record.ts` imports `USD_PER_RUN` from `lib/results.ts`, and `path-record.test.ts` passes unchanged.
- One paid run each of `node evals/path/run.ts --case init --runs 1` and `--case node22 --runs 1` passes. The PR body gives both results and costs. It also says why the other six cases need no new run: the persona change reaches every case, but their prompts already ask for the prefix, so none of them sends an unprefixed question by design. The review raised this as a question.

Plus the repo's gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Wrap a local check as `scripts/owned-run.sh bash -c '<cmd>'`. Do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base; this slice touches no `.sh` file. A PR diff carries no generated bundle.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Do not edit the plan's slice line by hand. Push the first real commit as soon as it exists. The plan's Changelog sentence (item 6 above) is the one plan edit this slice makes.

### Scope guard

This branch owns `evals/path/run.ts`, `evals/path/record.ts`, `evals/path/lib/results.ts`, `evals/path/init/case.yaml`, `evals/path/node22/case.yaml`, `evals/path/mocks/person/_server.md`, `evals/path/README.md`, the new test file under `test/reconcile/`, and the Changelog of its own plan.

Other branches in flight on 2027-01-01: `bug/the-workflow-reader-names-its-refusal` (`packages/domain/src/adapters/host/`, `workflows/hand-merge.ts`), `bug/init-commits-what-it-wrote` (`skills/plot-init/`) and `bug/the-index-lookup-is-one-join`. None of them touches `evals/path/`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
