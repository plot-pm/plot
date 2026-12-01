## Implementation brief — the-skills-name-script-paths-that-exist (wave 2: Skill paths)

- **Plan (canonical):** `docs/plans/2026-11-30-the-skills-name-script-paths-that-exist.md` on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3799 merged
- **Branch:** `bug/the-skills-name-script-paths-that-exist` (base: `main`)
- **Ends as:** one PR to `main`, opened with `../plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention (`Review: pr`)

Wave 2 waits on wave 1 (`bug/the-worker-prompt-names-the-installed-scripts`, #3811). #3811 has merged: `skills/plot/templates/worker-prompt.{sh,md}` hold no repository-relative `skills/plot/scripts/` token on `origin/main`, so the gate you add passes on the templates.

### What to build

In an adopting repository, `skills/plot/scripts/...` does not exist, so every `SKILL.md` command that starts with it fails there. Measured at `a9c8f73d2` on `skills/*/SKILL.md`: 26 lines where `skills/plot/scripts/` starts a token, in `plot-sprint` (10), `plot-deliver` (3), `plot-panel` (3), `plot-pulse` (1), `plot-init` (3), `plot-board` (2) and `plot` (1), and 13 `../plot/scripts` uses in `plot-sprint` alone show the working form. Two parts:

1. Rewrite those lines. A spoke skill names `../plot/scripts/<script>`; the hub (`skills/plot/SKILL.md`) names `scripts/<script>`. Both are relative to the skill directory. Re-grep before you start; the list above is a measurement, not the contract.
2. Add `scripts/check-skill-script-paths.sh`. It reads `skills/*/SKILL.md` and `skills/plot/templates/worker-prompt.{sh,md}` and refuses a line where `skills/plot/scripts/` starts a token (after line start, a space, a backtick, a quote or `(`). A prefixed path passes: `${PLOT_SCRIPT_DIR}/`, `{scripts}/`, `.plot/state/verify/<slug>/tools/skills/plot/scripts/`. The refusal names the file, the line and the form to use. Model its style on `scripts/check-plan-headings.sh`: `set -euo pipefail`, the header comment states the measurement, the failure prints `::error::`.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **Skill-relative, not `${CLAUDE_PLUGIN_ROOT}`.** 17 `SKILL.md` files and CLAUDE.md (Architecture) already use `../plot/scripts/`. No file in this repository shows the harness expanding `${CLAUDE_PLUGIN_ROOT}` in skill text, and Codex and Cursor do not set it (`[question-form]`).
- **No allowlist, no exemption.** The `ps` sample in `plot-board` (`:154-155`) and the prose in `plot:277` and `plot-panel:16` are reworded to the installed form, so the gate has one rule (`[question-non-commands]`). A grep exemption for them is the rejected alternative.
- **`PLOT-UNASKED:` text names the path the agent resolved.** `plot-init` `:748` and `:826` put the path in a line the agent shows a person; a `../plot/scripts/` there means nothing to the reader. Say "the path of `plot-install-hooks.sh` as you resolved it" in words, keep the token off the `skills/plot/scripts/` form.
- **The gate joins `Local checks`.** Add `&& ./scripts/check-skill-script-paths.sh` to the `**` entry in CLAUDE.md `## Plot Config` (`[question-local-checks]`). `test/reconcile/local-checks-coverage-gate.test.mjs` fails if a CI-run `check-*.sh` is in neither `Local checks` nor the CI-only list. CI also names each gate as a step in `.github/workflows/ci.yml` (see `check-plan-headings.sh` at `:2181`); add the step beside it. Regenerate the Codex mirror with `./scripts/check-agents-md.sh --write` after you edit CLAUDE.md.
- **Absent is not false.** The gate reads files that exist; a missing `skills/plot/templates/worker-prompt.md` is an error naming the path, not a silent pass.

### Done when

The plan's `## Done when` and slice test line are the specification. Lift these, each of which a naive gate passes without:

- Contract test (`test/reconcile/`, in the style of `ancestry-gate.test.mjs`) refuses a `SKILL.md` line `bash skills/plot/scripts/plot-sprint-state.sh` and names file and line. This catches a gate that only exits non-zero.
- The same test passes `../plot/scripts/plot-sprint-state.sh`, `${PLOT_SCRIPT_DIR}/plot-open-pr.sh` and `.plot/state/verify/x/tools/skills/plot/scripts/board/plot-verify.mjs`. This catches an over-broad regex that bans the substring instead of the token start.
- The gate runs clean on the repository after your rewrite. This catches a gate tested only on fixtures.
- Each touched skill is bumped in a changeset `bumps:` block, description first, `bumps:` last. Edit no version by hand. Run `./scripts/check-changeset-packages.sh`.

Plus: the board artifact is generated; commit no bundle (`scripts/check-no-bundle-diff.sh`). For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite. Run no `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice adds `scripts/check-skill-script-paths.sh`, which is outside `skills/`, so it should not count. Verify that with the gate rather than assume it. If you touch a `.sh` under `skills/`, pay for growth in the same change. Joining statements with `;` or `&&` is not a payment.

Each skill you edit keeps its `## Model Guidance` table and `README.md` accurate (CLAUDE.md, Skill Authoring). A path rewrite changes neither unless a README quotes the old path; grep for it.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). Do not run `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line under `## Slices` in the plan. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `skills/*/SKILL.md` (path lines only), `scripts/check-skill-script-paths.sh`, its test in `test/reconcile/`, the `ci.yml` step, the CLAUDE.md `Local checks` entry and the regenerated `AGENTS.md`, and one changeset. It must not touch `skills/plot/templates/` (wave 1 owns it and has merged), `plot-worker-loop.sh` or `plot-install-prompt.sh`. Other slices of sprint `fleet-runs-safely-alone` may edit the same `SKILL.md` files for other reasons, so rebase before you open the PR and keep the diff to the path lines.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
