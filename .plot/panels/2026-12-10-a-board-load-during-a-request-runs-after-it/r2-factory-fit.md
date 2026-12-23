# Factory-fit verdict, round 2

Position: amend

Lens: can an unattended fleet agent build the slice from the plan alone in one PR; sizing and order; blocking open questions; whether the browser test is buildable in the catalogue harness; collisions with open PRs. Checked against `origin/main` at `4f27712ec`, the commit the plan cites for its `App.tsx` lines.

## (a) Defect statement

True. Every cited line holds at `4f27712ec`: the ref at `App.tsx:430`, the guard at `:453`, the clear at `:496`, the `pulse` bump at `:500`, the callers at `:308`, `:311`, `:316`, `:569`, `:572`, `:579` and `:821`, `DIM_AFTER_FAILURES = 8` at `:94`, `BOARD_POLL_TIMEOUT_MS` with its comment at `:168-174`, and the #2083 timing at `:132`. `load()` reads `boardPath(location.search)` per call at `:468`, so a dropped demand loses the scope change as stated.

## (b) Approach

Buildable as written. `packages/domain/package.json` exports `./rules/*`, so `@plot-pm/domain/rules/board-load-gate` resolves with no exports edit, and `packages/domain/test/event-window.test.ts` beside `src/rules/event-window.ts` is the layout the plan names. The loop inside `load` avoids a self-reference, and the `poll`/`demand` split is one argument at seven call sites. I find no new defect in the rule. The slice is one PR: one domain file, one domain test, one browser test, one function and four comments in `App.tsx`, two ledger constants, one changeset. Order is trivial.

## (c) Slices and tests

The domain test is fully specified and fails first (no export). The browser test is buildable in the harness, with three gaps an unattended agent meets on the first run:

- **`cat.open` cannot open on `?archived=1`.** `openCatalogue().open` (`test/catalogue/index.ts:215-231`) navigates only to the base URL or `?tab=<tab>`. The default tab is `planning` (`rules/board-tab.ts:35`), and the `Show archived` checkbox renders only on the Discovery tab (`StoriesTab.tsx:259-266`). So "opens the page on ?archived=1" yields a page with no toggle. The precedent is `discovery-groups-toggle.browser.test.ts:55-58`: `cat.open(..., { tab: 'discovery', route })`, then `page.goto('<base>?tab=discovery&archived=1')`, with the toggle found by `page.getByLabel('Show archived')` (`:80`). Routes passed through `open`'s `route` option stay on the page across that `goto`.
- **"Waits until no board request is in flight" does not mark quiescence after the fix.** On the `?archived=1` load, the mount effect at `:569` starts request 1 and the effect at `:316` calls `load()` after `loadClosed`. After the fix that second call queues a follow-up whenever request 1 is still outstanding, and between request 1's answer and the follow-up's fetch the in-flight count reads 0. A test that arms "hold the next request" at that instant holds the mount's scoped follow-up, not request A. Holding only the next request whose URL lacks `archived=1` removes the race, because A is the only unscoped request after the scoped load.
- **The card assertion is vacuous unless it follows the follow-up's answer.** `StoriesTab` renders the lanes the payload carries and does not filter Archived by the toggle (`:169-186`). While A is held, the screen still shows the scoped board from the page load, Archived card included, so "the Archived lane's card visible" passes before release on `origin/main` too. The fails-first reason must be the request count: wait for the one scoped request after A to be answered, then assert the card. The test also needs to wait until A reaches the handler before it toggles Archived on.

Other harness facts the plan gets right: the mock is a real HTTP server (`mock-board.ts:193-235`) that 404s `/api/events` and `/api/issues/closed`, so both routes are needed and `{"absence":null}` matches what `loadClosed` reads (`App.tsx:292-293`); `'**/api/board*'` is the pattern `button-claims.browser.test.ts:152` and `restart-control.browser.test.ts:53` already use; a `route` handler wins over the mock with no conflict; `buildBoard({ storyLanes })` carries an `Archived` lane. `EXPECTED_FILES = 108` at `stubbed-tests-start-no-board.test.ts:590` and `EXPECTED_TESTS = 790` at `:1015` hold.

