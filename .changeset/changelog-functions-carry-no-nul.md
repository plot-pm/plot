---
'plot': patch
---

The changelog wrapper writes its placeholder delimiter as the `\0` escape instead of two raw NUL bytes, so `grep` and `git diff` read `.changeset/changelog-functions.js` as text. A backtick span no longer crosses a line end, so a fenced code block in a changeset summary keeps the two-space indent of its release line in `CHANGELOG.md`.

<!--
plan: docs/plans/2026-12-05-the-changelog-functions-carry-no-nul.md
-->
