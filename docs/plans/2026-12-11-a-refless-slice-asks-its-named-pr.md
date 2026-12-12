# A refless slice asks its named PR

> A slice whose branch ref the host deleted at merge reads `open` when the PR listing is complete and omits the branch, although the slice line names `→ #N` and the host reports #N as MERGED; the walk asks the host for that PR number before it settles on `open`, and dispatch offers the slice no more.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #4142
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4160 merged
- **Started:** 2026-12-11, Jan Wloka, `bug/a-refless-slice-asks-its-named-pr`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-12, v2.47.0

## Changelog

- A native slice line that names `→ #N` and has no remote ref asks the host for PR #N when no merge subject, no named commit, no index row and no listing row settles the branch. A `MERGED` answer reads the slice `merged`.
- A squash-merged slice on Bitbucket reads `merged` and its next slice heading reads `eligible`. `plot-dispatch.sh --dry-run` no longer offers the merged slice.
- An unanswered or `OPEN` answer changes nothing: the slice reads as before, and the walk never reads `merged` from silence.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. A card whose slice PR was squash-merged moves from `open` to `merged` and its wave completes. -->

## Motivation

Issue #4142 reports a Bitbucket repository that normally merges with a merge commit. One slice PR was squash-merged and its slice line named `→ #N`. `plot-fleet-scan.sh` then read the slice `open`, its heading `eligible` and the next heading `blocked` with `merge_detect=pr-merge host=ok`, for over half an hour, while `plot-host.sh` answered the same PR as `MERGED` with a `mergedAt`. `plot-dispatch.sh --dry-run` offered the merged slice again. The workaround is `→ commit <sha>` on the slice line.

