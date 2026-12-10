# A board load during a request runs after it

> A call to the board's `load()` that a person's action or a pushed change makes while a board request is outstanding no longer vanishes: the client records it and runs one more load when the outstanding request ends, so the Archived toggle, a channel push, a Start work click and a return to the tab always reach the screen. A poll tick during a request is still dropped.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #2649
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1

## Changelog

- The board no longer drops a refresh that arrives during a poll. The Archived toggle, a channel push, a Start work click and the return to a hidden tab each trigger one follow-up load after the outstanding request ends. A poll tick that arrives during a request is still dropped, so a slow server gets no back-to-back polls, and at most one board request is live at a time.

<!-- Board impact: the board client's load path in `App.tsx` gains a follow-up load and one domain rule decides it. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

The plot-review of PR #2641 filed #2649 with one MEDIUM and three LOW findings. Verified on `origin/main` at `13bfe341f` on 2026-12-10, and every `App.tsx` line below re-read at `4f27712ec` the same day.

- **MEDIUM holds: `load()` drops a caller that arrives during a request.** The guard sits at `packages/board/src/app/App.tsx:453` (`if (boardLoadInFlight.current) return;`, ref declared at `:430`, cleared in `finally` at `:496`). The issue cited `App.tsx:388` and `packages/board/src/client/`; the file is `packages/board/src/app/App.tsx` and the lines moved.
- **Every caller loses its fetch while a request is outstanding.** `onShowArchived` calls `load()` at `:308` and `:311`, and the toggle is a fetch with a new `archived` scope, not a client-side re-filter (comment at `:298-301`). The `?archived=1` mount effect calls `load()` at `:316` after `loadClosed`. The effect at `:569` calls `load()` on mount and on every change of `starting`, which a Start work click moves; the Start work button counts `pulse` to learn its outcome. `listenForEvents({ refetch: () => void load() })` at `:579` is the channel push. The `onVisible` handler at `:819-821` is the return to a hidden tab. The `pollWhileShown` callback at `:572` is the resting poll and the 4 s starting-poll only. A poll in flight with the old scope drops the toggle's fetch, and the archived lane keeps its old state until the next poll, up to `POLL_MS` (30 s).
- **A poll tick loses nothing.** The request in flight is itself a fresh read of the same scope, and the next tick follows. Only the other callers carry a fact the request in flight may not have: a new scope, a change after the request started, a new `starting` count, or a return to the tab.
- **The decision lives in a `useRef` inside a component.** No test reaches it without a browser, and the issue notes that nothing tests the toggle or the push during an in-flight poll. `CLAUDE.md` rules that a decision belongs to the domain.
- **LOW dropped: the early fallback navigates to a server that is known to be down.** The issue itself calls it a trade-off the plan #2113 asks for, not a regression. No change is planned.
- **LOW dropped: the count comment describes the wrong path.** The ledger comment at `packages/board/test/integration/stubbed-tests-start-no-board.test.ts:880` still names a test "for a remembered click whose board later lands without the card", and `packages/board/test/integration/plan-link-click.browser.test.ts` holds no such test on `origin/main` (three tests, none holds a route). The test the finding describes no longer exists, and the line is a dated ledger entry.
- **LOW dropped: the two held-route tests have a hidden 12 s deadline.** `plan-link-click.browser.test.ts` has no `route`, `held` or `fulfill` call on `origin/main`. The tests the finding describes are gone. The new test in this plan holds no route past `BOARD_POLL_TIMEOUT_MS` and states the bound where it holds one.

## Design

### Approach

- **`[decision-rule-in-domain]` A domain rule decides what a load call does.** `packages/domain/src/rules/board-load-gate.ts` exports `LoadCause` (`'poll' | 'demand'`), `BoardLoadGate` (`{ inFlight: boolean; again: boolean }`), `IDLE_LOAD_GATE`, `requestLoad(gate, cause)` and `finishLoad(gate)`. `requestLoad` answers `{ action: 'start' | 'queued' | 'dropped', gate }`: `start` when no request is outstanding, whatever the cause; `queued` for a `demand` while one is outstanding, which sets `again`; `dropped` for a `poll` while one is outstanding, which leaves the gate unchanged. `finishLoad` answers `{ runAgain: boolean, gate }`: with `again` set it answers `runAgain: true` and the gate `{ inFlight: true, again: false }`, because the follow-up holds the slot; otherwise `runAgain: false` and `IDLE_LOAD_GATE`. Both are arrow functions, pure and synchronous, with factual TSDoc. `rules/event-window.ts` is the precedent for a client rule in the domain.
- **`[decision-poll-drops]` A poll during a request is dropped; every other caller is a `demand`.** The `pollWhileShown` callback at `App.tsx:572` passes `'poll'`. The callers at `:308`, `:311`, `:316`, `:569`, `:579` and `:821` pass `'demand'`, which is the parameter's default. On `origin/main` a tick that lands inside a slow request is dropped and the server gets an idle gap; with `/api/board` measured at 4.4-4.9 s under load (`App.tsx:132`, #2083) against the 4 s `STARTING_POLL_MS`, a queuing poll makes every tab send board requests back to back for as long as a start is outstanding. The correctness and operator jurors of panel round 1 proposed this split; the factory-fit juror read queued polls as intended and asked only that the plan state them, and that view lost, because a queued poll reads nothing the request in flight does not already read.
- **`[decision-coalesce-not-skip]` Many demands during one request make one follow-up.** Ten demands during one request set `again` once, and `finishLoad` answers `runAgain` once. The follow-up is one request, so at most one board request is live and no demand is lost.
- **`[decision-client-reads-the-rule]` `load(cause)` in `App.tsx` replaces `boardLoadInFlight` with a ref holding the gate and decides nothing.** It calls `requestLoad` at the top and returns on `queued` or `dropped`. On `start` it runs a loop: one request, then `finishLoad`, then the stored gate; it runs the next request when `runAgain` is true and leaves the loop otherwise. The loop never calls `load` from inside its own `useCallback`, so no self-reference meets TS7022. Each request reads `location.search` at its own start, so the toggle's new scope rides on the follow-up.
- **`[decision-follow-up-after-failure]` The follow-up runs after a failed request too.** A demand queued behind a request that timed out or answered 500 still reaches the board. The bound is the rule's and no more: a follow-up runs only where a demand arrived during the request before it, so a sequence of follow-ups lasts only while demands keep arriving, and a poll never extends it.
- **`[decision-failure-count]` A follow-up counts like any request.** `finally` bumps `pulse` once per request (`:500`), so a follow-up adds one attempt that the Start work button counts, and that attempt is a real re-read. `boardFailures` rises only for a request that did not reach the server (`:489`); a follow-up that does not reach adds one count toward `DIM_AFTER_FAILURES` (8, `:94`), and a demand against a dead server can reach the dim threshold one request sooner than polls alone. Polls add no follow-ups, so the resting rate the comment at `:86-93` describes holds.
- **`[decision-comment-update]` The comments name the split.** `BOARD_POLL_TIMEOUT_MS`'s comment at `:168-172`, the ref comment at `:423-429` and the guard comment at `:448-452` say a second call "skips"; each states that a poll is dropped and a demand is recorded and runs once after the request. The `DIM_AFTER_FAILURES` comment at `:86-93` gains one sentence: a follow-up after a demand counts as one more attempt.

