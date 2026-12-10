# A board load during a request runs after it

> A call to the board's `load()` that arrives while a board request is outstanding no longer vanishes: the client records it and runs one more load when the outstanding request ends, so the Archived toggle, a channel push and a return to the tab always reach the screen.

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

- The board no longer drops a refresh that arrives during a poll. The Archived toggle, a channel push and the return to a hidden tab each trigger one follow-up load after the outstanding request ends, and still at most one board request is live at a time.

<!-- Board impact: the board client's load path in `App.tsx` gains a follow-up load and one domain rule decides it. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

The plot-review of PR #2641 filed #2649 with one MEDIUM and three LOW findings. Verified on `origin/main` at `13bfe341f` on 2026-12-10.

- **MEDIUM holds: `load()` drops a caller that arrives during a request.** The guard sits at `packages/board/src/app/App.tsx:453` (`if (boardLoadInFlight.current) return;`, ref declared at `:430`, cleared in `finally` at `:496`). The issue cited `App.tsx:388` and `packages/board/src/client/`; the file is `packages/board/src/app/App.tsx` and the lines moved.
- **Three callers lose their fetch.** `onShowArchived` calls `load()` at `:308` and `:311`, and the toggle is a fetch with a new `archived` scope, not a client-side re-filter (comment at `:297-300`). `listenForEvents({ refetch: () => void load() })` at `:579` is the channel push. The `pollWhileShown` callback at `:572` covers the resting poll, the 4 s starting-poll and the visibility return. A poll in flight with the old scope drops the toggle's fetch, and the archived lane keeps its old state until the next poll, up to `POLL_MS` (30 s).
- **The decision lives in a `useRef` inside a component.** No test reaches it without a browser, and the issue notes that nothing tests the toggle or the push during an in-flight poll. `CLAUDE.md` rules that a decision belongs to the domain.
- **LOW dropped: the early fallback navigates to a server that is known to be down.** The issue itself calls it a trade-off the plan #2113 asks for, not a regression. No change is planned.
- **LOW dropped: the count comment describes the wrong path.** The ledger comment at `packages/board/test/integration/stubbed-tests-start-no-board.test.ts:880` still names a test "for a remembered click whose board later lands without the card", and `packages/board/test/integration/plan-link-click.browser.test.ts` holds no such test on `origin/main` (three tests, none holds a route). The test the finding describes no longer exists, and the line is a dated ledger entry.
- **LOW dropped: the two held-route tests have a hidden 12 s deadline.** `plan-link-click.browser.test.ts` has no `route`, `held` or `fulfill` call on `origin/main`. The tests the finding describes are gone. The new test in this plan holds no route past `BOARD_POLL_TIMEOUT_MS` and states the bound where it holds one.

## Design

### Approach

- **`[decision-rule-in-domain]` A domain rule decides what a load call does.** `packages/domain/src/rules/board-load-gate.ts` exports `BoardLoadGate` (`{ inFlight: boolean; again: boolean }`), `IDLE_LOAD_GATE`, `requestLoad(gate)` and `finishLoad(gate)`. `requestLoad` answers `{ action: 'start' | 'queued', gate }`: `start` when no request is outstanding, `queued` when one is. `finishLoad` answers `{ runAgain: boolean, gate }`: `runAgain` is true when a call was queued. Both are arrow functions, pure and synchronous, with factual TSDoc.
- **`[decision-coalesce-not-skip]` Many queued calls make one follow-up.** Ten calls during one request set `again` once, and `finishLoad` answers `runAgain` once. The follow-up is one request, so at most one board request is live and none is lost.
- **`[decision-client-reads-the-rule]` `load()` in `App.tsx` replaces `boardLoadInFlight` with a ref holding the gate and decides nothing.** It calls `requestLoad` at the top and returns on `queued`. In `finally` it calls `finishLoad`, stores the gate, and calls `load()` again when `runAgain` is true. The follow-up reads `location.search` at its own start, so the toggle's new scope rides on it.
- **`[decision-follow-up-after-failure]` The follow-up runs after a failed request too.** A call queued behind a request that timed out or answered 500 still reaches the board. A follow-up that itself fails queues nothing, so the sequence ends after one extra request.
- **`[decision-comment-update]` The comments at `App.tsx:171-172` and `:424-429` name the coalescing.** `BOARD_POLL_TIMEOUT_MS`'s comment says a second call "skips" and the ref comment says the same; both state that the call is recorded and runs once after the request.

### Open Questions

- [ ] `[question-follow-up-delay]` Does the follow-up start at once, or after a short delay? An immediate follow-up after a 12 s timeout asks a server that just failed to answer. The slice starts at once, because the trigger is a person's action or a pushed change, and the one-extra-request bound limits the cost. A measured pile-up under load changes the rule's `finishLoad` answer, not the client's shape.
- [ ] `[question-browser-test]` Can the catalogue harness hold one `/api/board` request while a second call arrives? The slice holds the first request with a Playwright route, toggles Archived, then fulfils the first request and asserts a second request carrying `archived=1`. If the harness cannot hold a route, the unit test of the rule stands alone and the browser test drops, with the reason stated in the commit.

## Slices

### Follow-up load

- `bug/a-board-load-during-a-request-runs-after-it` — `requestLoad` and `finishLoad` decide start, queue and follow-up, and `load()` in `App.tsx` runs one follow-up load when a call arrived during the request <!-- builds: board-load-gate.ts, BoardLoadGate, IDLE_LOAD_GATE, requestLoad, finishLoad, App.tsx load --> <!-- tests: tests that fail before the fix. packages/domain/test/board-load-gate.test.ts: requestLoad on an idle gate answers start and marks it in flight, on a gate in flight answers queued and sets again, ten requests during one request set again once, finishLoad answers runAgain true after a queued call and false otherwise, and finishLoad clears inFlight (fails before the fix: no such export). packages/board/test/integration/board-load-follow-up.browser.test.ts: with the first /api/board request held, toggling Archived on starts no second request, and after the first is fulfilled exactly one more request is sent whose URL carries the archived scope, and the archived lane shows the toggled state without waiting for a poll (fails before the fix: no second request is sent) --> → TBD

## Notes

Created on 2026-12-10 from issue #2649, triaged the same day. The sprint file is unchanged. The issue stays open until the slice merges.

**Docs to update:** the comments on `BOARD_POLL_TIMEOUT_MS` and `boardLoadInFlight` in `App.tsx` change with the code. The slice adds one `it(` to the count ledger in `stubbed-tests-start-no-board.test.ts` and one file to `EXPECTED_FILES`.

**Proposed MoSCoW tier:** Could.