Verified on `origin/main` at `ca979a6b9` on 2026-12-11 by reading the code. No live Bitbucket host was asked. No merged PR since 2026-12-10 and no open plan covers it: `docs/plans/active/` and the open plan PRs (#3994, #4110) name neither the walk's refless read nor `→ #N`.

- **The merge subject lookup cannot see a squash.** `refs-git.ts:1195` walks `git log <ref> --merges`, so a squash commit with one parent is never listed, whatever its subject says. `mergedBySubject` therefore finds nothing for the branch, and `mergeSubjectFound` stays false.
- **The listing omits a branch with no ref.** On Bitbucket a listing is read per tracked branch (`bb_branch_query`, `plot-host.sh:60-68`; `--branch` over `Refs.listBranches(true)` in `scan-walk.ts:318-324`), and the host deleted the squashed branch's ref, so no `--branch` names it. `foldPulseListing` still marks the listing `.list-complete`.
- **A complete listing answers `none` without asking.** `prFor` returns `none` where `listed && prListComplete` (`plan-walk-branches.ts:358-359`), and `askedPrFor` skips the host call in that case unless `PLOT_SCAN_ASK_ALWAYS=1` (`:373-377`, `scan-walk.ts:339`). The case in `plan-walk-branches.test.ts:459` pins the skip.
- **`branchState` reads `none` as `open`.** With no ref, no subject and a reachable host, `branchState` answers `open` (`rules/branch-state.ts:323`). A refless `OPEN` row from a stale carried listing reads the same.
- **The slice line names the PR and the walk ignores it for a native branch.** `PlanRecordBranch.line` holds the verbatim line (`ports/plan-store.ts:121`), and `REFERENCE` in `rules/cross-repo-reference.ts:45` parses `→ #N`. Only a foreign slice uses the number (`foreignPrFor`, `plan-walk-branches.ts:489-499`).
- **Dispatch asks only the scan.** `plot-dispatch.sh` takes eligibility from `plot-fleet-scan.sh` (header, line 170), so the scan's `open` reaches `--dry-run` and `--start`.

CLAUDE.md "One Answer To Did This Land" fixes the rule: the host's `mergedAt` decides, never ancestry and never `state`. The merged answer for a named PR is the host's, asked by number.

## Design

### Approach

- **`[decision-named-pr]` A rule reads the PR number a native slice line names.** `slicePrNumber(line)` in `packages/domain/src/rules/` returns the number of the first `→ #N` or `PR: #N` reference that names no other repository, or `null`. It reuses `REFERENCE` and the comment and code-span stripping of `sliceForeignReference`, so a quoted reference is not one.
- **`[decision-ask-by-number]` A refless native branch asks `Host.prState(N)` before it reads `open`.** In `readBranchReadings`, where `refTip === null`, no merge subject, no landed commit and no index row settle the branch, and the line names `#N`, the stage asks `prState(N)` once per walk and reads `MERGED` from a merged answer. The ask happens even where the listing is complete, because a branch-scoped listing cannot name a deleted branch. A branch with a ref is never asked, as today, so a recreated name inherits no earlier merge.
- **`[decision-merged-only]` Only `MERGED` moves the reading.** The answer replaces `pr` only toward `MERGED`. `OPEN`, `CLOSED`, `none` and an unanswered ask leave the reading as before, and the ask reads the PR's own head: an answer whose head is not the slice's branch is ignored, so a mistyped number cannot merge a slice.
- **`[decision-host-owns-merged]` The answer is the host's `mergedAt`, never ancestry.** `prState(N)` returns the PR's state word with `mergedAt`; the stage reads it through `readingOfPr`, as the foreign arm does.
- **`[decision-cost]` The ask is bounded by names the line gives.** A slice with no ref and no `→ #N` asks nothing. A slice with a named PR asks once per walk through the walk's own `asked` map, and the PR index answers first for a head it settles, so a settled slice costs no call.
- **`[decision-listing-unchanged]` The listing's completeness claim stays as it is.** This plan does not change what `foldPulseListing` or `plot-host.sh` call whole, and `PLOT_SCAN_ASK_ALWAYS` keeps its meaning. A refless slice that names no PR still reads `open` from a complete listing.

### Open Questions

- [ ] `[question-bitbucket-listing]` Should a Bitbucket branch-scoped listing stop claiming `.list-complete` for a repository that holds refless branches, so a slice that names no PR also asks the host? Recommendation: no, in this plan. The named-PR ask closes the reported case at one call per slice, and a listing change moves the cost of every Bitbucket scan, which `bitbucket-costs-what-it-reads` is measuring.
- [ ] `[question-no-number]` A squash-merged slice whose line names no `→ #N` still reads `open`. Does the walk ask `prState(<branch>)` for a refless branch of an approved plan that has a merged-looking default branch? Recommendation: leave it to the workaround `→ commit <sha>` and to the person who books the PR number, and say so in the slice's TSDoc.
- [ ] `[question-head-check]` Does `prState(N)` return the head branch for both hosts? The slice confirms it in `host-fixture` and the Bitbucket adapter before it relies on the head check in `[decision-merged-only]`, and drops the check if one host omits the head. Recommendation: keep the check where both hosts return a head.

## Slices

### The walk asks a refless slice's named PR

- `bug/a-refless-slice-asks-its-named-pr` — a native slice line that names `→ #N` and has no ref reads `MERGED` where the host merged PR #N, and the slice reads `merged`, over a new `slicePrNumber` rule <!-- builds: slicePrNumber in packages/domain/src/rules/slice-pr-number.ts, the refless ask in readBranchReadings in packages/domain/src/workflows/plan-walk-branches.ts, the TSDoc of readBranchReadings and askedPrFor --> <!-- tests: tests that fail before the change. packages/domain/test/slice-pr-number.test.ts: slicePrNumber reads the number of `→ #12`, reads the first of two references, reads `PR: #12`, returns null for `→ owner/repo#12`, for a reference inside a code span and for a line with no reference (fails before: the export is missing). packages/domain/test/plan-walk-branches.test.ts: a refless branch whose line names `→ #7`, with a complete listing that omits it and a host whose prState(7) is MERGED, reads pr MERGED and branchState reads merged, and the host is asked once (fails before: it reads none and open); the same with a stale OPEN listing row reads merged; a prState answer of OPEN, CLOSED, none or a refusal leaves the reading as before; an answer whose head names another branch is ignored; a branch with a ref beside a merged #7 is not asked; a line with no number is not asked; a branch the index settles is not asked; an offline stage asks nothing. packages/domain/test/scan-bitbucket-squash.test.ts: a plan with slice A (`→ #7`, squash-merged, ref deleted) and slice B behind it reads A merged, A's heading merged and B's heading eligible (fails before: A open, B blocked) --> → TBD

## Notes

Created on 2026-12-11 from issue #4142. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the rule, the ask and the walk test change together, and the end-to-end test needs all three.

The finding is verified by reading the code, not by a live Bitbucket run. The slice's end-to-end test is the proof, and the post-merge check is `plot-fleet-scan.sh` on a repository with a squash-merged slice and its deleted ref.

Related: #3910, a missed merge that stays `OPEN` in the PR index. It is a separate path (the index's writer) and this plan does not touch it.

**Docs to update:** the TSDoc of `readBranchReadings` (the one per-name host question now includes a refless native slice's named PR), and the comment above `branchState`'s refless arm.

**Proposed MoSCoW tier:** Should. The defect misleads a person and offers a merged slice to dispatch, but the offer is visible in `--dry-run`, the fleet's hand-over check refuses a merged slice, and the workaround `→ commit <sha>` exists. No work is lost, merged wrongly or deleted.
