---
'plot': patch
---

`Local checks` now measures coverage for a changed `packages/domain/src` file that is not an adapter or the barrel: `pnpm --filter @plot-pm/domain run test:coverage:changed` runs `vitest related --run --coverage` with one `--coverage.include` per changed file, so a branch below the 100% pure-side threshold fails locally rather than in CI.

<!--
plan: docs/plans/2026-12-14-local-checks-hold-the-domain-coverage.md
-->
