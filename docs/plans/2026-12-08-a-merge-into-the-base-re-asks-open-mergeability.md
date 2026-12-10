# A merge into the base re-asks open mergeability

> After the PR pass reads a merge into a base, it re-asks `mergeable` for the open rows into that base for a bounded number of passes, and a merge whose fresh `prState` reads `conflicting` refuses by that name and owes the PR a re-ask, so fleetd's conflict arm sees a conflict within minutes instead of at the next 24 h full read.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #4033
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4039 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/a-merge-into-the-base-re-asks-open-mergeability`
- **Started:** 2026-12-09, Jan Wloka, `bug/a-conflicting-merge-refuses-by-name`
- **Delivered:** 2026-12-09
- **Released:** 2026-12-09, v2.44.0

## Changelog

- The PR index reads a PR's `conflicting` within a few PR passes after a merge into its base, so fleetd's conflict arm starts the fixer for it.
- `plot-ask.mjs merge` and fleetd's merge arm refuse `conflicting` where the host's `prState` reads the PR as conflicting, instead of a `host-refused` merge call.

<!-- Board impact: a PR that conflicts after a merge into its base shows `conflicting` on its row within a few PR passes, not after up to 24 h. A merge refusal can name `conflicting`. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `03356fb92` on 2026-12-08.

- **The conflict arm reads only the index row.** `conflictStep` answers `none('no-conflict')` unless `row.mergeable` is `conflicting` (`packages/domain/src/rules/slice-pr-next.ts:470`). The merge arm holds `conflicting` from the same field (`:585`, `:623`), and otherwise selects the PR for a merge.
- **The delta does not see a base move.** The delta reads rows by the PR's own `updatedAt`. A merge into the base changes a PR's mergeability and not its `updatedAt`, so the row keeps its `mergeable` word until the next full read, up to `PR_FULL_READ_MS`, 24 h (`packages/fleet/src/shared/pr-refresh.ts:373`).
- **The re-ask answers every open PR and folds only a few.** On a delta (`pr-refresh.ts:1589`) the pass re-asks the union of `pendingOpenPrNumbers` (`packages/domain/src/rules/pr-index.ts:297`) and `reviewReaskPrNumbers` (`pr-index.ts:372`), on the schedule `pendingReaskNumbers` gives (`packages/domain/src/rules/pending-reask.ts:22`; limit 5, then once per 300 s). The call is one `pr-list --state open --rich` listing (`pr-refresh.ts:1629`), which carries `mergeable` for every open PR, but the fold skips each row not in the asked set (`:1642`). Neither number list reads `mergeable`.
- **The host's fresh answer is already in the merge controller's hand.** `mergeAt` reads `prState` before it merges, and `prState`'s row carries `mergeable` (`PR_STATE_OF`, `skills/plot/scripts/plot-host.sh:721`; `mergeable_of` maps `CONFLICTING`, `false` and `DIRTY` to `conflicting`, `:714-715`; the `Pr` entity's field, `packages/domain/src/entities/pr.ts:86`). `MergeRefusal` has no conflict reason (`packages/domain/src/workflows/merge.ts:48-73`), so the merge call goes to the host and comes back `host-refused` (`merge.ts:812-814`).
- **A `host-refused` merge teaches the index nothing.** fleetd's merge arm keeps the refused `(PR, head)` pair in memory and skips it (`packages/fleet/src/shared/auto-merge.ts:322`, `:335`); no reader asks the PR's mergeability again.
- **Observed 2026-12-08 (#4033).** PR #4015 (head `62af1da95`) conflicted with main after the day's merges; GitHub answered `mergeable: CONFLICTING`, `mergeStateStatus: DIRTY`. The row in `.git/.plot/state/index/github.json` read `mergeable: "mergeable"`, `updatedAt: 2026-12-08T10:54:57Z`. fleetd's merge arm was refused `host-refused` at 17:23 and at 17:46, and `fleetd.log` shows no conflict-fixer start for #4015. The PR's desk was cut again and `amend` asked the slice's agent to merge `origin/main`.

## Design

### Approach

- **`[decision-base-moved]` A merge the pass reads names the base that moved.** A new rule, `mergeabilityOwedOf(held, answered)` in `rules/pr-index.ts`, compares the stored index with this pass's answered rows and returns each base that gained a MERGED row the store did not hold as MERGED. The pass reads this from answers it already bought, so detecting the move costs no host call. A direct push to a base, with no PR, is not detected; the 24 h full read still corrects those rows.
- **`[decision-owed-rows]` The open rows into a moved base are owed a re-ask for a bounded number of passes.** For each moved base, the open, non-draft rows into that base are owed `MERGEABILITY_REASK_PASSES` re-asks, 3. The owed count lives in the PR pass's in-memory state (`PrState`, `freshPrState` at `pr-refresh.ts:107`), never in the index, like `prPendingReaskStreak` and `prReaskAt`. A new merge into the same base resets the count to 3. A row stops being owed when its count reaches 0, when an answer reads `conflicting`, or when the row is no longer OPEN.
- **`[decision-one-listing]` The owed numbers join the existing re-ask listing.** The pass unions the owed numbers into the re-ask set, so one `pr-list --state open --rich` call answers them with the pending and review numbers. Owed numbers bypass `pendingReaskNumbers`' slow schedule, because their bound is the pass count. For an owed row, the fold writes only the listing's `mergeable` word and leaves the row's other fields to their own rules.
- **`[decision-cost]` The cost per PR pass is at most one listing call, and zero where the re-ask already runs.** While any row is owed, the pass makes one `pr-list --state open --rich` call if the pending and review re-asks did not already ask it this pass. A merge into a base therefore costs at most 3 listing calls over the next 3 passes (`PR_READ_BEAT_MS` 60 s at the base cadence, `packages/domain/src/rules/pr-status.ts:117`), whatever the number of open PRs into that base. On Bitbucket the listing's `mergeable` comes from `bb_fold_mergeable` (`plot-host.sh:2208`), a local `git merge-tree` against `origin/<base>` after one bounded fetch, so the same bound holds and the reading is computed fresh.
- **`[decision-unknown-keeps]` An `unknown` re-ask answer keeps the stored word, and the row stays owed.** GitHub computes mergeability after a base move and answers `UNKNOWN` until it is done. For an owed row, the fold keeps a stored `mergeable` or `conflicting` where the answer is `unknown`, and the count still drops by one. Keeping a stored `conflicting` keeps the conflict hold in place for longer, never shorter, so a stale row cannot end the hold early. Only a host answer of `mergeable` or `conflicting` replaces the word: the index stores the host's answer, never a verdict.
- **`[decision-merge-refuses-conflicting]` `mergeAt` refuses `conflicting` on its fresh `prState`.** `merge` refuses `conflicting` where the `prState` it already reads answers `mergeable: conflicting`, before the pinned merge call. It is a host answer read in this call, not a parse of a refusal message. `unknown` does not refuse, and the host's own merge answer still decides.
- **`[decision-refusal-owes]` A `conflicting` or `host-refused` merge refusal owes the PR a re-ask.** fleetd's merge arm adds the PR number to the PR pass's owed set with a count of 3, through the fleetd process that runs both passes. The index learns the conflict from the next listing's `mergeable` word, through its one writer (`foldPrIndex` in `pr-refresh.ts`), and the merge arm writes nothing to the index. While `plot-pr-reader.mjs` holds the reader lock, no fleetd merge arm runs, so nothing is owed through this path.
- **`[decision-domain-tested]` The rules are pure and unit-tested.** `mergeabilityOwedOf`, the owed-count step (`nextMergeabilityOwed`) and the `unknown`-keeps fold are domain functions over readings; `pr-refresh.ts` and `auto-merge.ts` only wire them. CLAUDE.md's *A Decision Reads The Index* gains one sentence naming the mergeability re-ask and its bound.

### Open Questions

- [ ] `[question-pass-count]` Three passes assumes GitHub finishes its mergeability computation within about three minutes of a base move. Where it takes longer, the row stays at its stored word until the next merge into the base, the next `host-refused` merge, or the 24 h full read. The count may need to be a time bound instead; the logs of the first week can measure how often an owed row ends on `unknown`.
- [ ] `[question-sprint-bases]` A `sprint/*` base moves through merges of slice PRs into it, and the same rule covers it. Whether fleetd's PR pass reads PRs into sprint bases in the same listing on Bitbucket (`--limit 49`) is not settled from the code read for this plan.

## Slices

### Base-move re-ask

- `bug/a-merge-into-the-base-re-asks-open-mergeability` — the PR pass detects a merge into a base from its answered rows, owes the open rows into that base 3 mergeability re-asks in one listing per pass, and keeps a stored word over an `unknown` answer <!-- builds: mergeabilityOwedOf, nextMergeabilityOwed, the unknown-keeps fold, PrState's owed map, the owed numbers in the pr-refresh re-ask, the CLAUDE.md sentence --> <!-- tests: tests that fail before the fix. packages/domain/test/pr-index.test.ts: a store with PR 10 OPEN into main and an answer with PR 11 MERGED into main (stored OPEN) names main as moved and owes 10; a MERGED row the store already held as MERGED names no base; an answer with a merge into sprint/x owes only rows into sprint/x; nextMergeabilityOwed drops a count to 0 after three passes, ends at a conflicting answer, ends where the row is no longer OPEN, and resets to 3 on a new merge into the base; an owed row answered unknown keeps stored conflicting and stored mergeable. packages/fleet/test/unit/pr-store.test.ts: a delta whose answer carries a new MERGED row into main makes the pass ask pr-list --state open --rich once and writes conflicting to the stored OPEN row into main whose listing reads conflicting (fails before: the row keeps mergeable and no re-ask runs); with a pending re-ask in the same pass the call count stays one; an owed row is asked on three passes and not on the fourth --> → TBD → #4045

### Conflicting merge refusal

- `bug/a-conflicting-merge-refuses-by-name` — `mergeAt` refuses `conflicting` on a fresh `prState` that reads conflicting, and fleetd's merge arm owes the PR a re-ask on a `conflicting` or `host-refused` refusal <!-- waits: bug/a-merge-into-the-base-re-asks-open-mergeability --> <!-- builds: the conflicting MergeRefusal in merge, the owed hand-over in auto-merge --> <!-- tests: tests that fail before the fix. packages/domain/test/workflows-merge.test.ts: a prState answer with mergeable conflicting refuses conflicting and makes no pr-merge call (fails before: the pr-merge call runs); mergeable unknown still merges. packages/fleet/test/unit/auto-merge.test.ts: a conflicting refusal and a host-refused refusal each add the PR number to the owed set with count 3 (fails before: the owed set stays empty); a merged PR adds nothing --> → TBD → #4057

## Notes

Created on 2026-12-08 from issue #4033. The sprint file is unchanged.

**Docs to update:** the TSDoc of `merge`, `mergeAt` and the new rules, and one sentence in CLAUDE.md's *A Decision Reads The Index* naming the mergeability re-ask, its 3-pass bound and its one-listing cost.

**Proposed MoSCoW tier:** Should.
