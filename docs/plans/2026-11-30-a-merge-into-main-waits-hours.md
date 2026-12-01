# A merge into main waits hours for a settled tip while fleetd delivers

> A merge that a person starts into the default branch finds a settled tip within minutes, however often fleetd pushes its own commits to main.

## Status

- **State:** Released
- **Type:** feature
- **Sprint:** fleet-runs-safely-alone
- **Issue:** #3724
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 2
- **Approved:** 2026-12-01, jwloka, plan-PR #3796 merged
- **Started:** 2026-12-01, Jan Wloka, `feature/a-merge-into-main-waits-hours-measure`
- **Started:** 2026-12-01, Jan Wloka, `feature/a-merge-into-main-waits-hours-fix`
- **Delivered:** 2026-12-01
- **Released:** 2026-12-01, v2.39.0

## Changelog

- A person's merge into main, through `plot-ask.mjs merge` or the release approval, accepts a tip that trails the settled commit by Plot's own bookkeeping commits only, as fleetd's merge arm already does.

<!-- Board impact: none expected. The change touches the merge rules and CI configuration, not the plan format, the template or the plan directory layout. -->

## Motivation

PR #3708 had a clean review (0 HIGH, 0 MEDIUM) and 12 green checks at 20:38 on 2026-11-24. It merged at 02:14 on 2026-11-25, 5 h 36 min later. In between, `plot-ask.mjs merge 3708 <sha>` refused `default-branch-unsettled` on 30 attempts at 3-minute intervals. A retry every 45 seconds merged it. A release PR waits the same way.

Measured cause, from issue #3724:

- The `CI` workflow on `main` takes about 20 minutes.
- fleetd pushes a delivery or bundle commit to `main` about every 10 minutes.
- Each push cancels the `CI` run in progress. 5 of the 8 `CI` runs on `main` between 23:34 and 00:23 ended cancelled.
- `mergeAt` refuses a PR into the default branch while the tip differs from the settled reading, so the tip counts as settled only in short windows.
- fleetd's merge arm merged #3713, #3715 and #3717 inside those windows. A person's retry every 3 minutes found none.

[2026-11-17-main-merges-more-than-one-pr-per-ci-run](2026-11-17-main-merges-more-than-one-pr-per-ci-run.md) already lets a green `settled` commit trail the head by Plot's own bookkeeping paths (`settledPast`, `readUnsettled`). The measurement above shows the wait persists. Panel round 2 found two candidate causes, and the evidence does not decide between them; the Approach names both.

## Design

### Approach

Round 1 named two levers. Round 2 found both stale, checked on `origin/main`:

- **Fewer cancelled runs: dropped.** `8f40afb6f` (2026-11-22) added the `main-push` group and `df73b7222` (2026-11-23) made a bookkeeping push run only the gates, both before the 2026-11-24 measurement, and `ci.yml:72-79` records that a newer push cancels the pending run by design.
- **A wider path set: dropped.** In the 2026-11-24/25 window every deliver, plan, sprint, brief and bundle commit already lies inside the path set, and the only commits outside it are PR merge commits, whose first-parent diff is code that `settledPast` must not cover.

Two candidate causes remain, and the jurors split 2 to 2 on which one explains the incident:

- **(a) A person's merge gets no `settledPast` allowance.** `plotPaths` is set only in fleetd's merge arm (`packages/fleet/src/shared/auto-merge.ts:458,492,520`) and read in `mergeAt` (`packages/domain/src/workflows/merge.ts:529,666-672`). `packages/board/src/server/entry/merge-ports.ts` names neither `plotPaths` nor `unsettled`, so for `plot-ask.mjs merge` (`main.ts:308`) and the release approval (`passkey.ts:380`, through `releaseApproveAt` and `mergeAt`) `covered` stays false, and a bookkeeping commit past `settled` refuses `default-branch-unsettled`. This contradicts the 2026-11-17 sibling's Changelog, which says `plot-ask.mjs merge` treats such a tip as settled.
- **(b) fleetd's code merges serialise.** fleetd merged #3709 (23:52), #3712 (00:16), #3713 (00:34), #3715 (01:00), #3717 (01:19) and #3718 (01:44) on 2026-11-24/25 (+0100), and #3708 merged at 02:14. The gaps run from 17.5 to 29.5 minutes. Each merge is a code commit, so the tip stays unsettled for one full CI run after each, and a person's PR waits behind a queue that always holds a ready PR.

The fix wires (a) in either outcome, because (a) is a defect whatever share of the 30 refusals it explains. The measurement decides how much of the wait (b) explains, and this plan does not change fleetd's merge order (`question-person-priority`).

