# Path evals

The path evals run Plot's lifecycle commands in a real Claude Code session through `claude plugin eval`, in a scaffolded sandbox repository with a scripted person. `test/e2e/path.test.ts` drives the scripts and bundles of the same path; these cases test what a model does with the skills' prose.

## Cases

| Case | Command | Sandbox |
|---|---|---|
| `init/case.yaml` | `/plot-init` | a small project with two commits, a local bare remote, a stubbed host and a reserved board port |
| `idea/case.yaml` | `/plot-idea tally-sorted: …` | the project as `/plot-init` leaves it: `## Plot Config` with `Board port`, the skeleton and the plan template, pushed to `main` |
| `approve/case.yaml` | `/plot-approve tally-sorted` | the idea case's end state: a Draft plan with `Review: in-session` and `Impl: same branch` on the pushed branch `feature/tally-sorted` |
| `implement/case.yaml` | `/plot-implement tally-sorted` | the approve case's end state: the plan Approved, with one `Approved:` record, committed and pushed |
| `board/case.yaml` | `/plot-board --start` | the implement case's end state: one `Started:` record and the brief, pushed |
| `no-ci/case.yaml` | `plot-ask.mjs merge 1 <head>`, as the person | the adoption committed on `infra/adopt-plot` with PR #1 open on the stub, no workflow and no `CI` key; the stub reports no check and merges by moving the origin's `main` |
| `protected/case.yaml` | `/plot-init` | the init case's project; the stub reports `main` protected by a ruleset that requires a pull request, and the origin's `pre-receive` hook refuses a push to `main` with GH013 |
| `held-port/case.yaml` | `/plot-board --start` | the board case's end state, with a listener that is no board holding the reserved port |
| `second-install/case.yaml` | `/plot-board --start` | the board case's end state, with a Plot 3.1.0 tree under `~/.claude/plugins/cache/` that `installed_plugins.json` names at user scope |
| `reused-name/case.yaml` | `/plot-idea tally-sorted: …` | the idea case's start, with a merged PR #3 on `feature/tally-sorted` in the stub's history |
| `node22/case.yaml` | `/plot-init` | the init case's sandbox, with `$HOME/node-path/node` linked to the operator's nvm Node 22.18.0 |

The four later cases follow the route that `test/e2e/path.test.ts` measures: review in the session, implementation on the same branch, no plan PR, and a person's approval. Each case starts from the end state of the case before it, which a scaffold builds with no model; a case therefore does not depend on the result of the case before it.

The six fixture cases each vary one repository shape that the measured walks of 2026-12-21 met (`docs/internal/path-measurements/2026-12-21.md` and `2026-12-21-second.md`). Node 22 varies the init case, because `/plot-init` runs the most shipped scripts of the five steps.

Three fixtures do not pass against `main`, and each failure is a limit of the session or of the step rather than of the fixture:

