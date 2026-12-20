---
'@plot-pm/board': patch
---

Raise the workspace zod to ^4.6.6 (resolved 4.6.7), which clears CVE-2023-54404 for the board bundle's own zod copy. The zod 4.6.2 and fast-uri 3.1.2 copies inlined in `@anthropic-ai/claude-agent-sdk`'s `sdk.mjs` remain: no SDK release up to 0.3.353 carries fixed versions.

<!--
plan: docs/plans/2026-12-20-delivery-and-the-bundle-leave-no-residue.md
-->
