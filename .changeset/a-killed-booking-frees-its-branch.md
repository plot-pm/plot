---
'plot': patch
---

A booking that was killed (SIGKILL, or a board stop) no longer blocks every later booking for the same slug with "could not prepare a booking worktree". The next booking pins the leftover branch's tip at `refs/plot/reaped/<branch>/<sha>`, removes the leftover worktree when the process named in its path is gone, and proceeds. A leftover worktree whose process still runs is kept, and the refusal names that worktree, its pid and the command that clears it. The release finish names its booking worktree `.plot-release-finish-<tag>.<pid>`.

<!--
plan: docs/plans/2026-12-07-a-killed-booking-frees-its-branch.md
-->
