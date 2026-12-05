# Panel: a-throttled-host-keeps-a-claim

Reconciled 2026-12-05. Mechanism: `unanimous amend` (correctness, operator, failure-cost). All three read the plan, issue #2783 and the cited code; correctness and failure-cost each ran `plot-host.sh pr-merged` against a failing host (a 429 stub, a bad token), and both saw it print `unknown` and exit 0.

## What all three found: the plan's cause is not the hole

The plan's motivation is a 429. All three established, two by running it, that a throttled `pr-merged` prints `unknown` and exits 0 (`plot-host.sh:652-661`), which the adapter reads as an answer (`host-shell.ts:448-456`); so an OPEN or MERGED `prState` already refuses through a 429. `failed()` at `release-claim-reader.ts:90` fires only on a spawn failure, a timeout kill, an unrecognised word or exit 4 — real, but rarer than the plan says.

The gap the plan does not name, which two jurors found independently (operator, failure-cost): an answered `unknown` reads as `merged: false` (`release-claim-reader.ts:92-97`). That is where a throttled host actually leaks through, and only the script's second check stops it, at two extra host calls.

## Where they differ

- **Tier.** correctness and failure-cost: Should, not Must, because the hole is rarer than claimed. operator: correct the motivation and reconsider the tier. No juror argues for Must.
- **How far to go.** correctness: the smallest fix — return as soon as `prState` answers OPEN or MERGED and ask `prMerged` only otherwise; no new field. operator: treat an answered `unknown` as "merged question unread" and give the partial-reading refusal its own true wording. failure-cost: both of those, plus a wider hole — fleetd's claim-only release runs exactly when the host is failing, `--claim-only` skips every PR check, and the release deletes the ref with no pin and no lease. It asks the claim-only release to read the PR index first (an OPEN or MERGED row refuses) and the unpinned delete to be filed separately. These differ in scope, not in direction: each later one contains the earlier.

## Agreed

- Two of the four planned tests pass before the fix. The reader test must claim the branch (the fixture's branch is unclaimed, so the decision returns before the PR reading counts) and must stub a real non-zero exit, not a 429 that already answers `unknown`.
- The board's release and loose buttons pass `localEvidence: 'unknown'` and are untouched by the plan; the only caller it changes is fleetd's nothing-done step, seen in its log line (operator). The changelog's "refusal text is unchanged" should change with the new wording.
- The skip it cites is at `plot-dispatch.sh:1687-1716`.

## A shared blind spot

All three reasoned about one release call. None asked how often fleetd's claim-only path runs on this estate or in axsy, or read the fleet logs for a claim it released while a PR was open. failure-cost's wider hole is the one that would cost a branch with a live PR; a measured count of claim-only releases would decide whether it belongs in this plan or the next.

## Required amendments

1. Correct the motivation (the 429 already answers `unknown`) and propose tier Should.
2. Treat an answered `unknown` as unread, and skip the merge question when `prState` already answers OPEN or MERGED.
3. Give the partial-reading refusal its own true wording, and update the changelog line.
4. Fix the tests: claim the branch, stub a real non-zero `pr-merged` exit, and add one for an answered `unknown`.
5. Decide with the person whether the claim-only index check belongs here; file the unpinned, unleased ref delete as its own issue either way.

Verdicts: `correctness.md`, `operator.md`, `failure-cost.md` in this directory.
