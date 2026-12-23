# A delivery names the sync it hands to fleetd

> `/plot-deliver` answers `state-sync: {"done":"none","reason":"fleet-owns-it"}` whenever a fleetd heartbeat is live, and fleetd's pass logs nothing when it opens or refreshes the sync pull request, so a person cannot tell a hand-off that worked from one that never ran; the report names the open sync pull request or says none is open yet, and fleetd logs each open and refresh.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #4151
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4159 merged
- **Started:** 2026-12-11, Jan Wloka, `bug/a-delivery-names-the-sync-it-hands-to-fleetd`
- **Delivered:** 2026-12-11
- **Released:** 2026-12-12, v2.47.0

## Changelog

- `plot-state-sync.mjs --pr --caller command` names the open sync pull request in its `fleet-owns-it` report, as `"pr":<number>`, and prints `"pr":null` where the host holds none open. `/plot-deliver` prints that line under `state-sync:`.
- fleetd's state-sync pass logs one line when it opens a sync pull request (`plot-fleetd: state-sync pr opened <url>`) and one when it refreshes one (`plot-fleetd: state-sync pr refreshed #<n>`).

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board reads no state-sync report line and no fleetd log line. -->

## Motivation

Issue #4151 reports that with `State branch: plot/state` declared and fleetd running, `plot-deliver-command.mjs <slug>` printed `state-sync: {"done":"none","reason":"fleet-owns-it"}`, and the default branch still read the plan as `State: Approved` 12 minutes later. The reporter merged a `plot/state` to default-branch PR by hand.

Verified on `origin/main` at `ca979a6b9` on 2026-12-11. The reported behaviour does not show a missing sync path; it shows a hand-off that nothing makes visible:

- **The sync path exists and is a pull request, by design.** `docs/plans/2026-11-07-state-branch.md` D1 and D13 make fleetd open the sync pull request when a plan reaches Delivered, and "the host's merge rule decides who merges". `stateSyncTick` (`packages/fleet/src/shared/state-sync-tick.ts:52`) runs `plot-state-sync.mjs --forward`, then `--pr --caller fleetd`, on the PR cadence (`fleet-clock.ts:41`), and `registryd-main.ts:4118` wires it. The default branch changes only when that pull request merges, so "the plan still reads Approved after 12 minutes" is the expected state until the host's merge rule or a person merges it.
- **The command's answer carries no fact.** `syncPrDecision` (`packages/domain/src/rules/state-sync.ts:268`) returns `{ kind: 'none', reason: 'fleet-owns-it' }` for a command caller on a live heartbeat, and `syncPrAt` (`packages/domain/src/workflows/state-sync.ts:186`) prints only `{ done: 'none', reason }`. `syncPrAt` has already called `openSyncPr` at `:179`, so the open pull request's number is in hand and discarded. A person reads `fleet-owns-it` and cannot learn whether a sync pull request is open, or which.
- **A successful fleetd pass logs nothing.** `stateSyncTick`'s `report` (`state-sync-tick.ts:59`) warns on a failure and stays silent on `opened` and `refreshed`, so `.plot/logs/fleetd.log` shows the same nothing for a pass that opened the pull request and a pass that never ran. The reporter's "nothing in the log" matches both.
- **Not verified:** whether fleetd opened a sync pull request in the reporter's run. The issue does not say whether one existed, and a Bitbucket run is not reproducible here. If the report is correct that none was opened, this plan makes that visible in one `deliver` line and one log line, and the defect then has a cause to find. The plan does not claim the fleet always opens it.

Not in scope: the issue's second point, `push: unknown` on Bitbucket's `Create pull request for …` remote message. `skills/plot/scripts/plot-push-main.sh:155` prints it by design for any remote text it does not recognise (`:53-54`), and a new pattern there is shell growth that `scripts/check-shell-lines.sh` ratchets. It is a separate change, listed under Open Questions.

## Design

### Approach

