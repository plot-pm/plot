# Factory-fit verdict

Position: amend

Lens: can an unattended fleet agent implement this slice from the plan alone in one PR, is it sized and ordered right, are the open questions blocking, and does it collide with other open plans. Checked against `origin/main` at `f2cf27e5f` (the plan cites `13bfe341f`; the cited lines did not move).

## (a) Defect statement

True. On `origin/main`, `App.tsx:430` declares `boardLoadInFlight`, `:453` returns early when it is set, and `:496` clears it in `finally`. `onShowArchived` calls `load()` at `:308` and `:311`, `pollWhileShown` at `:572`, `listenForEvents({ refetch })` at `:579`. `writeShowArchived` (`:269-272`) writes the new scope with `history.replaceState` synchronously, and `load()` reads `boardPath(location.search)` at `:468` per call, so a dropped call loses exactly the scope change the plan describes. The three dropped LOW findings are argued with checkable facts.

## (b) Approach

Sound and small. A pure `requestLoad`/`finishLoad` pair under `packages/domain/src/rules/` follows the existing import pattern (`App.tsx:11-14` already imports four `@plot-pm/domain/rules/*` modules). Coalescing bounds the live requests at one and the follow-ups at one per request. A self-call of `load()` from its own `finally` works because the `useCallback` has an empty dependency list, so the identity is stable; the agent needs no further guidance there.

One behaviour change is not stated: during a start, the 4 s starting-poll (`STARTING_POLL_MS`) now queues behind a slow request, so a server that answers in 11 s gets back-to-back requests instead of one per 12 s tick boundary. The difference is under one request per cycle and the one-live bound holds, so it is not a defect, but the Changelog claims only the toggle, the push and the visibility return trigger a follow-up, and a poll tick does too.

## (c) Slices and tests

One slice, one PR, correctly sized: one new domain file, one domain test, one browser test, edits in one function of `App.tsx`, two comment blocks, and the two ledger constants. Both tests fail before the fix (no export; no second request). Ordering is trivial.

Two gaps would trip an unattended agent in the browser test:

- The catalogue mock serves one static board (`cat.open(..., { over: { board } })`, as in `discovery-groups-toggle.browser.test.ts`), whatever the query string. "The archived lane shows the toggled state" is therefore not observable unless the test's own route answers `?archived=1` with a different payload. The plan does not say so.
- The usual route pattern `page.route('**/api/board', …)` (`unreachable-overlay.browser.test.ts:312`, `agents-tab.browser.test.ts:1509`) is a glob over the whole URL, so it very likely does not match `/api/board?archived=1`; `restart-control.browser.test.ts:53` uses `'**/api/board*'` for that reason. An agent that copies the common form observes no follow-up request even after the fix, and could then take the plan's own escape ("the browser test drops") and ship only the unit test.

Turning Archived on also reads `GET /api/issues/closed` before `load()` (`:311`); the test either serves that route or toggles Archived off from `?archived=1`, which skips `loadClosed`. Toggle-off is the simpler and less flaky trigger.

## Open questions

Neither blocks. `[question-follow-up-delay]` already states the slice's answer (start at once). `[question-browser-test]` is answerable now: the harness holds routes with async handlers (`unreachable-overlay.browser.test.ts:312`, `:771`), so a handler that awaits a test-controlled promise holds the first request. Leaving it open hands an unattended agent a licence to drop the browser test.

## Collisions

Open plan PRs (`gh pr list --search "Plan:" --state open`): #4104-#4112 and #3994. Of these, only this plan (#4107) names `App.tsx`. Of all open PRs, only #3943 (`feature/the-board-serves-under-a-path`) touches `packages/board/src/app/App.tsx`: it adds an import at `:45` and rewrites fetch URLs at `:290`, `:515` and `:1000-1030` to `boardUrl(...)`. It does not touch `load()`'s board fetch (that already goes through `boardPath`) or `:420-500`. Textual overlap is nil; whichever lands second may need `boardPath` wrapped in `boardUrl` if #3943 extends to it, which is a rebase, not a design conflict. The ledger constants in `stubbed-tests-start-no-board.test.ts` (`EXPECTED_FILES = 108`, `EXPECTED_TESTS`) are a known hot spot that every new browser test edits; expect a trivial conflict there.

## (d) Amendments before approval

1. In the slice's `tests:` comment, require the browser test's route to match the scoped URL (`'**/api/board*'` or a URL predicate) and to answer `archived=1` with a payload whose Archived lane differs from the unscoped one, so the toggled state is observable.
2. Name the trigger: toggle Archived off from a page opened on `?archived=1` (no `/api/issues/closed` read), or state that the test serves `/api/issues/closed`.
3. Close `[question-browser-test]` as answered (the harness holds a route through an awaited handler) and remove the escape that lets the slice drop the browser test.
4. Close `[question-follow-up-delay]` as decided (immediate), keeping its reasoning in Approach.
5. State in the Changelog or Approach that a starting-poll or resting-poll tick that arrives during a request also queues one follow-up.
6. Add to Notes that the PR carries a changeset for `@plot-pm/board` and that the ledger edit adds one dated line to each of `EXPECTED_FILES` and `EXPECTED_TESTS`.

## What I read and ran

Read: the plan file on the plan branch; `origin/main:packages/board/src/app/App.tsx` lines 160-180, 262-320, 420-500, 560-590; `origin/main:packages/board/test/integration/unreachable-overlay.browser.test.ts` 300-335, 765-800; `origin/main:packages/board/test/integration/stubbed-tests-start-no-board.test.ts` 300-345, 575-600; `origin/main:packages/board/test/integration/discovery-groups-toggle.browser.test.ts` 40-100; `origin/main:packages/board/src/app/lib/archived-toggle.ts:34`; the App.tsx hunks of PR #3943's diff.

Ran: `git fetch -q origin main`; `git rev-parse --short origin/main`; `git show`/`git grep`/`git ls-tree` over `origin/main` (route patterns in browser tests, domain test layout, domain imports in App.tsx, `EXPECTED_FILES`); `gh pr list --search "Plan:" --state open`; `gh pr list --state open --json files` filtered on `App.tsx`; `gh pr diff 3943`; a fetch of each open plan branch to grep its plan for `App.tsx`. No tests run; nothing edited except this file.
