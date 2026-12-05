---
'plot': patch
---

Plot and `bb` can send a Bitbucket workspace or repository access token (`BB_ACCESS_TOKEN`) instead of a user's email and API token. Automation that uses one spends the token's own rate limit, and a spent limit no longer locks its owner out of bitbucket.org. A `Host rate limit` above 800 takes effect for a Bitbucket repository whose clients send an access token.

<!--
plan: docs/plans/2026-11-23-the-bitbucket-client-sends-an-access-token.md
bumps:
  skills:
    plot: patch
-->
