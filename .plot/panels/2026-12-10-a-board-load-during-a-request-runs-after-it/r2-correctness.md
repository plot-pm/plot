# Round 2: correctness

Position: amend

## (a) Is the defect stated truly?

Yes. On `origin/main` at `4f27712ec` the guard is at `packages/board/src/app/App.tsx:453` (`if (boardLoadInFlight.current) return;`), the ref at `:430`, the clear in `finally` at `:496`, and the `pulse` bump at `:500`. The callers sit where the plan says: `:308` and `:311` (`onShowArchived`), `:316` (the `?archived=1` mount effect), `:569` (the `[load, starting]` effect), `:572` (`pollWhileShown`), `:579` (`listenForEvents`), `:821` (`onVisible`). `boardFailures` rises only on `!reached` at `:489`; `DIM_AFTER_FAILURES = 8` at `:94`; the 4.4-4.9 s figure is at `:132`; `BOARD_POLL_TIMEOUT_MS = 12_000` at `:174`, its comment at `:165-173`. `writeShowArchived` (`:269-272`) calls `history.replaceState` synchronously, and `boardPath` (`lib/archived-toggle.ts:34`) reads `location.search`, so a follow-up started after the toggle carries the new scope. No effect depends on `showArchived`, so nothing else re-fetches after a dropped toggle; the lane waits for the next 30 s tick. The ledger line at `stubbed-tests-start-no-board.test.ts:878-882` and the constants at `:590` (108) and `:1015` (790) are as cited.

One caller is understated. `listenForEvents` (`lib/event-listener.ts:175`) also calls `refetch` from its own `onShow` when the page shows again, so a return to the tab reaches `load()` twice: through `:821` and through `:579`. Both are `demand` under the plan, so the second one queues one follow-up behind the first on every tab return. That is one extra board request per return, bounded, and within the plan's own rule; the plan should name it so the reviewer of the slice does not read it as a bug.

## (b) Does the Approach fix it without a new defect?

Yes. The gate rule is correct on its own terms: `start` when idle, `queued` sets `again` for a demand, `dropped` leaves a poll's gate unchanged, and `finishLoad` hands the slot to the follow-up, so at most one request is live and many demands coalesce into one. `pollWhileShown` polls nothing at once on show (`event-listener.ts:82-95`), so the `poll` cause never coincides with a mount demand. The loop inside `load` avoids a self-reference and TS7022. Each request reads `location.search` at its own start. The rule is a pure, synchronous arrow-function module in `packages/domain/src/rules/`, the `./rules/*` export (`packages/domain/package.json:15`) lets `App.tsx` import it as `@plot-pm/domain/rules/board-load-gate` like its other rule imports (`App.tsx:11-14`), and `packages/domain/test/event-window.test.ts` is the test-path precedent. No layering issue.

## (c) Are the slices and tests sufficient and fails-first?

The unit tests fail first (the module does not exist) and cover every branch of both functions.

The browser test is not reliably fails-first as written. The second toggle (Archived on) does not call `load()` at once: it runs `loadClosed().then(() => load())` (`App.tsx:311`), so the demand reaches `load()` only after `/api/issues/closed` has answered and `res.json()` has resolved (`:288-296`). The plan says only "releases A within 3 s of the toggle". A test that releases A right after the click can release it before the `.then` runs; on `origin/main` the load then starts on an idle gate, the follow-up the test expects appears, and the test passes without the fix. The release must wait for evidence that the toggle's `load()` call has happened while A is held.

A minor timing risk also exists: the 30 s resting poll counts from mount, and a tick inside the 5 s assertion window adds an unscoped request and breaks "exactly one more". The test runs in seconds, so this needs a sentence, not a redesign.

## (d) Round-1 amendments

- 1 applied: `LoadCause`, `requestLoad(gate, cause)`, unit tests for both causes.
- 2 applied by removal of the claim; `[decision-follow-up-after-failure]` now states the bound correctly.
- 3 applied: `onVisible` at `:819-821`, mount callers `:316` and `:569` named.
- 4 applied: `[decision-failure-count]` and the `DIM_AFTER_FAILURES` comment in Docs to update.
- 5 applied: both questions closed, the escape clause gone, `'**/api/board*'` with a scoped payload that differs.
- 6 not applied as written. The amendment asked to toggle Archived off while the first request is held, "so no `/api/issues/closed` route is needed". The plan instead toggles off, holds that request, and toggles on, which routes `/api/issues/closed` and puts `loadClosed()` between the click and the demand. That change introduces the race in (c). The other parts of 6 (bound below `POLL_MS`, no overlap, holds under 12 s, event stream aborted) are applied.
- 7 applied: a loop inside `load`.
- 8 applied: changeset and dated ledger lines.

## (e) Amendments before approval

1. In the browser test, release request A only after the `/api/issues/closed` request has been answered (wait for its response) and a settle of at least 200 ms has passed, still within the 3 s bound, so the toggle's `load()` call lands while A is held; state in the test that a release before that point passes on `origin/main`. Alternatively, apply round-1 amendment 6 as written (toggle off while a scoped request is held, assert the unscoped follow-up and the empty Archived lane), which has no `loadClosed()` in the path.
2. State the poll-tick bound in the test: the assertion window must end before 30 s after mount, or the test counts only requests started after the toggle with a URL carrying `archived=1`.
3. In Motivation or `[decision-poll-drops]`, name that `listenForEvents`'s `onShow` (`lib/event-listener.ts`, the `onShow` handler passed to `whileShown`) also refetches on a return to the tab, so a return makes one request plus one follow-up.

## What I read and ran

Read: the plan at `30fadb92b`; `panel.md`; `origin/main` at `4f27712ec`: `packages/board/src/app/App.tsx` (lines 55, 80-106, 128-174, 262-320, 420-505, 555-590, 810-825), `packages/board/src/app/lib/event-listener.ts` (80-260), `packages/board/src/app/lib/archived-toggle.ts:34` by grep, `packages/domain/src/rules/event-window.ts` head, `packages/domain/package.json` exports, `stubbed-tests-start-no-board.test.ts` (`:590`, `:878-882`, `:1015`), `unreachable-overlay.browser.test.ts` (`:300-330`, route lines by grep), `restart-control.browser.test.ts:48-58`.

Ran: `git fetch -q origin main`, `git log`, `git show origin/main:<path>`, `git grep` on `origin/main`, `git ls-tree`, `git diff --stat 45b43d99f 30fadb92b`. No test, no build, no browser.
