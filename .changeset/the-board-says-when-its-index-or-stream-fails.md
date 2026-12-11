---
'plot': patch
'@plot-pm/board': patch
---

A board that served a PR index read and then finds the store missing or unreadable keeps the last maps and sets `prError` to "the PR index is missing or unreadable; showing the last read"; a published `prError` wins over that text, cold or warm. The domain rule `prIndexFailure` decides the text. The leader tab now reopens an event stream that the browser left at `CLOSED`, after 2 s doubling to 30 s with no attempt limit, through the domain rule `streamReopenDelay`; a source at `CONNECTING` or `OPEN` reconnects by itself and is left alone.

<!--
plan: docs/plans/2026-12-11-the-board-says-when-its-index-or-stream-fails.md
bumps:
  skills:
    plot: patch
-->
