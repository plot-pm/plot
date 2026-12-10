# Operator juror, round 2: a-board-load-during-a-request-runs-after-it

Position: amend

Lens: what a person running the fleet and the board sees before and after the change, the wording of the board and the plan's Changelog, whether a failure can read as success, and rollback.

Read against `origin/main` at `4f27712ec` (the plan's own re-read commit; `App.tsx` last changed at `af9e76270`, before it) and the plan branch at `30fadb92b`.

## (a) Is the defect stated truly?

Yes. Every `App.tsx` line the Motivation cites holds on `4f27712ec`: the guard at `:453`, the ref at `:430`, the clear at `:496`, the `pulse` bump at `:500`, the callers at `:308`, `:311`, `:316`, `:569`, `:572`, `:579` and `:821`. The round-1 caller-list errors are gone: the visibility return is now `onVisible`, and the Start work `starting` effect at `:569` is named. The operator symptom holds: an Archived toggle during a request leaves the lane in its old scope for up to `POLL_MS` (30 s).

One caller is still missing from the list, and it matters for (b): `listenForEvents` itself calls `refetch` on every return to the tab. Its `onShow` (`packages/board/src/app/lib/event-listener.ts`, the function passed as `whileShown`'s third argument, comment "A page that shows again was blind while hidden: it refetches once") runs on the same `visibilitychange` event as `onVisible` at `App.tsx:818-821`. So a return to the tab calls `load()` twice in one event dispatch. On `origin/main` the second call is dropped by the guard and costs nothing.

## (b) Does the Approach fix it without a new defect?

It fixes the toggle, the push, the Start work effect and the mount case, and the round-1 load defect (queued polls) is resolved by `[decision-poll-drops]`. It introduces one new, smaller load change the plan does not name:

1. **Every return to the tab now sends two board requests back to back.** Both show-time callers pass `'demand'` (the plan makes `'demand'` the default and lists only `:821` as the visibility caller; the listener's `refetch: () => void load()` at `:579` also defaults to `'demand'`). The first starts, the second is `queued`, and `finishLoad` runs a follow-up at once. The follow-up reads nothing the first request did not: both start within the same event. What the operator sees: at the 4.4-4.9 s that #2083 measured for `/api/board` under load, a tab return takes about 9-10 s to settle instead of about 5 s; `pulse` moves twice; and against a dead server one return costs two 12 s timeouts and two counts toward `DIM_AFTER_FAILURES`, so the page dims after four returns rather than eight. The `onVisible` comment at `:806-814` says "visibility returning issues a poll", singular, and "Docs to update" does not list it. This is exactly the case `[decision-poll-drops]` argues against ("a queued poll reads nothing the request in flight does not already read"), reached through a caller the plan classified as a demand. `[question-follow-up-delay]` says "the cost is one extra request per burst of demands"; a tab return is a burst on every return, with no person's action and no new fact behind it.

2. **The Start work button can give up sooner in wall time.** `StartWorkButton` reports `gave-up` (*no change — see log*) after `limit` pulses (`pulsesElapsed >= limit`). `[decision-failure-count]` states correctly that a follow-up is a real re-read that the button counts. It does not state the consequence a person sees: queued pushes during a dispatch now add pulses, so three pulses can pass in less than the "about three pulses (~12 s)" the comment at `App.tsx:99` names. Each such pulse re-reads after the push that caused it, so a follow-up is more likely to confirm the claim than to miss it; I rate this low and ask only for one sentence (amendment 3).

Failure read as success: none new. A queued caller returns at once as today, and no caller awaits `load()` for data. One pre-existing case gets shorter, not longer: in the browser test's own sequence, request A (unscoped) answers while the toggle already reads Archived on, so for one request the Archived lane shows empty under an "on" toggle. On `origin/main` that empty lane stays up to 30 s; after the fix the follow-up replaces it. If the follow-up fails, the error banner shows (`setError`), so the empty lane is not silent.

Rollback: one slice, no persisted state, no config key, no index file, no new route. Reverting the merge restores the guard; the new domain export has no other caller. Nothing for an operator to clean up.

## (c) Are the slices and tests sufficient and fails-first?

The unit list covers start, queue, drop, coalesce and both `finishLoad` answers, and it fails first (no export). The browser test fails first as specified: with A held, `loadClosed()` resolves from its route and the toggle-on `load()` is dropped, so no `archived=1` request follows A and the 5 s wait times out. Its bounds are stated (hold under 3 s, wait 5 s, below `BOARD_POLL_TIMEOUT_MS` 12 s and `POLL_MS` 30 s) and the event stream is aborted so no push adds a load. Aborting `/api/events` is safe: the listener's `onerror` is a no-op and `EventSource` only retries.

No test covers the tab-return case in (b)1, under any resolution.

## (d) Round-1 amendments in panel.md

1. Applied. `LoadCause` is `'poll' | 'demand'`, a poll during a request is dropped, and unit cases cover both.
2. Applied. The claim "a follow-up that itself fails queues nothing" is gone; `[decision-follow-up-after-failure]` now states the rule's real bound (follow-ups last only while demands arrive; a poll never extends them).
3. Applied for the callers it named (`onVisible`, `:316`, `:569`). The listener's own show-time refetch was not named in round 1 either; see amendment 1 below.
4. Applied. `[decision-failure-count]` states the effect on `boardFailures` and `DIM_AFTER_FAILURES`, and the `:86-93` comment is in "Docs to update".
5. Applied. Both questions are closed, the escape clause is gone, the route is `'**/api/board*'`, and the scoped and unscoped answers differ in the Archived lane.
6. Applied in substance, with a different sequence than the amendment wrote. The amendment proposed holding the mount's scoped request and toggling off "so no `/api/issues/closed` route is needed"; the plan holds an unscoped request (toggle off) and toggles on, and so routes `/api/issues/closed`. That variant fails first, carries all the asserted bounds, and states the event-stream handling, so I count it as applied.
7. Applied. `[decision-client-reads-the-rule]` names a loop inside `load` and no self-reference.
8. Applied. Notes name the `@plot-pm/board` changeset and a dated ledger line above each of `EXPECTED_FILES` (108) and `EXPECTED_TESTS` (790); both values hold on `origin/main` at `:590` and `:1015`.

## Wording

- **Changelog, first sentence: "The board no longer drops a refresh that arrives during a poll."** False twice. A poll tick is a refresh, and the plan still drops it; and the outstanding request need not be a poll (a toggle's own request can be the one in flight). The sentence contradicts the Changelog's own third sentence.
- **"the return to a hidden tab"** reads as going back into a hidden tab. The event is a hidden tab becoming visible.
- **"at most one board request is live at a time"** holds per tab, not per board; two open tabs send two. A person reading the Changelog as a server-load promise is misled.
- **Summary line: "always reach the screen".** A follow-up that times out or answers 500 does not reach the screen; the toggle then shows the error banner. "always" overclaims; the plan's own `[decision-follow-up-after-failure]` names that case.

## (e) Amendments before approval

1. Name the listener's show-time refetch (`listenForEvents`'s `onShow`, wired through `App.tsx:579`) as a caller, and decide the double load on a tab return: either one of the two show-time calls passes `'poll'` (or the duplicate call is removed) and the slice adds a test that one return makes one board request, or the plan states the cost (two board requests, two pulses and, against a dead server, two failure counts per return) in `[decision-failure-count]` and the Changelog. Add the `onVisible` comment at `App.tsx:806-814` ("visibility returning issues a poll") to "Docs to update" under either choice.
2. Rewrite the Changelog to state what changes without contradicting itself, for example: "A board refresh that a person's action or a pushed change asks for while a board request is outstanding is no longer lost. The Archived toggle, a channel push, a Start work click and a hidden tab becoming visible each run one more board request after the outstanding one ends. A poll tick during a request is still dropped. Each tab sends at most one board request at a time." Replace "always reach the screen" in the summary line with a claim that holds when the follow-up fails, for example "each run one more load after it".
3. Add one sentence to `[decision-failure-count]`: because a follow-up counts as a pulse, the Start work button's `gave-up` can arrive in less wall time than the "about three pulses (~12 s)" at `App.tsx:99`, and each such pulse is a re-read after the demand that caused it.

## What I read and ran

Read:

- The plan file on the plan branch (`30fadb92b`), and round-1 `panel.md` and `operator.md`.
- `origin/main:packages/board/src/app/App.tsx` lines 84-108, 262-320, 420-505, 560-585, 806-830, 1468-1485, and grep for every `load()` caller and every `pulse` use.
- `origin/main:packages/board/src/app/lib/event-listener.ts` in full through `listenForEvents` (`pollWhileShown`, `whileShown`, `onShow`, `onerror`).
- `origin/main:packages/board/src/app/components/StartWorkButton.tsx` lines 10-45 and grep for `pulse` and `gave-up`.
- `origin/main:packages/board/test/integration/stubbed-tests-start-no-board.test.ts`, grep for `EXPECTED_FILES` and `EXPECTED_TESTS`.
- Listing of `packages/domain/src/rules/` on the plan branch (`event-window.ts` present, no `board-load-gate.ts`).

Ran:

- `git fetch -q origin main`; `git rev-parse --short origin/main` → `4f27712ec`; `git log -1 origin/main -- packages/board/src/app/App.tsx` → `af9e76270`.
- `git diff origin/main...HEAD --stat` on the plan branch (six files: the plan, its index link, four panel files).
- `git show` and `grep` over `origin/main` as listed above. No test run, no build, no browser. Nothing edited except this file; nothing committed or pushed.
