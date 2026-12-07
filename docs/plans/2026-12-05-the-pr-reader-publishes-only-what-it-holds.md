# The PR reader publishes only what it holds

> A PR pass publishes its reader state only where a holder check right before the write still names it, and fleetd's merged set asks the plain merged listing at least once an hour and keeps that listing's merged heads across delta ticks, so a merge GitHub search missed reaches fleetd's merged set within the hour instead of 24 h.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #2724, #2739
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/a-pr-pass-that-lost-the-lock-publishes-nothing`
- **Started:** 2026-12-05, Jan Wloka, `bug/the-merged-set-asks-the-plain-listing-hourly`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-07, v2.42.0

## Changelog

- A PR reader that lost the reader lock during a pass no longer overwrites the new holder's published reader state, and skips the recorded-PR pass on that beat.
- On GitHub, fleetd's merged set includes a merged PR that the search index missed within one hour, instead of after the next daily full read, where the PR is among the 500 most recently created merged PRs. The PR index and the board's Delivery tab are unchanged by this (#3910).

<!-- Board impact: the board reads `prError`, `prNextAt` and `prAt` from the reader state (packages/board/src/server/fleet.ts:3026, :3179); after slice 1 those fields are the lock holder's only. The merged set is fleetd's own and not shown. fleetd's tick line gains `merged-set=whole(aged)`. No plan-format, template or docs/plans change. Docs: the `mergedSetWindowFor` TSDoc and the CLAUDE.md paragraph "One consumer reads a complete store plus a host delta" with its AGENTS.md mirror, in slice 2. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05, and on this branch at `c7a75820d`.

- **A pass that lost the lock still publishes.** `fleetPrs` (`packages/fleet/src/shared/fleet-clock.ts:303-335`) runs `refreshPrs` with a `fenceFold` that skips the store write when another process took the lock, and then calls `writeReaderState` (`:324-332`) with no holder check. The fence is read at `packages/fleet/src/shared/pr-refresh.ts:1781`; after it the pass still awaits `refreshForeignPrStore` (`:1785`) and `afterAnswer`, which ask the host, and the lock can move during them. The old holder overwrites the new holder's published state, and a new holder whose `prAt` is still null adopts that state on its next beat (`fleet-clock.ts:314-317`) (#2724). The board shows the old process's error, cadence and read age.
- **A lost-lock beat still spends host calls.** `askRecorded` (`fleet-clock.ts:334`) runs on every won beat and asks up to `RECORDED_PR_ASK_CAP`, 5, `prState` calls (`packages/fleet/src/shared/recorded-pr-refresh.ts:10`, `:123`) before its own fence discards them.
- **#2724's heartbeat findings are settled.** The heartbeat is published on every beat whose election answered, before the `held` return and the gate (`fleet-clock.ts:312`). It is a liveness signal, not a claim to hold the lock, and a `fleetd` heartbeat is what makes a standalone `plot-pr-reader.mjs` exit (CLAUDE.md › The reader lock and its reader-state file). The issue's concern that an old holder stamps the heartbeat is therefore obsolete, and the heartbeat stays unfenced.
- **A missed merge waits for the daily read.** `mergedSetWindowFor` (`packages/domain/src/rules/known-pr.ts:222-229`) answers `delta` for any complete, watermarked store with no age question, and the delta asks `updated:>` the watermark minus `MERGED_DELTA_OVERLAP_MS`, 60 s (`:173`), through `--search` (`skills/plot/scripts/plot-host.sh:4359`). GitHub's search index updates late. A merged PR the store's delta missed, with `updatedAt` more than 60 s below the next watermark, is not asked again until the daily full read (`PR_FULL_READ_MS`, 24 h). Until then fleetd's merged set (`packages/fleet/src/server/entry/registryd-main.ts:1194-1208`, `packages/fleet/src/shared/queue-reading.ts:399`) reads that branch as not merged, and a slice waiting on it holds (#2739).
- **Where the gap matters.** `subjectProofOf` (`queue-reading.ts:400`, `:639`) settles a refless branch from its host merge subject, so a repository that merges with merge commits often settles a missed merge for the queue without the listing. A squash-merge or rebase-merge repository has no such subject. On Bitbucket the delta is a REST query, `updated_on>="<since>"` (`plot-host.sh:1345`), not a search index, so the bound buys nothing there.

## Design

### Approach

- **One holder check before every publish.** `fleetPrs` calls `fenceFold(prLock, key)` (`fleet-clock.ts:373-376`) immediately before `writeReaderState`, on every gate-open path including a pass whose `refreshPrs` threw, and publishes only where it answers this process. `refreshPrs` keeps its signature. The check costs one local file read per gate-open beat.
- **A lost-lock beat skips the recorded-PR pass.** Where that check answers another process, `fleetPrs` skips `askRecorded`. On a gate-closed beat it makes the same check once before `askRecorded`.
- **The heartbeat stays unfenced** (`fleet-clock.ts:312`): it is liveness, published on `held` beats too.
- **The remaining window, named.** `writeReaderState` is a temp file and a rename with no compare-and-swap (`packages/domain/src/adapters/reader-lock/reader-lock-file.ts:483-495`), so a takeover between the holder check and the rename still lets one stale publish through. Its effect is bounded: a new holder adopts a published state only while its own `prAt` is null (`fleet-clock.ts:314-317`), and the stale state holds real host answers from the previous pass.
- **The merged set has an age bound.** `mergedSetWindowFor(held, lastWholeAt, now)` answers `{ kind: 'full', aged: true }` where `lastWholeAt` is null or at least `MERGED_SET_WHOLE_MAX_MS`, 1 hour, before `now`, and keeps its other answers. `lastWholeAt` is the later of fleetd's last whole plain listing and its last aged attempt, held in fleetd's memory and never in the PR index. A fleetd start reads null and asks the plain listing on its first tick.
- **The plain listing's heads last until the next one.** fleetd keeps the merged heads of its last whole plain listing in memory, from an aged read, a store-forced full read or a delta-trouble fallback, and unions them into every delta tick's set until the next whole plain listing replaces them. A merged answer is terminal, so the carried heads are safe in the same way `indexMergedHeads` is. Without the carry, a missed merge would appear for the one tick of the listing and drop out on the next delta tick.
- **A failed aged listing falls back to the delta.** An aged plain listing that fails or answers partial records its attempt time and the tick asks the delta, returning the delta's set with the carried heads; it never returns the failed listing's empty set. So a throttled host gets at most one aged attempt per hour. A store-forced full read (missing, incomplete or other-version store) keeps today's behaviour.
- **The tick line names the scheduled read.** An aged plain listing prints `merged-set=whole(aged)` (`packages/fleet/src/server/entry/registryd.ts:817` renders the kind), distinct from a fallback after a failed delta.
- **Reach and cost.** The plain listing reads the 500 most recently created merged PRs on GitHub (`plot-host.sh:2611`) and 50 on Bitbucket (`registryd-main.ts:1152`); a missed merge of an older-created PR waits for the daily read as today. One aged listing an hour is one `pr-list` call, about 5 GraphQL requests on GitHub against 5000 an hour, and at most 3 requests on Bitbucket, where the bound applies for simplicity and buys nothing.
- **No index write.** Slice 2 corrects fleetd's merged set only. The PR index keeps an OPEN row for a missed merge until `prWindowFor`'s daily full read, and the board shows it open; folding the tick's listing into the store would make a second writer of `foldPrIndex`. That gap is #3910.
- **Docs.** Slice 2 rewrites the `mergedSetWindowFor` TSDoc (`known-pr.ts:196-221`), which states that the rule asks nothing about age and takes no `now`, and adds the age bound and the carried heads to CLAUDE.md › "One consumer reads a complete store plus a host delta" (`CLAUDE.md:521`), regenerating `AGENTS.md` with `./scripts/check-agents-md.sh --write`.

### Open Questions

- [x] `[question-whole-age]` Is one hour the right bound for the plain merged listing? Yes, all three panel jurors agree: it costs about 5 GitHub requests an hour, and a slice waits at most an hour for a merge search missed. A measured search-index delay would replace the guess.

## Slices

### Publish fence

- `bug/a-pr-pass-that-lost-the-lock-publishes-nothing` — `fleetPrs` re-reads the lock's holder immediately before every `writeReaderState` and publishes only where this process still holds it, and skips `askRecorded` on a beat the check answers lost <!-- tests: in packages/fleet/test/unit/fleet-pr-index.test.ts, extending "fences the fold" (:136), tests that fail before the fix: a takeover before the fence leaves lock.readerState('github') as the new holder wrote it; a takeover after a passing fence, during afterAnswer, leaves it the same; a takeover on a pass whose host call throws leaves it the same; a lost-lock beat asks no recorded prState. Guards: a pass that holds the lock still publishes on a gate-open beat; the heartbeat is still written on a held beat. --> → #3922

### Merged-set age

- `bug/the-merged-set-asks-the-plain-listing-hourly` — `mergedSetWindowFor` answers an aged `full` once the last plain merged listing is an hour old or unknown, fleetd keeps that listing's merged heads across delta ticks, a failed aged listing falls back to the delta, and the tick line prints `whole(aged)`; the TSDoc and the CLAUDE.md/AGENTS.md paragraph change with it <!-- builds: MERGED_SET_WHOLE_MAX_MS, the age bound of the merged-set delta --> <!-- tests: known-pr domain tests that fail before the fix: no recorded time answers full aged; a time 61 minutes old answers full aged; a time 59 minutes old answers delta (guard). registryd tick tests that fail before the fix: a merged head absent from the store and the delta and present in the aged plain listing is in the merged set on that tick and on the next delta tick; an aged plain listing that fails returns the delta's set with whole true, and the next tick within the hour asks the delta, not the plain listing; an aged listing prints merged-set=whole(aged). --> → #3937

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Could, both slices, the triage's tier. The two slices touch different files and do not depend on each other. `axsy-integrationlayer` merged its PR #77 with a merge commit (`Merged in feature/connector-none-adapter (pull request #77)`), which the merge subject already settles for the queue, and it is a Bitbucket repository, where the bound buys nothing; slice 2 matters little for this sprint's goal.

**Out of scope, filed as #3910:** the PR index's own delta has the same search gap (`plot-host.sh:4359`), so the store keeps an OPEN row for a missed merge for up to 24 h and the board shows the PR open. The merge memo and the idle pass keep asking `pr-merged` about it under `idleMergeReusable`. This plan writes no index.

**Scope:** #2724's LOW findings (adoption on every beat until the first read, unreported publish failures, a typo) and #2739's LOW findings (the `prIndexRows` comment, the `prList` doc, untested `whole(delta)` branches) stay on the issues.

**Amended 2026-12-05** from the panel `.plot/panels/2026-12-05-the-pr-reader-publishes-only-what-it-holds/panel.md` (unanimous amend: correctness, operator, failure-cost). Applied: one holder re-read before every publish, the skipped recorded-PR pass, the takeover-after-fence test in `fleet-pr-index.test.ts`, and the unfenced heartbeat; the carried merged heads, the delta fallback for a failed aged listing, and tests for both, for no recorded time and for a failed plain listing; the 500/50 limit; `whole(aged)` in the tick line; the TSDoc and CLAUDE.md paragraph in slice 2; the Summary scoped to fleetd's merged set, with the store's gap filed as #3910.
