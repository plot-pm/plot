---
'plot': patch
---

fleetd holds each prompt file's write-probe answer under the `Worker command` and the file's content hash. A `yes` is reused until the file changes; a `no` or an unanswerable probe is reused for a backoff that starts at 5 minutes, doubles on each repeated answer and stops at 6 hours, so a refused fleet runs at most about 10 probes a day instead of one per tick. A reused `no` still refuses, and the refusal names the next probe time; editing the prompt file or restarting fleetd probes at once.

<!--
plan: docs/plans/2026-12-03-the-write-probe-runs-clean-and-backs-off.md
bumps:
  skills:
    plot: patch
-->
