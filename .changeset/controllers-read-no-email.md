---
'plot': patch
---

An agent can run `plot-ask.mjs merge`, `plot-deliver-command.mjs` and `plot-state-cut.mjs --land`: no controller bundle reads the person's git email address. Only the board server reads it, through the new `GitIdentity` port, and `scripts/check-bundle-identity-reads.sh` refuses any other bundle that holds the key.

<!--
plan: docs/plans/2026-12-21-controllers-read-no-email.md
bumps:
  skills:
    plot: patch
-->
