---
'plot': patch
---

The worker loop appends a continuation whose first line is `<!-- plot:amendment -->` to `PLOT-CORRECTION.md` under `## Amendment <key>` without the marker line, sets `PLOT_AMENDMENT_HEADING` for the prompt, and both worker prompts name that entry as a person's instruction for the open pull request.

<!--
plan: docs/plans/2026-12-07-a-person-amends-a-slice-in-review.md
bumps:
  skills:
    plot: patch
-->
