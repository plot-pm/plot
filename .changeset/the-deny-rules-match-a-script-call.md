---
'plot': patch
---

The agent settings that `/plot-init` writes deny a merge, close, hold, deliver, release or state script where a command runs it: by an absolute or dot-relative path, by bare name, or through `bash`, `sh` or `node`. A `git add`, `git diff` or `git commit` that names such a script is no longer refused. A script run by a relative path with no leading dot, behind an environment prefix, or through `env`, `exec`, `xargs`, `eval` or `$(…)` matches no deny rule.

<!--
plan: docs/plans/2026-12-21-the-deny-rules-match-a-script-call.md
bumps:
  skills:
    plot-init: patch
-->
