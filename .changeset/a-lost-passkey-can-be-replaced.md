---
'@plot-pm/board': patch
---

A declared origin replaces its stored passkey with an enrolment code from http://localhost:<port>, and needs no assertion from the credential a browser lost. Settings on http://localhost:<port> show one Remove button per declared origin that holds a passkey, through the new `POST /api/passkey/remove`.

<!--
plan: docs/plans/2026-12-20-the-board-refuses-what-it-cannot-prove.md
-->
