---
'plot': patch
---

The main-checkout gate reads a `$( … )` or backtick substitution inside an unquoted heredoc body as a command, so a git write hidden there is refused. A quoted heredoc body stays unread, a `<<<` here-string opens no body, and a command the shell reader cannot read has every heredoc body read as unquoted.

<!--
plan: docs/plans/2026-12-01-the-gates-close-three-holes.md
bumps:
  skills:
    plot: patch
-->