- **`[decision-report-names-the-pr]` The `fleet-owns-it` report carries the open pull request.** `SyncPrResult` gains `{ done: 'none', reason: 'fleet-owns-it', pr: number | null }`, a variant of the `none` result. `syncPrAt` fills `pr` from the `open` reading it already holds and passes no new host call. Where the host did not answer (`open` is `'unknown'`), the report omits `pr`, so `pr: null` always means the host answered with none.
- **`[decision-deliver-prints-the-line]` `/plot-deliver` prints the report as it does today.** `deliver.ts:615` prints `state-sync: <last line>`, so the new field appears with no change there. The summary line is unchanged.
- **`[decision-fleetd-logs-opens]` fleetd logs an open and a refresh.** `stateSyncTick` reads the `done` word of the `--pr` report (`opened` with `url`, `refreshed` with `pr`) and passes one line each to `warn`, which is fleetd's log writer. A repeat pass that finds `unchanged` logs nothing, so a tick every 60 s adds no line between changes.
- **`[decision-arrows]` The code written in this change is arrow functions with factual TSDoc,** per CLAUDE.md "The Domain Package".

### Kept behaviour

- A command caller still yields to a live fleetd heartbeat and opens no pull request; fleetd stays the one opener (D1).
- A command caller with no heartbeat still opens or refreshes the sync pull request as it does today.
- The pull request's merge rule, the sync path set (D6) and the squash (D12) do not change.
- Exit codes of `plot-state-sync.mjs` do not change.

### Open Questions

- [ ] `[question-opened-in-run]` Did fleetd open a sync pull request in the run issue #4151 describes? — Unanswered: the issue states neither the pull request nor a log line. The reporter should read `.plot/logs/fleetd.log` and the host's pull request list for `plot/state`. A pull request that never opened is a second defect, in `stateSyncStampOf` or in `--pr`'s `deliveredPending`, and needs its own plan with a reproduction.
- [ ] `[question-push-unknown]` Does `plot-push-main.sh` classify Bitbucket's `Create pull request for …` message as `clean`? — Proposed: a separate plan. It touches shipped shell, which `scripts/check-shell-lines.sh` ratchets, and it changes what `push:` reports for every Bitbucket push.
- [ ] `[question-ahead-counter]` Does fleetd's tick line gain a counter for a state branch ahead of the default branch, as the issue notes? — Proposed: no. The deliver report and the log line name the sync pull request, and the board's lag line (D5) already shows the ahead count.

## Slices

### The hand-off is visible

- `bug/a-delivery-names-the-sync-it-hands-to-fleetd` — the `fleet-owns-it` report carries `pr`, and fleetd's state-sync pass logs each open and refresh <!-- builds: the `fleet-owns-it` variant of SyncPrResult and its fill in syncPrAt in packages/domain/src/workflows/state-sync.ts; the opened and refreshed log lines in stateSyncTick in packages/fleet/src/shared/state-sync-tick.ts; TSDoc of syncPrDecision and prOnce; a patch changeset for plot --> <!-- tests: tests that fail before the change. packages/domain/test/workflows-state-sync.test.ts: a live heartbeat with an open sync pull request #7 answers `{ done: 'none', reason: 'fleet-owns-it', pr: 7 }`, and with none open answers `pr: null` (fails before: no `pr` field). packages/board/test/unit/state-sync-entry.test.ts: the test at :221-229 asserts the report with `pr` for a fixture holding an open pull request, and asserts `g.created` stays empty. packages/fleet/test/unit/state-sync-tick.test.ts: a `--pr` report `{"done":"opened","url":"u"}` warns `plot-fleetd: state-sync pr opened u` once, a `refreshed` report warns the refresh line, and `unchanged` warns nothing (fails before: no line for opened or refreshed). --> → #4176

## Notes

Created on 2026-12-11 from issue #4151. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the report field and the log line share one test seam per package and touch no file in common with another open plan. No open plan touches `state-sync.ts` or `state-sync-tick.ts`.

**Docs to update:** the TSDoc of `syncPrDecision`, `syncPrAt` and `stateSyncTick`; the header comment of `packages/board/src/server/entry/state-sync.ts`, which lists the `--pr` report words.

**Proposed MoSCoW tier:** Could. The defect misleads a person and loses no work: the default branch merges the records when the sync pull request merges, and nothing here reads the missing report. A Should tier waits for the answer to `[question-opened-in-run]`.
