---
'plot': patch
---

The controller gate reads a gated script inside a quoted substitution, so `grep x "$(plot-dispatch.sh s)"` is refused as `dispatch`. A glob word that holds an unmatched bracket, a substitution opener or a pattern that does not compile is refused under the reason `unreadable-word`, with the word named and no receipt escape, rather than through an exception.

<!--
plan: docs/plans/2026-12-10-the-controller-gate-refuses-an-unreadable-word.md
bumps:
  skills:
    plot: patch
-->
