---
'plot': minor
---

The fleet supervisor's default launchd label is now `pm.plot.fleetd`, under Plot's own domain, instead of `com.plot-pm.fleetd`, and the unit template is `units/pm.plot.fleetd.plist`. `--start` under the new default retires a unit still loaded under `com.plot-pm.fleetd` or `com.plot-pm.registryd` that serves this checkout, and `--status` and `--stop` find it; a label set through `PLOT_FLEET_LABEL` or the `Fleet label` key is kept exactly, including one that starts with `com.plot-pm.`. Closes #4252.

<!--
bumps:
  skills:
    plot: minor
    plot-fleet: minor
-->
