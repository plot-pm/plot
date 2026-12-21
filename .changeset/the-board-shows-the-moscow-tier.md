---
'@plot-pm/board': minor
---

Under a sprint filter a plan row of the Release delivery table starts with a one-letter MoSCoW column, `M`, `S` or `C`, with the full word, and the sprint where two or more are read, in its `title` and `aria-label` (#4295). A row with no tier keeps an empty column, and with no sprint selected no column shows. The domain rule `releaseRowTier` takes the selection and answers a `TierCell` (key, letter, label, rank); `tierLabelOf` answers no cell with one sprint selected, because the tier heading names the tier; `tierOrdered` sorts rows Must, Should, Could, then no tier, and keeps the given order within a tier.

<!--
plan: docs/plans/2026-12-20-the-board-sorts-and-tiers-its-rows.md
-->
