# The board shows a review while it runs

> While `plot-review` runs on a PR's head, the Delivery tab shows `review running` on that PR's row and a working reviewer row naming the PR, read from the review's run lock and fleetd's in-flight record rather than from the PR index alone.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #4023
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4024 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/the-board-shows-a-review-while-it-runs`
- **Started:** 2026-12-08, Jan Wloka, `bug/review-locks-read-as-reviewer-runs`
- **Delivered:** 2026-12-08
- **Released:** 2026-12-09, v2.44.0

## Changelog

- The Delivery tab shows `review running` on a PR's row while a review runs on the PR's current head, also where the PR index has not yet read the `pending` status.
- The Fleet section shows a working reviewer row for every live review run, including a run that fleetd did not start.

<!-- Board impact: a Work items row and a You row of an open PR show `review running` while a review holds the head's run lock; the Fleet section gains a reviewer row for a review that fleetd did not start. The server reads the review run locks under `<common git dir>/plot/state/reviews/`. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `68fb855d8` on 2026-12-08.

- **The row's review word reads the PR index only.** `reviewOf` (`packages/board/src/app/lib/agent-rows/delivery-readings.ts:241`) maps the row's `plotReview` to the item's `pr.review`, and `REVIEW_WORD` (`packages/domain/src/rules/delivery-work-columns.ts:44-45`) prints `review running` only for `pending`. `plotReview` comes from the PR index, which re-asks a row's review only on the PR pass's beat (`reviewReaskPrNumbers`, `packages/domain/src/rules/pr-index.ts:372`; beat floor `PR_READ_BEAT_MS = 60_000`, `packages/domain/src/rules/pr-status.ts:117`).
- **A review is short against that beat.** `plot-review` writes `pending` with `run <id>` (`packages/board/src/server/entry/review.ts:383`) before it writes the diff file (`:491`), and the verdict file at the end. Measured 2026-12-08 over the 200 newest reviews in this clone's `<common git dir>/plot/state/reviews/` (2026-12-02 to 2026-12-08), the time from the `.diff` file's mtime to the `.md` file's mtime: median 116 s, 25th percentile 87 s, 75th percentile 152 s, maximum 281 s, and 6 under 10 s. The `pending` window is somewhat longer, because `pending` is written before the diff. One or two PR passes fall inside that window, and a pass delayed by the host's rate budget can miss it entirely; the operator observed rows going from `review not asked` straight to `review passed`.
- **The local records already know a review runs.** `plot-review` holds an exclusive run lock at `<common git dir>/plot/state/reviews/<pr>-<sha>.lock`, one line `<pid>\t<run id>` (`review.ts:457`, `:471`, removed at `:543`). fleetd reads it through `reviewLockPath` and `reviewLockHolder` (`packages/fleet/src/shared/auto-review.ts:196`, `:395`). fleetd also records each run it starts in `.plot/state/review-in-flight.json` (`packages/domain/src/rules/review-run.ts:1`).
- **The board reads only the fleetd record, and only for the Fleet section.** `readRoleRuns` (`packages/board/src/server/fleet.ts:8888`) passes `readReviewRuns` to `roleRuns` (`packages/domain/src/rules/agent-roles.ts:95-100`), which yields a reviewer run per live `review-in-flight.json` entry; `mapReadings` (`delivery-readings.ts:476-486`) turns it into a running agent acting on the PR's item. A run started outside fleetd, such as a person's `plot-review <pr>`, writes no in-flight entry and so has no reviewer row. No reading feeds a live run into the item's `pr.review`, so the row keeps the index's word while the reviewer row exists.

## Design

### Approach

- **`[decision-lock-is-the-reading]` The board server reads the run locks as a reading.** The server lists `<common git dir>/plot/state/reviews/*.lock`, decodes each with the lock's existing format (`reviewLockPid`), probes the pid, and takes the lock file's mtime as the start. It passes each live lock as a `ReviewRead` to `roleRuns`, beside the `review-in-flight.json` entries. The read sits in an adapter beside `readReviewRuns`; no controller spawns.
- **`[decision-one-run-per-head]` A head has one reviewer run.** `roleRuns` merges a lock and an in-flight entry with the same PR and head into one run, keeping the earlier start, so a fleetd-started run does not show twice. A run with no in-flight entry still shows. The run carries its head (`head`) in the payload so the item rule can compare it.
- **`[decision-domain-review-word]` A domain rule decides the item's review outcome.** `liveReviewOf(index, runs, headSha)` in `packages/domain/src/rules/` (arrow function, TSDoc) answers `pending` where a live reviewer run names the PR's current head and the index reads `none` or `pending`; otherwise it answers the index's word. A finished verdict in the index (`passed`, `high`) wins over a lock, because the lock is removed after the status write and a stale read of a removed lock must not turn a verdict back into `review running`. The mapper calls it for the open PR of every item; `REVIEW_WORD` is unchanged.
- **`[decision-not-a-decision]` Nothing here decides a lifecycle step.** The readings feed a view word and a Fleet row only. "A Decision Reads The Index" governs decisions; the review arm, the merge arm and `reviewPr`'s own re-ask are unchanged and keep reading the index and the host.

### Open Questions

- [ ] `[question-observed-row]` `roleRuns` already yields a reviewer row for a fleetd-started run, yet the operator reported no reviewer row. This plan cannot tell from the code whether those runs were started outside fleetd, whether the board's poll missed a run of under two minutes, or whether the row did not render. The first slice's implementer reproduces one fleetd-started review against a running board and states which it was in the PR.
- [ ] `[question-release-review]` The release review also runs `plot-review` and holds the same lock. This plan shows it like any other review run; a person may want the release review named as such on its row.

## Slices

### Live review word

- `bug/the-board-shows-a-review-while-it-runs` — `liveReviewOf` decides the item's review outcome from the index and the live reviewer runs, and the mapper uses it for every open PR item <!-- builds: liveReviewOf, the item's review outcome from a live run --> <!-- tests: tests that fail before the fix. packages/domain/test/live-review.test.ts: index none with a live run on the current head answers pending; index none with a live run on another head answers none; index passed with a live run on the head answers passed; index high answers high. packages/board/test/unit/delivery-readings.test.ts: an open PR row with plotReview absent and a reviewer role run naming the same PR and head maps to pr.review pending, and workItemCells prints review running (fails before the fix: review not asked) --> → TBD → #4028

### Review lock reading

- `bug/review-locks-read-as-reviewer-runs` — the board server reads the review run locks into `roleRuns`, merged with the in-flight entries by PR and head <!-- builds: the review lock reader, roleRuns merging locks with in-flight entries --> <!-- tests: tests that fail before the fix. packages/domain/test/agent-roles.test.ts: a live lock read with no in-flight entry yields one reviewer run with the lock's PR, head and start (fails before the fix: no run, the reading has no lock input); a lock and an in-flight entry on the same PR and head yield one run with the earlier start; a lock whose pid does not answer yields none. packages/board/test/unit/role-runs-read.test.ts: a lock file `<pr>-<sha>.lock` holding a live pid under a temporary common dir appears in readRoleRuns as a reviewer run for that PR (fails before the fix: absent) --> → TBD → #4029

## Notes

Created on 2026-12-08 from issue #4023. The sprint file is unchanged.

**Order:** the two slices are independent. The first fixes the row word for fleetd-started runs; the second adds runs that fleetd did not start.

**Docs to update:** the TSDoc of `roleRuns` and of `RoleRunSchema` names the lock as a second source; `docs/automation-spectrum.md` is unchanged.

**Proposed MoSCoW tier:** Could.
