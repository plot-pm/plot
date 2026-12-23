# The board says when its index or stream fails

> The board shows a PR-index read that fails after an earlier success as a healthy read, and the leader tab's event stream stays closed after an error; the board names the failure as a domain property the view shows, the leader tab reopens a closed stream after a delay, and the channel-events tests wait on receipts instead of time.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #1832
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4161 merged
- **Started:** 2026-12-11, Jan Wloka, `bug/the-board-says-when-its-index-or-stream-fails`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-12, v2.47.0

## Changelog

- A board whose PR-index read fails after an earlier success sets `prError` from the fleet's bridged error where one exists, and otherwise from the read failure. The board keeps serving the last maps and shows the failure beside their age.
- A leader tab whose shared `EventSource` reaches `CLOSED` closes it and opens a new one after a delay, so the tabs of the browser hear the channel again without a reload.
- The `channel-events` heartbeat and no-channel tests assert absence after a receipt event instead of after a fixed wait.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board's PR note shows a failure it hid before, and the page's event listener gains a reopen path. -->

## Motivation

Tracking issue #1832 collects review findings of the board's reads. This plan takes two members and one test finding:

- **#1565** (review of #1560, "the board writes no index"): a PR-index read that fails after a success shows no note.
- **#1555** (review of #1553, `bug/the-page-hears-the-last-event`): a failed leader stream deafens every tab of the browser, and two tests assert absence by time.

Verified on `origin/main` at `eea256a2d` on 2026-12-11. All three findings still hold; the line numbers moved:

- **The failed read after a success is silent.** `readPrsFromStore` (`packages/board/src/server/fleet.ts:3092-3112`) sets `prError` only in the branch `entry.prAt === null`, to the fixed text "the fleet has left no PR index to read". A failed or null read with `prAt !== null` changes nothing, so `adoptPublishedSchedule` (`:3122-3127`) leaves `prError` at the published value, usually `null`, while the board serves the old maps. In the cold case the fixed text also wins over a published `prError`, which names the specific cause. The test `names an unreadable index instead of leaving the reader looking healthy` (`packages/board/test/unit/board-reads-the-fleet-bridge.test.ts:344`) seeds no store, so it covers the cold case only.
- **The leader stream never reopens.** `listenForEvents` sets `source.onerror = () => undefined` (`packages/board/src/app/lib/event-listener.ts:206`) and `EventSourceLike` (`:11-15`) has no `readyState`. A non-200 answer or a wrong content type leaves the `EventSource` at `CLOSED`, which does not reconnect, while the leader tab keeps the Web Lock; every tab of the browser stays deaf until a person reloads the unknown leader tab. The 30 s poll still runs, so the page is stale and not blind.
- **Two tests assert absence by time.** `packages/board/test/integration/channel-events.test.ts:170-171` waits 120 ms in the heartbeat test and `:181` waits 100 ms in the no-channel test.

Not carried here, with the reason: #1565 also lists `branchAges(refsFor(opts))` running on every owned tick (now `fleet.ts:3888`), the `prNextAt` value that `prNote` renders as the host's reset, three TSDoc and changeset findings, and an older-fleetd wrong-version case. They change cost and wording, not what the board says about a failure, and stay on #1832. The `page-hears-channel.browser.test.ts` absence checks of #1555 L2 also stay on #1832.

## Design

### Approach

