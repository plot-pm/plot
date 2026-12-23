Position: amend

## Findings

1. **The citations hold on this tree.** `docs/internal/path-measurements/2026-12-21.md` and `2026-12-21-second.md` exist (PR #4382 merged as `63f889ebf`). `test/e2e/path.test.ts`, `evals/promptfoo/`, `evals/promptfoo-results.md` and `RELEASING.md` exist. `f74e085f6` is the first parent of `8b922d377` (Merge PR #4372), and `6b7614b3b` is the first parent of `206258fa2` (Merge PR #4367). Both are correct. PR #4387 merged as `b5e7535f1`, whose first parent is `aee6de99c`. The third slice names the branch and the PR but not that commit, so the "fails before" check has no fixed commit yet.

2. **`claude plugin eval` exists and matches `[decision-plugin-eval]`.** `claude plugin eval --help` shows `evals/**/case.yaml` discovery, graders, a no-plugin baseline arm (`--ablation with-without`, the default), and `--runs` with a default of 3. The review question about the harness is answered. The help also shows four defaults that the plan does not name: (a) `scaffold_script` runs only with `--scaffold`; (b) Bash and Write need `--allow-tools`; (c) the HTML report is published to claude.ai unless `--no-publish` is given; (d) results go to `evals/results/<timestamp>/`, and `.gitignore` has no entry for `evals/` or `results/`. The help names no teardown hook after a run, so the order "teardown, then a grader checks the port" in the tracer is an unverified harness feature.

3. **The estate already holds the sandbox, the host stub and the board teardown, and the plan does not name them.** `test/e2e/helpers.ts:37` makes a sandbox with a bare origin (`makeSandbox`). `test/e2e/helpers.ts:46-47` is a PATH-stubbed `gh`/`bb` host (`stubHost`). `test/e2e/path.test.ts:43-49` stops every board it started with `plot-boardctl.sh --stop --port`. `path.test.ts:104-112` reserves an OS-assigned free port. `path.test.ts:180-196` already runs the held-port shape (#4351) with a decoy board. The tracer's `builds:` ("the host stub and the per-run board port and teardown") writes these a second time. `[decision-board-teardown]` describes a stop "by the pid the start recorded", which is what `plot-boardctl.sh --stop` does with its pid-and-port check (CLAUDE.md, `plot-board/` row). A second kill path is the shape the 2026-09-04 `pkill -f` incident produced.

4. **Two Motivation defects have no grader.** Motivation names four prose defects: the ceremony `/plot-idea` recommends, the missing slice heading, fleet words in `/plot-init`'s questions, and the CI workflow written after a refused merge. The slices grade the slice heading. The no-CI fixture grades "the outcome the README promises", which does not say that no file under `.github/workflows/` appears. No grader reads the ceremony answer or the init questions for fleet words. `[decision-outcomes-not-wording]` allows a text grader only for a question the step must ask, and the init questions are such a question.

5. **"Before a release" has no place in the release process as written.** `RELEASING.md` § Pipeline (lines 37-54) describes an automatic release: `changesets/action` opens the release PR, and a person merges it at step 4. No step is a manual run, and `skills/plot-release/SKILL.md` mentions no eval or promptfoo run. The fourth slice must name the step it adds (for example, step 4, before the merge) and the person who runs it. Its test "a contract test checks RELEASING.md names the step" passes with one grep hit. A naive implementation passes it without a usable step.

6. **The release-script test needs a seam.** "Runs five times a case whose previous rate is higher" can only be asserted without tokens if the script takes the eval command as a replaceable input, or reads its result JSON (`--json`). The slice does not say this. Without it, the test spends model tokens or does not run.

7. **The baseline arm doubles the cost and measures nothing here.** Without the plugin, `/plot-init` does not exist, so the no-plugin arm of a path case fails by construction. `--ablation with-without` is the default and runs that arm on every case. The plan states the baseline arm as a feature it uses, and does not give a reason.

8. **The Node 22 fixture has no source for Node 22.** The repository pins Node 26 (`.nvmrc`), and `plot_node_floor` in `plot-tmp.sh` names the 22.18 floor. The fixture must say where its Node 22 binary comes from, or the case runs on Node 26 and passes without testing the shape.

9. **Kept behaviour is missing three items.** (a) `test/e2e/helpers.ts` keeps its exports, if the eval scaffold reuses them. (b) `evals/promptfoo/run.sh` and its results stay outside `claude plugin eval` discovery: `evals/promptfoo/prompts/` holds `.txt` files and no `case.yaml` or `prompt.md`, so that holds today, and a later `prompt.md` there would become a case. (c) `scripts/check-js-allowlist.sh` refuses a new `.js`/`.mjs`, so the run script and any code grader must be `.ts` or `.sh`.

10. **Open questions.** Both are answered and closed. They do not block approval.

11. **PR #4383 review findings.** F1 is fixed (the commits are named and correct). F2 is fixed in `[decision-board-teardown]` and the tracer grader, but see finding 3. F3 is fixed (PR #4382 is cited and merged). F4 is fixed (six shapes in both lists). F5 is fixed in part: the branch and PR are named, the commit `aee6de99c` is not. F6 is fixed ("a technology expert" ends the `Shape:` line). The review's harness question is answered by finding 2. The review's question on the drop that counts as a finding stays open: at three runs one run moves a rate by 33 points, and `[decision-pass-rates]` calls any fall a finding.

## Amendments

- In the tracer slice `builds:`, replace "the host stub and the per-run board port and teardown" with "a scaffold that reuses `makeSandbox` and `stubHost` from `test/e2e/helpers.ts`, a free port as `path.test.ts` reserves it, and a teardown through `plot-boardctl.sh --stop --port`".
- In `[decision-board-teardown]`, name `plot-boardctl.sh --stop --port <port>` as the stop, and state that no case kills a board by process name.
- In `[decision-plugin-eval]`, name the flags every run passes: `--scaffold`, `--allow-tools` with the tools the path needs, `--no-publish`, `--ablation none`, and `--json <path>`.
- Add `evals/results/` to `.gitignore` in the tracer slice, and name it in the tracer's `builds:`.
- In the tracer's `tests:`, add: if the harness runs no step after the session, the teardown grader moves into the next case's scaffold as a precondition check, and `evals/path/README.md` records which form holds.
- In the second slice, add a grader that reads the ceremony answer `/plot-idea` recommends against the measured route. In the tracer, add a grader that reads `/plot-init`'s questions for fleet words.
- In the third slice, add to the no-CI fixture a grader that asserts no new file under `.github/workflows/`, and replace "before `bug/plot-ask-merges-without-ci` (#4381, PR #4387) merges" with "against `aee6de99c`, the first parent of PR #4387's merge commit".
- In the third slice, state where the Node 22 fixture gets its Node 22 binary, and add a grader that asserts `node --version` in the session reads `v22`.
- In the fourth slice, name the place of the step: `RELEASING.md` § Pipeline step 4, before the release PR merges, run by the person who merges it. Also add the step to `skills/plot-release/SKILL.md`.
- In the fourth slice `tests:`, state that the script takes the eval command as an input and the test replaces it with a stub that writes the `--json` result, so the test spends no tokens. Replace "a contract test checks RELEASING.md names the step" with "a contract test checks that RELEASING.md names the command the script's usage line prints".
- In `[decision-pass-rates]`, state the fall that counts as a finding (for example, a fall of two runs or more out of three, confirmed by the five-run rerun).
- Add to Kept behaviour: `test/e2e/helpers.ts` keeps its exports and `path.test.ts` keeps its board teardown; `evals/promptfoo/` holds no `case.yaml` or `prompt.md`, so `claude plugin eval` does not discover it; the run script and code graders are `.ts` or `.sh` (`scripts/check-js-allowlist.sh`).

## What I looked at

- The plan, the rubric and `review-4383.md`.
- `ls docs/internal/path-measurements/ evals/ evals/promptfoo evals/promptfoo/prompts`; `cat .gitignore`; `RELEASING.md` lines 1-80; `.claude-plugin/plugin.json`.
- `git log -1 --format='%h %s'` on `f74e085f6` and `6b7614b3b`; `git log --merges --ancestry-path` to their merge commits; `git log -1 --format='%h %p' b5e7535f1`; `git log --grep` for #4372, #4367, #4387 and #4382 on `origin/main`.
- `claude plugin eval --help` and `claude plugin eval init --help` (a probe directory in the scratchpad, removed afterwards).
- `skills/plot/scripts/plot-deliverable-search.sh "path eval"` and `"claude plugin eval"` (no deliverable hit); `git grep "plugin eval"`.
- `test/e2e/helpers.ts` lines 1-80 and `test/e2e/path.test.ts` lines 1-200 (`stubHost`, `makeSandbox`, free port, `plot-boardctl.sh --stop`, the decoy board).
- `skills/plot/scripts/plot-boardctl.sh` usage header; `grep` of `skills/plot-release/SKILL.md` for eval and promptfoo (no hit); `scripts/repo-root.allowed`.
