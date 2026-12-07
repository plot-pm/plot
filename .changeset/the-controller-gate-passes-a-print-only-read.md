---
'plot': patch
---

The controller gate no longer refuses a print-only `sed` (`sed -n '1680,1720p' <script>`), a print-only `awk` (`awk 'NR>=10 && NR<=20' <script>`), `nl` or `less` that names `plot-dispatch.sh`, `plot-approve.sh`, `plot-deliver.sh` or their bundles as a file. A `sed` with `-i`, `-f`, an `s`, `e`, `w` or `r` command, an `awk` with `-f`, `system`, `getline`, a pipe or a print redirect, and a `less` with a `+` command still count as a run.

<!--
plan: docs/plans/2026-12-07-the-controller-gate-passes-a-print-only-read.md
bumps:
  skills:
    plot: patch
-->
