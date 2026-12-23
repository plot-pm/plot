# The brief indicator ends when the brief lands

> The board's brief indicator never ends and attributes a run to the wrong branch: the implement route picks a branch that already has a brief, the board's own ask stamps every brief-less sibling of a plan, the per-branch state file stays after the run and collides for two branches with one last segment, and the browser test for the writing note asserts no age; the indicator derives from the brief on `origin`, and each ask and each state file belongs to one full branch name.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #1832
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4166 merged
- **Started:** 2026-12-11, Jan Wloka, `bug/the-brief-indicator-ends-when-the-brief-lands`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-12, v2.47.0

## Changelog

- The implement route's branchless start names the first branch with no brief and never a branch whose brief exists.
- The board's own brief ask is recorded per branch, so a brief-less sibling reads no ask from another branch's run.
- The per-branch implement state file is keyed on the sanitised full branch name, so `feature/x` and `bug/x` in one plan keep separate files.
- The indicator ends when the brief lands: a state file whose branch has a brief on `origin` reads as nothing, and fleetd removes it.
- The browser test for the writing note gives its fixture an `askedAt` and asserts the age text.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The Agents tab reads `briefWriter`, `briefAskedAt` and `briefFailed` as before; only the rows they are true for change. -->

## Motivation

Issue #1832 tracks members #1427 (findings M1, M2, M3 and L1 from the review of #1424) and #1535 (findings on #1532). Verified on `origin/main` at `eea256a2d` on 2026-12-11. Line numbers in the issues moved because the code moved to `packages/fleet/src/shared/` and `packages/domain/src/rules/`; each finding below is read at its current place.

- **M1 holds.** `/api/implement` reads the start through `dispatchReadingFor` (`packages/board/src/server/implement.ts:287-300`). A request with no branch reaches `dispatchReading`, which calls `startableBranches(pulse, slug, new Set())[0]` (`packages/domain/src/rules/auto-dispatch.ts:647`) with an empty `missingBriefs` set. With A (brief present, unclaimed) and B (no brief) in one wave, the writer re-briefs A and B never gets one. `firstBrieflessBranch` (`:812`) names the brief-less branch for the auto-dispatch ask and is not used here.
- **M2 holds.** `briefReading` (`packages/board/src/server/brief-ask-log.ts:155-189`) counts `askForBriefLogPath(repoRoot, planSlug)` for every branch (`:67`). The log is `.plot-brief-<plan>.log` (`implement-run.ts:167`), written once per plan by `askForBrief`, so every brief-less sibling reads `askedAt`, and the log's mtime can hide a branch's `failed` reading (`:178`, `others.some((at) => at > recordedAt)`).
- **M3 holds.** `implementBranchStatePath` files are written by `markBoardRun` and `writeState` (`implement-run.ts:716, 777`) and removed nowhere. A `1` stays until another asker's log is newer, and a `running <pid>` left by a killed board reads as failed for good.
- **L1 holds.** `implementBranchStatePath` keys on `branch.split('/').pop()` (`implement-run.ts:74`), and `briefReading` keys its dispatch log on the same last segment (`brief-ask-log.ts:156`). `feature/x` and `bug/x` in one plan share both.
- **#1535, second bullet holds.** The writing-note browser test (`packages/board/test/integration/agents-tab.browser.test.ts:4366-4397`) builds its fixture with `briefWriter: 'writing'` and no `briefAskedAt`, and asserts `toContain('working')`, which the plain note ("the brief writer is working now") and the aged note ("has been working for") both satisfy.

Dropped as no longer holding: #1535's first bullet (no `satisfies Record<BriefWriterState, true>` check remains in `brief-failed.test.ts`) and its third bullet's reader (no `briefWriting` payload reader remains in `packages/*/src`). Out of the stated scope and not planned: #1427's L2 to L5.

## Design

### Approach

