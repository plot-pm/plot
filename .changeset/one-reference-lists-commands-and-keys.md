---
'plot': patch
---

Two reference pages list every command and every `## Plot Config` key. `docs/reference/commands.md` gives each of the 17 skills its command, what it does and its arguments and flags. `docs/reference/configuration.md` gives each key its default and meaning, and marks the keys that only an installed extension reads. The README's "Skills" and "Configuration" sections now point to the two pages, and `test/reconcile/docs-reference.test.ts` fails where a skill or a key that the code reads has no row.

<!--
plan: docs/plans/2026-12-19-the-docs-say-each-thing-once.md
-->
