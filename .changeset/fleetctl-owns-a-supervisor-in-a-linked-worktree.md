---
'plot': patch
---

`plot-fleetctl.sh` reads a loaded supervisor's working directory against the repository, not against one checkout. A job in the main checkout or in any linked worktree of this repository serves this repository for `--status`, `--restart`, `--stop` and the `--start` conflict check, so a fleet started in a linked worktree can be restarted and stopped, and `--status` and `--restart` agree about it. `--status`, `--stop` and `--restart --agents` also run from the worktree the loaded supervisor serves, which the estate check refused. A job in another repository, in a directory that cannot be entered, or with no readable directory is still refused, and a scratch worktree that the supervisor does not serve stays outside the estate.

<!--
bumps:
  skills:
    plot-fleet: patch
-->
