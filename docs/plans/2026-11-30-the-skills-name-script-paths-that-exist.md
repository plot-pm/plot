# The skills name script paths that exist

> The worker prompt names an absolute `plot-open-pr.sh` path that the dispatcher resolves, every `SKILL.md` names Plot's scripts in a form that resolves in an adopting repository, and a gate refuses a repository-relative `skills/plot/scripts/` command in a skill or a prompt template.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** fleet-runs-safely-alone
- **Issue:** #3794
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-01, jwloka, plan-PR #3799 merged
- **Started:** 2026-12-01, Jan Wloka, `bug/the-worker-prompt-names-the-installed-scripts`
- **Started:** 2026-12-01, Jan Wloka, `bug/the-skills-name-script-paths-that-exist`
- **Delivered:** 2026-12-01
- **Released:** 2026-12-01, v2.39.0

## Changelog

- A dispatched agent in an adopting repository gets the absolute path of `plot-open-pr.sh` in its prompt, so it can open its pull request through the route the prompt names.
- `/plot-sprint`, `/plot-deliver`, `/plot-panel`, `/plot-pulse`, `/plot-init` and `/plot-board` name Plot's scripts relative to the skill directory, so their commands resolve in an adopting repository.
- A new gate, `scripts/check-skill-script-paths.sh`, refuses a `skills/plot/scripts/` command that is relative to the repository in a `SKILL.md` or a prompt template.

<!-- Board impact: none. The plan format, the template, the docs/plans layout and the board's inputs do not change. -->

## Motivation

The simulated second-operator run of 2026-11-30 found the paths absent in the adopting project: the worker prompt in step 3 (`docs/runs/2026-11-30-adoption-guide-simulated-run.md:58`) and the sprint skill's commands in step 8 (`:105`).

- `skills/plot/templates/worker-prompt.sh:194` tells every agent to open its PR with `skills/plot/scripts/plot-open-pr.sh`. The same line already names `${PLOT_SCRIPT_DIR:-skills/plot/scripts}/board/plot-local-checks.mjs`, and `plot-dispatch.sh:1328` exports `PLOT_SCRIPT_DIR="$script_dir"`, the absolute directory of the installed scripts. The SDK template `skills/plot/templates/worker-prompt.md` already names `{scripts}/plot-open-pr.sh`. So only the PR line of the shell template misses the path the dispatcher knows.
- `plot-install-prompt.sh:43,57` copies the template to `.plot/worker-prompt.sh` once and never overwrites it (`:15-20`); its `stale` check reads only the session flag (`:22-28`). A repository adopted before the fix keeps the wrong line.
- Commands in `SKILL.md` files name `skills/plot/scripts/...`: `plot-sprint` (10 lines, for example `bash skills/plot/scripts/plot-sprint-state.sh` 4 times and `node skills/plot/scripts/board/plot-state-cut.mjs` 4 times), `plot-deliver` (`:328-329`, `:621`), `plot-panel` (`:133`, `:157`), `plot-pulse` (`:281`) and `plot-init` (`:748`, `:817`, `:828`). In `plot-board` (`:154-155`, a `ps` sample) and `plot` (`:277`, prose naming the shipped artifact) the path is not a command. 17 `SKILL.md` files use the `../plot/scripts/` form, which CLAUDE.md (Architecture) names as the form for spoke commands.
- In an adopting repository an agent cannot open its PR through the route its prompt names, and `gh pr create` is not the route (CLAUDE.md, "The Master Agent Uses The Controllers").

## Design

### Approach

