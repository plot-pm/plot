# Discovery ticket lanes agree with their readings

> The Discovery tab lanes a ticket closed after the Show archived read, names the failure behind an unread ticket group, and hides a ticket group whose tracker cannot list issues; `ticketLanes` unions the fresh closed rows with the toggle's rows, and `discoveryGroups` takes the answer and the failure text and decides the reason.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #1829
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4162 merged
- **Started:** 2026-12-11, Jan Wloka, `bug/discovery-ticket-lanes-agree-with-their-readings`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-12, v2.47.0

## Changelog

- With Show archived on, a ticket closed after the toggle's last read stays in Done. `ticketLanes` lanes the union of `closedRows` and `toggleRows`, deduped by number, and the fresher row wins.
- An unread ticket group names its cause: the failure text where the issue read failed, the board's absence sentence where the tracker cannot list issues, and the unread sentence only where nothing was asked yet.
- A tracker that answers `unsupported` shows no empty `Tickets (0)` group; the group hides and the tab shows the reason.
- `discoveryGroups` takes the issue answer and the failure text, so the reason is a domain property and a unit test asserts it.

<!-- Board impact: the Discovery tab reads two more fields from `/api/board`, `issueAnswer` (already sent) and `issueError` (new, optional). No change to the plan format, the template, the helper scripts or the `docs/plans` layout. -->

## Motivation

Reviews of the Discovery ticket lanes left four findings that the 2026-10-16 triage collected under #1829. Verified on `origin/main` at `eea256a2d` on 2026-12-11:

- **#1684 M1 holds.** `packages/domain/src/rules/ticket-lanes.ts`, in `ticketLanes`: `const closed = toggle && toggleRows !== null ? toggleRows : closedRows`. `toggleRows` is read when the toggle turns on or the page loads; `closedRows` refreshes on every fleet pass. A ticket closed after the toggle read sits in `closedRows`, not in `toggleRows` and not in `rows`, and it leaves every lane until the toggle turns off. The caller is `discovery-lanes.ts:119`, which passes `keptClosedRows(opts)` as `toggleRows`.
- **#1780 M1 holds.** `App.tsx:1457` passes `board.issueAbsence` to `StoriesTab`; `StoriesTab.tsx:178` passes it to `discoveryGroups`, whose reason for a null `tickets` is `issueAbsence ?? TICKETS_NOT_READ_REASON` (`discovery-groups.ts:71`). The failure text `Fleet.issueError` never reaches the tab. An issue index from another source sets `issueAnswer` `failed` and `issueSets` null (`fleet.ts`, `installIssueIndex`, the `!matches` branch), so the tab says the tickets "have not been read yet" although they were read and rejected. Plans unreadable with no kept lanes shows the plans-unreadable line and the unread sentence together.
- **#1780 M2 holds.** An `unsupported` index leaves `entry.issueSets` non-null with no rows, so `ticketLaneData` answers empty arrays, `ticketLanes` builds three empty lanes, `board.tickets` is not null, and `discoveryGroups` shows `Tickets (0)` with `reason: null` while `issueAbsence` holds the sentence the tab should show.
- **#1670 M3 no longer holds and is dropped.** The finding said `issueConnector` is set only by the no-fleet `refreshIssues`, so a Jira ticket reads Open under a fleet. `installIssueIndex` now sets `entry.issueConnector` from the index's `connector` (`fleet.ts:2854`), and `ticketLaneData` reads `categoryStated` from it (`:2051`).

The other findings of #1670, #1684 and #1780 stay with #1829 and are out of scope.

## Design

### Approach