## Open questions

Both are closed and neither blocks.

## Collisions

`gh pr list --state open` filtered on the slice's files: only #3943 (`feature/the-board-serves-under-a-path`, draft, `CONFLICTING`) touches `App.tsx` and `stubbed-tests-start-no-board.test.ts`. Its `App.tsx` hunks are at `:45`, `:290`, `:515` and `:1000-1030`, outside `load()` (`:447-502`); it wraps other fetches in `boardUrl(...)`, and a later wrap of `boardPath` keeps `'**/api/board*'` matching. Its ledger hunks raise both constants from an older base (104, 772), so whichever lands second recounts. No open plan PR other than #4107 names these files.

## (d) Round-1 amendments

1. Applied: `LoadCause` `'poll' | 'demand'`, poll dropped, demand queued, unit tests for both.
2. Applied: the claim "a follow-up that itself fails queues nothing" is gone; `[decision-follow-up-after-failure]` bounds the sequence by arriving demands.
3. Applied: `onVisible` at `:819-821`, the mount callers at `:316` and `:569` named.
4. Applied: `[decision-failure-count]` states the effect on `boardFailures` and `DIM_AFTER_FAILURES`, and the `:86-93` comment is in Docs to update.
5. Applied: both questions closed, escape removed, `'**/api/board*'` and a differing scoped payload specified.
6. Applied in substance, not in letter. The amendment named toggle-off from a held request with no `/api/issues/closed` route; the plan toggles off then on and routes `/api/issues/closed`. The bounds, the overlap check and the event-stream handling are all stated. The variant carries the quiescence and stale-card gaps in (c), which amendments 2 and 3 below close.
7. Applied: a loop inside `load`, no self-call.
8. Applied: changeset and one dated line per ledger constant in Notes.

## (e) Amendments before approval

1. In the browser test's `tests:` comment, open the page through `cat.open(..., { tab: 'discovery', route })` and then `page.goto` to `?tab=discovery&archived=1`, as `discovery-groups-toggle.browser.test.ts:55-58` does, and name the toggle as `getByLabel('Show archived')`.
2. Replace "waits until no board request is in flight; arms the handler to hold the next request" with: arm the handler to hold the next `/api/board` request whose URL lacks `archived=1`, and wait until that request reaches the handler before toggling Archived on.
3. Order the assertions: first wait (bound 5 s) until exactly one request carrying `archived=1` has started after A and been answered, then assert the Archived card visible. State that the request count, not the card, is what fails on `origin/main`, because the card from the page load stays on screen while A is held.

## What I read and ran

Read: the plan on the plan branch; `panel.md` and round-1 `factory-fit.md`; on `origin/main`: `packages/board/src/app/App.tsx` (lines 55-106, 128-174, 194-200, 268-320, 420-505, 560-585, 812-825), `packages/board/src/app/lib/archived-toggle.ts`, `packages/board/src/app/components/StoriesTab.tsx` (10-30, 125-186, 240-275), `packages/board/src/app/lib/event-listener.ts` (grep), `packages/board/test/catalogue/mock-board.ts` (1-70, 181-240), `packages/board/test/catalogue/index.ts` (30-100, 195-245), `packages/board/test/integration/discovery-groups-toggle.browser.test.ts` (40-100), `button-claims.browser.test.ts` (140-175), `packages/domain/package.json` exports, `packages/domain/src/rules/board-tab.ts:27-35`, the ledger constants in `stubbed-tests-start-no-board.test.ts`; PR #3943's diff hunks on `App.tsx` and the ledger file.

Ran: `git fetch -q origin main`; `git rev-parse`, `git show`, `git grep`, `git ls-tree` over `origin/main`; `gh pr list --state open --json number,headRefName,files` filtered on the slice's files; `gh pr view 3943`; `gh pr diff 3943`. No test, build or browser run; nothing edited except this file.
