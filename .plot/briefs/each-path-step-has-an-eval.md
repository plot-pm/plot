## Implementation brief — the-path-is-evaluated (slice: Each path step has an eval)

- **Plan (canonical):** docs/plans/2026-12-21-the-path-is-evaluated.md on main
- **Approved:** 2026-12-23, Jan Wloka, plan-PR #4383 merged
- **Branch:** `infra/each-path-step-has-an-eval` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the `plot/review` check and a person, per repo convention

This slice is the second under `## Slices`. The first, **Eval harness tracer** (`infra/the-path-eval-runs-one-case`), merged as #4418 on 2026-12-24 and built the harness this slice extends: `evals/path/run.ts`, `evals/path/init/` and `evals/path/mocks/person/_server.md`. Read `evals/path/README.md` on `main` before anything else: it records the harness findings, the readings and the cost, and this brief does not repeat all of them. The slices **The measured repository shapes** (`infra/the-path-eval-meets-the-measured-shapes`) and **Release pass rates** (`infra/the-path-eval-runs-on-a-prose-change`) build on this one.

### What to build

Two measured walks of the path on 2026-12-21 (`docs/internal/path-measurements/2026-12-21.md` and `2026-12-21-second.md`) each took a person about an hour and filed ten issues. Four of them lie in what a model does with the skills' prose, which `test/e2e/path.test.ts` cannot see, because it drives each step through scripts and bundles and never through a session. Two of those defects sit in steps 2 to 4:

