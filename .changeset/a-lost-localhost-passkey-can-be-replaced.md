---
'plot': patch
---

`plot-ask.mjs passkey-remove` removes the `localhost` passkey credential from `.plot/state/passkey.json` and keeps every other relying party's entry, so a person whose browsers hold no copy of that credential can register a new one. It refuses `PLOT_UNATTENDED=1` before it reads anything, answers `absent` with exit 0 and a store that does not parse as `unaskable` with exit 1, and names the store path in every answer. The Settings view names the command under Replace on `http://localhost:<port>`, and the agent settings that `/plot-init` writes deny the call.

<!--
plan: docs/plans/2026-12-21-a-lost-localhost-passkey-can-be-replaced.md
bumps:
  skills:
    plot-board: patch
-->
