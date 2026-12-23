# The merged set reads the fresh store

> The merged-set read of fleetd's tick asks the host for a delta every tick although the PR pass folded the same delta a minute earlier, the tick line names neither the store's `complete` value nor the window nor the request count, and a Bitbucket store of a large repository may never read `complete: true`.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-review-findings-close
- **Issue:** #4099
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-10, jwloka, plan-PR #4102 merged
- **Started:** 2026-12-10, Jan Wloka, `bug/the-merged-set-read-names-its-window`
- **Started:** 2026-12-10, Jan Wloka, `bug/the-merged-set-reads-the-fresh-store`
- **Started:** 2026-12-10, Jan Wloka, `bug/a-large-bitbucket-store-narrows-the-merged-set`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-11, v2.46.0

## Changelog

- The tick line names the merged-set read's path, the store's `complete` value, the delta window and the number of host requests the read spent.
- The tick takes the store's MERGED rows with no host call while the store's `at` is younger than one PR-pass interval, and keeps the hourly whole listing and the carried heads.
- A full PR read that stops at its row limit keeps the stored rows past the cut and stores `complete: false` with `truncated: true`, and the PR pass and the merged-set delta licence narrow against such a store, so a repository with more than 1000 pull requests narrows against its store.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board payload does not carry the merged-set read; the tick line and the `A Decision Reads The Index` paragraph change. -->

## Motivation

Issue #4099 records the 2026-12-09 Bitbucket run: fleetd made 237 `pr-list --state merged` windowed calls in one hour, against about 61 expected, which is about 4 per tick. The tick line cannot tell which cause produced them.

Verified on `origin/main` at `da754c37d` on 2026-12-10:

- **The merged-set read is `mergedBranches` in `packages/fleet/src/server/entry/registryd-main.ts`** (`:1157` to `:1253`). It asks `mergedSetWindowFor` (`packages/domain/src/rules/known-pr.ts:258`), which answers `full` on a missing store, a missing watermark or `complete: false` (`:261`), `full` with `aged: true` once the last whole plain listing is `MERGED_SET_WHOLE_MAX_MS` (`:223`, 1 h) old, and `delta` otherwise. `watermarkOf` is in `packages/domain/src/rules/pr-index.ts:23`, not in `known-pr.ts`: the issue cites the wrong file for it.
- **The delta spends more than one request per tick when the window holds 50 rows.** On Bitbucket `limit` is 50 (`registryd-main.ts:1171`). A delta answer with `answer.rows.length === limit` falls through to `full()` in the same tick (`:1246`), so a window of 50 or more merged PRs costs the delta's pages plus a whole plain listing. A watermark that lags the newest merge widens the window the same way.
- **Four tick-line values exist today and none names the cause.** `mergedSetOf` (`packages/fleet/src/shared/queue-reading.ts:615`) prints `whole`, `whole(delta)`, `whole(aged)`, `partial(<kind>)` or `unaskable(<kind>)`. A plain listing taken because the store is missing, incomplete or has no watermark prints a bare `whole`, the same word as a first read. The request count is `tally.calls` and the tick line does not print it for this read.
- **The bash walk is the Bitbucket cost.** `bb_window_listing` (`skills/plot/scripts/plot-host.sh:1375`) reads every page of `pagelen=50` and refuses a short window, so one delta is one request per 50 matches. `bb_state_listing` (`:1476`) stops at a row limit, so a whole `--state all --limit 1000` read ends on a limit stop and not on a page with no `next`.
- **The PR pass already folds the same delta.** `writePrStore` (`packages/fleet/src/shared/pr-refresh.ts:1309`) writes the store about one `PR_REFRESH_MS` (60 s) before the tick reads it, and `at` is the fold's time (`pr-index.ts:175`). The tick reads the store and then asks the host about the same window.
- **`complete` follows `wholenessAfter`** (`pr-index.ts:268`): a `whole` fold sets it, a `partial` fold clears it, a delta keeps it. Whether a Bitbucket whole read of a repository with more than 1000 pull requests is folded as `whole` or `partial` is not read from code in this plan; the issue says it never reaches `complete: true`, and slice one prints the value so the claim is measured.

`CLAUDE.md` licenses this consumer in the paragraph *One consumer reads a complete store plus a host delta as its merged listing*. That paragraph names the delta and the hourly whole listing and says nothing about the store's age or about a store whose whole read hit a limit.

## Design

### Approach

