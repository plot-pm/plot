---
'plot': patch
---

The path eval's release check now reads each path skill's changes after the last recorded run that measured a case for that skill. A run of only the `init` case no longer counts as a measurement of `plot-idea`, so a `plot-idea` change made before that run still asks for a new run before a release. Where recorded runs exist and none measured a skill, the check says so instead of saying that no run exists.

<!--
plan: docs/plans/2026-12-28-the-path-release-check-reads-each-skills-baseline.md
bumps:
  skills:
    plot-release: patch
-->
