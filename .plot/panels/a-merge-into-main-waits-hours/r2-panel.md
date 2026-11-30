# Panel: a-merge-into-main-waits-hours (round 2)

Round 2, unattended, 2026-11-30. Four jurors (estate, contradiction, deliverable, cost). All four committed `amend`; the gate accepted every file. Round 1 named one blind spot: no juror ran `git log` or `gh` against the data. Round 2 briefed every juror to run the checks.

## Reconciliation

Unanimous `amend`. No juror held `reject`.

## What the jurors agree on

- `plot-ask.mjs merge` never passes `plotPaths` to `mergeAt`: `plotPaths` appears only at `auto-merge.ts:458,492,520` and `merge.ts:666-672`, and `packages/board/src/server/entry/merge-ports.ts` does not name it. A person's merge therefore never gets the `settledPast` allowance. This answers `question-person-merge-plotpaths` with *no*, and it contradicts the 2026-11-17 sibling plan's Changelog.
- Lever 1 is stale. `8f40afb6f` (2026-11-22) added the `main-push` group and `df73b7222` (2026-11-23) made bookkeeping pushes run only the gates. Both predate the 2026-11-24 measurement, and `ci.yml:72-79` records that cancelling the pending run is by design.
- Lever 2 has nothing to widen. In the window every deliver, plan, sprint and brief commit and every bundle commit already lies inside the path set. The commits outside it are the PR merge commits, whose first-parent diff is code.
- Between about 23:52 and 02:14 fleetd merged code PRs #3709, #3712, #3713, #3715, #3717, #3718 and #3708 (the last was the person's PR), 18 to 28 minutes apart. Each code merge needs its own CI settle.
- The Fix slice names no artifact, and the Changelog is a placeholder.

## Disagreements

- **Does wiring `plotPaths` into the person's merge fix the incident?** Deliverable and cost call it the strongest lead and the probable fix. Estate and contradiction hold that the delay is code-merge serialisation: after every fleetd code merge the tip is unsettled for a full CI run, `settledPast` cannot cover a code commit, and the person's PR lost a serial race to a queue that always held a ready PR. The wiring is then a real defect apart from the incident, and a fairness rule (fleetd holds while a person's PR is ready) or the sibling's stack of depth 2 is the lever for the wait. The evidence does not decide between the two: the 30 refusals were not replayed.

## Shared blind spot

Only the cost juror ran `gh run list`; the other three ran `git log` and `grep`. No juror replayed the 30 refusals or ran `syncPathVerdict` over the commits, so *which clause refused each attempt* (`question-refusing-clause`) is still read from the log and not measured.

## Evidence kind

Four jurors ran `git log`, `git show` and `grep` over the repository. One ran `gh run list`. All read the rule code; none ran a test.
