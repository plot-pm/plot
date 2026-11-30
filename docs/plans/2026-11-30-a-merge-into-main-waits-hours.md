# A merge into main waits hours for a settled tip while fleetd delivers

> A merge that a person starts into the default branch finds a settled tip within minutes, however often fleetd pushes its own commits to main.

## Status

- **State:** Draft
- **Type:** feature
- **Issue:** #3724
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1

## Changelog

- A merge into main by a person or a release PR no longer waits hours for a settled tip while fleetd delivers plans. (Final wording follows the chosen approach.)

<!-- Board impact: none expected. The change touches the merge rules and CI configuration, not the plan format, the template or the plan directory layout. -->

## Motivation

PR #3708 had a clean review (0 HIGH, 0 MEDIUM) and 12 green checks at 20:38 on 2026-11-24. It merged at 02:14 on 2026-11-25, 5 h 36 min later. In between, `plot-ask.mjs merge 3708 <sha>` refused `default-branch-unsettled` on 30 attempts at 3-minute intervals. A retry every 45 seconds merged it. A release PR waits the same way.

Measured cause, from issue #3724:

- The `CI` workflow on `main` takes about 20 minutes.
- fleetd pushes a delivery or bundle commit to `main` about every 10 minutes.
- Each push cancels the `CI` run in progress. 5 of the 8 `CI` runs on `main` between 23:34 and 00:23 ended cancelled.
- `mergeAt` refuses a PR into the default branch while the tip differs from the settled reading, so the tip counts as settled only in short windows.
- fleetd's merge arm merged #3713, #3715 and #3717 inside those windows. A person's retry every 3 minutes found none.

[2026-11-17-main-merges-more-than-one-pr-per-ci-run](2026-11-17-main-merges-more-than-one-pr-per-ci-run.md) already lets a green `settled` commit trail the head by Plot's own bookkeeping paths (`settledPast`, `readUnsettled`). The measurement above shows the wait persists, so this plan starts by finding why that rule does not cover the commits fleetd pushes.

## Design

### Approach

Two levers exist, and the plan keeps the one the measurement supports:

1. **Fewer cancelled runs.** `.github/workflows/ci.yml` sets `cancel-in-progress` to false for a push, yet 5 of 8 runs ended cancelled. The first slice finds what cancels them (a second workflow, a `plot-push-main.sh` push that restarts the group, or a superseded run) and records the answer in this plan.
2. **A tip that counts as settled.** `settledPast` accepts a tip that trails the settled commit by bookkeeping paths only. The second slice measures which of fleetd's commits (delivery commits, bundle commits) fall outside `plotPaths`, and widens the rule only for commits whose paths cannot change what CI checks. A widened rule goes into the corpus tier with the shell's counterpart if one exists.

The MANIFESTO checklist applies: the change reads recorded state (the settled reading and the path set) and adds no new host call to a decision.

### Open Questions

- [ ] `[question-cancel-source]` What cancels the `CI` run on `main`: the concurrency group, a second workflow, or a push that re-triggers the run?
- [ ] `[question-uncovered-commits]` Which of fleetd's commits fall outside `plotPaths`, so that `settledPast` refuses them?
- [ ] `[question-person-retry]` Does a person's merge need the existing `Checks wait` bound for an `unknown` head to apply to a `pending` head whose runs end cancelled?
- [ ] `[question-batch-pushes]` Does fleetd batch its delivery and bundle commits into one push per CI run? This lever needs a decision, because it changes when a plan shows as Delivered.
- [ ] `[question-person-merge-plotpaths]` Does `plot-ask.mjs merge` pass `plotPaths` to `mergeAt`? `merge-ports.ts` does not name it, so a person's merge never gets the `settledPast` allowance that fleetd's merge arm gets (`auto-merge.ts:458,492`; `merge.ts:666-672`). — *Technical; panel round 1, cost lens, checked by the moderator*
- [ ] `[question-cancel-premise]` `ci.yml:72-94` already sets `cancel-in-progress: false` in the `main-push` group, so a newer push cancels only the pending run, and commits `8f40afb6f` and `df73b7222` predate 2026-11-24. Does the plan's first lever still stand, and did the 2026-11-24 measurement come after `df73b7222`? — *Domain; panel round 1, estate, contradiction and deliverable lenses*
- [ ] `[question-pending-bound]` CLAUDE.md limits the `Checks wait` bound to an `unknown` head and states it does not cover `pending`. Does the plan amend that rule on purpose, and what reading does a head whose run was cancelled produce? — *Domain; panel round 1, contradiction lens*
- [ ] `[question-widening-bound]` What testable criterion makes a commit's paths "unable to change what CI checks", given the 2026-11-17 sibling keeps bundle commits in the path set on purpose, and what stops a merge onto a red main? — *Non-functional; panel round 1, cost lens*
- [ ] `[question-slice-shape]` Slice 2 names no change and the Changelog is a placeholder. Should the measurement slice fold into the fix, and which lever does the fix name? — *Trade-offs; panel round 1, deliverable lens*

## Slices

### Measurement

- `feature/a-merge-into-main-waits-hours-measure` — Record the cancel source and the commits `settledPast` refuses, from the CI runs and the commit history of 2026-11-24/25 <!-- builds: a measurement table in this plan's Notes -->

### Implementation

- `feature/a-merge-into-main-waits-hours-fix` — Apply the lever the measurement supports, with a test that replays the 2026-11-24 commit sequence and expects a settled tip within one CI run waits: 20 minutes

## Notes

Source: https://github.com/plot-pm/plot/issues/3724. The issue is the only link to the tracker, and this plan writes nothing back to it.

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 1,
  "engine": "panel",
  "questionHistory": [],
  "deferredItems": [],
  "categoriesCovered": {}
}
END-CHALLENGE-THE-PLAN-METADATA -->
