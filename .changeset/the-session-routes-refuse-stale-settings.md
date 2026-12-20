---
'@plot-pm/board': patch
---

`POST /api/idea`, `/api/story`, `/api/interrogate` and `/api/implement` answer 409 `agent-settings-stale` and start no session where the agent settings record an install that no longer exists. The routes read the same property that disables the four buttons, on every request.

<!--
plan: docs/plans/2026-12-20-the-board-refuses-what-it-cannot-prove.md
-->
