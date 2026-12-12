---
'plot': minor
---

On Bitbucket, the `plot/review` status falls back to the operator's own Bitbucket credential (`BB_ACCESS_TOKEN`, else `BB_EMAIL` and `BB_TOKEN`) where no dedicated review account is set, so a team without a second account gets fleet review. The write says so on stderr and ends the status's description with ` (operator account)`, and the writer check counts that status. `Review identity: separate` in the Plot Config restores the strict rule: the write exits 4 without `BITBUCKET_REVIEW_USER` and `BITBUCKET_REVIEW_APP_PASSWORD`, and an operator-marked status is refused as `review-foreign-writer`. `BITBUCKET_REVIEW_APP_PASSWORD` also takes an Atlassian API token with the account's email.

<!--
plan: docs/plans/2026-12-12-bitbucket-review-writer-falls-back-to-operator.md
bumps:
  skills:
    plot: minor
-->
