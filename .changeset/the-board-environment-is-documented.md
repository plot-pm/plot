---
'plot': minor
---

The `plot-board` skill documents the board's address and access variables (`PORT`, `HOST`, `PLOT_BOARD_ORIGINS`, `PLOT_BOARD_ALLOW_REMOTE_WRITES`, `PLOT_BOARD_MOCK`, `PLOT_REPO_ROOT`, `PLOT_SCRIPTS_DIR`) with their defaults and effects. It states that the board listens on loopback by default and that every process on the machine reaches it, that a non-loopback `HOST` refuses every write route and that `PLOT_BOARD_ALLOW_REMOTE_WRITES` no longer opens them, and that a request with neither `Origin` nor `Sec-Fetch-Site` passes the same-origin check. It describes the routes to another machine, a loopback board behind `tailscale serve` with `PLOT_BOARD_ORIGINS` or an SSH tunnel, and which origin carries a passkey: `http://localhost:<port>`, and a declared `https://` origin after an enrolment code. No behaviour changes.

<!--
bumps:
  skills:
    plot-board: minor
-->
