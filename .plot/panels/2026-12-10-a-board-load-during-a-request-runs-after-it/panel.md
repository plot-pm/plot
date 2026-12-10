# Panel round 1: a-board-load-during-a-request-runs-after-it

- **Subject:** `docs/plans/2026-12-10-a-board-load-during-a-request-runs-after-it.md` (plan PR #4107, issue #2649)
- **Date:** 2026-12-10
- **Commitment:** `Position: proceed|amend|reject`
- **Reconcile:** `unanimous	amend	correctness,operator,factory-fit`

## Jurors

| Lens | Position | Evidence kind |
|---|---|---|
| correctness | amend | Read: `origin/main` at `f2cf27e5f` (`App.tsx`, `rules/event-window.ts`, the cited tests). Ran: read-only `git`; no test. |
| operator | amend | Read: `App.tsx` on `origin/main`, `unreachable-overlay.browser.test.ts`, the #2083 timing comment. Ran: read-only `git`. |
| factory-fit | amend | Read: `App.tsx`, the catalogue harness, existing browser tests. Ran: read-only `git`, `gh pr list --search "Plan:" --state open`. |

## Agreement

All three jurors confirm the defect on `origin/main`: the guard at `App.tsx:453` (ref `:430`, cleared `:496`) drops the Archived toggle (`:308`, `:311`) and the channel push (`:579`). All three accept the domain-rule shape and find no layering violation; `rules/event-window.ts` is the precedent.

## Disagreements

No juror disagrees on the position. Two jurors name a problem the third does not:

- **Polls queue a follow-up too.** correctness and operator both find that a poll tick during a request queues a follow-up under the plan's rule. With the 4 s starting-poll and `/api/board` measured at 4.4-4.9 s under load (#2083), each tab then sends board requests back to back with no idle gap. Both propose the same fix: `requestLoad` takes the caller's kind, and a `poll` during a request is dropped as today. factory-fit reads the same behaviour as intended and asks only that the plan state it (its amendment 4). This is a disagreement about whether the behaviour is a defect, not about the facts; amendment 1 below resolves it in the direction of the two jurors, because the plan's own Changelog promises "at most one board request is live" and says nothing about continuous load.
- **The browser test.** factory-fit finds that the common route pattern `'**/api/board'` likely does not match `/api/board?archived=1` and that the catalogue mock returns the same board for every query, so a test copied from existing ones sees no follow-up even after the fix and the agent takes the plan's escape clause. operator and correctness ask only that the escape clause go and that the test bound its hold. The three findings stack; none contradicts another.

## Shared blind spot

All three positions rest on reading. No juror ran a test, built the board, or held a request in a real browser, so the claim that the harness can hold `/api/board` rests on `unreachable-overlay.browser.test.ts` existing, not on a run. No juror checked how `load()` calling itself inside `useCallback` resolves its own reference (only correctness names TS7022), nor whether the follow-up's extra `setPulse` bump changes the pending-click button's attempt count. The implementing agent must answer both by running the slice's tests.

## Amendments

1. Give `requestLoad` the cause of the call (`'poll' | 'demand'`). A `poll` during a request is dropped as today; a `demand` (the Archived toggle, a channel push, the visibility return) queues one follow-up. Add unit tests for both.
2. Either pass the request's outcome into `finishLoad` and test that a failed follow-up ends the sequence, or remove the claim "a follow-up that itself fails queues nothing" from `[decision-follow-up-after-failure]`.
3. Correct the caller list: the visibility return is the `onVisible` handler at `App.tsx:818-821`, not `pollWhileShown` at `:572`; name the mount callers at `:316` and `:569` (the Start work `starting` effect).
4. State the effect of follow-ups on `boardFailures` and the `DIM_AFTER_FAILURES` threshold, and add that comment to "Docs to update" if follow-ups count as polls.
5. Close both open questions. Remove the clause that lets the browser test drop. Specify a route that matches the scoped URL (`/api/board?archived=1`) and answers it with a payload that differs from the unscoped one.
6. Make the browser test assert positively: from a page opened on `?archived=1`, toggle Archived off while the first request is held (so no `/api/issues/closed` route is needed), release it, and assert exactly one follow-up request within a bound below `POLL_MS` (30 s), no two requests overlapping, and every hold under `BOARD_POLL_TIMEOUT_MS` (12 s). State how the test handles the event stream.
7. Name how `load()` reaches itself for the follow-up (a ref to the latest `load`, or a loop inside it), so the slice avoids TS7022.
8. Note that the PR carries a changeset for `@plot-pm/board` and dated lines on both ledger counters in `stubbed-tests-start-no-board.test.ts`.

## Collisions

factory-fit found one open PR touching `App.tsx`, #3943, in other hunks; the second to land needs at most a rebase.
