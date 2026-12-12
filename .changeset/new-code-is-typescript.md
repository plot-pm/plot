---
'plot': patch
---

New code is TypeScript: `scripts/check-js-allowlist.sh` refuses a change that adds a `.js`, `.mjs` or `.cjs` file outside the generated bundles and the changesets plugin, and refuses `@ts-nocheck`, `@ts-ignore`, `@ts-expect-error` and `as any` in the files `scripts/tsconfig.node-ts.json` includes. `pnpm run typecheck:node-ts` typechecks those files, `node scripts/convert-js.ts` renames JavaScript to TypeScript and respells its importers, and the contract tests collect `test/reconcile/*.test.ts` beside `*.test.mjs`. The repository root's `package.json` now declares `"type": "module"`.

<!--
plan: docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md
bumps:
  skills:
    plot: patch
-->
