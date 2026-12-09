---
'plot': minor
---

A person retries a ticket plan run that wrote no plan: `plot-ask.mjs ticket-plan-retry <key>` and `POST /api/ticket-plan-retry` mark the ticket's start record so fleetd's next pass starts one run, and refuse `unattended`, `no-record`, `run-in-flight`, `plan-exists` and `unaskable`. The Delivery tab shows Retry on every `ticket-plan-missing` row, disabled with the refusal's reason.

<!--
plan: docs/plans/2026-12-08-a-sprint-ticket-joins-its-sprint.md
bumps:
  skills:
    plot: minor
-->
