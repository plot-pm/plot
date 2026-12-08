---
'plot': patch
---

fleetd's merge pass stops retrying a PR that the host reports as merged, closed or unknown, and the next PR merges in the meantime. The pass tries such a PR once and writes one `failed: pr-not-open` line. A new head, a newer index row, one hour after the refusal, or a fleetd restart makes it a candidate again; on Bitbucket, where a declined PR cannot be reopened, only a new head, the hour or a restart applies. Before, a stale OPEN row with the lowest number won every pass: 689 attempts on #3845 over 15 h, with no other PR tried in that window.

<!--
plan: docs/plans/2026-12-08-a-closed-pr-is-tried-once-per-head.md
bumps:
  skills:
    plot: patch
-->
