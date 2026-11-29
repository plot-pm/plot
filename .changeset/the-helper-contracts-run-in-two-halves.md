---
'@plot-pm/board': patch
---

CI runs the helper contract tests as two jobs, `helper-contracts-1` and `helper-contracts-2`, each with an 11-minute test step and a 13-minute job limit in place of the one job's 16 and 18 minutes. `scripts/contract-half.sh <1|2> [files...]` prints the files of one half: the 106 files above the median file time take the half `scripts/contract-halves.txt` gives them, from CI run 46273318566, and every other file takes `cksum` of its name, so a new file needs no edit. `validate` requires both jobs, and the CI reuse rule reuses the contract tests only when both halves ended `success` on the earlier run. `pnpm run test:contracts` still runs the whole suite.

<!--
plan: docs/plans/2026-11-29-the-helper-contracts-fit-their-limit.md
bumps:
  skills:
    plot: patch
-->
