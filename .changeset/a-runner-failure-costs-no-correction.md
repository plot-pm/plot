---
'plot': patch
---

The fixer tick reads the failed jobs' steps of a CI-red head. Where the runner caused the failure, fleetd re-runs the failed jobs, records the re-run with `cause: runner` and spends no fixer attempt. A head gets at most two runner re-runs, the second no earlier than `Checks wait` after the first one cleared, and a third runner reading holds `ci-runner-failure` with the budget whole. A failure in the change, or one the steps cannot tell, starts the fixer, and its prompt names that cause. `plot-host.sh rerun-failed` and the fixer's re-run now also re-run a run that concluded `cancelled`.

<!--
plan: docs/plans/2026-12-04-a-runner-failure-costs-no-correction.md
bumps:
  skills:
    plot: patch
-->
