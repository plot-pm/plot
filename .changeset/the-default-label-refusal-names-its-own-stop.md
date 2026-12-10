---
'plot': patch
---

`/plot-fleet --start` with a configured `Fleet label` refuses beside a default-label supervisor that serves this checkout, and the refusal now names `PLOT_FLEET_LABEL=com.plot-pm.fleetd plot-fleetctl.sh --stop`, on launchd the unit file to remove, then `/plot-fleet --start`. The plain `--stop` it named before acted on the configured label, stopped the dispatched agents and left the default-label supervisor loaded.

<!--
plan: docs/plans/2026-12-10-the-default-label-refusal-names-its-own-stop.md
bumps:
  skills:
    plot-fleet: patch
-->
