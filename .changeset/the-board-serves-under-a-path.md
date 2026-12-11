---
'plot': minor
'@plot-pm/board': minor
---

The board works behind a reverse proxy that serves it under a path and removes that path before it forwards, such as `tailscale serve --set-path /plot http://localhost:7777`. The page takes its base from its own address, so its API calls, its live event stream, the plan, story and design pages and the links between them stay under the path, and `/plot` opens as `/plot/`. Two boards behind one origin keep separate live streams and stored view settings, and register their passkeys under separate user handles. A board at `/` requests and links the same addresses as before. A board moved from `/` to a path starts with default folded rows and Mine, and its registered passkey keeps working. When several boards share one origin, leave `/` unmounted and run a version that serves under a path on every board behind it.

<!--
plan: docs/plans/2026-12-06-the-board-serves-under-a-path.md
bumps:
  skills:
    plot: minor
    plot-board: minor
-->
