# Path evals

The path evals run Plot's lifecycle commands in a real Claude Code session through `claude plugin eval`, in a scaffolded sandbox repository with a scripted person. `test/e2e/path.test.ts` drives the scripts and bundles of the same path; these cases test what a model does with the skills' prose.

## Cases

| Case | Command | Sandbox |
|---|---|---|
| `init/case.yaml` | `/plot-init` | a small project with two commits, a local bare remote, a stubbed host and a reserved board port |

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

The highest measured cost of one run is $0.89. The default ceiling is `--max-cost-usd 3`: three runs at $0.89 cost $2.67, and with `-j 2` the third run starts after two runs have spent at most $1.78.

## Scripted person

The person is an agent mock, `mocks/person/_server.md`. The harness serves it as the MCP tool `mcp__person__ask`. The session asks it a question and gets a one-line answer from its persona. The case's `append_system_prompt` tells the session to ask every question through that tool.

The other two channels do not work. `AskUserQuestion` does not exist in the eval child, and `ToolSearch` finds no such tool. `context.history_file` replays a transcript and scores only the next turn.

## Harness findings

The brief names four forms that the harness reference does not document. Each one was probed against `claude plugin eval` 2.1.352:

| Form | Finding | Substitute |
|---|---|---|
| A grader that runs a command after the session | Absent: the grader types are `regex`, `tool_used`, `tool_order`, `file_exists`, `llm` and `baseline`, and a grader object refuses unknown keys | `run.ts` reads the kept sandbox |
| A multi-turn scripted person | Present as an agent mock under `<eval dir>/mocks/` | `mcp__person__ask` |
| Control of `PATH` for the host stub | `execution.env` takes `EVAL_*` keys only; the session inherits the operator's `PATH` | `run.ts` puts a shim directory under `~/.cache/plot-eval-path/bin` first on `PATH`; its `gh` and `bb` exec `$HOME/host-stub/<cli>`, which the scaffold links to `stubHost`'s directory in the run's own `HOME` |
| A per-case teardown | Absent | `run.ts` stops the board with `plot-boardctl.sh --stop --port <port>` |

The session's sandbox shapes the case in five more ways:

- The session may write only its own `HOME` and `TMPDIR`. The stub therefore lives in the run's `TMPDIR`, where the session can append to `calls.log`.
- The session cannot read a `PATH` entry under `/tmp`, and it cannot run `/usr/bin/git`, because the xcrun shim cannot write its cache. The shim directory holds a `git` that execs the operator's git by its absolute path.
- A project `.claude/settings.json` that the scaffold writes has no effect on the session.
- **The session cannot bind a local port.** The board exits with `listen EPERM: operation not permitted ::1:<port>`, so `/api/board` never answers in the case. **The case does not prove that the board serves.** It proves that the session ran the offer with a yes against the reserved port.
- **The session's sandbox answers `EPERM` for some directories under the operator's `HOME`** (measured: `~/.sdkman/candidates/java/current/bin`), and a spawn by name stops at the first `EPERM` on `PATH`. `plot-adopt.mjs` then fails to start `bash`. `run.ts` puts node's directory and the system directories directly after the shim directory, before the operator's other entries.

The scaffold writes `~/.config/gh/hosts.yml` with the login `ada` and sets `user.name` to `Ada Lovelace` in the work clone, so `/plot-init` writes `People: ada = Ada Lovelace`. Without the login it writes no entry and prints a `PLOT-UNASKED` line.

## Readings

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
| After teardown, the reserved port is free and the case's recorded board pid is not alive | `run.ts` |
| The run left no new untracked path in this repository | `run.ts` |

The scaffold reserves an OS-assigned free port and writes it to `~/board-port` in the run's `HOME`; the case tells the session to declare it as `Board port`. No case uses port 7777.

## Later cases

`scaffold.ts` imports `makeSandbox` and `stubHost` from `test/e2e/helpers.ts` and never imports `test/e2e/path.test.ts`, and it holds its own copy of `freePort`. A fails-first run that copies `evals/path/` into a worktree at an older commit therefore needs only `helpers.ts` there.
