Position: amend

## 1. Stated cause against current main

The cause matches `a5f0a25bf`. `mergeTick` records only `host-refused` (`packages/fleet/src/shared/auto-merge.ts:316`) and skips only `refused` and `conversationHolds` pairs in the candidate filter (`auto-merge.ts:302-307`). `merge` answers `pr-not-open` for a null or non-OPEN host answer (`packages/domain/src/workflows/merge.ts:352-353`). `logMergeAttempt` (`auto-merge.ts:110-128`) writes one `failed: pr-not-open` line per attempt.

The counts hold on this machine. `.git/.plot/state/run-log.tsv` has 1,079 `failed: pr-not-open` lines for PR #3276 at `de2854eb` (2026-11-08T23:14Z to 2026-11-09T17:38Z), 674 for #3845 at `98526540` (2026-12-02T17:00Z to 2026-12-03T08:05Z), 1,972 `pr-not-open` lines over 7 heads in all, and 3,388 failed `merge` lines in all (the plan says 3,371; the log has grown since).

The plan misses the larger operator effect. `nextMerge` picks the lowest-numbered `merge` candidate and the pass tries one PR (`packages/domain/src/rules/slice-pr-next.ts:641-647`). A stale OPEN row with a low number therefore wins every pass. In the #3845 window the run log holds 689 merge attempts and every one names #3845; in the #3276 window it holds 1,087 and every one names #3276. The merge arm tried no other PR for 15 h and 18 h. The cost was a stalled factory, not only host calls and log lines.

The measurements predate the hourly open sweep. `4a264d826` (2026-12-07) added `OPEN_SWEEP_MS` = 1 h (`packages/domain/src/rules/open-sweep.ts:5`, `packages/fleet/src/shared/recorded-pr-refresh.ts:101-105`), which folds a `MERGED` or `CLOSED` answer for a stored OPEN row that the open listing dropped. On current main a stale row lives about one hour, not 15 h. The plan names the sweep only under Open Questions; the Motivation must say that 1,079 is a pre-sweep figure and that the residual cost is up to one hour of a stalled merge arm per stale PR.

## 2. Slice and failing-first tests

The slice fixes what it claims. A candidate filtered to `none` before `nextMerge` lets the next candidate win in the same pass, the shape `conversationHolds` already uses at `auto-merge.ts:305`.

The listed tests fail before the fix: three passes over a row whose `mergeAt` answers `pr-not-open` call it three times today, and once after. The new-head and newer-`updatedAt` passes pin the release.

The tests do not pin the stall fix. Add one `auto-merge.test.ts` case: two mergeable rows, the lower number answering `pr-not-open`; on the second pass `mergeAt` is called for the higher number. That case fails before the fix (the lower number is asked again) and is the outcome the operator needs.

## 3. What the change can destroy, hide or stall

It destroys nothing: the map is in memory, and a restart clears it at the cost of one attempt per stale PR.

It can stall one case. `notOpenHolds` keeps the hold on an unparseable or missing `updatedAt`, the opposite of `personCommentHolds` (`packages/domain/src/rules/person-comment.ts`), which covers nothing on a bad time. A PR that is reopened while its row carries no parseable `updatedAt` stays skipped until its head moves or fleetd restarts. The decision is defensible, because a row the sweep has not corrected is the common case, but the plan must name this case and its recovery (a push, or a fleetd restart) so an operator can act on it.

A reopen on GitHub moves the PR's `updatedAt`, so the PR pass releases the hold with no intervention. Bitbucket Cloud cannot reopen a declined PR, so on the Bitbucket/Jenkins repository the reopen case does not arise; a re-push into an open PR changes the head and releases the hold there.

## 4. What a person and the fleet see

The run log keeps one true `failed: pr-not-open` line per head, with the host's state in the refusal detail. That is enough to see why the PR did not merge.

After the skip, the step reads `none` with `why: 'pr-not-open'`, and nothing writes it to a log or the board. Until the sweep corrects the row (up to one hour), the board shows the PR as an open row the fleet does not act on. That is the same as the `host-refused` and `human-comment` skips today, and it is not false, but the plan says nothing about it. One sentence under Design must state what the board shows for a skipped row.

No log line becomes false. The changelog line is accurate apart from its 1,079 figure, which needs the pre-sweep qualifier.

## 5. What the plan must add before the slice lands

Add the merge-arm stall to Motivation: the lowest-number pick made one stale row block every other fleet merge, with the two windows above as evidence.

Add the pre-sweep qualifier: the measurements are from before `4a264d826`, and on current main the hold bounds about one hour per stale PR.

Add the two-row test from point 2.

Name the missing-`updatedAt` case in Design with its recovery (push or restart), and state that it differs from `personCommentHolds` on purpose.

State what the board shows for a skipped row while the index still reads OPEN.
