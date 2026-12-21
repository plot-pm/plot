---
'plot': patch
---

`/plot-board --start` records the port it bound in `.plot/state/board.port`, and `--stop` and `--status` ask that port when no `--port` is given, so a board started on a second port can be stopped. `--status` names where its port came from.

<!--
plan: docs/plans/2026-12-19-one-person-one-agent-path.md
bumps:
  skills:
    plot-board: patch
-->
