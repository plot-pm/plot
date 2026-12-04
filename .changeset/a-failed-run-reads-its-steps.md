---
'plot': patch
---

The GitHub Actions build connector reads the jobs and steps of every `failure` or `cancelled` run on a head in process, with each step's name beside its conclusion and a job-timeout fact from a cancelled job's check-run annotations, and the fixer tick reads runs through that connector instead of `plot-host.sh runs-for-sha`.

<!--
plan: docs/plans/2026-12-04-a-runner-failure-costs-no-correction.md
bumps:
  skills:
    plot: patch
-->
