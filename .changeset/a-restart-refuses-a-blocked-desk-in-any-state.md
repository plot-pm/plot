---
'plot': patch
---

A restart refuses `blocked-marker` for a desk that holds a `PLOT-BLOCKED` marker in any exited state, including a `failed` or `ended` worker that `--stop` killed, so a new agent no longer receives an open question as answered.

<!--
plan: docs/plans/2026-12-03-a-restart-keeps-its-records.md
bumps:
  skills:
    plot-dispatch: patch
-->
