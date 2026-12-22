---
'plot': patch
---

In a project with no `Local checks` key, `plot-local-checks.mjs` prints one `<manager> run <name>` command per `Definition of Done` entry that the root `package.json` defines, and a `# not run:` line for each entry it does not define. The command no longer lists an untracked file as a changed path, in every repository.

<!--
plan: docs/plans/2026-12-22-local-checks-read-the-definition-of-done.md
bumps:
  skills:
    plot: patch
-->
