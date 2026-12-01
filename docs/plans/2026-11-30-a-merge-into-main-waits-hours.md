# A merge into main waits hours for a settled tip while fleetd delivers

> A merge that a person starts into the default branch finds a settled tip within minutes, however often fleetd pushes its own commits to main.

## Status

- **State:** Approved
- **Type:** feature
- **Sprint:** fleet-runs-safely-alone
- **Issue:** #3724
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 2
- **Approved:** 2026-12-01, jwloka, plan-PR #3796 merged
- **Started:** 2026-12-01, Jan Wloka, `feature/a-merge-into-main-waits-hours-measure`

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
- [ ] `[question-refusing-clause]` Which `settledPast` clause, or which other `default-branch-unsettled` cause, was true for each of the 30 refusals on #3708? No juror replayed them. The measurement slice answers this, and the answer gives the share of (a) and (b).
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

- `feature/a-merge-into-main-waits-hours-fix` — Pass `plotPaths` from `mergePortsFor` (`packages/board/src/server/entry/merge-ports.ts`) to `mergeAt`, so `plot-ask.mjs merge` and the release approval get the `settledPast` allowance, with a test that replays the fixture and expects a bookkeeping-only tail past `settled` to merge and a code merge past `settled` to refuse `default-branch-unsettled`; where the fixture attributes refusals to fleetd's code merges, record that share in Notes and change no merge order <!-- waits: feature/a-merge-into-main-waits-hours-measure --> <!-- builds: the plotPaths input on the person's merge ports --> <!-- tests: a merge-ports test that replays the fixture -->

## Notes

Source: https://github.com/plot-pm/plot/issues/3724. The issue is the only link to the tracker, and this plan writes nothing back to it.

2026-12-01: amended from panel round 2 (unanimous amend); see `.plot/panels/a-merge-into-main-waits-hours/r2-panel.md`.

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
