---
'@plot-pm/board': minor
---

A board extension may export `replaces`, a list of the board views its tab replaces. The board knows one view, `release`: where a listed extension replaces it, the Planning tab shows one line pointing to that extension's tab in place of its Release section. `GET /api/extensions` lists each extension's `replaces`, and the loader drops and logs an unknown name or a value that is not a list without skipping the extension.

<!--
plan: docs/plans/2026-12-17-the-release-section-yields-to-an-extension.md
-->
