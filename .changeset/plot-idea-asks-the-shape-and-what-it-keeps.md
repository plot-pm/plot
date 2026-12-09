---
'plot': minor
---

`/plot-idea` asks the author for the plan's shape (the letter, the layer that holds the complexity, and who resolves it) and for the existing behaviour the plan touches and must keep. It writes the `Shape:` Status line and a `### Kept behaviour` list under `## Design`, and reports slices whose `builds:` values share a name through `plot-plan-checks.mjs duplicate-builds`. Unattended, the agent that writes the plan writes its own `Shape:` line and drafts the list from the code its slices touch, and writes `Not derived: <reason>` where it cannot locate the code. A light plan (Type `docs`, or one slice with `Impl: same branch`) gets no shape question and still writes its kept list. Both plan templates gain the `### Kept behaviour` subsection.

<!--
plan: docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md
bumps:
  skills:
    plot-idea: minor
-->