- **`[decision-union]` `ticketLanes` lanes the union of the fresh closed rows and the toggle's rows.** With the toggle on and `toggleRows` non-null, the closed set is `closedRows` followed by `toggleRows`, deduped by number, and the row from `closedRows` wins because it is the fresher read. With the toggle off or `toggleRows` null the closed set is `closedRows`, as today. The existing dedupe against `rows` stays. The TSDoc of `ticketLanes` states the union.
- **`[decision-reason-domain]` `discoveryGroups` decides the ticket group's reason from the answer and the failure text.** It takes the issue answer and the failure text beside `issueAbsence`, as an options object so the call stays readable. The reason, for a reader who did not choose `stories` alone: the failure text where the answer is `failed` and it is non-empty, the board's absence sentence where the answer is `unsupported`, `TICKETS_NOT_READ_REASON` only where no answer is known. A new exported arrow function holds the rule and a unit test asserts each case.
- **`[decision-hide-unsupported]` An empty lane set read with the answer `unsupported` hides the group.** `discoveryGroups` treats `tickets` as unread when the answer is `unsupported`, whatever the lanes hold, so the group has `shows: false`, a null count and the absence sentence as its reason. A `failed` answer with kept lanes keeps showing them under the failure line, as the fleet inbox does.
- **`[decision-failure-reaches-tab]` `/api/board` carries `issueError`.** `discoveryLanes` reads it from `ensureCache(opts)` beside `issueAnswer` and `issueAbsence`, the board schema gains `issueError: z.string().nullable().optional()` (absent for an older server, read as no failure text), and `App.tsx` passes `board.issueAnswer` and `board.issueError` to `StoriesTab`.
- **`[decision-plans-unreadable]` The plans-unreadable line and the unread sentence do not show together.** Where `plansUnreadable` is true the tab shows its own line, and `discoveryGroups` takes `plansUnreadable` so it gives no second cause.
- **`[decision-arrow]` New code is arrow functions and TSDoc states behaviour.** The `ticketLanes` and `discoveryGroups` edits keep their signatures' doc blocks factual.

### Open Questions

- [ ] `[question-closed-fresher]` Does a row in `closedRows` always carry a read at least as new as the same number in `toggleRows`? `closedRows` refreshes each fleet pass and `toggleRows` is read on demand, so the plan says yes. Recommendation: confirm against `keptClosedRows` in the slice and compare `closedAt` where both hold one.
- [ ] `[question-failed-with-kept]` Where the answer is `failed` and kept lanes exist, does the tab show the lanes with the failure line above them, or hide the group? Recommendation: show the kept lanes with the failure text, because the rows were read and the fleet inbox does the same.
- [ ] `[question-wire-field]` Does `issueError` go on `/api/board`, or does the tab read `fleet.issueError` from the fleet poll it already has? Recommendation: `/api/board`, so the tab's reason follows the same payload as its lanes and one request answers both.

## Slices

### The ticket lanes agree with their readings

- `bug/discovery-ticket-lanes-agree-with-their-readings` — `ticketLanes` lanes the union of closed rows and toggle rows; `discoveryGroups` decides the reason from the answer, the failure text and the plans-unreadable flag, and hides an `unsupported` group; `/api/board` and the tab carry the failure text <!-- builds: the union in ticketLanes in packages/domain/src/rules/ticket-lanes.ts, the answer, failure text and plansUnreadable parameters of discoveryGroups in packages/domain/src/rules/discovery-groups.ts, issueError in discovery-lanes.ts and contract/schema.ts, the StoriesTab and App.tsx wiring --> <!-- tests: tests that fail before the change. packages/domain/test: ticketLanes with the toggle on lanes a row that closedRows holds and toggleRows lacks, lanes a row only toggleRows holds, and keeps the closedRows row where both hold one number (fails before: the closedRows-only row is in no lane); discoveryGroups with answer failed and a failure text gives that text as the reason (fails before: the unread sentence), with answer unsupported and three empty lanes hides the group and gives the absence sentence (fails before: Tickets (0) shows, reason null), with plansUnreadable gives no second reason. packages/board/test: discoveryLanes returns issueError beside issueAnswer; a StoriesTab render shows the failure text for a source mismatch and the absence sentence for unsupported --> → TBD → #4183

## Notes

Created on 2026-12-11 from issue #1829, members #1684, #1670 and #1780. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the union, the reason rule and the wiring each need the other's fixtures, and the tab test reads the domain's answer.

**Docs to update:** the TSDoc of `ticketLanes` and `discoveryGroups`.

**Proposed MoSCoW tier:** Should.