### Open Questions

- [x] `[question-follow-up-delay]` Does the follow-up start at once, or after a short delay? **At once.** The trigger is a person's action or a pushed change, and a poll never queues (`[decision-poll-drops]`), so the cost is one extra request per burst of demands. A measured pile-up under load changes the rule's `finishLoad` answer, not the client's shape.
- [x] `[question-browser-test]` Can the catalogue harness hold one `/api/board` request while a second call arrives? **Yes.** `unreachable-overlay.browser.test.ts:312` holds `/api/board` through an async route handler, and a handler that awaits a test-controlled promise holds the first request. The common pattern `'**/api/board'` does not match `/api/board?archived=1`; `restart-control.browser.test.ts:53` uses `'**/api/board*'`, and the slice uses that pattern. The browser test is required; the slice does not ship without it.

## Slices

### Follow-up load

- `bug/a-board-load-during-a-request-runs-after-it` — `requestLoad` and `finishLoad` decide start, queue, drop and follow-up, and `load()` in `App.tsx` runs one follow-up load when a demand arrived during the request <!-- builds: board-load-gate.ts, LoadCause, BoardLoadGate, IDLE_LOAD_GATE, requestLoad, finishLoad, App.tsx load --> <!-- tests: tests that fail before the fix. packages/domain/test/board-load-gate.test.ts: requestLoad on an idle gate answers start for a poll and for a demand and marks it in flight; on a gate in flight a demand answers queued and sets again, and a poll answers dropped and leaves again false; ten demands during one request set again once; finishLoad after a queued demand answers runAgain true with inFlight true and again false; finishLoad with only dropped polls answers runAgain false and IDLE_LOAD_GATE (fails before the fix: no such export). packages/board/test/integration/board-load-follow-up.browser.test.ts, one it(: routes '**/api/events' to abort so no channel push adds a load; routes '**/api/issues/closed' with {"absence":null}; routes '**/api/board*' with a handler that answers a URL carrying archived=1 with a board whose Archived lane holds one card and every other URL with a board whose Archived lane is empty, counts requests and records the largest number in flight; opens the page on ?archived=1 and waits until no board request is in flight; arms the handler to hold the next request; toggles Archived off, so request A without the scope is held; toggles Archived on; releases A within 3 s of the toggle, so no hold reaches BOARD_POLL_TIMEOUT_MS (12 s); then asserts within 5 s, below POLL_MS (30 s), exactly one more board request whose URL carries archived=1, the Archived lane's card visible, and never more than one board request in flight (fails before the fix: the second toggle's load is dropped, no request follows A, and the wait times out) --> → TBD

## Notes

Created on 2026-12-10 from issue #2649, triaged the same day. The sprint file is unchanged. The issue stays open until the slice merges.

**Docs to update:** the comments on `BOARD_POLL_TIMEOUT_MS` (`:168-172`), `boardLoadInFlight` (`:423-429`), the guard in `load` (`:448-452`) and `DIM_AFTER_FAILURES` (`:86-93`) in `App.tsx` change with the code. The slice raises `EXPECTED_FILES` (108 at `:590`) and `EXPECTED_TESTS` (790 at `:1015`) in `stubbed-tests-start-no-board.test.ts` by one each, with one dated ledger line above each constant. The PR carries a changeset for `@plot-pm/board`.

**Collisions:** open PR #3943 edits other hunks of `App.tsx`; the second to land needs at most a rebase. The ledger constants conflict with every new browser test and resolve by counting.

**Proposed MoSCoW tier:** Could.

Amended 2026-12-10 from panel round 1 (8 amendments)
