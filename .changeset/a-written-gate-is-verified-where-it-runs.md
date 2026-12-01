---
'plot': patch
---

`plot-install-hooks.sh --verify` reports a gate entry in `.claude/settings.json` whose script does not exist as `missing <path>` and exits 3, instead of `verified` because a copy of the gate lies beside the installer. The installer writes a `"$CLAUDE_PROJECT_DIR"/skills/plot/scripts/<gate>` entry only where that script exists in the repository; elsewhere it and `--check` report `present`, write nothing, and name `/plugin install` and the vendoring path. A plugin install recorded in `~/.claude/plugins/installed_plugins.json` reads `unprobed`.

<!--
plan: docs/plans/2026-11-30-a-written-gate-is-verified-where-it-runs.md
bumps:
  skills:
    plot: patch
    plot-init: patch
-->
