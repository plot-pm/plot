---
'plot': major
---

Breaking: Plot's shipped scripts and bundles now need Node 22.18 or newer, the lowest Node that runs a `.ts` file without a flag. The shell launchers check the version in one place, `skills/plot/scripts/plot-node-floor.sh`, and a Node below 22.18 refuses with a message that names 22.18 instead of `ERR_UNKNOWN_FILE_EXTENSION`. The bundles build for `node22`. Dispatch and the fleet keep their exact pin on `.nvmrc`'s major, 26. An adopter that runs Node 20 must pin the plugin to 2.42.x or 2.43.x. A new CI job, `node-floor`, runs the shipped scripts' tests and starts every bundle on Node 22.18.

<!--
plan: docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md
bumps:
  skills:
    plot: major
-->
