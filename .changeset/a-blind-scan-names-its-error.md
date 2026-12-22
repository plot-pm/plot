---
'plot': patch
---

A fleet scan that cannot read the git host now carries what the host connector said: the branch stage's `hostSaid` holds the first line of the refusal, with credentials masked by the new `maskSecrets` rule, cut to 200 characters, for a `failed` or `unasked` reach. The walk value and its schema keep the field, and the terminal report prints it after the host note.

<!--
plan: docs/plans/2026-12-21-a-blind-scan-names-its-error.md
bumps:
  skills:
    plot: patch
-->