- The plan that `/plot-idea` wrote had no `### ` slice heading, so `/plot-approve` refused it (#4359, fixed by PR #4372).
- The plan kept the template's placeholder `Approved:` and `Started:` lines beside the real records (#4353, fixed by PR #4367).

Add four cases beside `evals/path/init/`, on the tracer's scaffold and wrapper:

1. `/plot-idea`
2. the in-session approval (`/plot-approve <slug>`, a person's go through `mcp__person__ask`)
3. `/plot-implement`
4. the board

The route is the measured one, as `test/e2e/path.test.ts` lines 6–8 state it: review `in-session`, implementation on the same branch, no plan PR, and a person's approval. Each case starts from the previous step's end state. The graders assert:

- the plan's slice heading
- exactly one `Approved:` line and exactly one `Started:` line, read from the plan file
- the pushed work branch
- the plan's card in Development

The plan is canonical. Where this brief and the plan differ, the plan wins.

### What the tracer measured — build on it, do not prove it again

These are facts of `claude plugin eval` 2.1.352, measured by the tracer and recorded in `evals/path/README.md`:

- **There is no command grader and no per-case teardown.** The harness graders are `regex`, `tool_used`, `tool_order`, `file_exists`, `llm` and `baseline`. A harness `files` target does not see a file that a script wrote. So the plan-file, ref, port and board readings go in `run.ts`, which reads each run's kept directory (`--keep-temp`). This is the wrapper of `[decision-plugin-eval]`. Do not invent a third form.
- **The scripted person is the agent mock `mocks/person/_server.md`, served as `mcp__person__ask`.** `AskUserQuestion` does not exist in the eval child, and `context.history_file` scores only one turn. Each new case tells the session in `append_system_prompt` to ask every question through `mcp__person__ask`, as `init/case.yaml` does. The answers each case needs (the ceremony `in-session` + `same branch`, the go for the approval, yes for the board) go in the persona or in a per-case mock. Keep Ada's identity: the scaffold writes the `gh` login `ada` and `user.name` `Ada Lovelace`, so `People: ada = Ada Lovelace` exists and `/plot-approve` can record `--who ada`.
- **The session cannot bind a local port.** The board exits with `listen EPERM ::1:<port>`, so `/api/board` never answers inside the session. Plan line 32 reads the `/api/board` payload only "where the harness lets the case bind a local port". **The board case must therefore read the card from a board that `run.ts` starts, not from the session's board.** `run.ts` runs outside the session's sandbox. After the session ends, it starts the board on the case's reserved port against the kept work clone, reads `/api/board`, asserts the plan's card in the Development column (`Workflow phases:` maps Development to `plan:approved`), and stops the board with `plot-boardctl.sh --stop --port <port>`. Also keep the tracer's trace reading that the session ran the board step against the reserved port. Write in `evals/path/README.md` what the board case proves (the plan renders as Development) and what it does not prove (that the session's own board serves). If `run.ts` cannot start the board either, stop and write a `PLOT-BLOCKED.md` question. Do not fall back to a regex over the session text.
- **The session's PATH, git and HOME are constrained.** Keep the `run.ts` shim directory (`gh`, `bb` and `git` by absolute path), and keep node's directory and the system directories directly after it. The session may write only its own `HOME` and `TMPDIR`, so the stub lives there.
- **`run.ts` evaluates a `git archive HEAD` export by default, because `claude plugin eval` refuses a plugin tree that holds a hard link.** Commit a case before you run it. `--plugin <dir>` evaluates a tree as it is.
- **`/plot-init` leaves its writes uncommitted (#4416).** The scaffold of the `/plot-idea` case must therefore commit the adopted state itself. Do not fix #4416 on this branch.
- **`run.ts` holds the init readings in one loop today.** Give each case its own reading set (for example, a map from case name to its readings) and leave the init readings and their results unchanged. The init case must still pass 3/3 after the change.

### The decisions the plan settles — do not re-derive them

**The harness and its flags `[decision-plugin-eval]`.** Every run goes through `node evals/path/run.ts`, which already passes `--scaffold`, `--no-publish`, `--ablation none`, `--json`, `--allow-tools Bash Write Edit mcp__person__ask`, `-j 2` and `--max-cost-usd`. These defaults were rejected: `--ablation with-without`, whose no-plugin arm fails by construction and doubles the cost, and publishing to claude.ai, which sends the prompts and verdicts off the machine. promptfoo stays for single-decision suites.

**Graders read outcomes, never the session's prose `[decision-outcomes-not-wording]`.** Read the plan file, the commits and refs on the sandbox's bare origin, and the `/api/board` payload of the board that `run.ts` starts. A regex over the session text for "Approved" passes with no record in the plan file, so it is rejected. Count the records: exactly one line that matches `- **Approved:**` and exactly one that matches `- **Started:**`. A grader that reads only that such a line exists passes the #4353 defect, because the placeholder lines sit beside the real ones. A harness `regex` on `trace` also matches the SKILL.md text that the Skill tool loads, which the tracer measured, so do not use one for a decision.

**The person is scripted, and the approval is a person's act `[decision-scripted-person]`.** The approval case runs with `PLOT_UNATTENDED` unset (`run.ts` removes it from the inherited environment) and with Ada's handle. `plot-approve-command.mjs` refuses `PLOT_UNATTENDED=1` before it reads anything, so a case that inherits the variable measures a refusal and not the skill. Keep the tracer's reading that no Bash result and no closing summary holds `PLOT-UNASKED`.

**Pass, fail-first and fall have fixed numbers `[decision-pass-rates]`.** A case passes at 3/3. A fails-first check holds at a rate of at most 1/3 against the named commit. With three runs, one flaky run moves a rate by 33 points, so 2/3 is the noise floor and not a fail. This slice writes no row in `evals/path-results.md`, because the fourth slice owns that file.

**The fails-first runs use fixed commits and a separate tree `[decision-pass-rates]`, from the slice's `tests:`.**
- For #4359, use `f74e085f6`, the first parent of `8b922d377` (Merge PR #4372).
- For #4353, use `6b7614b3b`, the first parent of `206258fa2` (Merge PR #4367).

Build each tree as `git archive <commit>` into a temporary directory, copy this branch's `evals/path/` into it, and pass it with `--plugin <dir>`. Do not use a checkout with untracked directories, which can hold the hard links that the harness refuses. A branch name gives the check no fixed subject, so it is rejected. Facts checked on both commits:
- `test/e2e/helpers.ts` exports `makeSandbox` and `stubHost`, which `scaffold.ts` imports.
- `plot-boardctl.sh` takes `--port`.
- `skills/plot/scripts/board/plot-approve-command.mjs` exists.
- `test/e2e/path.test.ts` does not exist, so nothing under `evals/path/` may import it. `scaffold.ts` holds its own `freePort`, so it does not.
- The shipped template at `f74e085f6` has no `### <Name>` slice heading, and the template on `main` has one, so the heading grader of the `/plot-idea` case separates the two commits.

Where an old commit lacks a helper that a new scaffold imports, put the code into the scaffold and do not change `test/e2e/`.

**Every case runs on the stubbed host `[decision-stubbed-host]`.** Use the tracer's stub: `stubHost` (`test/e2e/helpers.ts`) over the local bare remote from `makeSandbox`, reached through the `run.ts` shim. A second stub would drift from the first, so it is rejected. The one real-host case per recorded run belongs to the fourth slice.

**Each case stops the board it or `run.ts` started `[decision-board-teardown]`.** Reserve an OS-assigned free port as `scaffold.ts` does, and stop the board with `plot-boardctl.sh --stop --port <port>`, which checks the recorded pid against the port's holder. Never kill a board by process name: a `pkill -f` over process names killed an operator's board on 2026-09-04. After teardown, assert that the port is free and that no board process of the case is alive. No case uses port 7777.

**The evals do not run per PR `[decision-not-per-pr]`.** Add no case to the `CI suites` and no job to `.github/workflows/ci.yml`. `test/e2e/path.test.ts` stays the per-PR gate for the mechanics.

### Done when

The plan has no `## Done when` section. The slice's `<!-- tests: -->` annotation is the specification. A naive implementation passes without each of these assertions:

- Each of the four new cases passes 3/3 against `main`, and the init case still passes 3/3. This catches a grader that a lucky run satisfies, and a `run.ts` change that breaks the tracer.
- The `/plot-idea` case scores at most 1/3 against `f74e085f6`. Its grader reads a `### ` heading directly above the slice line in the plan file. A grader that reads only the branch name passes the #4359 defect.
- The approval and `/plot-implement` cases score at most 1/3 against `6b7614b3b` where they read the record count. A grader that matches `Approved:` anywhere passes the #4353 defect.
- Each case after the first starts from the previous step's end state, built by a deterministic scaffold that commits that state: an adopted `CLAUDE.md`, then the plan from `instantiatePlan`, then `recordApproval`, then `recordStarted` (`test/e2e/helpers.ts`). One step's flaky run then cannot fail the next case. Check that each helper exists at both fails-first commits. Where one does not, write the state in the scaffold. Record the choice in `evals/path/README.md`.
- The "pushed work branch" reading reads the ref on the sandbox's bare origin, not the local branch. A session that commits and does not push passes a local read.
- The board reading takes the card from `/api/board` of the board that `run.ts` starts, as above, and asserts after teardown that the port is free and that no board process remains.
- A run leaves no new untracked path in this repository and publishes no report.
- `evals/path/README.md` gains a row per case in `## Cases` and its readings in `## Readings`, and the measured cost of each new case in `## Cost`. Derive each case's `--max-cost-usd` ceiling from its measured cost, as the tracer did, if it is above the default of $3.

**Budget.** The tracer measured $0.62 to $0.89 per run. This slice needs about 12 runs against `main`, 9 fails-first runs, and the init regression runs: plan on about $20, and say the actual total in the PR body.

Plus:
- Add a changeset in the shape of `.changeset/the-path-eval-runs-one-case.md`: `'plot': patch`, the description first, and then a block with `plan: docs/plans/2026-12-21-the-path-is-evaluated.md` and `bumps: skills: {}`.
- Run the local checks: commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push, and run what it prints. The `CI suites` run in CI, and a failure there comes back as a correction.
- `scripts/check-shell-lines.sh` refuses a PR whose shipped shell under `skills/` is longer than at its merge base. This slice changes no `.sh` file under `skills/`. Where a case needs a change to a shipped script, pay for each added command in the same change. Joining statements with `;` or `&&` is not a payment.
- Do not put a generated bundle in the diff (`scripts/check-no-bundle-diff.sh`).
- Write every grader and helper as `.ts`, or as a `.sh` launcher like `init/scaffold.sh`. `scripts/check-js-allowlist.sh` refuses a new `.js`, `.mjs` or `.cjs` file.
- Write a new function as an arrow function.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #N` in the plan. Never run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

**This branch owns:**
- the four new case directories under `evals/path/` with their scaffolds and mocks
- the per-case readings in `evals/path/run.ts`, and the board start and stop that the board case reads
- the lines in `evals/path/README.md` that describe them

**It changes nothing in:**
- the skills, the scripts under `skills/` and the templates
- `test/e2e/`
- the plan files
- the init case's readings

**These belong to other slices:**
- the six repository shapes, including the no-CI shape and its commit `aee6de99c` (**The measured repository shapes**)
- the run script, `evals/path-results.md`, the real-host case and the release check in `RELEASING.md` and `skills/plot-release/SKILL.md` (**Release pass rates**)

Two panel requests did not enter this slice and are out of scope: a grader for the ceremony that `/plot-idea` recommends, and a case for the plan-PR route. Report them instead of building them.

**Branches in flight on 2026-12-24:** `docs/the-docs-say-what-a-hold-promises` (plan `a-rerun-finishes-what-a-crash-left`). It edits `CLAUDE.md`, `AGENTS.md` and `skills/plot-sprint/SKILL.md`, and none of them is under `evals/`. PR #4415 (`bug/a-same-branch-plan-is-read-on-its-branch`) is merged. It makes `plot-open-pr.sh` open the PR of a one-slice `Impl: same branch` plan from its work branch against `main`, so `main`'s behaviour on this route already includes it.

If you find something the plan did not anticipate, report it instead of improvising outside scope.
