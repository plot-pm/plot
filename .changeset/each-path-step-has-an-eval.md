---
'plot': patch
---

Adds path eval cases for `/plot-idea`, the in-session approval, `/plot-implement` and the board. Each case starts from the previous step's end state, and `evals/path/run.ts` reads the plan's slice heading, the count of `Approved:` and `Started:` lines, the pushed work branch on the sandbox's origin, and the plan's card in Development from a board that the wrapper starts.

<!--
plan: docs/plans/2026-12-21-the-path-is-evaluated.md
bumps:
  skills: {}
-->
