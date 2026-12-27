---
'plot': patch
---

`plot-ask.mjs merge` now merges a pull request in a repository with no CI where the host reads run through `gh` or `bb` rather than in process, for example on Bitbucket with no credential in the environment. On that route the command now fetches the default branch and reads its workflow files from git; before, it could not read them and refused with "the host reported no checks".

<!--
plan: docs/plans/2026-12-27-the-shell-host-reads-the-workflows.md
-->
