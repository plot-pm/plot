# An open row the open listing drops is asked by number

> Once an hour the PR index's writer lists the host's open PRs without a search window, asks the host by number about every stored OPEN row that listing no longer holds, and folds only a terminal answer, so a merge the delta search missed leaves the index and the board within about one hour instead of 24 h.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #3910
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-07, jwloka, plan-PR #3996 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/an-open-row-the-open-listing-drops-is-asked-by-number`
- **Delivered:** 2026-12-07
- **Released:** 2026-12-08, v2.43.0

## Changelog

- A merged or closed PR that the PR index's delta search missed no longer shows as open on the board for up to 24 h: the index's writer finds it within about one hour on GitHub and Bitbucket and stores the host's terminal answer (#3910).

<!-- Board impact: no plan-format, template, helper-script or docs/plans change. The board's Delivery tab reads the PR index and the reader's in-memory maps; after the slice a missed merge leaves its OPEN placement within about one hour, through the same `applyPrMaps` the recorded-PR pass already calls. No new field in the store, so `PR_INDEX_VERSION` stays 9. Docs: CLAUDE.md › "Only a terminal answer is read from the index" and its AGENTS.md mirror, in the slice. -->

## Motivation

Verified on `origin/main` at `1a37fdf35` on 2026-12-07.

- **The delta has no overlap and asks a search index.** `prWindowFor` (`packages/domain/src/rules/pr-index.ts:484`) answers `since: held.watermark` with no overlap, and `refreshPrs` (`packages/fleet/src/shared/pr-refresh.ts:1456`) sends it as `--since`, which GitHub receives as `--search "updated:>$since"` (`skills/plot/scripts/plot-host.sh:4359`) on both the open half and the terminal half. GitHub's search index updates late. The watermark is the newest stored `updatedAt` (`watermarkOf`, `pr-index.ts:23`), so once a later PR's update is indexed, the watermark passes a merge the search had not yet indexed, and no later delta asks about it.
- **The fold keeps what a delta did not see.** `foldPrIndex` (`pr-index.ts:146`) keeps every held row on a `delta`, so the missed PR's row stays OPEN until the next whole read replaces the store.
- **The whole read is daily, and it can slip.** A full read falls due after `PR_FULL_READ_MS`, 24 h (`pr-refresh.ts:373`). A full read that fails stands the next one down for `PR_FULL_READ_GRACE_MS`, 1 h (`pr-refresh.ts:389`), so each failed full read adds an hour to the 24 h.
- **What the stale row costs.** The board's Delivery tab shows the PR as open. `indexSettledMergedHeads` (`packages/domain/src/rules/known-pr.ts:84`) does not settle a head that has an OPEN row, so the merge memo and the idle pass ask `pr-merged` about the branch; the merge arm can select the row and pay a refused `mergeAt`.
- **The existing re-asks do not reach it.** `pendingOpenPrNumbers` and `reviewReaskPrNumbers` (`pr-index.ts:372`) select OPEN rows by their checks and review fields, and the listing they trigger (`pr-refresh.ts:1629`) drops a number absent from its answer with "Nothing to merge" (`:1672`). A merged PR whose stored checks read green and whose review is settled is asked by neither. The recorded-PR pass (`packages/fleet/src/shared/recorded-pr-refresh.ts:103`) asks only numbers the index holds no row for.
- **fleetd's merged set is fixed and the store is not.** The Released plan `the-pr-reader-publishes-only-what-it-holds` gave fleetd an hourly plain merged listing (`MERGED_SET_WHOLE_MAX_MS`, `known-pr.ts:223`) whose heads fleetd keeps in memory only (`carriedHeads`, `packages/fleet/src/server/entry/registryd-main.ts:1194`). Its panel split the store's gap off as this issue.
- **Measured 2026-12-07 on this repository.** The store (`.plot/state/index/github.json`, `v: 9`, `complete: true`) held 1023 rows, 9 of them OPEN; `gh pr list --state open` listed the same 9 plus one PR opened after the store's `at`. No stale row existed at that moment, so the defect is not measured here as a rate.

## Design

### Approach

