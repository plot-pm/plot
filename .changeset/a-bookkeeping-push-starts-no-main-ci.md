---
'plot': patch
---

A push to `main` that changes only plan, index, sprint, release or brief files, or the hold file, starts no `CI` run. `ci.yml`'s `on.push.paths-ignore` lists the paths `syncPathSet` gives for this repository's config, and `test/reconcile/ci-push-paths-ignore.test.mjs` holds the two equal. Pull requests still run every gate.

<!--
plan: docs/plans/2026-12-05-bookkeeping-commits-leave-main-settled.md
-->
