---
'plot': patch
'@plot-pm/board': patch
---

On Bitbucket the board's Machine row shows an estimated API budget: where the newest budget line has basis `predicted`, a known limit and no remaining count, the row reads `limit - spent` over the trailing hour with the word *estimated*, instead of `not recorded`. The call gate and cadence still read the recorded count only.

<!--
plan: docs/plans/2026-12-02-a-free-agent-reads-as-free-on-the-snapshot.md
bumps:
  skills:
    plot: patch
-->
