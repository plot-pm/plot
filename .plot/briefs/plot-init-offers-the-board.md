## Implementation brief — one-person-one-agent-path (slice: Init offers the board)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `feature/plot-init-offers-the-board` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the `plot/review` gate (`Review: pr`)

This slice has no `waits:` marker and sits fourth in `## Slices`. The three slices above it (`bug/the-stack-rule-names-the-node-floor` #4319, `bug/the-board-shows-an-unpushed-plan` #4323, `docs/the-approve-skill-says-it-readies-a-draft` #4325) must have merged before this one starts. The slice below it, `bug/plot-init-writes-the-agent-commands`, edits the same skill and the same rule file, so it waits on this one: leave the agent commands (`Idea command`, `Implement command`, `Agent settings`) to it.

### What to build

A first-time adopter finishes `/plot-init` with a config and no board. Step 5 of `skills/plot-init/SKILL.md` prints `/plot-board --start` and `/plot-board-setup` as text, so the fifth step of the 30-minute path ("the board shows the plan in Development") needs two more commands the adopter has to find. Init also writes a runtime the one-person path does not use: `adoption.ts:563` pushes `Worker command: PLOT_UNATTENDED=1 plot-worker-loop.sh` into every adopted config, step 3 installs `.plot/worker-prompt.sh`, and step 3b runs `plot-adopt.mjs roles` to copy the reviewer, fixer, unblocker and main-repair definitions into `.claude/agents/`. A single developer adopting Plot gets files for a fleet that this repository no longer ships.

Build four changes, on top of what exists:

1. **The board question.** At the end of `/plot-init` (after step 5's verify), ask once: "Set up the board and start it now?" with yes as the default. On yes, run `/plot-board-setup`'s steps (probe, record the host and CI keys, prove it serves) and `/plot-board --start`, then print the board's URL. Where the board does not answer within its bound, print the reason `plot-boardctl.sh --status` gives and the command to retry. On no, print the two commands as step 5 does today.
2. **One entry script.** The step runs through one entry script, not prose. The layering rule and `docs/shell-and-domain.md` set the shape: a command is a JS entry point (entry → domain → port → adapter), and a `.sh` file is only a launcher. Write the entry as a `.ts` under `packages/board/src/server/entry/`, add it to `packages/board/build.ts` the way `adopt.ts` is added (line 816 onward), and give it a row in `skills/plot/scripts/README.md` (`scripts/check-helper-table.sh` is the gate). The entry calls the existing mechanics (`plot-board-probe.sh`, `plot-boardctl.sh --start`) through an adapter and decides nothing the domain should decide.
3. **The `People` entry.** Init writes the person's `People` entry (`handle = Spelling`, the format `plot-config.sh` documents) so a fresh repository's approval names its reviewer. The plan does not say where the handle comes from. Take the handle from the host login (`gh api user --jq .login`; `bb` on Bitbucket) and the spelling from `git config user.name`. Where the login does not read, write no entry and name the gap in `gaps` and in a `PLOT-UNASKED:` line. Do not invent a handle.
4. **No runtime config.** Remove the runtime from what init writes: the `Worker command` key from `composeAdoption` (`packages/domain/src/rules/adoption.ts:235` and `:563`), the `plot-install-prompt.sh` call in step 3, and the `plot-adopt.mjs roles` call in step 3b. Update the Model Guidance table (rows 3 and 3b), the Guardrails and Common Mistakes rows that name the worker prompt and the role files (`SKILL.md:968`, `:991`, `:1012`) and `skills/plot-init/README.md`. Leave `plot-adopt.mjs roles` and `plot-install-prompt.sh` in the repository: only init stops calling them.

### Settled decisions — do not re-derive

- **The board setup is not on a new path.** The plan keeps `/plot-board-setup` and `/plot-board --start|--stop|--status` as commands for a later setup. The entry script performs their steps; it does not replace or remove them.
- **A start is proved by `/api/board`, not by an exit code.** `plot-boardctl.sh --start` already fetches `/api/board` and reports the checkout it names, because the server exits 0 on a busy port (measured 2026-08-18: port 7777 held by another installation, the command reported "already running" and exited 0). Reuse that answer. A board already on the port that belongs to another checkout is a refusal naming that checkout, never a second start and never a stop.
- **A single failure is not a verdict.** `skills/plot-board-setup/SKILL.md` step 4b measured a cold first run over `curl --max-time 10` once and 1.7 s afterwards (2026-08-18, 59 plans). Retry once before reporting the board broken, and say which run the report describes.
- **Never run an interactive login.** `gh auth login` and `bb auth login` open a browser tab. Name the command; do not run it. Auth failure is never a hard stop for the board (`plot-board-setup` 4a).
- **Absent is not false; read the exit code, not the emptiness.** A probe value `unknown` reads as "cannot tell", never as signed in or as supported. The Node reading comes from `proposeNode` (slice 1 of this plan moved its floor to 22.18), so do not compare Node versions in this entry.
- **The decision is `composeAdoption`'s.** Remove `Worker command` from the rule and its test (`packages/domain/test/adoption.test.ts:303-315` asserts the key is written; invert it so the test asserts the key is absent). A hand edit of the config in the skill is the failure `plot-write-config.sh` exists to prevent.
- **Unattended.** Under `PLOT_UNATTENDED=1` the entry skips the board question, starts nothing, and prints `PLOT-UNASKED: Set up the board and start it now? — refused — a running process is a change to the operator's machine; nothing started, run /plot-board-setup then /plot-board --start`. Follow the form of the other `PLOT-UNASKED:` lines in the skill.
- **The shipped scripts run on Node 22.18 or newer** (`plot_node_floor`); a new `.ts` entry that Node strips types from must not use syntax outside type stripping, and the bundle's esbuild target is `node22`.

### Done when

The plan's `## Slices › Init offers the board` `tests:` list is the specification. Lifted, with what each assertion catches:

- **Fails first.** Run the new tests against the merge base and record the failing output in the PR body.
- **Yes starts a board that answers.** A contract test (`test/reconcile/`) drives the entry with yes in a sandbox repository and asserts a running board answering `/api/board` with a non-empty `columns` array. It catches an entry that prints a URL for a board that never started. Assert no column names (the pipeline has been renamed before). Stop the board in `after`, and remove temp paths by the exact name `mkdtempSync` returned: `scripts/owned-run.sh` fails the run on a leaked entry.
- **A board that does not start yields the reason and the retry command.** Force the failure (a port held by a process that is not this checkout's, or an artifact path that does not exist) and assert both lines. It catches a silent exit 0.
- **The config carries `People` and no `Worker command`.** Assert both on the file `plot-write-config.sh` wrote. It catches the rule being fixed while the skill still writes the key by hand, and the reverse.
- **Unattended starts nothing.** With `PLOT_UNATTENDED=1`, assert no process listens, no pidfile exists, and the `PLOT-UNASKED:` line is printed. It catches a default-yes that fires without anyone to answer.
- **No runtime file lands.** After init, `.plot/worker-prompt.sh` and `.claude/agents/` hold nothing init wrote. It catches the skill steps surviving the rule change.

Plus the repository's gates. A source change in `packages/` rebuilds a bundle: do not commit it (`scripts/check-no-bundle-diff.sh` refuses a generated bundle in a PR, and `main` builds its own after each merge). Add a changeset only where the plan's last slice says so: the plan's one changeset, `'plot': minor`, belongs to `docs/the-readme-leads-with-the-path`, so this slice writes none. Before each push, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite locally, and do not run `pnpm run test:e2e`.

The shell gate applies: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. Write the entry in TypeScript so this slice adds no shell. Removing the `plot-install-prompt.sh` and `plot-adopt.mjs roles` calls removes only prose, so claim no shell credit for it. The gate counts commands, not lines, and stores no number.

New and rewritten functions are arrows (`export const f = (…) => …`). TSDoc states what the export does, its parameters, its return and its failure, and carries no history. Put the measurements above in the commit message, where `git log -S` finds them.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` on this slice's line in the plan. Never run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists. Commit message form: `plot-init: <description>`.

### Scope guard

This branch owns:

- `skills/plot-init/SKILL.md` and `skills/plot-init/README.md`
- `packages/domain/src/rules/adoption.ts` and `packages/domain/test/adoption.test.ts`
- the new entry under `packages/board/src/server/entry/`, its registration in `packages/board/build.ts`, and a test beside `packages/board/test/unit/adopt.test.ts`
- a contract test under `test/reconcile/`
- the entry's row in `skills/plot/scripts/README.md`
- `skills/plot-board-setup/SKILL.md` only where it names init's board step

This branch does not own the agent commands (`Idea command`, `Implement command`, `Agent settings`: slice `bug/plot-init-writes-the-agent-commands`), the sprint-owner question (`feature/plot-init-asks-who-owns-sprints`), `skills/plot-approve/` (slice 3), the README and the adoption guide (`docs/the-readme-leads-with-the-path`, `docs/the-docs-index-serves-readers`), or the stack rule (`proposeNode`, slice 1). Two slices of one plan never run at once, so no other branch of this plan is in flight beside this one; confirm with `plot-host.sh pr-merged` on the three slices above before you start.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
