# The Bitbucket review status falls back to the operator account

> Where no dedicated review account is set, `plot-bitbucket-commit-status.mjs` writes the `plot/review` status with the operator's own Bitbucket credential, says so on stderr and marks the description, and the writer check counts that status; `Review identity: separate` restores the strict rule.

## Status

- **State:** Released
- **Type:** feature
- **Sprint:** the-fleet-reads-what-it-delivered
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-12, jwloka, plan-PR #4192 merged
- **Delivered:** 2026-12-12
- **Released:** 2026-12-12, v2.47.0

## Changelog

- On Bitbucket, `plot-host.sh commit-status` writes the `plot/review` status with the operator's own Bitbucket credential (`BB_ACCESS_TOKEN`, else `BB_EMAIL` and `BB_TOKEN`) where no dedicated review account is set. It says so on stderr and ends the status's description with ` (operator account)`. A small team without a second account now gets fleet review.
- `Review identity: separate` in the Plot Config restores the strict rule: the write exits 4 without `BITBUCKET_REVIEW_USER` and `BITBUCKET_REVIEW_APP_PASSWORD`, and the writer check refuses a status written as the operator.
- `BITBUCKET_REVIEW_APP_PASSWORD` also takes an Atlassian API token, with the account's email as `BITBUCKET_REVIEW_USER`.

<!-- Board impact: none on the plan format, the template or the docs/plans layout. The helper scripts change: plot-bitbucket-commit-status.mjs and plot-review-writer.mjs. -->

## Motivation

`plot-bitbucket-commit-status.mjs` needs a dedicated account and exits 4 without one. It never reads the operator's credential. A team without a second Bitbucket account therefore never gets a `plot/review` status, and fleet review never runs on Bitbucket.

## Design

### Approach

- **`[decision-operator-fallback]` The fallback reads the credential the host calls use.** It resolves the credential as `readCredential` in `bitbucket-api.ts` does: `BB_ACCESS_TOKEN` (sent as Bearer), else `BB_EMAIL` and `BB_TOKEN` (sent as Basic), from the environment, then the worktree's `.env`, then the main checkout's. It never reads `bb`'s config or keychain. It runs only where neither `BITBUCKET_REVIEW_*` variable is set; half a pair still refuses.
- **`[decision-never-silent]` The fallback names itself twice.** A stderr line names the variables and their source, never a value. The description gains ` (operator account)`. `bitbucketReview` strips the marker and reports the writer, so `review.ts`, which compares a description it wrote (`run <id>`), reads the description unchanged.
- **`[decision-identity-key]` `Review identity: operator | separate`.** Absent reads `operator`. `separate` makes the write exit 4 without the dedicated pair, and makes `plot-review-writer.mjs bitbucket` answer `review account`, read from `origin/<default>` like `Review app`. `checkedReview` then refuses an operator-marked status as `review-foreign-writer`. Any other word exits 4.
- **`[decision-claimed-writer]` A Bitbucket writer is what the status claims.** Bitbucket keeps no writer, and a description can be forged. The marker keeps the operator's statuses apart from the review account's; it proves nothing. The docs say so.

### Kept behaviour

- A dedicated pair from the environment or `.env` writes as before, with no marker and no notice (`plot-bitbucket-commit-status.mjs`).
- GitHub's `reviewWriter` and `plot-review-writer.mjs` with no argument are unchanged.
- With no `Review identity`, `checkedReview` stays `unchecked` on Bitbucket, as before.

## Slices

### The operator fallback and its opt-out

- `feature/bitbucket-review-writer-falls-back-to-operator` — the operator fallback in `plot-bitbucket-commit-status.mjs`, the `Review identity` key, the claimed writer in `bitbucketReview`, and the docs → #4191 <!-- builds: the operator fallback of plot-bitbucket-commit-status.mjs, the Review identity key, plot-review-writer.mjs bitbucket --> <!-- tests: test/reconcile/host-commit-status.test.mjs (precedence, notice, marker, opt-out, no secret in any output), test/reconcile/review-writer.test.mjs (bitbucket mode), test/reconcile/host-pr-review.test.mjs (two Bitbucket cases expecting writer review account, the operator-marker case), packages/domain/test/bitbucket-pr-reading.test.ts (marker and writer check in both modes), host-shell.test.ts, pr-status.test.ts -->

## Notes

Created 2026-12-12. `Review: pr`: a person records the approval in this file before the merge.

Split from PR #4191 on 2026-12-12 so the plan is approved before its code; taken over by the master agent at jwloka's request.
