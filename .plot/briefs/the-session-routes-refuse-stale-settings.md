## Implementation brief — the-board-refuses-what-it-cannot-prove (slice: Session routes refuse stale settings)

- **Plan (canonical):** `docs/plans/2026-12-20-the-board-refuses-what-it-cannot-prove.md` on main
- **Approved:** 2026-12-20, jwloka, plan-PR #4343 merged
- **Branch:** `bug/the-session-routes-refuse-stale-settings` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the plan's `Review: pr` — the PR is reviewed as code

The slice above it, `bug/a-lost-passkey-can-be-replaced`, merged as #4346. Nothing waits on this slice and it waits on nothing.

### What to build

Four HTTP routes start an agent session although the board's agent settings name an install directory that no longer exists: `POST /api/idea`, `/api/story`, `/api/interrogate` and `/api/implement`. The session then runs `claude -p` with settings whose script paths point into a removed directory, refuses every script call and stops (#4340, review finding F6 on PR #4338). The board already disables the four buttons for this state. A page loaded before the plugin update, or a direct POST, bypasses the buttons.

The fix is one refusal in each of the four handlers, read from the property that disables the buttons:

- `agentSessionActions` (`packages/board/src/server/controllers/board-answer.ts`) reads `readAgentSettings(opts)` (`packages/board/src/server/board.ts`) and passes each action's availability through `agentSessionAvailability` (`packages/domain/src/rules/adoption.ts`).
- `agentSettingsBlock(reading)` in the same file is the domain property: it returns `AGENT_SETTINGS_STALE_REASON` where the file records an install that does not exist, and `''` otherwise. A route calls that, so the route and the button cannot disagree.
- Each handler (`handleIdea` in `idea.ts`, `handleStory` in `story.ts`, `handleInterrogate` in `interrogate.ts`, `handleImplement` in `implement.ts`) refuses with a new named reason in its own `*Refusal` union, after the same-origin gate and before any fetch, write, worktree or spawn. Place it beside the existing `no-*-command` refusal, which has the same shape: a precondition of the board, not of the request.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **The route reads the domain property, not a copy of the test.** Re-implementing `install !== null && !existsSync(install)` in a handler gives the button and the route two rules that drift. `agentSettingsBlock` takes a value (`AgentSettingsReading`), so the route reads `readAgentSettings(opts)` and passes the result in. The plan says the refusal comes "from the same domain property that disables the four buttons".
- **The refusal is named, per route.** Add one reason to each route's refusal union (for example `agent-settings-stale`), and carry `AGENT_SETTINGS_STALE_REASON` in `detail`. A bare 500 or a shared untyped error loses the name the test and the page assert on. Use one status code for all four. The existing precondition refusals (`no-idea-command` and the other three) answer 409; match them.
- **Absent is not stale.** `agentSettingsBlock` answers `''` where no `Agent settings` key is declared or the file does not read (`install: null`). The routes must keep starting a session there. Only a recorded install that does not exist refuses. A test must hold this case: a naive "settings missing, refuse" passes the stale test and breaks every repository that never ran `/plot-init`.
- **The existence check runs at request time.** `readAgentSettings` calls `fs.existsSync` on each call, so a plugin update after the page loaded refuses on the next POST. Do not cache the reading across requests; the cached form is the bug.
- **Order inside the handler.** After the same-origin gate and body parse, before the first read or write that costs something (the host call in `handleIdea`, the worktree and the spawn in the other three). A route that refuses after fetching an issue spends a host call to reach a refusal it could have given first. `handleIdea` documents this reasoning at its `no-idea-command` check.

### Done when

The plan's `Done when` is the specification: each of the four routes answers a named refusal and starts no session when the recorded install path is gone, and each starts its session when the path exists. The tests fail first. Lift these assertions, which a naive implementation passes without:

- **"Starts no session" is asserted on the spawn, not on the status code.** Each test injects the spawner the existing route tests use (`idea-route.test.ts`, `story-route.test.ts`, `interrogate-route.test.ts`, `implement-route.test.ts`) and asserts it was called zero times. A handler that answers 409 after it spawned passes a status-only test.
- **Nothing is written either.** For `/api/idea`, `/api/story` and `/api/interrogate`, assert that no worktree, run file or log is created. For `/api/implement`, assert that no run record is written. A refusal placed after the claim leaves residue.
- **The exists case starts the session.** One test per route with a real directory as the recorded install asserts the spawner is called. It catches a refusal that fires for any non-empty `Agent settings`.
- **Absent settings start the session** (see above), one test per route or one shared table over the four.
- **Button and route agree.** One test asserts that for the same settings, `agentSessionActions` marks an action unavailable exactly where its route refuses. It catches a copied rule.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. Add a changeset for `@plot-pm/board` (or `plot`) with the description first and the `bumps:` block last (`scripts/check-changeset-packages.sh`). Do not commit a rebuilt board bundle: `scripts/check-no-bundle-diff.sh` refuses it.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches no `.sh` file and needs none. Write new functions as arrows (`export const f = (…) => …`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. The opener records `→ #<number>` in the plan; do not edit the plan by hand. Push the first real commit as soon as it exists. Reference #4340 in the PR so the issue closes on merge.

### Scope guard

This branch owns the four handlers (`packages/board/src/server/idea.ts`, `story.ts`, `interrogate.ts`, `implement.ts`), their route tests under `packages/board/test/unit/`, and the changeset. It reads `controllers/board-answer.ts`, `board.ts` and `rules/adoption.ts`; it changes `adoption.ts` only if the domain property needs a small addition, and then with a domain test.

The slice above (`bug/a-lost-passkey-can-be-replaced`) is merged and touches the passkey code only; no collision. Other routes start sessions or runs too (`/api/dispatch`, `/api/story-plan`). The plan does not name them. If they have the same gap, report it as a finding rather than widening this slice.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