- **The dispatcher's path reaches the prompt.** The PR line of `worker-prompt.sh` names `$PLOT_SCRIPT_DIR/plot-open-pr.sh`, as its checks line names `$PLOT_SCRIPT_DIR/board/...`. `plot-worker-loop.sh` sets `PLOT_SCRIPT_DIR` from its own directory where the caller did not, so a hand run of the loop also renders an absolute path. The template keeps no repository-relative fallback, per `[question-fallback]`.
- **An old copy is reported.** `plot-install-prompt.sh` reports a `.plot/worker-prompt.sh` that names `skills/plot/scripts/` as `stale`, with the line to change; it overwrites nothing, as today.
- **One form in the skills.** A spoke skill names `../plot/scripts/<script>` and the hub names `scripts/<script>`, both relative to the skill directory, which is the form 17 skills already use. Text that a skill tells the agent to show a person (a `PLOT-UNASKED:` line) names the path the agent resolved, not a relative one. `[question-form]` records the alternative.
- **A gate holds the form.** `scripts/check-skill-script-paths.sh` reads `skills/*/SKILL.md` and `skills/plot/templates/worker-prompt.{sh,md}`, and refuses a line where `skills/plot/scripts/` starts a token (after the line start, a space, a backtick or a quote). A prefixed path such as `${PLOT_SCRIPT_DIR}/`, `{scripts}/` or `.plot/state/verify/<slug>/tools/skills/plot/scripts/` passes. The refusal names the file, the line and the form to use. CI runs every `scripts/check-*.sh`.
- **Versions through the changeset.** Slice 2 bumps each touched skill in the changeset `bumps:` block, description first, and edits no version by hand.
- **The slices touch different files, and the gate orders them.** Slice 1 changes the templates, `plot-worker-loop.sh` and `plot-install-prompt.sh`; slice 2 changes the `SKILL.md` files and adds the gate. The gate reads the prompt templates, so on `main` today it refuses `worker-prompt.sh:194`. Each `###` heading is a wave, so slice 2 starts after slice 1 merges; `[question-order]` records the alternative.

### Open Questions

- [ ] `[question-form]` Skill-relative paths or `${CLAUDE_PLUGIN_ROOT}/skills/plot/scripts/...`? Recommended: skill-relative. 17 skills and CLAUDE.md already use it, and it does not depend on a harness variable that Codex and Cursor do not set. The issue's `${CLAUDE_PLUGIN_ROOT}` form is viable only where the harness expands it in skill text, which no file in this repository shows.
- [ ] `[question-fallback]` Does the template keep `${PLOT_SCRIPT_DIR:-skills/plot/scripts}`? Recommended: no. The loop sets the variable, and a fallback that resolves only in this repository is the defect.
- [ ] `[question-non-commands]` Does the gate exempt the `ps` sample in `plot-board` and the prose in `plot:277` and `plot-panel:16`? Recommended: no allowlist; reword the three lines to the installed form, so the gate has one rule and no exceptions.
- [ ] `[question-order]` Does slice 2 wait for slice 1? Recommended: yes, through the wave order above, because the gate must pass on the repository when it merges. The alternative, a gate that leaves the prompt templates out until slice 1 lands, lets both start at once and leaves the template unguarded.
- [ ] `[question-local-checks]` Does the gate join the `Local checks` key? Recommended: yes, as `&& ./scripts/check-skill-script-paths.sh` in the `**` entry.

## Slices

### Worker prompt

- `bug/the-worker-prompt-names-the-installed-scripts` — the rendered worker prompt names an absolute, existing `plot-open-pr.sh` path and every other script path from `PLOT_SCRIPT_DIR`, which the dispatcher and the loop set, and `plot-install-prompt.sh` reports an old copy as stale <!-- builds: a PLOT_SCRIPT_DIR path for every script the worker prompt names --> <!-- tests: a contract test in test/reconcile/workerprompt.test.mjs that renders worker-prompt.sh for an adopting checkout with no skills/ directory and asserts that every script path in the prompt is absolute and exists; that the loop sets PLOT_SCRIPT_DIR when the caller did not; that plot-install-prompt.sh reports a copy naming skills/plot/scripts/ as stale and writes nothing --> → #3811

### Skill paths

- `bug/the-skills-name-script-paths-that-exist` — every `SKILL.md` names Plot's scripts relative to the skill directory, and a gate refuses a repository-relative `skills/plot/scripts/` command in a `SKILL.md` or a prompt template <!-- builds: scripts/check-skill-script-paths.sh, a gate on script paths in skills and prompt templates --> <!-- tests: a contract test that the gate refuses a SKILL.md line `bash skills/plot/scripts/plot-sprint-state.sh`, passes `../plot/scripts/plot-sprint-state.sh`, `${PLOT_SCRIPT_DIR}/plot-open-pr.sh` and `.plot/state/verify/x/tools/skills/plot/scripts/board/plot-verify.mjs`, names the file and line, and passes on the repository after the change; the changeset bumps each touched skill --> → #3814

## Notes

Created on 2026-11-30 from issue #3794, for the sprint fleet-runs-safely-alone.
