---
'plot': patch
---

TypeScript imports name the TypeScript file: every relative `.js` specifier for a `.ts` or `.tsx` file in the repository's TypeScript now names that file, so `node` runs the source with no resolver hook, and `packages/domain/test/fixtures/ts-strip-loader.mjs` is deleted. `scripts/check-ts-specifiers.sh` refuses a relative `.js` specifier on an added line where a `.ts` or `.tsx` file is its target, and `.git-blame-ignore-revs` lists the rewrite commit.

<!--
plan: docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md
bumps:
  skills:
    plot: patch
-->