The MANIFESTO checklist applies: the change reads recorded state (the settled reading and the path set) and adds no host call to a decision; `readUnsettled` reads local git.

### Open Questions

- [x] `[question-cancel-source]` What cancels the `CI` run on `main`? — *answered round 1: the `main-push` concurrency group cancels the pending run by design (`ci.yml:72-79`)*
- [x] `[question-uncovered-commits]` Which of fleetd's commits fall outside `plotPaths`? — *answered round 2 from `git log --name-only`: none of its deliver, plan, sprint, brief or bundle commits; only the PR merge commits. The measurement slice confirms this with `syncPathVerdict`.*
- [x] `[question-refusing-clause]` Which `settledPast` clause, or which other `default-branch-unsettled` cause, was true for each of the 30 refusals on #3708? No juror replayed them. The measurement slice answers this, and the answer gives the share of (a) and (b). — *answered by the measurement (#3801): no attempt left evidence, so 0 of 30 are recorded and 30 of 30 are unrecoverable; see Notes, Measurement of the 30 attempts.*
- [ ] `[question-cap-reach]` Does `ANCESTOR_ASKS_MAX` of 5 (`rules/default-branch.ts:180`) cover the commits behind a 20-minute run? — *recommended answer: keep 5. Round 2 counted 2 to 4 commits between code merges after 23:51; the cap was exceeded only in the 21:49 burst, before any person's retry.*
- [ ] `[question-person-retry]` / `[question-pending-bound]` Does the `Checks wait` bound for an `unknown` head extend to a `pending` head? — *recommended answer: no. CLAUDE.md limits the bound to an `unknown` head, and round 2 found no cancelled-run wait that the extension would remove.*
- [x] `[question-batch-pushes]` Does fleetd batch its delivery and bundle commits into one push per CI run? — *dropped round 2 with lever 1: those commits run only the gates and lie inside the path set.*
- [x] `[question-person-merge-plotpaths]` Does `plot-ask.mjs merge` pass `plotPaths` to `mergeAt`? — *answered round 2: no; see cause (a).*
- [x] `[question-cancel-premise]` Does the first lever still stand? — *answered round 2: no; both CI commits predate the measurement.*
- [x] `[question-widening-bound]` What criterion makes a commit's paths unable to change what CI checks? — *dropped round 2 with lever 2: no commit outside the path set needs it.*
- [x] `[question-slice-shape]` Should the measurement fold into the fix? — *answered round 2: no; the measurement records the refusing clause, which no juror measured, and the fix names its artifact.*
- [ ] `[question-person-priority]` Does fleetd's merge arm hold while a person's ready PR waits, or merge two code PRs per CI run (the 2026-11-17 sibling's unshipped stack step)? — *recommended answer: not in this plan. Each code merge needs its own CI settle under the 2026-11-17 hold, and a priority rule changes fleetd's delivery rate, so it needs its own plan. Where the measurement attributes refusals to (b), the fix slice records that share in Notes as the input for that plan.*

## Slices

### Measurement

- `feature/a-merge-into-main-waits-hours-measure` — Replay the 30 refusals on #3708 and record which `settledPast` clause or other `default-branch-unsettled` cause refused each attempt, and the `syncPathVerdict` of each commit in the window, from the CI runs and the commit history of 2026-11-24/25, as a fixture file the fix slice replays <!-- builds: a fixture of the 2026-11-24/25 commits, paths, settled readings and refusing clauses, plus a measurement table in this plan's Notes --> → #3801

### Implementation

- `feature/a-merge-into-main-waits-hours-fix` — Pass `plotPaths` from `mergePortsFor` (`packages/board/src/server/entry/merge-ports.ts`) to `mergeAt`, so `plot-ask.mjs merge` and the release approval get the `settledPast` allowance, with a test that replays the fixture and expects a bookkeeping-only tail past `settled` to merge and a code merge past `settled` to refuse `default-branch-unsettled`; where the fixture attributes refusals to fleetd's code merges, record that share in Notes and change no merge order <!-- waits: feature/a-merge-into-main-waits-hours-measure --> <!-- builds: the plotPaths input on the person's merge ports --> <!-- tests: a merge-ports test that replays the fixture --> → #3803

## Notes

Source: https://github.com/plot-pm/plot/issues/3724. The issue is the only link to the tracker, and this plan writes nothing back to it.

2026-12-01: amended from panel round 2 (unanimous amend); see `.plot/panels/a-merge-into-main-waits-hours/r2-panel.md`.

### Measurement of the 30 attempts

Measured 2026-12-01 by `feature/a-merge-into-main-waits-hours-measure`. Fixture: `packages/board/test/fixtures/main-window-2026-11-24.ts`. It holds the first-parent commits of origin/main from 2026-11-24T19:40:28Z to 2026-11-25T01:14:14Z (57 commits, newest first, first-parent paths read with `--no-renames`), the push run of each, the path set, 70 tip/settled intervals as `{headSha, commits}` lines with `commits[0].sha === tip`, three named intervals (`BOOKKEEPING_TAIL`, `CODE_TAIL`, `CAP_TAIL`) and the 30 attempt rows. A replay of `settledPast` and `readUnsettled` over the 70 intervals agrees with each interval's `tail`.

The path set is `plotPathSetOf` at origin/main `c7df7667d`: the 5 sync directories, `.plot/briefs/`, `.plot/hold` and the 86 bundles `shippedPathsOf` reads from `packages/board/build.mjs`, 93 entries.

**No attempt left evidence.** The sources searched: issue #3724 and its comments (no attempt time), `.plot/state/refusals.tsv` (no #3708 row), `~/.plot/state/budget.tsv*` (rotated, oldest row 2026-11-29), `.plot/logs/fleetd.log.2` (2026-11-22 to 2026-11-25, no person merge and no line timestamps), every session transcript under `~/.claude/projects` and `/private/tmp/claude-501` (the only person refusals are for #3636, not #3708), and zio (unreachable over SSH). The panel jurors of rounds 1 and 2 did not replay the attempts either.

| Attempt | Tip | Settled | Commits between | `syncPathVerdict` per commit | Verdict |
|---|---|---|---|---|---|
| 1 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 2 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 3 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 4 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 5 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 6 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 7 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 8 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 9 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 10 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 11 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 12 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 13 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 14 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 15 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 16 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 17 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 18 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 19 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 20 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 21 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 22 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 23 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 24 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 25 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 26 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 27 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 28 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 29 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |
| 30 | unrecoverable | unrecoverable | unrecoverable | unrecoverable | unrecoverable: no record |

**Shares out of 30:** (a) no `plotPaths` on the person's ports: 0 of 30. (b) fleetd's code merges each serialising behind one CI run: 0 of 30. Third cause: 0 of 30. Unrecoverable: 30 of 30. Attempts whose commit count exceeds `ANCESTOR_ASKS_MAX` (5): none recorded, because no attempt's tip is known.

**For `question-person-priority`:** the attempt data attributes no refusal to (b). The timeline below is the only input, and it describes the state of main, not a refusal.

### Timeline of main while #3708 waited

This timeline is not attempt evidence. It reconstructs the tip and the settled commit from git and CI alone. The tip is the commit whose push run started last. The settled commit is the newest first-parent commit at or below the tip whose push run concluded `success` or `failure`, at once: fleetd's real reading refreshes at a run's expected end and at least every half `Checks wait`, so it can lag this one. Every push run in the window concluded `success` or `cancelled` (37 of 57 cancelled), so every settled state is green.

#3708 (head `b32d2b6d44`) had green checks at 20:49:07Z and `plot/review` success at 21:33:22Z. `app/plot-merger` merged it at 01:14:14Z as `15b0dd0f7b`. The PR was ready for 3 h 41 min. The issue's 5 h 36 min counts from "20:38", which matches neither the PR's creation (20:27:59Z) nor its head commit (19:38:46Z).

From 21:33:22Z to 01:14:14Z (220.9 min):

| Tail | Minutes | What `mergeAt` does for a person, given a fresh reading |
|---|---|---|
| settled (tip = settled) | 67.8 | passes the early check |
| bookkeeping (1 to 5 commits, all inside the set) | 22.2 | refuses today, because the person's ports carry no `plotPaths`; passes once (a) is wired |
| code (1 to 5 commits, at least one outside) | 127.7 | refuses before and after the fix |
| cap (more than 5 commits) | 3.1 | refuses before and after the fix |

The code tail comes from six PR merges in 1 h 53 min: #3709 (22:52Z), #3712, #3713, #3715, #3717 and #3718 (00:44Z). Each put a code commit past the settled commit until a later push run concluded green. Two cap intervals exceed `ANCESTOR_ASKS_MAX`: 26 approve and brief-book commits at 20:49Z to 20:52Z, before #3708 was ready (up to 26 commits), and 00:20:32Z to 00:23:40Z (6 and 7 commits).

From 21:51:19Z to 22:51:29Z the tip `f830873adc` was itself settled. An attempt in that hour could not refuse `default-branch-unsettled` against this reading. The data cannot say whether an attempt fell in that hour.

| From (UTC) | To | Tip | Settled | Commits | `syncPathVerdict` per commit, newest first | Tail |
|---|---|---|---|---|---|---|
| 21:33:22 | 21:38:53 | `731588b0c2` | `731588b0c2` | 0 | — | settled |
| 21:38:53 | 21:44:41 | `0aa0279bad` | `731588b0c2` | 1 | `0aa0279bad` inside | bookkeeping |
| 21:44:41 | 21:45:11 | `0aa0279bad` | `0aa0279bad` | 0 | — | settled |
| 21:45:11 | 21:51:19 | `f830873adc` | `0aa0279bad` | 1 | `f830873adc` inside | bookkeeping |
| 21:51:19 | 22:51:29 | `f830873adc` | `f830873adc` | 0 | — | settled |
| 22:51:29 | 22:51:36 | `1836b4e48c` | `f830873adc` | 1 | `1836b4e48c` inside | bookkeeping |
| 22:51:36 | 22:52:30 | `5d027854e2` | `f830873adc` | 2 | `5d027854e2` inside, `1836b4e48c` inside | bookkeeping |
| 22:52:30 | 22:53:48 | `9cb3fa3fac` | `f830873adc` | 3 | `9cb3fa3fac` outside, `5d027854e2` inside, `1836b4e48c` inside | code |
| 22:53:48 | 22:57:24 | `6d6553e6f3` | `f830873adc` | 4 | `6d6553e6f3` inside, `9cb3fa3fac` outside, `5d027854e2` inside, `1836b4e48c` inside | code |
| 22:57:24 | 23:16:49 | `6d6553e6f3` | `1836b4e48c` | 3 | `6d6553e6f3` inside, `9cb3fa3fac` outside, `5d027854e2` inside | code |
| 23:16:49 | 23:17:23 | `b74e0e0a57` | `1836b4e48c` | 4 | `b74e0e0a57` outside, `6d6553e6f3` inside, `9cb3fa3fac` outside, `5d027854e2` inside | code |
| 23:17:23 | 23:17:55 | `30f8a026b7` | `1836b4e48c` | 5 | `30f8a026b7` inside, `b74e0e0a57` outside, `6d6553e6f3` inside, `9cb3fa3fac` outside, `5d027854e2` inside | code |
| 23:17:55 | 23:18:17 | `30f8a026b7` | `6d6553e6f3` | 2 | `30f8a026b7` inside, `b74e0e0a57` outside | code |
| 23:18:17 | 23:34:21 | `1b705fd5ae` | `6d6553e6f3` | 3 | `1b705fd5ae` inside, `30f8a026b7` inside, `b74e0e0a57` outside | code |
| 23:34:21 | 23:39:58 | `e0d980313b` | `6d6553e6f3` | 4 | `e0d980313b` outside, `1b705fd5ae` inside, `30f8a026b7` inside, `b74e0e0a57` outside | code |
| 23:39:58 | 23:42:39 | `e0d980313b` | `30f8a026b7` | 2 | `e0d980313b` outside, `1b705fd5ae` inside | code |
| 23:42:39 | 00:00:13 | `e65d6b2636` | `30f8a026b7` | 3 | `e65d6b2636` inside, `e0d980313b` outside, `1b705fd5ae` inside | code |
| 00:00:13 | 00:00:54 | `bfe9bd27d7` | `30f8a026b7` | 4 | `bfe9bd27d7` outside, `e65d6b2636` inside, `e0d980313b` outside, `1b705fd5ae` inside | code |
| 00:00:54 | 00:02:00 | `6be140f7a2` | `30f8a026b7` | 5 | `6be140f7a2` outside, `bfe9bd27d7` outside, `e65d6b2636` inside, `e0d980313b` outside, `1b705fd5ae` inside | code |
| 00:02:00 | 00:07:11 | `6be140f7a2` | `e0d980313b` | 3 | `6be140f7a2` outside, `bfe9bd27d7` outside, `e65d6b2636` inside | code |
| 00:07:11 | 00:19:43 | `dd820d8c3b` | `e0d980313b` | 4 | `dd820d8c3b` inside, `6be140f7a2` outside, `bfe9bd27d7` outside, `e65d6b2636` inside | code |
| 00:19:43 | 00:20:32 | `d1c16bd838` | `e0d980313b` | 5 | `d1c16bd838` outside, `dd820d8c3b` inside, `6be140f7a2` outside, `bfe9bd27d7` outside, `e65d6b2636` inside | code |
| 00:20:32 | 00:23:26 | `ed3360c1a2` | `e0d980313b` | 6 | `ed3360c1a2` inside, `d1c16bd838` outside, `dd820d8c3b` inside, `6be140f7a2` outside, `bfe9bd27d7` outside, `e65d6b2636` inside | cap |
| 00:23:26 | 00:23:40 | `f26de1cc0b` | `e0d980313b` | 7 | `f26de1cc0b` inside, `ed3360c1a2` inside, `d1c16bd838` outside, `dd820d8c3b` inside, `6be140f7a2` outside, `bfe9bd27d7` outside, `e65d6b2636` inside | cap |
| 00:23:40 | 00:43:11 | `f26de1cc0b` | `6be140f7a2` | 4 | `f26de1cc0b` inside, `ed3360c1a2` inside, `d1c16bd838` outside, `dd820d8c3b` inside | code |
| 00:43:11 | 00:44:50 | `f26de1cc0b` | `f26de1cc0b` | 0 | — | settled |
| 00:44:50 | 00:45:24 | `c7cbe22949` | `f26de1cc0b` | 1 | `c7cbe22949` outside | code |
| 00:45:24 | 00:47:55 | `5c7b5f1019` | `f26de1cc0b` | 2 | `5c7b5f1019` inside, `c7cbe22949` outside | code |
| 00:47:55 | 01:04:59 | `f269aef361` | `f26de1cc0b` | 3 | `f269aef361` inside, `5c7b5f1019` inside, `c7cbe22949` outside | code |
| 01:04:59 | 01:14:14 | `f269aef361` | `c7cbe22949` | 2 | `f269aef361` inside, `5c7b5f1019` inside | bookkeeping |

### Fix replay

`feature/a-merge-into-main-waits-hours-fix` sets `plotPaths` in `mergePortsFor` from `plotPathSetOf`, so `plot-ask.mjs merge` and the release approval carry the path set. `packages/board/test/unit/merge-ports-carry-plot-paths.test.ts` replays the fixture through the composed ports: `BOOKKEEPING_TAIL` merges, `CODE_TAIL` and `CAP_TAIL` (6 commits) refuse `default-branch-unsettled`, and a red settled reading on `BOOKKEEPING_TAIL` refuses `default-branch-red`. Of the 220.9 minutes #3708 was ready, the fix turns the 22.2 bookkeeping minutes into a pass. The 127.7 code minutes and the 3.1 cap minutes still refuse.

**Input for `question-person-priority`:** fleetd's code merges hold 127.7 of the 220.9 minutes (58 %), from six PR merges between 22:52Z and 00:44Z (#3709, #3712, #3713, #3715, #3717, #3718). The attempt data attributes 0 of 30 refusals to them, because no attempt left evidence. A plan that owns a priority rule for a person's ready PR takes this figure as its input. This plan changes no merge order.

### Findings outside the plan

- `shippedPathsOf` misses one bundle in `packages/board/build.mjs`. `SHIPPED_DECLARATION` needs `')` right after the quoted path, and `shippedRestartStoppedCommand` (line 492) breaks the `path.join` call over lines with a trailing comma. So `plot-restart-stopped-command.mjs` is outside the path set, and the bundle commit `6be140f7a2` reads `outside`. In the window it changes no tail, because the code merge `bfe9bd27d7` is on the same lines. This contradicts the round 2 answer to `question-uncovered-commits` ("none of its … bundle commits"). Apart from this commit, every commit outside the set in the window is a PR merge commit. The sprint merge #3636 (`1836b4e48c`) is inside, because it changes only plan and sprint files.
- #3708's branch `bug/the-board-reader-reads-main` is named by no plan slice.

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 1,
  "engine": "panel",
  "questionHistory": [],
  "deferredItems": [],
  "categoriesCovered": {}
}
END-CHALLENGE-THE-PLAN-METADATA -->

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 1,
  "questionHistory": [
    {"q": "Panel round 1 (estate, contradiction, deliverable, cost): unanimous amend", "a": "see .plot/panels/a-merge-into-main-waits-hours/panel.md", "category": "technical"}
  ],
  "deferredItems": [
    {"q": "question-refusing-clause", "category": "technical", "context": "Design"},
    {"q": "question-cap-reach", "category": "nonFunctional", "context": "Design"}
  ],
  "categoriesCovered": {
    "technical": {"stack": false, "architecture": true, "implementation": false},
    "domain": false,
    "ux": {"happyPath": false, "edgeCases": false, "errors": false, "accessibility": false},
    "nonFunctional": {"security": false, "performance": false, "scalability": false},
    "tradeOffs": true
  }
}
END-CHALLENGE-THE-PLAN-METADATA -->
