---
'@plot-pm/board': patch
---

A board load that arrives during a board request now runs once after it, so the Show archived toggle no longer waits up to 30 s for the next poll. A poll during a request is still dropped, and a tab that shows again makes one board request.

<!--
plan: docs/plans/2026-12-10-a-board-load-during-a-request-runs-after-it.md
-->
