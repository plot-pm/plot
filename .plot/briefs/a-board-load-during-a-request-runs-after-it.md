## Implementation brief — a-board-load-during-a-request-runs-after-it

- **Plan (canonical):** docs/plans/2026-12-10-a-board-load-during-a-request-runs-after-it.md on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4107 merged
- **Branch:** `bug/a-board-load-during-a-request-runs-after-it` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — the plot-review status on the PR. Issue #2649 stays open until the slice merges.

One slice, no `waits:` line. Open PR #3943 edits other hunks of `App.tsx`; whichever lands second rebases.

### What to build

`load()` in `packages/board/src/app/App.tsx` drops every call that arrives while a board request is outstanding (`if (boardLoadInFlight.current) return;` at `:453`). The Archived toggle (`:308`, `:311`), the `?archived=1` mount effect (`:316`), a Start work click (the `starting` effect at `:569`), a channel push (`:579`) and a tab becoming visible (`:819-821`) therefore lose their fetch. Observed: a poll in flight with the old scope drops the toggle's fetch, and the Archived lane keeps its old state until the next poll, up to `POLL_MS` (30 s).

Build one pure domain rule and make `load()` obey it:

- `packages/domain/src/rules/board-load-gate.ts` exports `LoadCause` (`'poll' | 'demand'`), `BoardLoadGate` (`{ inFlight, again }`), `IDLE_LOAD_GATE`, `requestLoad(gate, cause)` and `finishLoad(gate)`. `requestLoad` answers `start` on an idle gate for any cause, `queued` for a demand during a request (sets `again`), `dropped` for a poll during a request (gate unchanged). `finishLoad` with `again` set answers `runAgain: true` and the gate `{ inFlight: true, again: false }` (the follow-up holds the slot); otherwise `runAgain: false` and `IDLE_LOAD_GATE`. Arrow functions, pure, factual TSDoc. Model it on `rules/event-window.ts`. Export it from the domain package's index as the neighbours are.
- `load(cause = 'demand')` replaces `boardLoadInFlight` with a ref holding the gate. It calls `requestLoad`, returns on `queued` or `dropped`, and on `start` loops: one request, `finishLoad`, store the gate, run the next request while `runAgain`. The loop never calls `load` from inside its own `useCallback` (TS7022). Each request reads `location.search` at its own start, so the toggle's new scope rides on the follow-up.
- Only the `pollWhileShown` callback at `:572` passes `'poll'`. Every other caller is a demand.

### Settled decisions — do not re-derive them

- **A poll during a request is dropped, not queued.** The request in flight already reads the same scope. `/api/board` measures 4.4-4.9 s under load (`App.tsx:132`, #2083) against the 4 s `STARTING_POLL_MS`; a queued poll would make every tab send board requests back to back while a start is outstanding. Panel round 1 argued the opposite (queue everything); that view lost for this reason.
- **A tab return makes one board request.** Remove `void load()` from `onVisible` (`:821`) and keep `if (tab === 'delivery') void loadFleet()`. The listener's `onShow` (`lib/event-listener.ts:212-216`, wired through `:579`) already calls `refetch` on the same `visibilitychange`. Keeping both would run a request plus a follow-up that reads nothing new.
- **Many demands during one request make one follow-up.** Ten demands set `again` once. At most one board request is live per tab.
- **The follow-up runs after a failed request too** (timeout, 500). It runs only where a demand arrived during the request before it, and a poll never extends the chain.
- **The follow-up starts at once**, with no delay.
- **A follow-up counts like any request.** `finally` still bumps `pulse` once per request (`:500`); `boardFailures` rises only for a request that did not reach the server. Do not add exemptions. The Start work button's `gave-up` can arrive sooner than the "about three pulses (~12 s)" comment at `:99`; each such pulse is a real re-read.
- **Comments change with the code.** `BOARD_POLL_TIMEOUT_MS` (`:168-172`), the ref comment (`:423-429`) and the guard comment (`:448-452`) say a second call "skips"; state that a poll is dropped and a demand is recorded and runs once after the request. Add one sentence to `DIM_AFTER_FAILURES` (`:86-93`): a follow-up counts as one more attempt. The `onVisible` comment (`:806-814`) says the listener's show-time refetch makes the one board request and the handler loads the fleet only.
- **Dropped findings, do not act on them:** the early fallback navigating to a known-down server (a trade-off plan #2113 asks for), the stale count comment at `stubbed-tests-start-no-board.test.ts:880` as a *finding* (it is a dated ledger entry), and the two held-route tests with a 12 s deadline (the tests no longer exist).
- **Absent is not false, and read the exit code, not the emptiness** carry over from the repo's other rules; neither applies here beyond the arrow-function rule: every function you write is an arrow.

### Done when

The plan's `## Slices` `<!-- tests: -->` block is the specification. Lift these:

- `packages/domain/test/board-load-gate.test.ts`: the five cases the plan lists (start for both causes on idle; demand queued and poll dropped on a busy gate; ten demands set `again` once; `finishLoad` after a queued demand answers `runAgain` with `inFlight: true, again: false`; `finishLoad` after only dropped polls answers `IDLE_LOAD_GATE`). The ten-demands case catches a counter in place of a flag.
- `packages/board/test/integration/board-load-follow-up.browser.test.ts`, two `it(`:
  1. Toggle during a held request. Route `'**/api/board*'` (not `'**/api/board'`, which misses `?archived=1`; `restart-control.browser.test.ts:53` uses the working pattern), `'**/api/events'` to abort, `'**/api/issues/closed'` to `{"absence":null}`. Open with `cat.open(..., { tab: 'discovery', route })` then `page.goto` to `?tab=discovery&archived=1`, as `discovery-groups-toggle.browser.test.ts:55-58` does. Hold request A (URL lacks `archived=1`), toggle Archived, release A only after the `/api/issues/closed` response arrived and 200 ms passed, within 3 s of the toggle so no hold reaches `BOARD_POLL_TIMEOUT_MS` (12 s). A release before the toggle's `load()` lands passes on `origin/main`, because the load then starts on an idle gate. Then wait up to 5 s (below `POLL_MS`) for exactly one request carrying `archived=1` that started after A, counting only requests that start after the toggle so a poll tick cannot enter the count. Assert the Archived card visible and never more than one board request in flight. It fails before the fix on the request count, not on the card: the card from the page load stays on screen while A is held.
  2. Tab return. On the idle page, set `document.visibilityState` to `'hidden'` then `'visible'`, dispatch `visibilitychange` once each, assert exactly one board request starts after the visible event within 5 s. It passes on `origin/main` and fails if `onVisible` keeps its `load()` (two requests).
- `stubbed-tests-start-no-board.test.ts`: raise `EXPECTED_FILES` (108 at `:590`) by one and `EXPECTED_TESTS` (790 at `:1015`) by two, each with one dated ledger line above the constant. They conflict with every new browser test and with #3943 (draft, from an older base, 104/772): recount, never copy.
- A changeset for `@plot-pm/board`, description first and the `bumps:` block, if any, last.

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not bind it. Commit no generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/board/src/app/App.tsx` (the `load` path, the four comments and the `onVisible` handler), `packages/domain/src/rules/board-load-gate.ts` with its export and test, `packages/board/test/integration/board-load-follow-up.browser.test.ts`, the two ledger constants in `stubbed-tests-start-no-board.test.ts`, and one changeset. Open PR #3943 edits other hunks of `App.tsx`; do not touch its hunks. No plan-format, template, helper-script or `docs/plans` change.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
