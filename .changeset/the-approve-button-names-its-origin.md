---
'@plot-pm/board': patch
---

On a board reached through a remote origin, "Approve release", "Hold merges, I am approving now", the to-do list and the passkey settings give one reason: the passkey works only on `http://localhost:<port>` of the board's machine, reached there or through `ssh -L <port>:localhost:<port> <machine>`. The port comes from `GET /api/passkey`. The to-do list no longer counts a release approval as blocking delivery while its button is disabled. `POST /api/passkey/challenge`, `/api/passkey/register` and `/api/release-approve` refuse `origin-not-local` before a challenge is issued or spent.

<!--
plan: docs/plans/2026-11-29-a-remote-board-names-its-passkey-limit.md
bumps:
  skills:
    plot: patch
-->
