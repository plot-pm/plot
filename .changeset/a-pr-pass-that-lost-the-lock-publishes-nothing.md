---
'plot': patch
---

A PR pass that no longer holds the reader lock publishes no reader state and asks no recorded PR: fleetd and `plot-pr-reader.mjs` re-read the lock's holder immediately before `writeReaderState`, also after a failed host read, so a pass that lost the lock mid-pass no longer overwrites the new holder's `prError`, `prNextAt` and `prAt`. The heartbeat stays unfenced.

<!--
plan: docs/plans/2026-12-05-the-pr-reader-publishes-only-what-it-holds.md
-->
