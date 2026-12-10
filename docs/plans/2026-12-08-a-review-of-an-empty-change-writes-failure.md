# A review of an empty change writes failure

> `plot-review` runs no reviewer on a PR whose change against its merge base touches no file, or only `PLOT-BLOCKED` markers, and writes `plot/review: failure` naming `empty-change` on that head, so the merge gate cannot pass a PR that delivers nothing.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #1833
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/a-review-of-an-empty-change-writes-failure`
- **Delivered:** 2026-12-08
- **Released:** 2026-12-09, v2.44.0

## Changelog

- `plot-review` no longer writes `success` on a pull request that changes no file. Where the change against the merge base touches no file, or only `PLOT-BLOCKED` markers, it starts no reviewer, writes `plot/review: failure` with the reason `empty-change`, and exits 3; a later push that changes files is reviewed as usual.

<!-- Board impact: none on rendering. A claim-only PR shows a failing plot/review status instead of a passing one. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `ab2bf0ba6` on 2026-12-08. #1833 tracks nine members; this plan covers only its item #1817, which was closed in favour of #1833 and still reproduces.

- **The prompt says "(none)" and the run goes on.** `reviewRequestBlock` (`packages/domain/src/rules/review-verdict.ts:101`) writes `- (none)` where the file list is empty. `review.ts` (`packages/board/src/server/entry/review.ts:452-469`) reads the change, builds the request and starts the reviewer with no check on `change.files`; `grep` over `review.ts`, `review-verdict.ts` and `review-run.ts` finds no empty-change refusal.
- **A reviewer of nothing finds nothing.** With no file there is no finding, so `finishReview` writes `success` with "no HIGH findings" (`review.ts:607`). That is what happened on PR #1816 on 2026-10-16: it held only its claim commit, received `plot/review: success`, and merged as a squash commit that changes no file, so the slice it stood for reads as merged and was never built.
- **The status is the merge gate.** fleetd's merge arm needs `plot/review` success on the head (`docs/automation-spectrum.md` row 8), so `success` on an empty change lets a PR that delivers nothing pass.

## Design

### Approach

- **`[decision-rule]` A domain rule decides whether a change is reviewable.** `emptyChange(files)` in `packages/domain/src/rules/review-verdict.ts` (arrow function, TSDoc) answers true where the list is empty, or every path is a marker by `isBlockedMarker` (`rules/claim-only-slice.ts:13`), the test `carriedWorkOf` already applies to a merged branch. A claim commit is empty, so a claim-only PR has no file.
- **`[decision-failure-not-silence]` The run writes `failure`, not nothing.** #1817 asks for no status. `review.ts` writes `pending` (`markPending`, `:438`) before it can read the change in the review worktree, so returning without a status would leave `pending` on the head. `failure` with the description `empty-change: PR #<n> changes no file` ends the review of that head, blocks the merge, and is not replaced by a later run at the same head (`review.ts:373`). A new head that changes files gets a new review.
- **The check sits after the change is read and before the reviewer starts.** No agent runs, no findings comment is posted, and the run exits `EXIT.refused` (3) with one line naming `empty-change`.

### Open Questions

- [ ] `[question-ready-step]` #1817 also asks that the slice PR step refuse to mark a claim-only PR ready. `openSlicePr` already reports a `marker-only` notice (`rules/slice-pr.ts:360`) and `markReadyDecision` (`rules/mark-ready.ts:43`) reads no file list. This plan leaves that half on the issue: once review writes `failure`, a ready claim-only PR cannot merge through the gate.

## Slices

### Empty-change refusal

- `bug/a-review-of-an-empty-change-writes-failure` — `emptyChange` reads the change's file list, and `plot-review` writes `failure` naming `empty-change` with no reviewer run where it answers true <!-- builds: emptyChange, the review's empty-change rule --> <!-- tests: tests that fail before the fix. packages/domain/test/review-verdict.test.ts: emptyChange([]) and emptyChange(['PLOT-BLOCKED.md']) answer true; a list with one source file answers false. packages/board/test/unit/review.test.ts: a readChange stub answering files [] and an empty diff: the agent run is never started, the host receives one commitStatus with state failure and a description naming empty-change, and the outcome code is 3 (fails before the fix: the agent runs and success is written) --> → #4014

## Notes

Created on 2026-12-08 from the triage of open issues for sprint `the-fleet-stops-only-where-it-must`. The sprint file is unchanged.

**Proposed MoSCoW tier:** Should.

**Docs to update:** the module doc of `review.ts` (`:44-75`) names the `empty-change` failure; the TSDoc of `reviewRequestBlock` no longer needs the "(none)" case explained; `docs/automation-spectrum.md` row 8 is unchanged.

**Scope:** only #1817 of #1833 is planned. The issue's other eight members (#1706, #1710, #1727, #1799, #1806, #1808, #1811, #1814) and the findings in its comments stay open on #1833.
