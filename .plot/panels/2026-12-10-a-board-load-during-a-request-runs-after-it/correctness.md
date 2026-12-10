# Correctness juror

Position: amend

Lens: correctness against `origin/main` at `f2cf27e5f` (2026-12-10).

## (a) Is the defect stated truly?

Yes for the MEDIUM, with one wrong citation.

- `packages/board/src/app/App.tsx:453` holds `if (boardLoadInFlight.current) return;`, the ref is declared at `:430`, and `finally` clears it at `:496`. All three line numbers hold on `origin/main`.
- `onShowArchived` calls `load()` at `:308` and `:311`, and the comment at `:297-300` says the toggle is a fetch with a new `archived` scope. `history.replaceState` in `writeShowArchived` (`:269-272`) moves `location.search` before `load()` runs, and `load()` reads `boardPath(location.search)` at its own start. A poll in flight with the old scope therefore drops the toggle's fetch, and the lane waits for the next tick (`POLL_MS` = 30 s, `:55`). The defect is real.
- `listenForEvents({ refetch: () => void load() })` at `:579` is the channel push. True.
- **Wrong:** the plan says the `pollWhileShown` callback at `:572` covers "the visibility return". `pollWhileShown`'s own TSDoc (`lib/event-listener.ts`) says a shown page "polls nothing at once, since the page's own `visibilitychange` handler reloads on return". The visibility return is the separate `onVisible` handler at `App.tsx:818-821`, which calls `load()` at `:821`. The conclusion (the visibility return loses its fetch) still holds; the citation does not.
- The plan omits two further callers: the mount effect at `:569` and the `?archived=1` mount effect at `:316`. Neither changes the defect, but a list headed "three callers" reads as complete.
- The three LOW dismissals are outside this lens; I did not re-verify the `plan-link-click` claims beyond noting they are plausible.

## (b) Does the Approach fix it without a new defect?

It fixes the demand callers. It adds one behaviour change the plan claims it does not have.

- **The bound in `[decision-follow-up-after-failure]` is false for the specified API.** The plan says "a follow-up that itself fails queues nothing, so the sequence ends after one extra request". The gate is `{ inFlight, again }`, `requestLoad` sets `again` whenever `inFlight` is true, and `finishLoad(gate)` takes no outcome and no "this was a follow-up" fact. Nothing in that API can make a failed follow-up queue nothing. Any caller that arrives during the follow-up queues another one.
- **The poll chains back-to-back under a slow server.** During a start, `STARTING_POLL_MS` is 4 s (`:106`) and `BOARD_POLL_TIMEOUT_MS` is 12 s (`:174`). On `origin/main` a tick during a slow request is dropped, so the next request starts up to 4 s after the last one ends. With the plan, every slow request is followed at once by another, because a 4 s tick always lands inside a request longer than 4 s. The board then always has one request outstanding against the server whose ambient contention the comment at `:160-163` describes. "At most one live" still holds; "the sequence ends after one extra request" does not.
- **Failures count faster.** Each failed follow-up increments `boardFailures` (`:485`), and `DIM_AFTER_FAILURES` is 8 (`:94`). Back-to-back failures reach the dim threshold sooner than ticks spaced by the poll. The plan does not state this change.
- A poll tick does not need a follow-up: the next tick already covers it. Only a demand caller (the toggle, the channel push, the visibility return, the mount effects) carries a fact the in-flight request may not have. Distinguishing the two removes both side effects above and keeps the fix.
- Layering: a pure rule in `packages/domain/src/rules/` with a test in `packages/domain/test/` matches the precedent `rules/event-window.ts` and `test/event-window.test.ts`, which `lib/event-listener.ts` already imports. `App.tsx` already imports rules by subpath (`@plot-pm/domain/rules/board-tab`). No port, no spawn, arrow functions. No layering violation.
- Implementation risk worth naming: `load` calling `load()` from inside its own `useCallback` initializer can trip TS7022 (implicit `any` through a self-referencing initializer) depending on inference. A ref to the current `load`, or an explicit `useCallback<() => Promise<void>>`, avoids it.

## (c) Are the slices and tests sufficient and fails-first?

Mostly; two gaps.

- The domain test fails first only by a missing export. That is the repo's usual fails-first for a new rule and is acceptable. It does not test the plan's own "a failed follow-up queues nothing" claim, which (b) shows the API cannot satisfy. Whatever bound the plan keeps needs a unit test.
- The browser test is feasible: `dead-fetch.browser.test.ts` already holds a route by never fulfilling it, and 12 files on `origin/main` use `page.route`. `discovery-groups-toggle.browser.test.ts` already drives `getByLabel('Show archived')`.
- "Exactly one more request" is fragile. The page's channel listener and the visibility handler can each add a load inside the test's window, and the plan does not say how the harness keeps them silent. Before the fix the test fails by the absence of a request, which needs a stated wait; a positive assertion (a request carrying `archived=1` arrives within a bound well below `POLL_MS`) fails first by timeout and is not racy.
- Toggling on calls `loadClosed()` first (`:311`); the harness must answer `GET /api/issues/closed`, or the test depends on `loadClosed` swallowing its own error. The plan should state which.

## (d) Amendments before approval

1. Make the follow-up bound true. Give `requestLoad` the caller's kind, for example `requestLoad(gate, 'poll' | 'demand')`: a poll during a request is dropped as on `origin/main`, a demand during a request sets `again`. Replace the sentence "a follow-up that itself fails queues nothing" with the bound the rule actually gives, and add unit tests: a poll on a gate in flight answers `dropped` and leaves `again` false; a demand sets it; ten demands set it once.
2. Correct the Motivation: the visibility return is `onVisible` at `App.tsx:818-821`, not the `pollWhileShown` callback at `:572`. Name the mount callers at `:316` and `:569`, or say the list covers only the callers that change scope or carry a push.
3. State the `boardFailures` / `DIM_AFTER_FAILURES` effect of a failed follow-up, or show that amendment 1 removes it.
4. Browser test: assert positively that one `/api/board` request carrying `archived=1` arrives within a stated bound below `POLL_MS` after the held request is fulfilled, assert that no two board requests overlap, say how the event stream and `/api/issues/closed` are handled in the harness, and fulfil the held request before `BOARD_POLL_TIMEOUT_MS`.
5. Name how `load()` re-invokes itself (a ref to the current `load`, or an explicit callback type) so the slice does not meet TS7022.

## What I read and ran

Read:
- `docs/plans/2026-12-10-a-board-load-during-a-request-runs-after-it.md` (plan branch).
- `git show origin/main:packages/board/src/app/App.tsx`, lines 1-60, 160-180, 262-320, 415-640, 810-825.
- `git show origin/main:packages/board/src/app/lib/event-listener.ts` (imports, `pollWhileShown`, `listenForEvents` doc).
- `git show origin/main:packages/domain/src/rules/event-window.ts` (precedent rule).
- `git show origin/main:packages/board/test/integration/dead-fetch.browser.test.ts` and `discovery-groups-toggle.browser.test.ts` (grep for route holding and the Archived toggle).
- `git show origin/main:packages/board/test/integration/stubbed-tests-start-no-board.test.ts` (grep `EXPECTED_FILES`, 108).

Ran:
- `git fetch -q origin main`; `git log -1 origin/main` (`f2cf27e5f`).
- `git grep` over `origin/main` for `boardLoadInFlight`, `load()`, `writeShowArchived`, `ruleEventWindow`, `page.route`, `archived` in browser tests, and the domain test layout.
- No tests run; no file edited except this verdict.
