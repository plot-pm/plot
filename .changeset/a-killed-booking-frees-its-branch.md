---
'plot': patch
---

A brief booking or a PR record that was killed (SIGKILL, or a board stop) no longer blocks every later booking for the same slug with "could not prepare a booking worktree". The next booking removes the leftover worktree when the process named in its path is gone, and proceeds. A leftover worktree whose process still runs is kept, and the booking refuses as before.

<!--
plan: docs/plans/2026-12-07-a-killed-booking-frees-its-branch.md
bumps:
  skills:
    plot: patch
-->