- **An hourly open sweep, in the recorded-PR pass.** `refreshRecordedPrs` already runs on every PR beat that holds the reader lock, in both writers (fleetd and `plot-pr-reader.mjs`, `fleet-clock.ts:341`), asks `prState` by number under a cap and a per-number hold, and folds through `writePrStore` as a `delta` behind `fenceFold`. The sweep adds a second source of numbers to that pass. Where `OPEN_SWEEP_MS`, 1 h, has passed since the world's last sweep (or none is recorded), the pass asks one `prListing({ state: 'open', limit: PR_LIMIT })` with no `since` and no `rich`. A listing with no `since` reads the host's PR list, not its search index, so it carries no search delay.
- **The vanished numbers, as a domain rule.** `vanishedOpenNumbers(held, listing)` in `packages/domain/src/rules/open-sweep.ts` answers the numbers of stored rows with `state: 'OPEN'` (draft included) that the listing does not hold. It answers them only where the listing reads `answer: 'answered'` and `complete.open === 'whole'`, or where it reads `answer: 'answered'` with no rows and no refusal (see `[decision-empty-listing]`). Every other listing answers none. `openSweepDue(lastAt, now)` answers the cadence. Both are arrow functions with no port and no clock.
- **Only a terminal answer is written.** Each vanished number is asked `prState(number)` without checks. A `MERGED` or `CLOSED` answer for that number is folded through `storeRow` with the held row as its predecessor, so `withHeldVerdicts` keeps the head's stored verdicts. An `OPEN` answer, a `null` answer, a failed answer and a thrown call write nothing, and the row stays OPEN until the next sweep or the daily full read. Absence from the open listing alone writes nothing, so the index never says no.
- **Shared cap and hold.** Vanished numbers and recorded numbers share `RECORDED_PR_ASK_CAP`, 5 per pass, vanished numbers first, because a wrong OPEN row is on screen while a missing row is only absent. A vanished number takes a hold of `OPEN_SWEEP_MS` in the world's `nextAt`, so an unanswered number is asked at most once per sweep. The sweep's time is stamped before the listing call, so a failed listing waits an hour, as the merged set's aged listing does.
- **The pass's gates stay.** The sweep asks nothing where the backend is unread, where a host back-off or the issue gate's `backoffUntil` holds this connector and account, or where the index holds no store. It does not depend on `named()`: plans that cannot be read skip the recorded numbers and not the sweep.
- **One writer.** The fold goes through `writePrStore`, so `pr-refresh.ts` stays the only caller of `foldPrIndex`, and `one-pr-index-writer.test.ts` holds that unchanged. The sweep's time lives in the world's memory, never in the store: a restarted writer sweeps on its first held beat.
- **The bound.** A merge the delta missed leaves the index at most `OPEN_SWEEP_MS` plus one PR beat after it merged, while the host answers the sweep and at most 5 vanished numbers are due; each further 5 add one beat, and each failed sweep adds one hour. The daily full read stays the backstop. On GitHub the bound covers a PR of any age, because the stored row names the number; the open listing's `PR_LIMIT`, 1000, applies only to how many PRs are open.
- **Cost per hour.** GitHub: one plain open listing, one GraphQL request per 100 open PRs (one request at this repository's 10), plus one `prState` request per vanished row, normally none; against 5000 GraphQL points an hour. Bitbucket: one request per 50 open PRs, plus one per vanished row. Bitbucket's delta is a REST query, `updated_on>="<since>"` (`plot-host.sh:1345`), which has no search delay and is inclusive, so the sweep finds a vanished row there rarely and costs about one request an hour. The sweep is not added to `PR_REQUESTS_PER_REFRESH`, for the reason that table gives for the pending re-ask: it does not run on every refresh.

**Rejected alternatives.**

- **(a) An overlap on the index's delta.** An overlap catches only a merge whose indexing delay is shorter than the overlap, and GitHub states no bound on that delay; the issue and the panel measured none. It also re-asks every rich row updated inside the overlap on every delta, once a minute. The sweep's bound does not depend on the delay.
- **(b) Re-ask every OPEN row older than the delta window.** This asks `prState` for every open PR once an hour: 9 to 10 requests an hour on this repository, and one per open PR on a Bitbucket estate, to find a row that is normally absent. Asking only the rows the open listing dropped spends one listing request instead.
- **(c) Fold fleetd's hourly merged listing into the store.** `carriedHeads` lives in fleetd's memory, and fleetd's tick runs outside the reader-lock beat and its `fenceFold`. A board's `plot-pr-reader.mjs` writes the index whenever fleetd is stopped and has no such listing, so the fix would hold only while fleetd runs, and it would add a second, unfenced path to the fold. The listing is also limited to the 500 most recently created merged PRs and holds no `CLOSED` row.

### Open Questions

- [x] `[decision-empty-listing]` GitHub's listing never reads `whole` for an empty answer (`wordOf`, `packages/domain/src/adapters/host/github-pr-listing.ts:242-245`, requires `prs.length > 0`). Without an exception, a repository whose last open PR merged unseen would keep that row OPEN for 24 h, the case this plan exists for. Decision: an `answered` listing with no rows and no refusal makes every stored OPEN row a vanished number. This is safe because the sweep writes only a terminal `prState` answer, and the cap and hold bound the cost.
- [x] `[decision-one-hour]` `OPEN_SWEEP_MS` is 1 h, the value of `MERGED_SET_WHOLE_MAX_MS`, so the board and fleetd's merged set see a missed merge within the same bound. It is a separate constant because it bounds a different reader.
- [ ] `[question-reuse-reask-listing]` The pending re-ask asks a rich open listing on some deltas (`pr-refresh.ts:1629`). Reusing its answer for the sweep would save one request an hour where it ran, and would couple two passes that run in different functions. The plan does not reuse it; a reviewer may ask for it.

## Slices

### Open sweep

- `bug/an-open-row-the-open-listing-drops-is-asked-by-number` — the recorded-PR pass sweeps the open listing hourly and folds a terminal answer for each stored OPEN row the listing dropped. builds: vanishedOpenNumbers and the open sweep in refreshRecordedPrs → #4000

  Failing-first tests, by file:

  - `packages/domain/test/open-sweep.test.ts` (new): a stored OPEN row absent from a whole open listing is named; a row the listing holds is not; a stored draft OPEN row is named the same way; a stored MERGED or CLOSED row is never named; a `partial`, `failed` or `possibly-truncated` listing names nothing; an `answered` listing with no rows and no refusal names every stored OPEN row; a null store names nothing; `openSweepDue` answers due for no recorded sweep, not due at 59 min and due at 60 min.
  - `packages/fleet/test/unit/recorded-pr-refresh.test.ts`: a stored OPEN row the open listing no longer holds is asked by number, and a MERGED answer replaces it in the store and the served maps, keeping every other row and `complete`; a CLOSED answer does the same; an OPEN, null, failed or thrown answer writes nothing and the row stays OPEN; a second pass within the hour asks no open listing; a failed listing asks no number and waits the hour; the sweep runs where `named()` answers null; a back-off on this connector and account asks nothing; a fence answering `false` writes nothing; vanished numbers come before recorded numbers under the shared cap of 5.
  - `packages/fleet/test/unit/recorded-pr-wiring.test.ts`: both compositions (fleetd in `registryd-main.ts:3745` and `pr-reader.ts:256`) hand `fleetPrs` a world whose sweep is enabled.
  - `packages/fleet/test/unit/one-pr-index-writer.test.ts` passes unchanged.

  Docs, in the same branch: append to CLAUDE.md › "Only a terminal answer is read from the index" (`CLAUDE.md:517`) one sentence naming the sweep, for example: "The index's writer also lists the host's open PRs without a window at most once per `OPEN_SWEEP_MS`, 1 h, and asks `prState` by number about each stored OPEN row that listing dropped; it writes only a `MERGED` or `CLOSED` answer, and absence from the listing writes nothing." Then run `./scripts/check-agents-md.sh --write`. Add a changeset for `plot` with the Changelog line above.

## Notes

- Split off by the panel on `the-pr-reader-publishes-only-what-it-holds` (`.plot/panels/2026-12-05-the-pr-reader-publishes-only-what-it-holds/panel.md`, operator and correctness verdicts), which ruled out folding fleetd's listing into the store.
- The issue's "mainly affects squash- and rebase-merge repositories" holds for the queue, where a merge commit's subject settles the branch (`subjectProofOf`). It does not hold for the index: the board, the merge memo and the merge arm read the OPEN row whatever the merge strategy.
