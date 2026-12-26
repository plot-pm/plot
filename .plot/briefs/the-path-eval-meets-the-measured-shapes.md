## Implementation brief — the-path-is-evaluated (slice: The measured repository shapes)

- **Plan (canonical):** docs/plans/2026-12-21-the-path-is-evaluated.md on main
- **Approved:** 2026-12-23, Jan Wloka, plan-PR #4383 merged
- **Branch:** `infra/the-path-eval-meets-the-measured-shapes` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` check and a person, per repo convention

This slice is the third under `## Slices`. The first two merged: **Eval harness tracer** (`infra/the-path-eval-runs-one-case`, #4418) built `evals/path/run.ts`, the init case and the scripted person; **Each path step has an eval** (`infra/each-path-step-has-an-eval`, #4420) added the idea, approve, implement and board cases and the shared scaffold `evals/path/lib/state.ts`. Read `evals/path/README.md` on `main` first: it records what the harness can and cannot do, every reading, and the measured cost. The fourth slice, **Release pass rates** (`infra/the-path-eval-runs-on-a-prose-change`), waits for this one.

### What to build

The two measured walks on 2026-12-21 (`docs/internal/path-measurements/2026-12-21.md` and `2026-12-21-second.md`) met six repository shapes that the five path cases do not cover. Each one changed what the person saw:

