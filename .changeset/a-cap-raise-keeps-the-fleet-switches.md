---
'plot': patch
'@plot-pm/board': patch
---

A dispatch that raises the parallel-agents cap keeps the Auto-dispatch, Auto-review, Auto-verify, Auto-design and Machine override settings in `.plot/state/fleet-controls.json`: `plot-dispatch.sh` asks the new `plot-fleet-cap.mjs` bundle, which merges the cap onto the current settings. Every write of the fleet controls, from the board or from a cap raise, appends one line `{at, source, before, after}` to `.plot/state/fleet-controls.jsonl`.

<!--
plan: docs/plans/2026-12-02-the-fleet-controls-say-who-changed-them.md
bumps:
  skills:
    plot-dispatch: patch
-->
