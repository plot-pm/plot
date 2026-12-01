## Implementation brief — the-skills-name-script-paths-that-exist (wave 1: Worker prompt)

- **Plan (canonical):** docs/plans/2026-11-30-the-skills-name-script-paths-that-exist.md on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3799 merged
- **Branch:** `bug/the-worker-prompt-names-the-installed-scripts` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This is wave 1 of 2. `bug/the-skills-name-script-paths-that-exist` (wave 2) adds a gate that reads `skills/plot/templates/worker-prompt.{sh,md}`; on `main` today that gate would refuse `worker-prompt.sh:194`, so wave 2 starts only after this branch merges. Leave the `SKILL.md` files and the gate to wave 2.

### What to build

A dispatched agent in an adopting repository has no `skills/plot/scripts/` directory, and the shell prompt template tells it to open its PR with `skills/plot/scripts/plot-open-pr.sh` (`skills/plot/templates/worker-prompt.sh:194`). The path does not resolve there, and `gh pr create` is not the route (CLAUDE.md, "The Master Agent Uses The Controllers"). Observed in the simulated second-operator run of 2026-11-30 (`docs/runs/2026-11-30-adoption-guide-simulated-run.md:58`). Three changes:

1. **`worker-prompt.sh` names `$PLOT_SCRIPT_DIR/plot-open-pr.sh`** and drops the fallback in `${PLOT_SCRIPT_DIR:-skills/plot/scripts}/board/plot-local-checks.mjs` on the same line, so the line reads `${PLOT_SCRIPT_DIR}/...` for both scripts. Keep the backslash-escaped backticks as they are. `plot-dispatch.sh:1328` already exports `PLOT_SCRIPT_DIR="$script_dir"` (absolute), and `continuation.ts:1274` sets it for continues. `worker-prompt.md` already names `{scripts}/plot-open-pr.sh`; touch it only if a test shows a gap.
2. **The loop sets `PLOT_SCRIPT_DIR` where the caller did not**, so a hand run of the loop renders an absolute path too. `plot-worker-loop.sh` is a launcher (`exec node "$bundle"`), and the loop is JS (`packages/fleet/src/server/entry/worker-loop.ts`). The SDK prompt path already does `input.env.PLOT_SCRIPT_DIR || input.scriptDir` (`:2452`); the shell-prompt path builds its env at `:1783-1792` (`PLOT_BRANCH`, `PLOT_WORKTREE`, `PLOT_SESSION_*`, ...) and carries no `PLOT_SCRIPT_DIR`. Add it there from the script directory the loop already holds (`deps` or `input.scriptDir`; check which one reaches that function), keeping a caller's value first. If no script directory reaches that function without a wide signature change, the fallback is one line in the launcher, `export PLOT_SCRIPT_DIR="${PLOT_SCRIPT_DIR:-$script_dir}"`; that line is shell growth and must be paid for (see Done when).
3. **`plot-install-prompt.sh` reports an old copy as `stale`.** A `.plot/worker-prompt.sh` that contains `skills/plot/scripts/` gets `stale — ...` on stderr, exit 3, naming the line to change (`$PLOT_SCRIPT_DIR/plot-open-pr.sh`) and the template path. It overwrites nothing, as today. Add the outcome to the header's word list.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**The template keeps no repository-relative fallback** (`[question-fallback]`). The loop sets the variable, and a fallback that resolves only in this repository is the defect. Do not write `${PLOT_SCRIPT_DIR:-skills/plot/scripts}` for either script.

**The stale check goes INSIDE the session-flag branch as well as after it.** `plot-install-prompt.sh` already notes this trap for `settings-unread`: the `PLOT_SESSION_FLAG` branch ends in `exit 0`, so a check written below it never runs for a prompt that passes the first check, and nearly every prompt does. Put the `skills/plot/scripts/` check before that `exit 0`, and also reach it for a prompt that has neither flag (`present`) and one that hardcodes `--session-id` (`stale` already). Test all three shapes, not only the session-flag one. Existing words keep their meaning; this adds a reason to `stale`, not a new word.

