---
'plot': patch
---

`/plot-release` step 3 reads the POST status of `/api/release` before it polls, names the four GET states including `unknown`, bounds the poll at 10 minutes, and quotes what `plot-deliver.sh --release` prints on a refusal. `/plot-deliver` and `plot-issue-status.sh` list the `already` and `unreachable` tracker outcomes, and `/plot-deliver` lists the words `plan-state=` prints.

<!--
plan: docs/plans/2026-12-03-a-stopped-release-leaves-a-record.md
bumps:
  skills:
    plot-release: patch
    plot-deliver: patch
    plot: patch
-->
