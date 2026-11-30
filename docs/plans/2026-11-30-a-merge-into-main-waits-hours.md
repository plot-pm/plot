# A merge into main waits hours for a settled tip while fleetd delivers

> A merge that a person starts into the default branch finds a settled tip within minutes, however often fleetd pushes its own commits to main.

## Status

- **State:** Draft
- **Type:** feature
- **Issue:** #3724
- **Review:** pr
- **Impl:** own branches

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

## Slices

### Measurement

- `feature/a-merge-into-main-waits-hours-measure` — Record the cancel source and the commits `settledPast` refuses, from the CI runs and the commit history of 2026-11-24/25 <!-- builds: a measurement table in this plan's Notes -->

### Implementation

- `feature/a-merge-into-main-waits-hours-fix` — Apply the lever the measurement supports, with a test that replays the 2026-11-24 commit sequence and expects a settled tip within one CI run waits: 20 minutes

## Notes

Source: https://github.com/plot-pm/plot/issues/3724. The issue is the only link to the tracker, and this plan writes nothing back to it.
