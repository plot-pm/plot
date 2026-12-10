---
'plot': minor
'@plot-pm/board': minor
---

`/plot-implement` step 2 reports shape drift. `plot-ask.mjs shape-drift <slug>` reads the author letter, the juror letter of the newest shape round and every slice letter at the commit that first wrote the plan's `Approved:` line and at `origin/<default>`, and prints `clean`, `drift <changes>` or `no-reading` with exit 0, or `unaskable <why>` with exit 2. A letter that appears or disappears after approval is drift; an ambiguous or unreadable juror reading is no letter and never a change. Under `PLOT_UNATTENDED=1` the step stops on `drift`; `clean` and `no-reading` do not stop it.

<!--
plan: docs/plans/2026-12-08-the-shape-gates-hold-approval.md
bumps:
  skills:
    plot-implement: minor
    plot: patch
-->
