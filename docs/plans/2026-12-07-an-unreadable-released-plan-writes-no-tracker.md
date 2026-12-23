# An unreadable released plan writes no tracker

> When the released plan's own `plot-plan-meta.sh` line cannot be parsed, the release step runs neither tracker call and its log says so.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #2589
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-07, jwloka, plan-PR #3968 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/an-unreadable-released-plan-writes-no-tracker`
- **Delivered:** 2026-12-07
- **Released:** 2026-12-08, v2.43.0

## Changelog

- A release whose own plan cannot be read no longer runs `plot-issue-status.sh` or `plot-plan-state.sh` for that plan. The release step prints `tracker: skipped — could not read the released plan's issues`, counts the plan as `unreadable`, and closes no issue. Before, the log said every issue stays open while both scripts still ran with no skip list and could close shared issues.

<!-- Board impact: none. The plan format, the template, the helper scripts' interfaces and the docs/plans layout do not change; the change sits in the release step's tracker call, which the board's release and deliver endpoints run. -->

## Motivation

Issue #2589, from the review of PR #2578. Verified on `origin/main` at `4058e7148` on 2026-12-07; the code moved from `deliver.ts` to `packages/board/src/server/entry/release-tracker.ts`, which `deliver.ts:1050` and `release-finish.ts:481` both call.

- `:94-96` reads the released plan through `scripts.planMeta`; a failed read or an unparseable line gives `releasedRecord === null`.
- `:97` then sets `releasedIssues` to `[]`, so `decisions` and `skipFlags` (`:98-100`) are empty.
- `:105-107` prints "every issue this release names stays open".
- `:109` and `:121-130` still run `plot-issue-status.sh` and `plot-plan-state.sh` with no `--skip-issue`. Each script re-reads the plan itself, so where its own read succeeds it writes every issue the plan names, shared issues included, and the summary counts none of them (`closed=0 left-open=0`).

This is the "a read failure looks like an empty set" defect that #2374 fixed for the sibling read, here on the released plan's own read.

## Design

### Approach

- **The decision is a domain rule.** A new pure function in `packages/domain/src/rules/issue-status.ts`, `releaseTrackerPlan(releasedRecord, unfinishedIssues)`, answers `{ run: false, reason: 'unreadable' }` where the record is `null`, and `{ run: true, decisions, skipFlags }` otherwise. `releaseIssueDecisions` keeps its signature.
- **The entry follows the answer.** `tellTrackerAbout` calls the rule after the read at `:94-96`. On `run: false` it prints one truthful line, pushes `unreadable` to `perPlan`, makes no `scripts.awaited` call for that plan, and continues with the next booked plan. The line at `:105-107` is removed, because it described a write that still happened.
- **The count stays honest.** `releaseIssueSummary` receives one `unreadable` outcome for the plan, so the summary line reads `left-open=1 (unreadable=1)` rather than `closed=0 left-open=0`. The issues themselves are unknown, so the plan counts once, not once per issue.
- **Exit code unchanged.** A tracker outcome never sets the caller's exit code (`release-tracker.ts:49-52`), and this change keeps that.

### Open Questions

- [ ] `[question-perplan-word]` Which word goes into `perPlan` for the skipped plan? Recommended: `unreadable`, the reason the sibling read already uses, so a reader of `tracker=` sees one word for one cause.

## Slices

### Skip

- `bug/an-unreadable-released-plan-writes-no-tracker` — `tellTrackerAbout` runs no tracker call for a booked plan whose own meta line does not parse, and says so <!-- builds: releaseTrackerPlan, a domain rule deciding whether the release step writes the tracker --> <!-- tests: failing first: packages/board/test/unit/release-tracker-unreadable.test.ts — a fake `scripts.planMeta` answers a failed read for the booked plan, and the test asserts that `scripts.awaited` is never called with `plot-issue-status.sh` or `plot-plan-state.sh`, that the output names the skip, and that the summary reads one `unreadable`; a second booked plan in the same run still gets both calls. packages/domain/test/issue-status.test.ts covers releaseTrackerPlan for a null record, an unreadable sibling read and a readable record. --> → #3972

## Notes

Created on 2026-12-07 from the triage of #2589 for the sprint plot-proves-axsy-unattended. Docs to update: `skills/plot-release/SKILL.md` step 2's tracker paragraph (around line 498) gains one sentence that an unreadable released plan writes no tracker and counts as `unreadable`; `skills/plot-deliver/SKILL.md` needs no change, because it describes no tracker read.
