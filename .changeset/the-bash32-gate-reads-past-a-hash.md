---
'plot': patch
---

The bash 3.2 gate now refuses a construct after `$#`, `${#a[@]}` or `${x#pre}` on the same line, refuses `local -A`, `typeset -A` and `declare -gA`, and refuses a line that mentions a `scripts/board/` path. A `#` starts a comment only at line start or after whitespace, and the bundler and test exclusions read the file name only.

<!--
plan: docs/plans/2026-12-05-the-shell-runs-on-an-adopter-machine.md
bumps:
  skills:
    plot: patch
-->