- **`[decision-failure-is-a-domain-fact]` A pure rule names the index failure, and the view shows its word.** `prIndexFailure` in `packages/domain/src/rules/` takes the read's outcome (`read`, `missing`, `unreadable`), whether the board has served a read before (`prAt` not null) and the published `prError`, and returns the text for `prError` or null. A published `prError` wins over the generic cause, cold or warm. A missing or unreadable store with no published error reads "the fleet has left no PR index to read" when cold and "the PR index is missing or unreadable; showing the last read" when warm. A `read` outcome returns the published error and nothing else. `readPrsFromStore` calls the rule and assigns the result; it decides nothing itself. Arrow function, factual TSDoc.
- **`[decision-keep-last-maps]` The board keeps serving the last maps on a failed read.** Dropping them would blank the board for a transient failure. The note carries the failure and `prAgeSeconds` already says how old the maps are.
- **`[decision-reopen-closed-stream]` A closed stream reopens after a delay, decided by a rule.** `EventSourceLike` gains `readyState: number`. `streamReopenDelay` in `event-listener.ts` (or the domain, where the app imports it today) takes `readyState` and the number of reopen attempts since the last message and returns a delay in ms or null: null for `CONNECTING` and `OPEN`, because `EventSource` reconnects by itself, and a bounded back-off for `CLOSED`. `onerror` calls it; for a delay it closes the source, waits with a timer the cleanup function clears, and opens a new one. A message resets the attempt count. A hidden page closes the stream through `whileShown` as before, and the pending timer dies with it.
- **`[decision-receipt-waits]` The two absence tests publish a receipt and wait on it.** The heartbeat test publishes a finding after the heartbeats and waits for exactly the welcome and that finding; the no-channel test starts a channel afterwards and waits for the welcome that proves the stream was open and silent before. Neither test sleeps. The file header already states "Waits are on messages and on `until`, never on a bare sleep".

### Open Questions

- [ ] `[question-reopen-bound]` How many reopen attempts and what delay? Recommendation: 2 s doubling to 30 s, matching the 30 s poll, and no attempt limit while the page shows, so a board that starts later is heard.
- [ ] `[question-warm-wording]` Does the warm note keep serving "showing the last read" next to the age, or does the age alone suffice? Recommendation: name the failure, because an age with no cause reads as a slow fleet.
- [ ] `[question-listener-home]` Does `streamReopenDelay` live in the domain package or beside `event-listener.ts`? The listener is app code; Recommendation: the domain, so the rule has a unit test without a browser (CLAUDE.md, "Every rendered state is a domain property").

## Slices

### The board names a failed index read and reopens a closed stream

- `bug/the-board-says-when-its-index-or-stream-fails` — `prIndexFailure` sets `prError` on a warm failed read, `streamReopenDelay` makes the leader tab reopen a `CLOSED` stream, and the two `channel-events` tests wait on receipts <!-- builds: prIndexFailure and streamReopenDelay in packages/domain/src/rules, the call in readPrsFromStore in packages/board/src/server/fleet.ts, readyState on EventSourceLike and the onerror reopen path in packages/board/src/app/lib/event-listener.ts, the two receipt waits in packages/board/test/integration/channel-events.test.ts --> <!-- tests: tests that fail before the change. packages/domain/test: prIndexFailure returns the published error over the generic text cold and warm, returns the warm text for a missing or unreadable store after a success, returns null for a read (fails before: the export is missing); streamReopenDelay returns null for CONNECTING and OPEN, a growing delay capped at the bound for CLOSED, and restarts after a message. packages/board/test/unit/board-reads-the-fleet-bridge.test.ts: seed the store, refresh, then corrupt it and change its version, and the entry's prError names the failure while the maps stay (fails before: prError stays null); a published prError wins over the generic text on a cold board. packages/board/test/unit/event-listener.test.ts: a source that reports readyState 2 on error is closed and a second source is opened after the delay, a source at readyState 0 is left alone, and cleanup clears the pending reopen (fails before: no second open). packages/board/test/integration/channel-events.test.ts: the heartbeat and no-channel tests contain no fixed wait and pass on a loaded runner --> → TBD → #4182

## Notes

Created on 2026-12-11 from issue #1832, members #1565 and #1555. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch. The failure word and the reopen rule are small, share one review theme (the board reports neither failure), and touch no common file, so a split would add a PR and no isolation.

**Docs to update:** the TSDoc of `readPrsFromStore`, `listenForEvents` (its sentence "A stream error is dropped on purpose" no longer holds) and `EventSourceLike`; the `prError` TSDoc in `host-notes.ts`.

**Proposed MoSCoW tier:** Should.
