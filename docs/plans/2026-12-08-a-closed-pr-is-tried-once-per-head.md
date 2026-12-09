# A closed PR is tried once per head

> fleetd's merge pass records a `pr-not-open` refusal like a `host-refused` one, so a PR the host reports merged, closed or unknown is tried once per head and not again until its head moves, its row updates or one hour passes.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #4007
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/a-closed-pr-is-tried-once-per-head`
- **Rounds:** 1
- **Delivered:** 2026-12-08
- **Released:** 2026-12-09, v2.44.0

## Changelog

- fleetd's merge pass stops retrying a PR that the host reports as merged, closed or unknown, and the next PR merges in the meantime. The pass tries such a PR once and writes one `failed: pr-not-open` line. A new head, a newer index row, one hour after the refusal, or a fleetd restart makes it a candidate again; on Bitbucket, where a declined PR cannot be reopened, only a new head, the hour or a restart applies. Before, a stale OPEN row with the lowest number won every pass: 689 attempts on #3845 over 15 h, with no other PR tried in that window.

<!-- Board impact: none. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `ab2bf0ba6` on 2026-12-08.

- **The pass remembers only `host-refused`.** `mergeTick` (`packages/fleet/src/shared/auto-merge.ts:316`) adds a (PR, head) pair to `refused` only where `mergeAt` answers `host-refused`. `mergeAt` answers `pr-not-open` where the host reports the PR unknown, merged or closed (`packages/domain/src/workflows/merge.ts:353`), and `mergeTick` records nothing for it.
- **The row keeps selecting the PR.** The candidate filter at `auto-merge.ts:302-307` reads the index row, which still says OPEN until the PR pass re-reads it. Each pass therefore selects the same PR, calls `mergeAt`, spends host calls, and appends one `failed: pr-not-open` line (`logMergeAttempt`, `:108-128`).
- **Measured in #4007:** 1,079 identical `failed: pr-not-open` lines on one branch and head in this machine's `.plot/logs/run-log.tsv`, and 3,371 failed merge lines in all. Those lines date from 2026-11-08 and 2026-11-09; the run log holds no `pr-not-open` line after 2026-12-03.
- **The retries stalled the whole merge arm.** `nextMerge` picks the lowest-numbered candidate and the pass tries one PR (`packages/domain/src/rules/slice-pr-next.ts:641-647`), so a stale low-numbered row won every pass: 689 attempts on #3845 over 15 h and 1,087 on #3276 over 18 h, and no other PR was tried in either window. This is the larger defect.
- **The cost on current `main` is smaller.** The hourly open sweep (`a69425c3a`, 2026-12-07) re-asks a dropped OPEN row and writes its MERGED or CLOSED answer, so a stale OPEN row now lasts about one hour: about 60 attempts per closed PR, each one `pr-state` call, one `ls-remote` and one log line. The stall above still holds for that hour.

## Design

### Approach

- **`[decision-hold-like-a-comment]` A `pr-not-open` refusal sets a hold keyed on the head, the row's `updatedAt` and the time of the refusal.** The hold is `{ head, at, since }`: `at` is the row's `updatedAt` at the refusal, empty where the row carried none, and `since` is the pass's time. A candidate is skipped with `why: 'pr-not-open'` while its head equals the recorded head, its row's `updatedAt` is not newer than `at`, and fewer than `OPEN_SWEEP_MS` (1 h, `rules/open-sweep.ts`) have passed since `since`. A new push changes the head, and a reopened PR gets a newer `updatedAt` from the PR pass; either makes the PR a candidate again.
- **`[decision-time-bound]` The hold ends after `OPEN_SWEEP_MS` whatever the row says.** `pr-not-open` also covers a PR the host reports as unknown (`merge.ts:353`), and `plot-host.sh` reads a network failure or a 404 as unknown. A hold with no time limit would then keep an open, mergeable PR from merging until a restart. A reopen the fleet misses is not repaired by the open sweep either, which writes only MERGED or CLOSED answers (`recorded-pr-refresh.ts:160-172`). The bound caps the cost of a wrong hold at one hour, and a closed PR costs one attempt per hour. The plan bounds the hold rather than holding only a host-named MERGED or CLOSED answer: that alternative needs `MergeResult` to carry the host's state, a change to `merge.ts`, which this slice leaves unchanged.
- **The test that decides the skip is a domain rule.** `notOpenHolds(hold, row, now)` in `packages/domain/src/rules/merge-not-open.ts` (arrow function, TSDoc) answers whether the hold still covers the row. An unparseable or missing `updatedAt` on either side keeps the hold until the time bound. This is the opposite of `personCommentHolds`, where such a time covers nothing: a retry there may find a reply, while a merge of a PR that is not open cannot succeed, and the bound releases the hold where the answer was a failed read. A `since` that is not a finite number covers nothing.
- **`[decision-map-owner]` The hold map is created once per daemon at `registryd-main.ts`, beside `conversationHolds`.** `fleetAutoWrites` (`auto-writes.ts`) takes it as its last parameter and passes it to `runAutoMergePass`, which passes it to `mergeTick`, each as an optional trailing parameter. Its type is `NotOpenHolds = Map<number, NotOpenHold>`, the shape of `ConversationHolds` without `reason` and with `since`. It is a separate map, because the PR pass reads `conversationHolds`.
- **`[decision-no-yield]` A refused candidate does not yield the pass to the next candidate.** The pass still calls `mergeAt` for one PR. The hold makes a not-open PR leave the candidate list, so the next pass tries the next PR, as `host-refused` already does. The other refusals (`head-moved`, red checks, a moved tip, a stale reading) read state that the next pass reads afresh, and one `mergeAt` per pass is what bounds the merge arm's host calls. A refusal that repeats with no change on the same PR can still hold back every PR above it; that case needs its own measurement and its own plan.
- **The board shows a held PR as an ordinary open row.** The `none` step carries `why: 'pr-not-open'`, and no view reads it. A Bitbucket PR that was declined cannot be reopened, so there only a new head, the time bound or a restart releases the hold.
- **Other refusals keep their rules.** `host-refused` stays in `refused` for the daemon's life. `head-moved`, red checks and every other refusal are retried on the next pass as today.
- **The map lives for the daemon's life, as `refused` does.** Nothing is persisted: a restart releases every hold and costs at most one attempt per closed PR.

### Open Questions

- [ ] `[question-index-correction]` Should a `pr-not-open` answer also correct the index row to the host's state? The PR pass owns the index (`pr-refresh.ts` is its one writer), and the hourly open sweep already re-asks dropped OPEN rows, so this plan leaves the index alone.

## Slices

### Not-open hold

- `bug/a-closed-pr-is-tried-once-per-head` — `mergeTick` records a `pr-not-open` refusal per head and `updatedAt`, and skips the PR until either moves <!-- builds: notOpenHolds, the merge pass's not-open hold rule --> <!-- tests: tests that fail before the fix. packages/domain/test/merge-not-open.test.ts: same head and same updatedAt holds; a newer updatedAt or another head releases; an unparseable updatedAt holds inside the bound; OPEN_SWEEP_MS after the refusal releases, also for a missing or unparseable updatedAt; a since that is not finite releases. packages/fleet/test/unit/auto-merge.test.ts: a port whose mergeAt answers pr-not-open, three mergeTick passes over the same row: mergeAt is called once (fails before the fix with 3) and the run log holds one failed: pr-not-open line; a fourth pass with a newer updatedAt calls mergeAt again; a pass with a new head calls it again; a hold OPEN_SWEEP_MS old calls it again, with and without updatedAt; two rows, the lower answering pr-not-open: the next pass merges the higher one; a head-moved refusal sets no hold --> → #4015

## Notes

Created on 2026-12-08 from the triage of open issues for sprint `the-fleet-stops-only-where-it-must`. The sprint file is unchanged.

**Proposed MoSCoW tier:** Should.

**Docs to update:** the `mergeTick` TSDoc (`auto-merge.ts:226-250`) names the `pr-not-open` hold beside the `host-refused` set. `docs/automation-spectrum.md` row 8 is unchanged, because the arm's conditions do not change.
