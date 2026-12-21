---
'plot': patch
---

`plot-ask.mjs merge <pr> <sha>` merges in a repository with no CI. Where the `CI` key is empty and the default branch holds no workflow file (`.github/workflows/*.yml` on GitHub, `bitbucket-pipelines.yml` on Bitbucket), no checks on the PR and no checks on the default branch head no longer refuse: the merge rests on the host's protection, the result carries `gate: "host-protection"`, and the command prints a line that says so. Failing and pending checks still refuse, a workflow read that fails still refuses, and the release approval keeps every refusal. Once a workflow is on the default branch, a merge needs green checks on the PR and on the default branch head.

<!--
plan: docs/plans/2026-12-19-one-person-one-agent-path.md
-->
