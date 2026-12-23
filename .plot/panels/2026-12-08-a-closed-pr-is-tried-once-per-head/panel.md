# Panel: a-closed-pr-is-tried-once-per-head

Reconciled 2026-12-08. Mechanism: `unanimous amend` (correctness, operator, failure-cost). All three read the plan, issue #4007 and the cited code; operator and failure-cost also counted this machine's `run-log.tsv`. None ran the project's tests.

## What all three found

- **The stated cause holds.** `auto-merge.ts:316` records only `host-refused`; `merge.ts:352-353` answers `pr-not-open`, which nothing records, so the next pass tries the same PR again. correctness notes the plan's line numbers are about 40 off.
- **The hold must end on time, not only on a new head or a newer row (all three).** The plan's rule holds while the head and the row's `updatedAt` are unchanged. Three cases then hold an open, mergeable PR with no end short of a fleetd restart, and nothing reports it after the first log line:
  - `pr-not-open` also covers "unknown to the host" (`merge.ts:353`). `plot-host.sh` reads a network failure with empty output, and a 404, as unknown/`NONE` (`:2358-2360`). One such answer — or a token that loses repository access — holds an idle green PR (correctness, failure-cost).
  - A row with no parseable `updatedAt` is never released by time. `personCommentHolds`, which the plan names as its model, answers the opposite way for a bad time (all three).
  - A reopen the fleet misses is not repaired by the hourly sweep, which writes only MERGED or CLOSED answers (`recorded-pr-refresh.ts:160-172`); the merge then waits for the next full read, up to 24 h (correctness).
  Required: a time limit on the hold (`OPEN_SWEEP_MS`, 1 h, is the bound every juror proposed), or hold only where the host named MERGED or CLOSED — which needs `MergeResult` to carry the host's state, since it carries only `reason` and `detail` today (failure-cost).
- **The saving is smaller than the plan says, and the Motivation must state why (operator, failure-cost).** The 1,079 lines date from 2026-11-08/09; the run log has no `pr-not-open` line after 2026-12-03. The hourly open sweep (`a69425c3a`, 2026-12-07) bounds a stale OPEN row to about 60 attempts. Each removed attempt is one `pr-state` call, one `ls-remote` and one log line.

## Where they add to each other

- operator: **the retries stalled the whole merge arm.** `nextMerge` takes the lowest-numbered candidate and tries one PR per pass (`slice-pr-next.ts:641-647`), so a stale low-numbered PR won every pass: 689 attempts on #3845 over 15 h and 1,087 on #3276 over 18 h, and no other PR was tried in either window. This is the larger defect and the plan does not name it. Required: say so in Motivation, and add a two-row test where the lower PR answers `pr-not-open` and the higher one merges on the next pass.
- correctness: **the plan does not say where the hold lives between passes.** `mergeTick` keeps no state; the map must be created at `registryd-main.ts:3723` and passed through `auto-writes.ts:46` and `runAutoMergePass`. "`MergeRefusals`-shaped" is wrong (`Map<number, string>`); the shape is `ConversationHolds` without `reason`, and it must stay a separate map because the PR pass reads `conversationHolds`.
- operator: on Bitbucket a declined PR cannot be reopened, so only a re-push releases it there; the board shows a held PR as an ordinary open row with no reason.
- failure-cost: the changelog omits that a restart releases the hold, and is false for a row with no `updatedAt`.

## A shared blind spot

All three treated the hold as the fix and asked when it ends. None asked why the merge arm keeps choosing one PR per pass by number: with the hold, a closed PR stops winning, but any other repeatedly refused PR — a refusal the hold does not cover — still starves every PR above it. operator measured the starvation; the plan should decide whether a refused candidate also yields the pass to the next one, so the fix is not only for `pr-not-open`.

## Required amendments

1. Bound the hold by time (`OPEN_SWEEP_MS`), and treat a missing or unparseable `updatedAt` as releasing at that bound; or hold only a host-named MERGED/CLOSED answer and carry that state on `MergeResult`. State the difference from `personCommentHolds`.
2. Name the merge-arm stall in Motivation with operator's figures, add the two-row test, and decide whether a refused candidate yields the pass to the next.
3. Restate the measured cost against current main (the sweep, about 60 attempts per closed PR per hour).
4. Name where the hold map is created and how it reaches `runAutoMergePass`; its shape is `ConversationHolds` without `reason`, kept separate.
5. Correct the changelog: a restart, a new head, a newer row or the time bound releases the hold; on Bitbucket only a re-push or the bound applies.

Verdicts: `correctness.md`, `operator.md`, `failure-cost.md` in this directory.
