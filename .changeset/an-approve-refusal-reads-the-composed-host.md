---
'@plot-pm/board': patch
---

An approve or needs-design refusal after a failed commit read now prints the host's reason for that read: `approveHostOf` reports the composed host's `lastRefusal` after `prsOfCommit` and the shell host's after any other call, and needs-design prints the failed read's own detail instead of "could not list its open PRs".

<!--
plan: docs/plans/2026-12-05-an-approve-refusal-names-the-host-cause.md
bumps:
  skills: {}
-->
