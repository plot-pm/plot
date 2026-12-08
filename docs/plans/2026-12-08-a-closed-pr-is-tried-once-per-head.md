# A closed PR is tried once per head

> fleetd's merge pass records a `pr-not-open` refusal like a `host-refused` one, so a PR the host reports merged or closed is tried once per head and not again until its head moves or its row updates.

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #4007
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/a-closed-pr-is-tried-once-per-head`
- **Rounds:** 1

## Changelog

- fleetd's merge pass stops retrying a PR that the host reports as merged or closed. The pass tries it once per head and writes one `failed: pr-not-open` line; a new head or a newer index row makes it a candidate again. Before, one stale OPEN row produced a merge attempt and a run-log line on every pass, 1,079 times on one head.

<!-- Board impact: none. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `ab2bf0ba6` on 2026-12-08.

- **The pass remembers only `host-refused`.** `mergeTick` (`packages/fleet/src/shared/auto-merge.ts:316`) adds a (PR, head) pair to `refused` only where `mergeAt` answers `host-refused`. `mergeAt` answers `pr-not-open` where the host reports the PR unknown, merged or closed (`packages/domain/src/workflows/merge.ts:353`), and `mergeTick` records nothing for it.
- **The row keeps selecting the PR.** The candidate filter at `auto-merge.ts:302-307` reads the index row, which still says OPEN until the PR pass re-reads it. Each pass therefore selects the same PR, calls `mergeAt`, spends host calls, and appends one `failed: pr-not-open` line (`logMergeAttempt`, `:108-128`).
- **Measured in #4007:** 1,079 identical `failed: pr-not-open` lines on one branch and head in this machine's `.plot/logs/run-log.tsv`, and 3,371 failed merge lines in all.

## Design

### Approach

- **`[decision-hold-like-a-comment]` A `pr-not-open` refusal sets a hold keyed on the head and the row's `updatedAt`.** `mergeTick` keeps a `MergeRefusals`-shaped map of `{ head, at }` for `pr-not-open`, where `at` is the row's `updatedAt` at the refusal. A candidate is skipped with `why: 'pr-not-open'` while its head equals the recorded head and its row's `updatedAt` is not newer than `at`, the test `personCommentHolds` already applies to a conversation hold. A reopened PR gets a newer `updatedAt` from the PR pass, and a new push changes the head, so either makes the PR a candidate again.
- **The test that decides the skip is a domain rule.** `notOpenHolds(hold, row)` in `packages/domain/src/rules/merge-not-open.ts` (arrow function, TSDoc) answers whether the hold still covers the row. An unparseable or missing `updatedAt` on either side keeps the hold, because a merge of a closed PR cannot succeed and a retry only spends host calls.
- **Other refusals keep their rules.** `host-refused` stays in `refused` for the daemon's life. `head-moved`, red checks and every other refusal are retried on the next pass as today.
- **The map lives for the daemon's life, as `refused` does.** Nothing is persisted: a restart costs at most one attempt per closed PR.

### Open Questions

- [ ] `[question-index-correction]` Should a `pr-not-open` answer also correct the index row to the host's state? The PR pass owns the index (`pr-refresh.ts` is its one writer), and the hourly open sweep already re-asks dropped OPEN rows, so this plan leaves the index alone.

## Slices

### Not-open hold

- `bug/a-closed-pr-is-tried-once-per-head` — `mergeTick` records a `pr-not-open` refusal per head and `updatedAt`, and skips the PR until either moves <!-- builds: notOpenHolds, the merge pass's not-open hold rule --> <!-- tests: tests that fail before the fix. packages/domain/test/merge-not-open.test.ts: same head and same updatedAt holds; a newer updatedAt or another head releases; an unparseable updatedAt holds. packages/fleet/test/unit/auto-merge.test.ts: a port whose mergeAt answers pr-not-open, three mergeTick passes over the same row: mergeAt is called once (fails before the fix with 3) and the run log holds one failed: pr-not-open line; a fourth pass with a newer updatedAt calls mergeAt again; a pass with a new head calls it again --> → #4015

## Notes

Created on 2026-12-08 from the triage of open issues for sprint `the-fleet-stops-only-where-it-must`. The sprint file is unchanged.

**Proposed MoSCoW tier:** Should.

**Docs to update:** the `mergeTick` TSDoc (`auto-merge.ts:226-250`) names the `pr-not-open` hold beside the `host-refused` set. `docs/automation-spectrum.md` row 8 is unchanged, because the arm's conditions do not change.
