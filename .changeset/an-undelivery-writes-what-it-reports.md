---
'plot': patch
---

`plot-undeliver` now writes `Approved` into every state bullet spelling it recognises (`- State:`, `- **state:**`, `- **State**:`), and writes its `Rejected:` record into `## Status` even where another section holds a `Rejected:` bullet.

<!--
plan: docs/plans/2026-12-05-plot-undeliver-reads-the-config.md
bumps:
  skills:
    plot: patch
-->
