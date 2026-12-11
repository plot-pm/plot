---
'@plot-pm/board': minor
---

A Release delivery plan row shows the plan's sprint tier beside its name: `Must` where one Active sprint names the release, `<sprint slug> · Must` where several do, and no label where no sprint of the release gives the plan a tier. A `my-sprint` block shows the bare tier. The domain rule `releaseRowTier` decides the text, and a row narrower than 36rem hides the label.

<!--
plan: docs/plans/2026-12-11-release-delivery-shows-each-plans-tier.md
-->
