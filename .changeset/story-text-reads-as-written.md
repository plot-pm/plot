---
'@plot-pm/board': patch
---

The board reads a story's text as the file states it. A quoted front-matter value is unquoted by the YAML rule, so `"Fast" beats "perfect"` keeps its quotes, `'It''s done'` reads `It's done` and `"a \"b\""` reads `a "b"`. The objective is prose: one surrounding pair is stripped and nothing is decoded. The story modal shows its created and updated dates as the card does (`today`, `3 weeks ago`), with the stated value as the tooltip, and shows nothing for a date it cannot read. An archived story is a file at `<Story directory>/archived/<slug>/STORY-*.md` on the ref and in the working tree alike.

<!--
plan: docs/plans/2026-12-11-story-text-reads-as-written.md
bumps:
  skills:
    plot: patch
-->