**Detect by what the file NAMES, never by comparing it to the template.** A project that rewrote every word is not out of date; a copy that names `skills/plot/scripts/` is, in every repository except this one. This repository's own `.plot/worker-prompt.sh:201` names that path and resolves it, because Plot dog-foods itself. Do not edit the repository's own copy for this slice; report it in the PR if the stale report fires on it. The existing test `this estate's own prompt handles a second slice` and the continuation-heading test over the installed prompt must keep passing.

**The plan is not widening to the other prompt lines.** `plot-record-pr.sh` appears only in this repository's own prompt, not in the shipped template. The template names exactly two scripts: `plot-local-checks.mjs` and `plot-open-pr.sh`.

**Rules carried over:** a shell launcher decides nothing (`the-shell-shrinks-into-the-domain`); a missing path is a refusal, never a silent fallback; read the exit code, not the emptiness of stderr.

### Done when

The plan's slice line is the specification: the rendered worker prompt names an absolute, existing `plot-open-pr.sh` path and every other script path from `PLOT_SCRIPT_DIR`, the loop sets `PLOT_SCRIPT_DIR` when the caller did not, and `plot-install-prompt.sh` reports an old copy as stale.

Assertions a naive implementation passes without — add them to `test/reconcile/workerprompt.test.mjs`:

- **Render in a checkout with no `skills/` directory** (a temp dir as cwd, `PLOT_SCRIPT_DIR` set to the real scripts directory). Extract every path in the prompt that ends in `.sh` or `.mjs`, assert each is absolute and `fs.existsSync`. A test run from the repository root passes with the old line, because `skills/plot/scripts/plot-open-pr.sh` exists there; the cwd is the point.
- **The prompt contains no `skills/plot/scripts` substring** when `PLOT_SCRIPT_DIR` is set. This catches the fallback left on the checks line while the PR line is fixed.
- **The loop sets the variable.** Run the JS entry's env construction (the unit that builds `PLOT_BRANCH`, ...) with no `PLOT_SCRIPT_DIR` and assert it is present and absolute; with a caller's value, assert the caller's value wins. If the launcher line is the route taken, assert it through the launcher with a stub bundle, as `test/reconcile/` tests for other launchers do.
- **`plot-install-prompt.sh` on a copy naming `skills/plot/scripts/`:** exit 3, `stale`, names the replacement, and the file is byte-identical afterwards. Run it for the three shapes above (interpolates `PLOT_SESSION_FLAG`, hardcodes `--session-id`, passes no session argument). `--check` writes nothing and reports the same.

Plus the repo's gates: add a changeset (package `plot`, description first, `bumps:` block last, `plan:` line inside the block; `skills: plot: patch`); never edit a version by hand; commit no generated bundle under `skills/plot/scripts/board/` (run `pnpm build:board` only to test, then restore the generated paths). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches two `.sh` files and `skills/plot/templates/worker-prompt.sh`. The stale check in `plot-install-prompt.sh` adds lines, so pay for them in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines: joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. It stores no number and has no override. Prefer setting `PLOT_SCRIPT_DIR` in the JS loop (change 2) so the launcher grows by nothing. If the header comment of `plot-install-prompt.sh` or the `skills/plot/scripts/README.md` row for it needs the new outcome, edit those too; `scripts/check-helper-table.sh` is the gate.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (resolved to the installed path), never `gh pr create`. After it exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists, and again after any rebase.

### Scope guard

This branch owns `skills/plot/templates/worker-prompt.sh`, `skills/plot/scripts/plot-install-prompt.sh`, `skills/plot/scripts/plot-worker-loop.sh` (only if the launcher route is taken), `packages/fleet/src/server/entry/worker-loop.ts` (the env at `:1783-1792`), `test/reconcile/workerprompt.test.mjs`, the README row, and one changeset.

Not this branch: any `SKILL.md`, `scripts/check-skill-script-paths.sh`, the `Local checks` key (wave 2, `bug/the-skills-name-script-paths-that-exist`), and this repository's own `.plot/worker-prompt.sh`. Other branches in flight are listed in `.plot/briefs/` and on the board; none of them is known to touch these files.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
