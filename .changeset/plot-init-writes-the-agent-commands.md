---
'plot': patch
---

`/plot-init` asks once whether the board may start a Claude Code session. On a yes it writes all seven agent command keys (`Idea`, `Implement`, `Story`, `Interrogate`, and under an extension note `Brief`, `Verify` and `Design`), each with `acceptEdits`, its model and `--settings` from `PLOT_AGENT_SETTINGS`, plus `Agent settings` and a `.plot/agent-settings.json` whose allow list names the `git` subcommands and `gh` reads the sessions run and whose deny list refuses forced and deleting commands. The board now resolves `Agent settings` in its own process and sets `PLOT_AGENT_SETTINGS`, or warns with the path where the file is missing.

<!--
plan: docs/plans/2026-12-19-one-person-one-agent-path.md
bumps:
  skills:
    plot-init: patch
-->
