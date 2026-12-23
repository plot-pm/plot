# The pending re-ask costs one call per interval

> When fleetd's PR pass re-asks a pending or failing PR, it folds and stamps every pending number from the one answer, so all spent PRs share one schedule and the slow re-ask costs at most one open-PR listing per `PR_PENDING_REASK_SLOW_MS` in total.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #2605
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/the-pending-re-ask-costs-one-call-per-interval`
- **Delivered:** 2026-12-07
- **Released:** 2026-12-08, v2.43.0

## Changelog

- fleetd's re-ask of pending and failing PRs costs at most one extra open-PR listing per 5 minutes once their fast re-asks are spent, however many such PRs are open. Before, each PR kept its own 5-minute schedule, and five or more pending PRs added about one listing to every PR pass.

<!-- Board impact: none on rendering. A pending PR's checks colour may refresh on the shared 5-minute schedule rather than its own. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `4058e7148` on 2026-12-07.

- **The stamp covers only the asked numbers.** `pr-refresh.ts:1616-1619` selects `askable`: numbers whose streak is under `PR_PENDING_REASK_LIMIT` (5) or whose last re-ask is at least `PR_PENDING_REASK_SLOW_MS` (300 000 ms) old. `:1622` stamps `prReaskAt` for `askable` only.
- **The answer holds every open PR, and the fold keeps only the asked ones.** The re-ask is one `pr-list --state open --rich` call (`:1625-1630`), and the fold skips any number not in `askable` (`:1636-1638`). PRs that became pending at different times therefore keep separate schedules: two such PRs cost two calls per 5 minutes, and five or more cost about one extra call on every delta.
- **No end point.** Since #2586 removed the `Checks wait` cutoff, a PR that stays `failing` (an abandoned draft with red CI) is re-asked for as long as it is open.

## Design

### Approach

- **`[decision-one-schedule]` A rule selects the numbers, and a fired re-ask covers them all.** `pendingReaskNumbers` (`packages/domain/src/rules/pending-reask.ts`, arrow function, TSDoc) takes the pending numbers, the streak per number, the last re-ask time per number and `now`, and answers the numbers to ask: empty where no number is due by today's test, and every pending number where at least one is. The constants `PR_PENDING_REASK_LIMIT` and `PR_PENDING_REASK_SLOW_MS` move with it.
- **The pass folds and stamps what it asked.** `pr-refresh.ts` asks the rule, stamps `prReaskAt` for every number it answers, and folds every one of those numbers from the listing, with the streak update unchanged per number. A number under its fast-streak limit still makes the pass fire on every delta, as today; that cost ends after 5 answers without progress.
- **The bound, stated.** Once every pending number has spent its streak, the re-ask fires at most once per `PR_PENDING_REASK_SLOW_MS`, because a fire stamps all of them at one time.

### Open Questions

- [ ] `[question-failing-end]` Does a `failing` row also need an end point, such as no slow re-ask after `PR_FULL_READ_MS` without progress? With one shared schedule the cost is one call per 5 minutes in total, so this plan adds none.

## Slices

### Shared schedule

- `bug/the-pending-re-ask-costs-one-call-per-interval` — `pendingReaskNumbers` answers every pending number when one is due, and the PR pass stamps and folds all of them <!-- builds: pendingReaskNumbers, the pending re-ask selection rule --> <!-- tests: tests that fail before the fix. packages/domain/test/pending-reask.test.ts: two spent numbers stamped 150 s apart, at a time when only the older one is due, answer both; none due answers empty. packages/fleet/test/unit/pr-store.test.ts: two PRs pending with spent streaks and prReaskAt 150 s apart, deltas every 60 s for 10 minutes, count the open --rich re-ask calls: at most 2 (fails before the fix with 4), and both rows carry the answer's checks after the first re-ask --> → #3980

## Notes

Created on 2026-12-07 from the triage of open issues for sprint `plot-proves-axsy-unattended`. Intended sprint: `plot-proves-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should. A Bitbucket run counts requests against a smaller window than GitHub's, and an uncounted listing per delta spends it.

**Docs to update:** the doc comments on `PR_PENDING_REASK_LIMIT` and `PR_PENDING_REASK_SLOW_MS` (`pr-refresh.ts:264-310`) state the total bound. `docs/plans/2026-10-24-the-pr-index-keeps-checks-pending.md` is history and is not edited.

**Scope:** #2605 holds one MEDIUM and four LOW findings on PR #2586. Only the MEDIUM is planned; the LOW findings stay on the issue.
