---
'plot': patch
---

A slice PR targets its plan's declared base: `plot-plan-for-branch.mjs` prints the `Base:` the plan on its home declares, read from `origin/<home>` and not from the desk's copy, and exits 2 naming `base-unreadable` where that branch's ref is absent or does not read, and `base-mismatch` where an explicit `--base` names another branch. `plot-open-pr.sh` passes `--base` to the lookup and opens nothing on either refusal, and it now refuses where the default branch or the plan file does not read instead of falling back to the default branch. `plot-record-pr.mjs` still books `→ #N` on the plan's home, never on its declared base. A `Plan source` plan keeps an empty base.

<!--
plan: docs/plans/2026-12-14-a-slice-is-cut-from-its-plans-base.md
bumps:
  skills:
    plot: patch
-->
