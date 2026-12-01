---
'@plot-pm/board': patch
---

The board no longer renders free fleet agents as `unknown` ("! N not read") while it serves fleetd's snapshot. A desk `plot-dispatch.sh --start N` left free is detached and has no branch, so fleetd reads no worker for it; the board now reads just those desks live, through the same resolver its own registry read uses, and keeps the snapshot's answer for every desk the snapshot does read.

<!--
bumps:
  skills:
    plot: patch
-->
