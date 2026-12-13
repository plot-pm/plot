---
'plot': patch
---

The contract tests of list d are typed: twelve files under `test/reconcile/` typecheck with 0 errors under `scripts/tsconfig.node-ts.json` and leave its `exclude` array. `approve-in-session.test.ts` and `count-master-diagnosis.test.ts` are typed and stay excluded until `approve-sandbox.ts` and `scripts/count-master-diagnosis.ts` typecheck. No test changes behaviour.

<!--
plan: docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md
bumps:
  skills:
    plot: patch
-->