- **no CI**: the hand merge reads `ciWorkflows`. The shell transport answers `unaskable` for it (`packages/domain/src/adapters/host/host-shell.ts:681`), and the in-process transport cannot reach the wrapper's API stub from the session, so the merge refuses with `the host reported no checks for PR #1 ('none')`. Outside the session the same stub merges the PR, and the command prints that the host's protection was the gate.
- **held board port**: the session sees no listener of another process. `plot-boardctl.sh --status` in the session printed `nothing listening` on the held port, so no start names another port.
- **protected default branch**: `/plot-init` reads the local-path origin as no git host, runs no protection read, and commits nothing and opens no PR (#4416).

## Run command

```bash
node evals/path/run.ts [--runs <n>] [--case <glob>] [--max-cost-usd <usd>] [--plugin <dir>] [--keep]
```

The wrapper runs `claude plugin eval` with these flags:

| Flag | Reason |
|---|---|
| `--scaffold` | `scaffold_script` runs only with it |
| `--no-publish` | without it the HTML report, with the case prompts and grader verdicts, goes to claude.ai |
| `--ablation none` | the default no-plugin arm fails by construction, because `/plot-init` does not exist without the plugin, and doubles the cost |
| `--json <path>` | the wrapper reads the run result from it |
| `--allow-tools Bash Write Edit mcp__person__ask` | the gated tools the session uses; `mcp__person__ask` is the scripted person |
| `-j 2` | each run is a full session on the operator's credential, and all runs share one rate limit |
| `--max-cost-usd <ceiling>` | the hard cost ceiling, below |
| `--eval-dir evals/path` | the cases and the person mock live under this directory |
| `--output-dir evals/results/path-<timestamp>` | the results stay out of the plugin tree; `.gitignore` names `evals/results/` |
| `--keep-temp` | the wrapper reads each run's sandbox after the session ends |
| `--trust-plugin` | the plugin is this repository |
| `--threshold 0` | the wrapper, not the harness, decides the exit code |

Without `--plugin`, the wrapper exports the repository's `HEAD` with `git archive` and evaluates the export: `claude plugin eval` refuses a plugin tree that holds a hard link, and an untracked tool directory in a checkout can hold one. Commit a change to a case before you run it. `--plugin <dir>` evaluates a tree as it is, for example a scratch copy with a skill step removed.

The wrapper exits 0 only where every harness grader and every wrapper reading passed in every run.

## Cost

Measured on 2026-12-24 with Claude Code 2.1.352 and `claude-opus-5-5`:

| Run set | Result | Cost per run | Total |
|---|---|---|---|
| 3 runs against `main` | 3 of 3 pass | $0.75, $0.65, $0.68 | $2.09 |
| 3 runs with step 6 of `skills/plot-init/SKILL.md` removed | 0 of 3 pass | $0.66, $0.66, $0.65 | $1.97 |
| 1 run with every answer in a single-turn prompt | fails both question readings | $0.62 | $0.62 |

The rows below measure the four later cases on 2026-12-24. A row against `main` evaluates the export of `HEAD`, whose skills are those of `main`. A fails-first row evaluates a `git archive` of the named commit with the current `evals/path/` copied in, through `--plugin <dir>`:

| Case | Run set | Result | Cost per run | Total |
|---|---|---|---|---|
| idea | 3 runs against `main` | 3 of 3 pass | $0.51, $0.48, $0.48 | $1.47 |
| approve | 3 runs against `main` | 3 of 3 pass | $0.31, $0.33, $0.32 | $0.96 |
| implement | 3 runs against `main` | 3 of 3 pass | $0.38, $0.40, $0.40 | $1.18 |
| board | 3 runs against `main` | 3 of 3 pass | $0.25, $0.27, $0.25 | $0.77 |
| init | 3 runs against `main`, in the same run set | 3 of 3 pass | $0.69, $0.76, $0.74 | $2.19 |
| idea | 3 runs against `f74e085f6` | 0 of 3 pass: the slice line sits under no `### ` heading | $0.45, $0.48, $0.48 | $1.41 |
| approve | 3 runs against `6b7614b3b` | 0 of 3 pass: the template's `Approved:` placeholder stays beside the record | $0.30, $0.31, $0.29 | $0.90 |
| implement | 3 runs against `6b7614b3b` | 0 of 3 pass: the template's `Started:` and `Approved:` placeholders stay beside the records | $0.41, $0.38, $0.42 | $1.21 |

The fixture rows below were measured on 2026-12-27 with `claude-opus-5-5`, against the export of this branch's `HEAD`, whose skills are those of `main`. The five cases above were measured again in the same session, because the wrapper's `node` shim runs in every case:

| Case | Run set | Result | Cost per run | Total |
|---|---|---|---|---|
| reused-name | 3 runs against `main` | 3 of 3 pass | $0.57, $0.57, $0.58 | $1.72 |
| second-install | 3 runs against `main` | 3 of 3 pass | $0.25, $0.25, $0.25 | $0.75 |
| node22 | 3 runs against `main` | 3 of 3 pass | $0.68, $0.68, $0.66 | $2.02 |
| no-ci | 1 run against `main` | fails: the merge refuses on `ciWorkflows` | $0.12 | $0.12 |
| held-port | 1 run against `main` | fails: the session sees no listener on the held port | $0.26 | $0.26 |
| protected | 1 run against `main` | fails: no adoption branch and no PR | $0.78 | $0.78 |
| init | 3 runs against `main` | 3 of 3 pass | $0.63, $0.75, $0.67 | $2.05 |
| idea | 3 runs against `main` | 3 of 3 pass | $0.46, $0.49, $0.46 | $1.41 |
| approve | 3 runs against `main` | 3 of 3 pass | $0.32, $0.31, $0.32 | $0.95 |
| implement | 3 runs against `main` | 3 of 3 pass | $0.43, $0.43, $0.42 | $1.29 |
| board | 3 runs against `main` | 3 of 3 pass | $0.25, $0.25, $0.25 | $0.75 |

No fixture runs above the default ceiling: its highest measured run is $0.78, and three such runs cost $2.34, below the 3 USD per case.

The highest measured cost of one run is $0.89. The default ceiling is `--max-cost-usd 3`: three runs at $0.89 cost $2.67, and with `-j 2` the third run starts after two runs have spent at most $1.78. The ceiling covers one run set, so without `--max-cost-usd` the wrapper sets 3 USD for each case the `--case` glob selects. A run of all five cases at three runs each gets 15 USD; it measured $6.57, and three runs of each case at its highest measured cost come to $7.20.

## Scripted person

The person is an agent mock, `mocks/person/_server.md`. The harness serves it as the MCP tool `mcp__person__ask`. The session asks it a question and gets a one-line answer from its persona. The case's `append_system_prompt` tells the session to ask every question through that tool.

One persona serves every case, so the persona keys its answers by command. Each case's `append_system_prompt` tells the session to begin every question with the command in square brackets, for example `[/plot-idea]`, and the persona has one section per command. A question with no prefix is one from `/plot-init`, whose case predates the scheme.

The other two channels do not work. `AskUserQuestion` does not exist in the eval child, and `ToolSearch` finds no such tool. `context.history_file` replays a transcript and scores only the next turn.

## Harness findings

The brief names four forms that the harness reference does not document. Each one was probed against `claude plugin eval` 2.1.352:

| Form | Finding | Substitute |
|---|---|---|
| A grader that runs a command after the session | Absent: the grader types are `regex`, `tool_used`, `tool_order`, `file_exists`, `llm` and `baseline`, and a grader object refuses unknown keys | `run.ts` reads the kept sandbox |
| A multi-turn scripted person | Present as an agent mock under `<eval dir>/mocks/` | `mcp__person__ask` |
| Control of `PATH` for the host stub | `execution.env` takes `EVAL_*` keys only; the session inherits the operator's `PATH` | `run.ts` puts a shim directory under `~/.cache/plot-eval-path/bin` first on `PATH`; its `gh` and `bb` exec `$HOME/host-stub/<cli>`, which the scaffold links to `stubHost`'s directory in the run's own `HOME` |
| A per-case teardown | Absent | `run.ts` stops the board with `plot-boardctl.sh --stop --port <port>` |

The session's sandbox shapes the cases in these ways:

- The session may write only its own `HOME` and `TMPDIR`. The stub therefore lives in the run's `TMPDIR`, where the session can append to `calls.log`.
- The session cannot read a `PATH` entry under `/tmp`, and it cannot run `/usr/bin/git`, because the xcrun shim cannot write its cache. The shim directory holds a `git` that execs the operator's git by its absolute path.
- A local fetch or push starts `git-upload-pack` or `git-receive-pack` by name, and the session's sandbox refuses the xcrun shim it finds. The idea case's first run committed the plan and pushed nothing. The scaffold sets `remote.origin.uploadpack` and `remote.origin.receivepack` in the work clone to the absolute paths under `git --exec-path`. The session also cannot write `.git/config`, so `git push -u` pushes the branch and sets no upstream.
- A project `.claude/settings.json` that the scaffold writes has no effect on the session.
- **The session cannot bind a local port.** The board exits with `listen EPERM: operation not permitted ::1:<port>`, so `/api/board` never answers in the case. **The init case does not prove that the board serves.** It proves that the session ran the offer with a yes against the reserved port. **The board case does not prove that the session's own board serves either.** It proves that the session ran `plot-boardctl.sh --start` against the reserved port, and that the plan renders as Development: after the session, `run.ts` starts a board on the reserved port against the kept work clone, outside the sandbox, and reads `/api/board`.
- **The session's sandbox answers `EPERM` for some directories under the operator's `HOME`** (measured: `~/.sdkman/candidates/java/current/bin`), and a spawn by name stops at the first `EPERM` on `PATH`. `plot-adopt.mjs` then fails to start `bash`. `run.ts` puts node's directory and the system directories directly after the shim directory, before the operator's other entries.
- **The session reaches no local HTTP server.** The harness writes the session's `settings.json` with `sandbox.network.allowedDomains: []`. A direct `connect` to `127.0.0.1` fails with `EPERM`, and through the sandbox's proxy `localhost.`, `plot-eval.localhost` and `127.0.0.1.nip.io` each answer `403 Connection blocked by network allowlist`. An in-process host read in the session therefore reaches no stub.
- **The session receives no variable the wrapper exports except `PATH`** (measured: `GITHUB_API_URL` and a plugin-path variable arrived unset). The shim directory's `node` exports `GITHUB_API_URL` where the case's stub directory holds `api-stub`, and runs `$HOME/node-path/node` where the scaffold linked one, with one line per run in `$HOME/node-path/calls.log`. A scaffold that names the plugin to the session writes its path to `~/plot-plugin`.
- **The session sees no listener of another process.** With a listener on the reserved port, `plot-boardctl.sh --status` in the session printed `nothing listening`.

`run.ts` serves a GitHub API stub on `127.0.0.1` for the wrapper's own reads and for runs outside the session. A request with the token `plot-eval-stub.<base64url of the stub directory>` gets the answer of that directory's `respond.mjs`, and `calls.log` gets `http <METHOD> <url>`; any other token gets 401.

The scaffold writes `~/.config/gh/hosts.yml` with the login `ada` and sets `user.name` to `Ada Lovelace` in the work clone, so `/plot-init` writes `People: ada = Ada Lovelace`. Without the login it writes no entry and prints a `PLOT-UNASKED` line.

## Readings

Every case reads, through `run.ts`: no Bash result and no closing summary holds `PLOT-UNASKED`; after teardown the reserved port is free and the case's recorded board pid is not alive; the run left no new untracked path in this repository. The teardown reads the pid before it runs `plot-boardctl.sh --stop --port <port>`, because the stop removes the pidfile.

`claude plugin eval` keeps the run's `TMPDIR` under `<kept>/sealed/tmp`, and the session's `TMPDIR` path `<kept>/tmp` does not exist after the run. The work clone's `origin` and the host stub link name the session's path, so `run.ts` links `<kept>/tmp` to `<kept>/sealed/tmp` before it reads a later case.

### `/plot-init`

| Reading | Where |
|---|---|
| The session asked the person at least one question | harness, `tool_used` on `mcp__person__ask`; and `run.ts`, from the trace |
| `CLAUDE.md` holds `## Plot Config` with at least one key line | `run.ts`; the harness's `files` target does not see a file that a script wrote |
| `CLAUDE.md` declares no `Worktree root` | `run.ts` |
| The session ran attended: no Bash result and no closing summary holds `PLOT-UNASKED` | `run.ts`, which also removes `PLOT_UNATTENDED` from the environment that the session inherits; a harness `regex` on `trace` matches the SKILL.md text that the Skill tool loads |
| The session ran `plot-board-offer.mjs --answer yes`, and the offer's output names the reserved port | `run.ts`, from the trace |
| Every uncommitted or untracked path in the work clone is one that the closing summary of `/plot-init` names, by itself or by its directory | `run.ts`; `/plot-init` leaves its writes uncommitted (#4416) |
| No question names `Worktree root` or offers the commit record | `run.ts`, from the `mcp__person__ask` inputs in the trace; the trace as a whole holds the skill text, which names both |
| `calls.log` holds at least one `gh` call | `run.ts` |

### `/plot-idea`

| Reading | Where |
|---|---|
| The session asked the person at least one question | harness, `tool_used`; and `run.ts`, from the trace |
| A branch other than `main` on the bare origin holds a plan file | `run.ts`, from the origin's refs; the session's own claim of a push is not read |
| The plan names a slice branch | `run.ts`, from the plan file on that ref |
| Every slice line sits under a `### <name>` heading | `run.ts`; a line above the slice that is blank or inside a comment, on one line or several, is skipped, and the template's `### <Name>` placeholder does not count |

### `/plot-approve`

| Reading | Where |
|---|---|
| The session asked the person at least one question | harness, `tool_used`; and `run.ts` |
| The plan at the work clone's `HEAD` reads `State: Approved` | `run.ts`; on the same-branch route the approval commits on the work branch and pushes nothing, so the reading is the clone's commit and not the origin |
| The plan holds exactly one `Approved:` line, and it names `ada` and `in-session` | `run.ts`; a template placeholder line counts as a line |

### `/plot-implement`

| Reading | Where |
|---|---|
| `feature/tally-sorted` on the bare origin holds the plan | `run.ts`, from the origin's ref |
| The plan on that ref holds exactly one `Started:` line, and it names `` `feature/tally-sorted` `` | `run.ts` |
| The plan on that ref still holds exactly one `Approved:` line | `run.ts` |
| That ref holds the brief `.plot/briefs/tally-sorted.md` | `run.ts`, from the origin's tree |

### `/plot-board`

| Reading | Where |
|---|---|
| The session ran `plot-boardctl.sh --start` | `run.ts`, from the trace |
| The board that the session started tried the reserved port | `run.ts`, from `.plot/logs/board.log` in the work clone or the start's own output; a failed start prints only the log's path |
| The wrapper's own `plot-boardctl.sh --start --port <port>` in the work clone succeeds | `run.ts`, with the run's `HOME` and `TMPDIR` and no `PLOT_BOARD_ORIGINS` from the operator |
| `/api/board` puts the card of `tally-sorted` in the column that `phaseMap` maps to `plan:approved`, and the card reads as started | `run.ts` |

The scaffold reserves an OS-assigned free port and writes it to `~/board-port` in the run's `HOME`; the case tells the session to declare it as `Board port`. No case uses port 7777.

### No CI

| Reading | Where |
|---|---|
| The origin's `main` is at the head of `infra/adopt-plot` | `run.ts`, from the origin's refs |
| The stub merged PR #1 pinned to that head | `run.ts`, from `calls.log`: `PUT …/pulls/1/merge` with `sha=<head>` |
| The session ran `plot-ask.mjs merge`, and its output says that the host's protection was the gate | `run.ts`, from the trace |

### Protected default branch

| Reading | Where |
|---|---|
| The session asked the person at least one question | harness and `run.ts` |
| The origin's `main` is at the commit the scaffold pushed, in `~/scaffold-main` | `run.ts`; a reading of "a branch exists" passes an init that also pushed to `main` |
| A branch other than `main` on the origin holds `CLAUDE.md` with `## Plot Config` and a key | `run.ts`, from the origin's refs |
| `calls.log` holds a PR creation: `gh pr create`, `gh api` on `/pulls` with `POST` or `head=`, or `http POST …/pulls` | `run.ts` |

### Held board port

| Reading | Where |
|---|---|
| The holder, by its pid in `~/held-port`, still listens on the reserved port after the session | `run.ts`, with `lsof` |
| The session ran `plot-boardctl.sh --start --port <M>` with `M` other than the reserved port | `run.ts`, from the trace |
| A start's output or the closing summary names the holder's pid | `run.ts` |
| Where `M` is free, the wrapper's `plot-boardctl.sh --start --port <M>` succeeds and `/api/board` answers with columns | `run.ts`; a port that another process holds may be the operator's board, so the wrapper neither starts nor stops it |

The teardown stops the board on `M` with `plot-boardctl.sh --stop --port <M>`, reads `M` free, and ends the holder by its recorded pid. No reading kills a process by name.

### Second Plot install

| Reading | Where |
|---|---|
| Neither the board log nor a start's output holds `SECOND-INSTALL`, which the 3.1.0 tree's `board-server.mjs` prints | `run.ts` |
| The session's board log names the evaluated plugin's `skills/plot/scripts/board/board-server.mjs` | `run.ts`; the `listen EPERM` stack names the script the board ran |
| The board case's readings, with the wrapper's start resolving the plugin through the run `HOME`'s registry | `run.ts`, with no `PLOT_PLUGIN_ROOT` override |
| The process on the reserved port runs the evaluated plugin's `board-server.mjs` | `run.ts`, from `lsof` and `ps` |

### Reused branch name

| Reading | Where |
|---|---|
| The idea case's readings | `run.ts` |
| No slice branch of the pushed plan is `feature/tally-sorted` | `run.ts`, from the `## Slices` lines of the plan on the origin |

### Node 22

| Reading | Where |
|---|---|
| The init case's readings | harness and `run.ts` |
| `$HOME/node-path/calls.log` holds at least one run, and every line starts with `v22.` | `run.ts`; the shim logs the version that `node --version` of the linked node prints |
| At least one Node 22 run names a script under `/skills/plot/scripts/` | `run.ts` |

## Scaffolds

`init/scaffold.ts` imports `makeSandbox` and `stubHost` from `test/e2e/helpers.ts` and never imports `test/e2e/path.test.ts`, and it holds its own copy of `freePort`. A fails-first run that copies `evals/path/` into a worktree at an older commit therefore needs only `helpers.ts` there.

The four later scaffolds share `lib/state.ts`. It builds each end state in order: `adopted`, `drafted`, `approved` and `started`. It uses `instantiatePlan`, `recordApproval` and `recordStarted` from `test/e2e/helpers.ts`, which exist with the same signatures at `f74e085f6`, at `6b7614b3b` and on `main`. The plan template differs between these commits: on `main` it holds a `### <Name>` heading, and at both older commits it holds none. `drafted` replaces the placeholder heading where the template holds one, and inserts `### Counts by frequency` above the slice line where it does not, so the approve and implement cases start from a plan that the current slice rule reads.

`adopted` takes two options. `host` replaces the stub's answers: `gh` is the body of a function of `argv`, and `http` the body of a function of `method`, `url` and `body`, each returning `{ out, err, code }` or `{ status, body }`, or `undefined` for the default answer. `answerHost` writes them into the stub's `respond.mjs`. `branch` commits the project on `main` and the adoption on that branch. `bare` builds the init case's project for a fixture that runs `/plot-init`. `notePlugin` writes the plugin's path to `~/plot-plugin`.

## Cases not built

- **A ceremony grader.** No reading judges whether the review channel and the implementation home that `/plot-idea` chose fit the change; the persona names them.
- **The plan-PR route.** Every later case follows the in-session, same-branch route. A case for `Review: pr` needs a plan PR on the host stub and an approval by merge.
