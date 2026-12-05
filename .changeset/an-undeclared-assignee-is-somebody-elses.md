---
'@plot-pm/board': patch
---

«Mine» hides a Jira ticket assigned to a colleague whom `People` does not name. Where the reader declares a `jira:` spelling and an assignee of the same shape (email or `accountId`) does not match it, the ticket answers somebody else's. An assignee of the other shape, and every assignee for a reader with no such spelling, still reads as unknown, because Jira writes the reader's own `accountId` where their profile hides the email.

<!--
plan: docs/plans/2026-12-05-mine-shows-only-the-readers-own-tickets.md
bumps:
  skills: {}
-->
