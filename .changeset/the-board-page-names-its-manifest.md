---
'@plot-pm/board': minor
---

The board page names a web app manifest and a touch icon, so a phone's Add to Home Screen installs the board as an app named after the served repository. The board serves `manifest.webmanifest` and an SVG plus 180, 192 and 512 px PNG icons from memory, and the page head links them by relative path, so a board served under a path installs with that path as its scope.

<!--
plan: docs/plans/2026-12-05-the-board-installs-as-an-app.md
-->