- **`[decision-pick-briefless]` A branchless implement start names a brief-less branch.** The route passes the missing-brief set to the reading, and `dispatchReading` takes the first branch of `firstBrieflessBranch` where the caller supplies the set and keeps `startableBranches(...)[0]` where it does not. A plan whose eligible branches all have briefs answers `nothing-startable` with the detail naming that fact, because a brief run for a branch with a brief has nothing to write. The set comes from `findMissingBriefs` over the same refs the auto-dispatch gate reads (`briefRefsOf`).
- **`[decision-ask-per-branch]` The board's ask records per branch.** `askForBrief` writes its log and its in-memory ask under the branch it names, and `briefAskLogPaths` takes the branch's full sanitised name for the board log. A sibling of the asked branch reads no `askedAt` from it. The plan-keyed `.plot-brief-<plan>.log` is read only for a record written before this change, and only for the branch that log's prompt named where that branch is recoverable; otherwise it counts for no branch.
- **`[decision-full-branch-key]` Every per-branch file keys on the sanitised full branch name.** `implementBranchStatePath` and the dispatch ask log use one function, `branchKey(branch)`, in `packages/domain/src/rules`, which replaces `/` with `--`. A file written under the old last-segment key is not read.
- **`[decision-ends-with-brief]` The indicator ends when the brief lands.** `briefReading` reports `none` for a branch whose brief exists on a brief ref, whatever its state file says, and fleetd's auto-dispatch pass removes the state file of a branch whose brief it reads on `origin`, as it already removes `brief-spent` files (`auto-dispatch.ts:500-503`). A dead `running <pid>` with no brief still reads failed: the run did not write one.
- **`[decision-domain-decides]` The row's reading is a domain value.** The rule that turns the state file, the logs and the brief's presence into `briefWriter` lives in `packages/domain/src/rules` as an arrow function with TSDoc that states behaviour only; `brief-ask-log.ts` collects the readings and passes them in.
- **`[decision-age-assertion]` The writing-note test asserts the age.** The fixture gets `briefAskedAt: Date.now() - 45_000` and the test asserts the text contains `has been working for` and the formatted age, so the plain note fails it.

### Open Questions

- [ ] `[question-brief-presence-in-reading]` The pulse's branches carry no brief flag; the missing set needs a git read in the route. Does the route call `findMissingBriefs` itself, or does the pulse gain the flag? Recommendation: the route calls it, as `/api/dispatch` does for its gate, and the pulse stays unchanged.
- [ ] `[question-old-ask-log]` Does a plan-keyed ask log written before this change count for no branch? It costs one pass of `asked` on a brief-less branch after the upgrade and removes the sibling bug at once. Recommendation: count for no branch.
- [ ] `[question-who-removes]` Does fleetd remove the state file, or does only the reading ignore it? Removal also frees the disk; ignoring needs no writer. Recommendation: ignore in the reading and remove in fleetd's pass, so a board with no fleetd still ends the indicator.

## Slices

### The indicator follows the brief

- `bug/the-brief-indicator-ends-when-the-brief-lands` — the implement route picks a brief-less branch, the ask and the state file key on the full branch name, the reading ends where the brief exists, and the writing-note test asserts the age <!-- builds: the brief-aware branch in dispatchReading and the route's missing-brief set in implement.ts, branchKey and the board-log path in brief-ask.ts and brief-ask-log.ts, implementBranchStatePath in implement-run.ts, the brief-presence rule in packages/domain/src/rules, fleetd's removal beside the brief-spent removal in packages/fleet/src/shared/auto-dispatch.ts, the fixture and assertion in agents-tab.browser.test.ts --> <!-- tests: tests that fail before the change. packages/domain/test/auto-dispatch.test.ts: dispatchReading with A briefed and B brief-less names B (fails before: names A); with every branch briefed it answers no branch. packages/board/test/unit/implement-brief-branch.test.ts: a branchless POST over that pulse briefs B and starts no run for A. packages/board/test/unit/brief-ask-log.test.ts: an ask for B leaves its sibling C reading no askedAt (fails before: C reads askedAt); a failed state of B is not hidden by C's ask log; feature/x and bug/x keep two state files and two logs; a branch whose brief exists reads none whatever its state file holds, including a dead running pid and a recorded 1. packages/fleet/test/unit/auto-dispatch.test.ts: the pass removes the state file of a branch whose brief it reads on origin and keeps that of a branch without one. packages/board/test/integration/agents-tab.browser.test.ts: the writing row with briefAskedAt 45 s old shows has been working for and the age, and the row without it shows the plain note --> → TBD → #4181

## Notes

Created on 2026-12-11 from issue #1832. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch. The key function, the ask, the state file and the reading change together: M2 and L1 share the key, and M3's end condition reads the same state file the key names.

**Proposed MoSCoW tier:** Should.
