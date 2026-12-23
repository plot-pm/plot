## Implementation brief — the-board-says-when-its-index-or-stream-fails

- **Plan (canonical):** docs/plans/2026-12-11-the-board-says-when-its-index-or-stream-fails.md on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4161 merged
- **Branch:** `bug/the-board-says-when-its-index-or-stream-fails` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review` is on; a reviewer app writes `plot/review`)

One slice, nothing waits on it and it waits on nothing. Tracking issue: #1832 (members #1565 and #1555).

### What to build

Two failures the board hides, plus two tests that wait on a clock.

1. **A failed PR-index read after a success shows no note.** `readPrsFromStore` (`packages/board/src/server/fleet.ts`, around line 3090) assigns `prError` only in the branch `entry.prAt === null`, to the fixed text "the fleet has left no PR index to read". A failed or null read with `prAt !== null` changes nothing, so `adoptPublishedSchedule` copies the published `prError` (usually `null`) over the entry while the board serves the old maps. Cold, the fixed text also wins over a published `prError` that names the real cause.
2. **The leader tab's stream never reopens.** `listenForEvents` sets `source.onerror = () => undefined` (`packages/board/src/app/lib/event-listener.ts`, around line 206), and `EventSourceLike` has no `readyState`. A non-200 answer or a wrong content type leaves the `EventSource` at `CLOSED`, which does not reconnect, while the leader tab keeps the Web Lock. Every tab of the browser stays deaf until someone reloads the unknown leader tab. The 30 s poll keeps the page stale, not blind.
3. **Two `channel-events` tests assert absence by time:** the heartbeat test waits 120 ms and the no-channel test waits 100 ms (`packages/board/test/integration/channel-events.test.ts`, around lines 170 and 181).

The change:

- `prIndexFailure` in `packages/domain/src/rules/`: a pure arrow function. Input: the read outcome (`read`, `missing`, `unreadable`), whether the board served a read before (`prAt` not null) and the published `prError`. Output: the text for `prError`, or null. `readPrsFromStore` calls it and assigns the result; it decides nothing itself.
- `streamReopenDelay`, also a domain rule: input `readyState` and the attempt count since the last message; output a delay in ms or null.
- `EventSourceLike` gains `readyState: number`. `onerror` asks the rule; for a delay it closes the source, sets a timer, and opens a new source. A message resets the attempt count. Cleanup clears the pending timer. `openSharedEventSource`'s `shared` object needs a `readyState` that follows `real`'s, and `CLOSED` where no `real` exists is wrong — check what the shared wrapper reports before the lock is held.
- The two tests: publish a receipt and wait on it instead of sleeping.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **A published `prError` wins over the generic text, cold or warm.** It names the specific cause; the generic text only fills in when nothing else is known. Cold and missing/unreadable: "the fleet has left no PR index to read". Warm and missing/unreadable: "the PR index is missing or unreadable; showing the last read". A `read` outcome returns the published error and nothing else.
- **The board keeps serving the last maps on a failed read.** Dropping them blanks the board for a transient failure. `prAgeSeconds` already gives the age; the note adds the cause. Do not clear `applyPrMaps` output on failure.
- **`EventSource` at `CONNECTING` or `OPEN` reconnects by itself.** The rule returns null for both and a delay only for `CLOSED`. Reopening in the other two states would race the browser's own reconnect and open two streams.
- **Back-off:** 2 s doubling to a 30 s cap, no attempt limit while the page shows, so a board that starts later is heard. The plan recommends this in its open questions; take it unless the reviewer objects.
- **The rule lives in the domain**, not beside `event-listener.ts`, so it has a unit test with no browser ("Every rendered state is a domain property").
- **A hidden page closes the stream through `whileShown`, as before**, and the pending timer dies with it. Do not add a second visibility path.
- **The tests wait on receipts, never on sleeps.** Heartbeat test: publish a finding after the heartbeats and wait for exactly the welcome and that finding. No-channel test: start a channel afterwards and wait for the welcome, which proves the stream was open and silent before. The file header already says "Waits are on messages and on `until`, never on a bare sleep".
- **Not carried here (stay on #1832):** `branchAges(refsFor(opts))` on every owned tick, the `prNextAt` value `prNote` renders as the host's reset, three TSDoc and changeset findings, the older-fleetd wrong-version case, and the absence checks in `page-hears-channel.browser.test.ts`.

Rules carried over from related work: absent is not false (a missing store is not "no PRs"; the index never says `pr: 'none'`); read exit codes, not emptiness; new functions are arrows, TSDoc states facts only (no history of the decision).

### Done when

The plan's `## Slices` `tests:` annotation is the specification. Lifted assertions that a naive implementation would pass without:

- **Warm failure test seeds a store, refreshes, then corrupts it and changes its version**, and asserts `prError` names the failure while the maps stay. This catches an implementation that only fixes the cold branch, which the existing test `names an unreadable index instead of leaving the reader looking healthy` (`board-reads-the-fleet-bridge.test.ts`, around line 344) already covers. It fails before the change because `prError` stays null.
- **A published `prError` beats the generic text on a cold board.** Catches an implementation that keeps the fixed text first.
- **`streamReopenDelay` returns null for `CONNECTING` (0) and `OPEN` (1)**, a growing capped delay for `CLOSED` (2), and restarts after a message. Catches reopening on every error.
- **Listener test:** a source reporting `readyState` 2 on error is closed and a second source opens after the delay; a source at 0 is left alone; cleanup clears the pending reopen. Use fake timers; assert the second `open()` call, not just that a timer exists.
- **No fixed wait remains in the two `channel-events` tests** — grep the file for `setTimeout`-based sleeps and `Date.now() - before` loops.

Plus: update the TSDoc of `readPrsFromStore`, `listenForEvents` (its sentence "A stream error is dropped on purpose" no longer holds), `EventSourceLike`, and the `prError` TSDoc in `host-notes.ts`. Add a changeset (description first, `bumps:` block last, package `@plot-pm/board` or `plot` per `scripts/check-changeset-packages.sh`). The board bundle is generated: commit no `board-server.mjs` diff.

For checks, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file; if it does, pay for the growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/` (two new rules and their exports, plus `packages/domain/test`), `packages/board/src/server/fleet.ts` (`readPrsFromStore` only), `packages/board/src/app/lib/event-listener.ts`, `packages/board/src/**/host-notes.ts` (TSDoc), and the three board test files named above. Touch no other function in `fleet.ts` (a 4000-line file: pass through, do not rewrite neighbours). No other branch of this plan is in flight; sprint `the-fleet-reads-what-it-delivered` holds other board-read slices, so expect rebases on `fleet.ts` and check `git log origin/main -- packages/board/src/server/fleet.ts` before pushing.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