- **`[decision-tick-line-names-cause]` The tick line names the merged-set read's path, the store's state and the spend.** `MergedListing` gains `path` (`delta`, `aged`, `store`, `plain`), `storeComplete` (`true`, `false` or `none`), `since` (the delta window's stamp, or absent) and `requests` (the calls the read made, from `tally.calls`). `MergedSetState` carries them to `tickLine`, which prints `merged-set=whole(delta) store=complete since=2026-12-09T10:00:00Z req=1`. `plain` splits today's bare `whole` into a reason: `plain(no-store)`, `plain(incomplete)`, `plain(no-watermark)` and `plain(delta-full)` for a delta answer that reached the row limit. Every field is present on every tick that read a merged set, and absent where none was read, the rule the other queue fields follow. Slice one lands this alone so the next run names the cause before slice two changes behaviour.
- **`[decision-fresh-store-answers]` The tick takes the store's MERGED rows with no host call while the store's `at` is younger than one PR-pass interval.** `mergedSetWindowFor` gains a third answer, `{ kind: 'store' }`, for a store that is `complete`, has a watermark, and whose `at` is less than `PR_REFRESH_MS` plus the PR pass's own cost bound before `now`. The caller passes both times; the rule reads no clock. The tick's merged set is then the store's MERGED heads (`indexMergedHeads`) plus the carried heads, with `whole: true` and `kind: 'store'`. The interval is the PR pass's actual interval for the backend (`prRefreshMsFor`, which stretches under cost), not the constant, so a slowed pass does not leave the tick reading an old store as fresh.
- **`[decision-aged-and-carried-stay]` The hourly whole plain listing and the carried-heads union stay as they are.** A fresh store licenses skipping the delta and nothing else: `window.aged` still forces the plain listing once an hour and on the first tick after a start, because the host's search index updates late and a delta, folded by the PR pass or asked by the tick, misses a merged PR whose `updatedAt` lies below the next watermark. The tick reads `lastWholeAt` before the freshness test, so an aged listing wins over a fresh store.
- **`[decision-index-never-says-no]` The index never says no, and a fresh store changes nothing about that.** A branch absent from the store's MERGED rows and the carried heads reads *not merged per this read*, which holds its slice or sends it to the per-branch `queuedHasLanded` question before a hand-over and starts, releases or deletes nothing. A store older than the interval, a missing, unparseable or other-version store, and a `complete: false` store each keep today's path.
- **`[decision-limit-stop-is-bounded]` A full read that stopped at its row limit is not stored as whole, and a store it left is bounded.** `writePrStore` passes `limited` to `foldPrIndex` where the answer is `whole` and the adapter's completeness word for the asked state is not `whole` while the answer returned rows (`fullReadLimited`). Such a fold keeps every held row the read did not list, writes `complete: false` and `truncated: true`, and still advances `wholeAt`; a delta keeps `truncated`, a partial fold removes it, and a whole read that saw every row removes it. `PR_INDEX_VERSION` moves to 10. `prWindowFor` narrows against a truncated store like a whole one until its full read is due. `mergedSetWindowFor` accepts a truncated store where it holds at least as many non-draft MERGED rows as the plain listing asks (50 on Bitbucket, 500 otherwise), because those rows cover every PR the plain listing covers. The licence stays terminal-only: it supplies `pr: 'MERGED'` and never `pr: 'none'`.
- **`[decision-claude-md-paragraph]` The `CLAUDE.md` paragraph *One consumer reads a complete store plus a host delta as its merged listing* changes in the slice that changes behaviour, and `./scripts/check-agents-md.sh --write` regenerates `AGENTS.md` in the same commit.** Slice two adds the fresh-store answer and the tick-line fields to the paragraph; slice three adds the bounded store.

### Open Questions

- [ ] `[question-which-cause]` Slice one prints the cause and no behaviour changes. If the next Bitbucket run shows `plain(delta-full)` as the common path, the 50-row limit is the main cost and `limit` on the delta call needs its own fix beyond this plan. Recommendation: ship slice one first and read one hour of tick lines before approving slice two or three.
- [ ] `[question-truncated-field]` `truncated` on the index changes the store's version and every reader's decode. Alternative: derive it with no new field, from `complete: false`, a recorded `wholeAt` and at least 50 MERGED rows. That reads a store that is partial because a host state failed as bounded. Recommendation: the explicit field.
- [ ] `[question-fresh-interval]` The freshness bound is one `prRefreshMsFor` interval. Alternative: half of it, which halves the saving and the staleness. Recommendation: one interval, since a merged PR the store lacks is caught by the next PR pass within that interval and by the hourly listing at the latest.
- [ ] `[question-github]` GitHub's tick asks the same delta and gets the same fresh-store answer. The Bitbucket repository is where the cost was measured. Recommendation: the rule is backend-blind and applies to both; slice two's test covers both backend words.

## Slices

### The tick line names the merged-set cause

- `bug/the-merged-set-read-names-its-window` — `MergedListing` and `MergedSetState` carry the path, the store's `complete`, the delta window and the request count, and `tickLine` prints them <!-- builds: MergedListing.path, storeComplete, since and requests in queue-reading.ts, the same fields on MergedSetState in queue.ts, mergedBranches in registryd-main.ts setting them on every path, the merged-set clause of tickLine in registryd.ts --> <!-- tests: tests that fail before the change. packages/fleet/test/unit/registryd-tick.test.ts: a delta tick over a complete store prints merged-set=whole(delta) store=complete, the stored watermark minus the overlap as since, and req=1 (fails before: no store, since or req field); a store with complete false prints plain(incomplete) and req equal to the plain call's count; a missing store prints plain(no-store); a delta answer with exactly limit rows prints plain(delta-full) and req=2; an aged tick prints whole(aged) with req=1; a tick that read no merged set prints none of the fields. packages/fleet/test/unit/registryd-main.test.ts: mergedBranches counts one request for a delta and two for a delta that reached the limit --> → TBD → #4114

### A fresh store answers the merged set

- `bug/the-merged-set-reads-the-fresh-store` — `mergedSetWindowFor` answers `store` while the store's `at` is younger than one PR-pass interval, and the tick takes the store's MERGED rows with no host call <!-- builds: the store answer of mergedSetWindowFor in known-pr.ts with a now and a maximum age, the store branch of mergedBranches in registryd-main.ts, the CLAUDE.md paragraph One consumer reads a complete store plus a host delta, AGENTS.md regenerated --> <!-- tests: tests that fail before the change. packages/domain/test/known-pr.test.ts: a complete store with a watermark and an at 30 s before now answers kind store (fails before: delta); the same store with an at 61 s before now answers delta; a store 30 s old with lastWholeAt 3600 s before now answers full with aged true; a store 30 s old with complete false answers full; a missing store answers full. packages/fleet/test/unit/registryd-main.test.ts: a tick over a complete store 30 s old makes no host call, answers whole with kind store and holds the store's merged heads plus the carried heads; the next tick over the same store 70 s old asks one delta; an aged tick over a fresh store asks the plain listing; a branch absent from the store reads not merged and the answer carries no pr none. packages/fleet/test/unit/registryd-tick.test.ts: the tick line prints whole(store) and req=0 --> → TBD → #4117

### A large Bitbucket store narrows the merged set

- `bug/a-large-bitbucket-store-narrows-the-merged-set` — a full read that stopped at its row limit keeps the stored rows past the cut and writes `complete: false` with `truncated: true`, the PR pass narrows against such a store, and the merged-set delta licence accepts it once it holds as many MERGED rows as the plain listing asks <!-- builds: PrIndex.truncated and PR_INDEX_VERSION 10 in entities/pr-index.ts, fullReadLimited and the limited whole fold in foldPrIndex, the truncated branch of prWindowFor in rules/pr-index.ts, the truncated branch and minMerged of mergedSetWindowFor in known-pr.ts, writePrStore passing limited from the adapter's completeness word in pr-refresh.ts, mergedBranches passing its limit in registryd-main.ts, the CLAUDE.md paragraph, AGENTS.md regenerated --> <!-- tests: tests that fail before the change. packages/domain/test/pr-index.test.ts: a capped whole fold keeps the held rows and writes complete false, truncated true and wholeAt; a whole fold that read every page writes no truncated field; a delta keeps it; a partial fold clears it; the field round-trips; prWindowFor answers delta over a fresh truncated store and whole once its full read is due; fullReadLimited. packages/domain/test/known-pr.test.ts: a truncated store with 50 MERGED rows answers delta; 49 answers full; complete false with no truncated field answers full; no watermark answers full; the aged and store answers. packages/fleet/test/unit/pr-store.test.ts: a full read whose page is possibly truncated keeps the older rows and stores truncated. packages/fleet/test/unit/registryd-main.test.ts: a Bitbucket tick over a truncated store with 50 merged rows asks one delta and no plain listing, a branch absent from both reads not merged, and 49 rows ask the plain listing --> → TBD → #4141

## Notes

Created on 2026-12-10 from issue #4099. The sprint file is unchanged. The plan names no operator and no client repository; the measurement is the 2026-12-09 Bitbucket run in the issue.

The design direction of the request is kept in all three parts. One adjustment: part three needs a change to the index schema (`[question-truncated-field]`), because the store as written cannot tell a limit stop from a partial answer, and `complete: false` covers both.

**Docs to update:** the `CLAUDE.md` paragraph *One consumer reads a complete store plus a host delta as its merged listing* (slices two and three), `AGENTS.md` through `./scripts/check-agents-md.sh --write`, and the TSDoc of `mergedSetWindowFor` and `MergedSetState`.

**Proposed MoSCoW tier:** Should.
