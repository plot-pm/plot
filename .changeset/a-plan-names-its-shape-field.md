---
'plot': minor
---

A plan can record its feature shape: an optional `- **Shape:**` line in `## Status`, or `shape:` in the YAML front matter, and a `<!-- shape: X -->` annotation on a slice's branch line. The domain rule `planShape` reads them outside inline code, and the new bundle `plot-plan-checks.mjs shape` prints `shape`, `shape_raw` and each slice's shape as JSON. Both plan templates carry the `Shape:` line as a comment, which reads as no shape until the author replaces it. `plot-plan-meta.sh` is unchanged.

<!--
plan: docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md
bumps:
  skills:
    plot: minor
-->
