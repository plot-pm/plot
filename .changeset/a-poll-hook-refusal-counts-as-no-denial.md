---
'plot': patch
---

The SDK runner leaves the tool calls that Plot's own poll hook denied out of its permission-denial count, so a claim-only turn whose only refusal came from that hook ends `nothing-done` and releases its claim. The `permission-denied` question, the ended-desk note and the needs-a-person marker now say the worker was refused tool calls it tried and name its permissions as the cause to check.

<!--
plan: docs/plans/2026-12-11-a-poll-hook-refusal-counts-as-no-denial.md
bumps:
  skills:
    plot: patch
-->
