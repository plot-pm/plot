---
'plot': patch
---

The reviewer keys and routes each finding. A finding line starts with its key and severity (`F1 HIGH`) and ends with `Route: fixer|ticket|next-sprint|drop — <reason>`, and the verdict ends with a `Routes:` line that counts the routes per severity. `reviewRoutes` reads that line beside the unchanged `reviewVerdict`: it answers `unrouted` where the line is missing, and refuses a HIGH `drop`, a `drop` with no reason, a repeated key and counts that disagree with the finding lines. `headRoute` names the route a verdict asks for its HIGH findings: `next-sprint` over `ticket` over `fixer`. The review request names the slice's branch, its `builds:` mark and the plan's `Done when`, and quotes the keyed findings of the PR's previous verdict, each capped at 4096 bytes; the prompt reserve rises from 32768 to 36864 bytes.

<!--
plan: docs/plans/2026-12-08-a-finding-gets-a-route-inside-its-sprint.md
bumps:
  skills:
    plot: patch
-->
