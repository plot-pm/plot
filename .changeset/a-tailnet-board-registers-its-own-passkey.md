---
'plot': patch
---

A declared `https://` board origin, such as a `tailscale serve` address, now registers a passkey of its own with an enrolment code that only `http://localhost:<port>` on the board's machine issues; the code works once, for one origin, for 120 s. The passkey store holds one credential per RP id, and a store written by the earlier format reads as the `localhost` credential. A credential verifies only on the origin that registered it. An `http://` or IP origin keeps the `localhost` limit.

<!--
plan: docs/plans/2026-11-29-a-remote-board-names-its-passkey-limit.md
bumps:
  skills:
    plot-board: patch
-->
