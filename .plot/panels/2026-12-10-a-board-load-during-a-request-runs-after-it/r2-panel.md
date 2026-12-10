# Panel round 2: a-board-load-during-a-request-runs-after-it

- **Subject:** `docs/plans/2026-12-10-a-board-load-during-a-request-runs-after-it.md` (plan PR #4107, issue #2649), as amended at `30fadb92b`
- **Date:** 2026-12-10
- **Commitment:** `Position: proceed|amend|reject`
- **Reconcile:** `unanimous	amend	correctness,operator,factory-fit`

## Jurors

| Lens | Position | Evidence kind |
|---|---|---|
| correctness | amend | Read: `origin/main` at `4f27712ec` (`App.tsx`, `lib/event-listener.ts`, the domain exports, the ledger constants). Ran: read-only `git`, the panel gate; no test. |
| operator | amend | Read: `App.tsx`, `lib/event-listener.ts`, `StartWorkButton` on `origin/main` at `4f27712ec`. Ran: read-only `git`, the panel gate; no test. |
| factory-fit | amend | Read: `App.tsx`, the catalogue harness (`cat.open`), `discovery-groups-toggle.browser.test.ts`, open PRs. Ran: read-only `git`, `gh pr list`, the panel gate; no test. |

## Agreement

All three jurors confirm every `App.tsx` citation at `4f27712ec`, the ledger constants (108 at `:590`, 790 at `:1015`), and the domain rule's shape and layering. All three find round-1 amendments 1-5, 7 and 8 applied correctly. All three find amendment 6 applied in substance but not in letter: the plan holds an unscoped request after a toggle off, toggles Archived on, and routes `/api/issues/closed`, where the amendment asked for a single toggle off from a held scoped request. The deviation followed from `:316`, which calls `loadClosed` on a page opened on `?archived=1`, so the closed route is needed in either flow.

## Disagreements

No juror disagrees on the position. The jurors name different problems:

- **The browser test as specified can pass on `origin/main`.** correctness finds that the toggle-on `load()` runs only after `/api/issues/closed` answers (`:311`, `:288-296`), so a release of request A before that point lets the scoped request start as a fresh load, and the test passes without the fix. factory-fit finds three further gaps: `cat.open` cannot open `?archived=1` and the Show archived toggle exists only on the Discovery tab; "wait until no request is in flight, then hold the next" can hold the page load's own follow-up rather than A; and the Archived card from the page load stays on screen while A is held, so the card check passes on `origin/main`. correctness offers a return to amendment 6's literal flow as an alternative. The findings stack. The moderation takes factory-fit's sequence plus correctness's release condition, because the literal flow still meets `:316`'s `loadClosed` on an `?archived=1` page.
- **A return to the tab makes two board requests.** operator and correctness both find that `listenForEvents`'s `onShow` (`lib/event-listener.ts`, wired at `App.tsx:579`) also calls `load()` on the same `visibilitychange` that fires `onVisible` at `:821`. Both are demands under the plan, so every return makes one request and one follow-up that reads nothing new. correctness asks only that the plan name it; operator asks the plan to remove the duplicate or state its cost. factory-fit does not mention it. The moderation follows operator, because the plan's own `[decision-poll-drops]` argues against a follow-up that reads nothing new.

## Shared blind spot

All three positions again rest on reading. No juror ran the domain test, built the board, or drove the toggle in a browser, so the claim that the Discovery tab renders Show archived while a board request is held rests on `discovery-groups-toggle.browser.test.ts`, not on a run. No juror checked whether the page load on `?tab=discovery&archived=1` settles to one scoped board answer before the hold is armed under the fixed code, which is the condition the new test sequence depends on.

## Amendments

1. Name the listener's show-time refetch (`listenForEvents`'s `onShow`, through `App.tsx:579`) as a caller, and decide the double load on a tab return: pass `'poll'` for one of the two show-time calls or remove the duplicate, and add a unit or browser case that one return makes one board request. Add the `onVisible` comment at `App.tsx:806-814` ("visibility returning issues a poll") to "Docs to update".
2. Rewrite the browser test sequence: open through `cat.open(..., { tab: 'discovery' })` and `page.goto` to `?tab=discovery&archived=1` as `discovery-groups-toggle.browser.test.ts:55-58` does; drive `getByLabel('Show archived')`; arm the handler to hold the next `/api/board` request whose URL lacks `archived=1` and wait until it reaches the handler; toggle Archived on; release A only after the `/api/issues/closed` response has arrived and 200 ms have passed, still within 3 s.
3. Order the assertions: first wait, bound 5 s, until exactly one request carrying `archived=1` has started after A and been answered; then assert the Archived card visible. State that the request count fails on `origin/main` and the card does not. Count only requests that start after the toggle, so a 30 s poll tick cannot enter the count.
4. Rewrite the Changelog and the summary line so they do not contradict the poll rule: a refresh that a person's action or a pushed change asks for is no longer lost; a hidden tab becoming visible is one such action; a poll tick during a request is still dropped; each tab sends at most one board request at a time. Replace "always reach the screen" with a claim that holds when the follow-up fails.
5. Add one sentence to `[decision-failure-count]`: a follow-up counts as a pulse, so the Start work button's `gave-up` can arrive in less wall time than the "about three pulses (~12 s)" at `App.tsx:99`.

## Collisions

factory-fit finds one open PR, #3943 (draft, currently conflicting), that touches `App.tsx` and the ledger file outside `load()`. The second to land recounts the ledger constants.
