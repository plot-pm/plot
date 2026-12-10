# Operator juror: a-board-load-during-a-request-runs-after-it

Position: amend

Lens: what a person running the fleet and the board sees before and after the change, whether a failure can read as success, and how to roll the change back.

## (a) Is the defect stated truly?

Mostly yes. On `origin/main` at `f2cf27e5f` the line numbers the plan cites hold exactly: the ref at `App.tsx:430`, the guard at `:453`, the clear in `finally` at `:496`, the toggle calls at `:308` and `:311`, the poll at `:572` and the channel push at `:579`. `App.tsx` has not changed between `13bfe341f` and `f2cf27e5f`. The operator symptom is real: an Archived toggle during a poll leaves the archived lane stale for up to `POLL_MS` (30 s), and the person sees a toggle that did nothing.

Two facts in the caller list are wrong or missing:

- The visibility return is not the `pollWhileShown` callback. `pollWhileShown` (`lib/event-listener.ts:91`) only runs a `setInterval`. The return to the tab is the separate `onVisible` handler at `App.tsx:821`.
- The plan omits the most operator-visible lost caller: `useEffect(() => { void load(); }, [load, starting])` at `:569`. A Start work click changes `starting` and calls `load()`; if a poll is in flight, that call is dropped too. The Start work button counts `pulse` (board re-reads, `:383-386`) to learn its outcome, so this is the caller a person watches most closely.

The three dropped LOW findings are argued from the code and I accept them.

## (b) Does the Approach fix it without a new defect?

It fixes the toggle, the push and the visibility return. It introduces one load change and makes one claim the specified rule cannot keep.

1. **A poll tick queues a follow-up, and during a start that makes requests back to back.** `STARTING_POLL_MS` is 4 s (`FLEET_POLL_MS`). The file's own comment on `POLL_TIMEOUT_MS` records `/api/board` at 4.4-4.9 s under load (2026-10-19, #2083). Today a tick that lands during such a request is dropped, so the server gets an idle gap until the next tick. Under the plan, every request that outlasts 4 s queues a follow-up, and the follow-up starts the moment the previous one ends. The result is continuous `/api/board` traffic from every open tab for as long as a start is outstanding, during exactly the contended period #2083 measured. At most one request stays live per tab, so the plan's stated invariant holds, but the idle gap disappears. A poll tick that arrives during a request is redundant: the request in flight is itself a fresh read of the same scope. The callers that genuinely lose information are the scope change (toggle), the push (a change after the request started), the visibility return and the `starting` change.

2. **"A follow-up that itself fails queues nothing" is not implementable with the specified rule.** `finishLoad(gate)` takes only `{ inFlight, again }`. It has no input saying whether the request failed or whether it was a follow-up, so it cannot answer `runAgain: false` for a failed follow-up whose `again` was set by a tick. With a hung server and a start outstanding, the chain never ends; it runs one 12 s request after another. The rate is close to today's, so the cost is small, but the plan states a bound the code will not have, and no listed test checks it.

3. **The failure counters move faster, and the comments that state their meaning do not change.** Each follow-up bumps `pulse` in `finally` and, on failure, increments `boardFailures`. `DIM_AFTER_FAILURES`'s comment (`:86-93`) says eight failures are "about four minutes of silence" on the 30 s poll. A toggle or a visibility return against a dead server now adds an extra counted failure. This does not make a failure read as success — every extra count is a real failed request — but the docs-to-update list should name the comment if amendment 1 is not taken.

Failure mistaken for success: none found. A queued caller returns at once, as today, and no caller awaits `load()` for its data (`:311`, `:316` and `:821` discard the result). The follow-up reads `location.search` at its own start, so it carries the toggle's scope.

Rollback: one slice, no persisted state, no config key, no index file. Reverting the merge commit restores the old guard. Nothing an operator has to clean up.

## (c) Are the slices and tests sufficient and fails-first?

One slice is the right size. Both listed tests fail before the fix: the unit test imports a module that does not exist, and the browser test sees no second request. The tests do not cover the two behaviours in (b): no test asserts that a poll tick during a request does or does not queue, and no test asserts that a failed follow-up ends the sequence.

`[question-browser-test]` has an answer on `origin/main`: `packages/board/test/integration/unreachable-overlay.browser.test.ts` already holds `/api/board` with `page.route` at `:312`, `:771` and `:802`. The escape clause "the browser test drops" is not needed, and it would leave the operator-facing claim "the archived lane shows the toggled state without waiting for a poll" unproven.

## (d) Amendments before approval

1. Give `requestLoad` the cause of the call (for example `'poll' | 'scope' | 'push' | 'visible' | 'start'`) and answer `skip` for `'poll'` while a request is in flight, or state in the Approach why back-to-back requests during a start are acceptable given the 4.4-4.9 s measurement against the 4 s `STARTING_POLL_MS`. Add a unit case: a poll during a request leaves `again` false and `finishLoad` answers `runAgain: false`.
2. Either give `finishLoad` the request's outcome and whether it was a follow-up, and add a unit case for "a failed follow-up answers `runAgain: false`", or delete `[decision-follow-up-after-failure]`'s second sentence and state the real bound: at most one live request per tab.
3. Correct the Motivation's caller list: the visibility return is `onVisible` at `App.tsx:821`, and add the `starting` effect at `:569` (the Start work click) as a lost caller.
4. Close `[question-browser-test]`: name `unreachable-overlay.browser.test.ts`'s held `/api/board` route as the precedent, remove the clause that lets the browser test drop, and state the hold duration as a number below `BOARD_POLL_TIMEOUT_MS` (12 s).
5. If amendment 1 is not taken, add the `DIM_AFTER_FAILURES` comment (`App.tsx:86-93`) to "Docs to update", because follow-ups become counted polls.

## What I read

- The plan file on the plan branch.
- `origin/main:packages/board/src/app/App.tsx` lines 86-180, 290-320, 380-600, 810-830, 1468-1480; grep for `boardLoadInFlight`, `load()` callers, `pulse`, `DIM_AFTER_FAILURES`, `boardFailures`.
- `origin/main:packages/board/src/app/lib/event-listener.ts` (`pollWhileShown`, `:91`).
- `origin/main:packages/board/test/integration/unreachable-overlay.browser.test.ts` (grep for `route(`).
- `origin/main:packages/board/test/integration/stubbed-tests-start-no-board.test.ts` (`EXPECTED_FILES = 108` at `:590`).
- `@plot-pm/domain` imports in `App.tsx` (the client already imports domain rules, so the new import has precedent).

## What I ran

- `git fetch -q origin main`; `git rev-parse --short origin/main` → `f2cf27e5f`.
- `git diff --stat 13bfe341f origin/main -- packages/board/src/app/App.tsx` → no change.
- `git show` and `git grep` over `origin/main` as listed above. No tests run; nothing edited except this file; nothing committed or pushed.