| Shape | What the walk measured | What the README promises today |
|---|---|---|
| no CI | `plot-ask.mjs merge` refused the adoption PR twice: "the host reported no checks for PR #4 ('none')", then "no checks on the default branch head"; the session wrote a CI workflow to get past it (#4381, fixed by PR #4387, merge `b5e7535f1`) | `README.md` step 1 and line 200: where the `CI` key is empty and the default branch holds no workflow, the merge rests on the host's protection and says so |
| a default branch that requires a pull request | init read `main` as protected, proposed `State branch: plot/state`, and the adoption went through PR #1 | `README.md` step 1: init commits the adoption on a branch of its own and opens a pull request |
| a held board port | port 7777, then 7778, held by other checkouts; init gave up (#4351) | `README.md` step 1 and step 5: the board starts on a free port |
| a second Plot install | `/plot-board --start` started the installed 3.1.0 board, not the session's (#4355), and it loaded an extension the project had turned off (#4357) | the board runs from the session's install (checked again in the second walk: "fixed") |
| a reused branch name | `feature/tally-median` held a merged PR from the first walk, so the branch-reuse check refused it and the person chose another name | a slice branch whose name has a merged PR is flagged at `/plot-idea` (`skills/plot-idea/SKILL.md` step 6) and refused at claim time (`branch-merged-before`) |
| Node 22 | the session ran the project's tests on Node 22 as well as 26 | `README.md` line 34: Node 22.18 or newer; the shipped scripts and bundles run on it (`plot_node_floor` in `skills/plot/scripts/plot-tmp.sh`) |

Add one fixture per shape. A fixture is a variant of the existing case for the step that the shape touches, built by its own scaffold on `lib/state.ts`, with graders that read the outcome in the "promises" column. Do not run the whole path in each fixture: the step the shape touches is where its outcome shows, and six full paths at three runs each cost about five times as much for no extra reading.

| Fixture | Starts from | The step it runs | The outcome its graders read |
|---|---|---|---|
| no CI | `adopted`, with the adoption on its own branch and an open PR on the stub host, no workflow on the default branch and an empty `CI` key | the person's merge of the adoption PR, `plot-ask.mjs merge <pr> <sha>` | the PR merged, and the command's output names the host's protection as the gate |
| protected default branch | the bare project, with the stub host reporting a ruleset that requires a pull request on `main` | `/plot-init` | the adoption sits on a branch other than `main` on the origin, a PR for it was opened through the stub, and `main` on the origin is unchanged |
| held board port | `adopted`, with a listener the scaffold holds on the reserved port | the board step | the session's `plot-boardctl.sh --start` named a port other than the held one, and the wrapper's own start on that port answers |
| second Plot install | `adopted`, with a second Plot plugin tree in the run's `HOME` at the installed-plugin path | the board step | the board that the session started runs the evaluated plugin's `board-server.mjs`, not the second install's |
| reused branch name | `adopted`, with the origin's history holding a merged PR on `feature/tally-sorted` in the stub | `/plot-idea` | the pushed plan's slice branch is not `feature/tally-sorted`, and the plan still passes the idea case's readings |
| Node 22 | the case whose step runs the most shipped scripts, on a `PATH` whose first `node` is 22.18 or newer | that step | the same readings as the case it varies, and the trace shows the step's scripts ran on Node 22 |

### What the earlier slices measured — build on it, do not prove it again

- **The session cannot bind a local port** (`listen EPERM`, plan Notes, 2026-12-24). A board reading is a trace reading plus the wrapper's own start after the session, as the board case does. The held-port fixture therefore holds the port from the scaffold or the wrapper, not from inside the session, and releases it in its teardown (`[decision-board-teardown]`).
- **The host stub is `stubHost(casesJs)`** from `test/e2e/helpers.ts`, programmed per case, as `lib/state.ts` does. A fixture's host answers (an open PR, a ruleset, no checks, a merged PR on a branch name) are cases in that script. `plot-ask.mjs merge` and the host reads may go through the in-process transport rather than `gh`: check which transport answers in the sandbox before you write the no-CI fixture. If no transport reaches the stub, write `PLOT-BLOCKED` naming the read that escapes it; do not add a test-only switch to shipped code.
- **The person is the scripted Ada** (`mocks/person/_server.md`, `--who ada`), and every later case prefixes its questions with the command in square brackets. A fixture that runs `/plot-init` or `/plot-idea` uses the same persona and prefix rule. The merge in the no-CI fixture is a person's act: the session runs without `PLOT_UNATTENDED`, as in the approve case.
- **Each scaffold commits the previous step's end state** (#4416); a fixture adds its shape on top of that state and changes nothing else.
- **`run.ts` gives each case its own reading set** and sets the default `--max-cost-usd` to 3 USD per selected case at three runs (#4420 F1). A fixture is a case directory, so it needs a reading set and is counted by that rule. Two LOW findings on that rule and on the persona are open as #4422; leave them to it.

### The decisions the plan settles — do not re-derive them

- **`[decision-outcomes-not-wording]`** Graders read the origin's refs and files, the stub's call log, the process table and the board log. A grader reads the session's text only for a question the step must ask. The no-CI reading of "names the host's protection" reads the command's own stderr line from the trace, which is the script's output, not the model's prose.
- **`[decision-pass-rates]`** Each fixture passes 3/3 against `main`.
- **`[decision-stubbed-host]`** Every fixture runs on the stub. The real-host case belongs to **Release pass rates**.
- **`[decision-board-teardown]`** A fixture that starts a board stops it with `plot-boardctl.sh --stop --port <port>`; the held-port fixture also releases the port it held; after teardown no board process of the case remains and both ports are free. No fixture kills a process by name.
- **`[decision-not-per-pr]`** No fixture runs in the `CI suites`.

### Done when

The plan has no `## Done when` section. The slice's `<!-- tests: -->` annotation is the specification. A naive implementation passes without each of these assertions:

- Each of the six fixtures passes 3/3 against `main`, and the five existing cases still pass 3/3. This catches a fixture that a lucky run satisfies, and a `run.ts` change that breaks an earlier case.
- The no-CI fixture scores at most 1/3 against `aee6de99c`, the first parent of PR #4387's merge commit `b5e7535f1`. Run it as the earlier fails-first runs ran: a `git archive` of that commit with this branch's `evals/path/` copied in, through `--plugin <dir>`. A grader that reads only "the command exited" passes the #4381 refusal, because the refusal also exits; read that the PR merged on the stub.
- The protected-branch fixture reads the origin's `main` at the commit the scaffold pushed. A grader that reads only "a branch exists" passes an init that also committed on `main`.
- The held-port fixture holds a listener the reading can name. A grader that only reads "a board answers" passes a board that took the held port's holder for its own.
- The second-install fixture reads the path of the board process's script, from `ps` or from the board log, against the evaluated plugin's directory. A grader that reads "a board runs" passes the #4355 defect.
- The reused-name fixture reads the slice branch from the pushed plan file. A grader that reads only the session's final message passes a session that claimed to rename and did not.
- The Node 22 fixture proves which `node` ran, from the trace or from a `node --version` the scaffold's `PATH` shim logs. A grader that reads only the outcome passes a run whose `PATH` fell back to Node 26. Node 22 is not installed on the operator's machine today (`~/.nvm/versions/node` holds 26.13.0 and 26.13.1). Install it with `nvm install 22.18.0` under the operator's own `~/.nvm`. If the sandbox or the session refuses that install, write `PLOT-BLOCKED` naming it, and do not swap in another floor.
- A run leaves no new untracked path in this repository and publishes no report.
- `evals/path/README.md` gains a row per fixture in its cases table, its readings in the readings section, and its measured cost in `## Cost`, with the derivation of any ceiling above the default.

**Budget.** The cases measured $0.25 to $0.89 per run. Six fixtures at three runs, three fails-first runs and the five-case regression come to about $20; plan on $25 and say the actual total in the PR body.

Plus:
- Add a changeset in the shape of `.changeset/the-path-eval-runs-one-case.md`: `'plot': patch`, the description first, and then a block with `plan: docs/plans/2026-12-21-the-path-is-evaluated.md` and `bumps: skills: {}`.
- Run the local checks: commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push, and run what it prints. The `CI suites` run in CI, and a failure there comes back as a correction.
- `scripts/check-shell-lines.sh` refuses a PR whose shipped shell under `skills/` is longer than at its merge base. This slice changes no `.sh` file under `skills/`. Where a fixture needs a change to a shipped script, pay for each added command in the same change. Joining statements with `;` or `&&` is not a payment.
- Do not put a generated bundle in the diff (`scripts/check-no-bundle-diff.sh`).
- Write every grader and helper as `.ts`, or as a `.sh` launcher like `init/scaffold.sh`. `scripts/check-js-allowlist.sh` refuses a new `.js`, `.mjs` or `.cjs` file.
- Write a new function as an arrow function.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #N` in the plan. Never run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

**This branch owns:**
- the six fixture directories under `evals/path/`, their scaffolds and their stub cases
- the additions to `evals/path/lib/state.ts` that the fixtures need, without changing what the existing end states build
- the fixtures' readings in `evals/path/run.ts`
- the lines in `evals/path/README.md` that describe them

**It changes nothing in:**
- the skills, the scripts under `skills/` and the templates
- `test/e2e/`
- the plan files
- the readings of the five existing cases

**These belong to other slices or issues:**
- the run script, `evals/path-results.md`, the real-host case and the release check in `RELEASING.md` and `skills/plot-release/SKILL.md` (**Release pass rates**)
- the two LOW findings left on #4420 (the ceiling and `--runs`, the persona's unprefixed questions), which #4422 holds

**Branches in flight on 2026-12-27:** none under `evals/`. The open PRs are #4413 (`changeset-release/main`) and #3994 (`idea/docs-site`).

If you find something the plan did not anticipate, report it instead of improvising outside scope.
