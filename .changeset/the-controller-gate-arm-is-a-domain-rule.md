---
'plot': patch
---

The controller gate chooses its arm through `controllerGateArm`, a domain rule that takes the gate's readings as values, so each arm is unit-testable without the gate bundle. The gate's behaviour does not change.

<!--
plan: docs/plans/2026-12-05-the-controller-gate-arm-is-a-domain-rule.md
bumps:
  skills:
    plot: patch
-->
