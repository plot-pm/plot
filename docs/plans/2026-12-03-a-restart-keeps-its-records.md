# A restart keeps its records

> A fleet restart keeps every recorded branch it did not restart, a second stop keeps the first stop's list, and a restart refuses a desk with a `PLOT-BLOCKED` marker whatever state the worker reads.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #2806, #2803
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Started:** 2026-12-03, Jan Wloka, `bug/a-failed-restart-keeps-its-branch`
- **Started:** 2026-12-04, Jan Wloka, `bug/a-second-stop-keeps-the-stopped-list`
- **Started:** 2026-12-04, Jan Wloka, `bug/a-restart-refuses-a-blocked-desk-in-any-state`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- `plot-fleetctl.sh --start` removes a branch from the stopped-branches record only when it restarted it or refused it for a final reason, so a refused or failed restart is tried again on the next `--start`.
- A second `plot-fleetctl.sh --stop` adds to the stopped-branches record instead of replacing it, so a retried stop keeps the branches the first stop recorded.
- A restart refuses a desk that holds a `PLOT-BLOCKED` marker when the worker reads `failed` or `ended`, not only `waiting`, so a new agent never receives an open question as answered.

<!-- Board impact: the Restart button stays disabled for a desk with a marker in every state, through the same `restartWorker` refusal. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `75aeb0d61` on 2026-12-03.

- **#2806, the record is cleared after any pass.** `restartRecorded` (`packages/fleet/src/server/entry/restart-stopped-command.ts:89-126`) calls `store.clear()` after the loop whatever each branch answered (`:124`). A refusal for `unattended`, `pr-unanswerable`, `unknown-branch` or `worker-alive` and a `failed` answer all drop the branch, so a person's next `--start` restarts nothing and the fleet forgets which branches it stopped.
- **#2806, a second stop overwrites.** `record` (`restart-stopped-command.ts:50-69`) writes the stdin branches as the whole record, and `plot-fleetctl.sh:1369` calls it on every `--stop`. A second `--stop` finds no running agent and writes `branches: []` over the first stop's list.
- **#2803, the marker is read only in `waiting`.** `restartWorker` (`packages/domain/src/workflows/dispatch-verbs.ts:248-255`) refuses `blocked-marker` only where `state === 'waiting'`. `plot-worker-state.sh` reads `waiting` only for a clean exit or a live wrapper; a worker killed by `--stop` (exit 143) reads `failed`. The restart then starts a new agent whose prompt carries the marker's question with the restart answer under it. `restart-command.ts` already passes `blockedMarker`, and `CLAUDE.md` says the restart refuses a `PLOT-BLOCKED` marker.

## Design

### Approach

- **The record keeps what did not restart.** The domain classifies each restart answer as `done` (restarted, or refused for a reason that a retry cannot change: `worker-finished`, `pr-open`, `reached-review`, `no-work`) or `kept` (every other refusal and `failed`). `restartRecorded` writes back the `kept` branches with their desks, and clears the file only when none remain. An unattended pass keeps every branch.
- **A stop merges into the record.** `record` reads the existing record and writes the union of its branches and the new ones, with the newer desk path for a branch in both. An empty stdin writes nothing.
- **A marker refuses in every state.** `restartWorker` refuses `blocked-marker` where `blockedMarker !== ''`, before the state checks for `failed` and `ended`. The `running`, `finished` and `loop-alive` refusals keep their order.

### Open Questions

- [ ] `[question-final-refusals]` Which refusals are final? Recommended: the ones listed above, where the branch reached review or has nothing left to restart. Every refusal that depends on a host, a process-table read or a pulse is kept, because the next `--start` can answer differently.
- [ ] `[question-record-age]` Does a kept branch stay in the record forever? Recommended: yes, until a restart or a final refusal removes it. A person sees it on every `--start` line and can drop the slice; an age-out would lose a stopped branch silently, which is the defect this plan fixes.

## Slices

### Restart record

- `bug/a-failed-restart-keeps-its-branch` — `restartRecorded` writes back every branch whose restart was refused for a retryable reason or failed, through a domain classification of restart answers <!-- builds: restartKept, the retryable-restart classification --> <!-- tests: unit tests that fail before the fix: an unattended pass keeps every branch; a failed restart keeps its branch and desk; a restarted branch and a reached-review refusal leave the record; a pass that restarts every branch clears the file --> → #3860

### Stop record

- `bug/a-second-stop-keeps-the-stopped-list` — `record` merges the new branches into the existing stopped-branches record and writes nothing for an empty list <!-- tests: unit tests that fail before the fix: a second record with no branches leaves the first list; a second record with a new branch holds both; a branch in both keeps the newer desk path; a contract test runs plot-fleetctl.sh --stop twice and --start reads the first list --> → #3869

### Blocked marker

- `bug/a-restart-refuses-a-blocked-desk-in-any-state` — `restartWorker` refuses `blocked-marker` for a `failed` or `ended` worker whose desk holds a `PLOT-BLOCKED` marker <!-- tests: domain tests that fail before the fix: a failed worker with a marker refuses blocked-marker; an ended worker with a marker refuses blocked-marker; a failed worker with no marker restarts; a running worker with a marker still refuses worker-alive --> → #3871

## Notes

Created on 2026-12-03 from the backlog triage of 2026-12-03 (P4). No sprint exists yet for the next round, so `Sprint:` stays empty.

**Proposed MoSCoW tier for the next sprint:** all three slices Should. `Restart record` and `Stop record` make a person restart stopped branches by hand after a refused or repeated stop; `Blocked marker` lets a new agent treat an open question as answered. None stops the fleet, and each happens only after a person stopped it.

**Reshaped after checking main:**

- #2806 MEDIUM 1 and round-2 HIGH (restarted agents not counted against the machine bound) is fixed: `plot-fleetctl.sh:1242` runs the restart pass before `plot-dispatch.sh --start` (`:1248`), so dispatch counts the restarted loops. Dropped.
- #2806 MEDIUM 3 (a second `--stop` overwrites) still holds and is added as `Stop record`, beside the clear-after-failure finding the triage named, because both lose the same record.
- #2806's test LOWs (the bypass test, the regex that accepts a refusal) are covered by the new tests of these slices, not planned on their own.
- #2803 MEDIUM 2 (a 50 ms `kill -0` poll beside every agent) is gone: `packages/fleet/src/shared/continuation.ts` holds no `kill -0` loop. Dropped. The LOW "`pollDeskPid` can return the previous pid" still holds (`continuation.ts:617` returns `stale` at the deadline) and is left out of this plan.
