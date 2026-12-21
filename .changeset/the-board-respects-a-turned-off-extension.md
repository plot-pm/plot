---
'plot': patch
'@plot-pm/board': patch
---

The board loads a registered plugin's extension only where the project's `enabledPlugins` does not turn that plugin off (#4357). The loader reads `enabledPlugins` from `.claude/settings.local.json` and `.claude/settings.json` under the repository root, and the local file decides where both name the plugin's registry key. Only the value `false` turns a plugin off; a skipped plugin is named in the log with the file that turned it off, and a settings file that does not parse is named in the log and turns nothing off. The running board's own plugin root is never turned off. The domain rule `pluginTurnedOffBy` holds the decision.

<!--
plan: docs/plans/2026-12-19-one-person-one-agent-path.md
bumps:
  skills:
    plot: patch
-->
