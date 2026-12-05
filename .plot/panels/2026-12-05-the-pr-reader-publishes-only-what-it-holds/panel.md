# Panel: the-pr-reader-publishes-only-what-it-holds

Reconciled 2026-12-05. Mechanism: `unanimous amend` (correctness, operator, failure-cost). Every juror read the plan, issues #2724 and #2739 and the cited code with `gh`, `grep` and `sed`; none ran a test.

## Slice 1, the lost-lock publish: all three agree it leaves a window

The plan reuses the fence answer taken at `pr-refresh.ts:1781`. Between that fence and `writeReaderState` the pass still awaits `refreshForeignPrStore` (`:1784`) and `afterAnswer`, each of which asks the host, and the lock can move during them. All three require one holder check (`fenceFold` re-read) immediately before every `writeReaderState`, on every path including a failed pass, and a test in which the lock moves after a passing fence (correctness names the right file: `packages/fleet/test/unit/fleet-pr-index.test.ts:136`; the plan's "fleet-clock tests" do not exist). failure-cost adds that a beat which finds the lock lost should skip the recorded-PR pass, which spends up to five `prState` calls before its own fence, and that the remaining check-then-write window be named rather than claimed closed. correctness adds that the heartbeat stays unfenced on purpose (`fleet-clock.ts:312`) and the plan should say so.

## Slice 2, the hourly full listing: the three see three different gaps

- **failure-cost: the fix does not hold.** It records when the plain listing ran, not which merges it found; the next delta tick rebuilds the merged set from the delta and the store, and the store lacks the merge too, so a missed merge appears for one tick an hour and drops out again (`registryd-main.ts:1206-1207`, `queue-reading.ts:396`). The planned test passes on that. Required: keep the last whole listing's merged heads and union them into every delta tick until the next listing.
- **failure-cost: a failed forced listing empties the set.** Today a failed full listing empties the tick's merged set (`:1198`, `:1162-1168`), holding slices and multiplying per-branch host calls; under throttling it could repeat every tick. Required: fall back to the delta on failure and record the attempt.
- **operator and correctness: it fixes the queue, not what the person sees.** The PR index's own delta has the same search gap (`plot-host.sh:4359`), so the store keeps an OPEN row for a missed merge until the daily read and the board shows the PR open. Folding the tick's listing into the store would add a second index writer, so the right answer is a separate issue (or a slice) for the store, and a Summary that promises the hour only for the queue.

These are not a disagreement about the verdict; they are three gaps in one slice, and failure-cost's first one means the slice as written does not deliver its own promise.

## Agreed, smaller

- One hour is the right bound (all three). Cost: about 5 GraphQL requests an hour on GitHub; on Bitbucket at most 1-3 against 800, and it buys little there because Bitbucket's updated query has no search delay (operator, failure-cost).
- Rewrite `mergedSetWindowFor`'s doc (`known-pr.ts:197-215`) and the CLAUDE.md paragraph on the merged-set consumer, both of which say the rule asks nothing about age.
- Say what a fleetd restart does (no recorded time means a full listing), print the scheduled full read under its own name in the tick line, and name the plain listing's 500/50 newest-created limit.

## A shared blind spot

All three reasoned about GitHub's search gap and Bitbucket's budget; none asked whether the defect is reachable at all on the repositories this sprint targets. operator notes that a merge commit's subject already settles a branch for the wave gate, so the full hold mainly hits squash- and rebase-merge repositories. Whether `axsy-integrationlayer` merges with merge commits (its PR #77 did: `Merged in feature/connector-none-adapter (pull request #77)`) decides how much of slice 2 matters for this sprint's goal; on that evidence it matters little there, which argues for keeping the plan at Could.

## Required amendments

1. Slice 1: one holder re-read immediately before every `writeReaderState`; skip the recorded-PR pass on a lost-lock beat; a takeover-after-fence test in `fleet-pr-index.test.ts`; say the heartbeat stays unfenced.
2. Slice 2: keep the last whole listing's merged heads across delta ticks; fall back to the delta on a failed forced listing; tests for both, for no recorded time and for a failed plain listing.
3. Scope the Summary's "within the hour" to fleetd's merged set, and file the store-side gap as its own issue.
4. Update `mergedSetWindowFor`'s doc, the CLAUDE.md paragraph and the tick line.

Verdicts: `correctness.md`, `operator.md`, `failure-cost.md` in this directory.
