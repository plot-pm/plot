---
'plot': patch
---

`plot-reconcile-scan.sh` no longer prints section 21, "Desks", and its summary footer no longer carries a `desks=` field. Since 3.1.0 the section asked `plot-reconcile.mjs --desk-rows`, which the bundle refused because no desk rule is read, so every run printed `(not evaluated — the desk rule could not be asked)`. The other sections keep their numbers. `plot-reconcile.mjs` reads stdin as one JSON request whatever argument it is given. A contract test refuses a scan line that asks a bundle the repository does not ship, or a first argument that bundle answers as "not answered" (#4307).

<!--
plan: docs/plans/2026-12-19-reconcile-asks-no-desk-rule.md
bumps:
  skills:
    plot-reconcile: patch
-->
