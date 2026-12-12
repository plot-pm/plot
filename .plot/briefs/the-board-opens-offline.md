## Implementation brief — the-board-installs-as-an-app (slice: the board opens offline)

- **Plan (canonical):** `docs/plans/2026-12-05-the-board-installs-as-an-app.md` on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #3939 merged
- **Branch:** `feature/the-board-opens-offline` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, reviewed through the review app)

This is the second of three slices. It waits on the Tracer, `feature/the-board-page-names-its-manifest` (#4201, merged at `56edf0b70`). Below it waits `docs/the-board-skill-names-the-install`, which writes the install steps and names the two limits this slice creates (links open the browser, no writes offline).

### What to build

A phone that installs the board today, and loses its machine, shows the browser's own error page. This slice adds a service worker that keeps the page, `GET /api/board` and `GET /api/fleet`, and serves them from its copy only when the network request fails. The page then says it is offline, with the age of what it shows, and disables its write controls with that reason.

What the Tracer already built, and this slice builds on without changing:

- `packages/board/src/server/app-manifest.ts`: `appAssetAt(pathname, repoRoot)` answers `/manifest.webmanifest` and the icons from memory. The route sits in `packages/board/src/server/index.ts` just after the `/` page route and before the 404. `/sw.js` goes beside it, as a second read of the same kind.
- `packages/board/index.html` links the manifest and `apple-touch-icon` by **relative** path, so a board served under a path installs with that path as its scope (`the-board-serves-under-a-path.browser.test.ts` holds that). Register the worker with a relative URL and a relative `scope` for the same reason: `/sw.js` or `scope: '/'` breaks a board under `/plot/`. The client reaches the server through `boardUrl()` (`packages/board/src/app/lib/board-path.ts`) and the worker must match requests under that same prefix, not under a hard-coded `/api/`.
- The client build is one inlined HTML file (`vite build`, then `build.mjs` embeds it). A worker cannot be inlined into that file: it needs its own URL and its own script. The server therefore serves the worker source from memory, the way it serves the icons. Decide how the source reaches the server's bundle (a string module, or an esbuild entry that `build.mjs` embeds) and check that `dist/bundle-inputs.json` lists it, so `plot-local-checks.mjs` selects the right tests.

### Decisions the plan settles — do not re-derive them

**Network first, copy on failure.** A cache-first worker serves an old page after the board is updated; that is the classic fault of this feature (`[risk-a-stale-page-outlives-its-board]`). A reachable board always serves its own page. The copy answers only where `fetch` rejects.

**The page learns it is offline from the response, not from a failed fetch.** This is the part a naive implementation gets wrong. `App.tsx` already has an unreachable path: `boardFailures`, `fleetFailures`, `boardUnreachable` and `fleetStaleSeconds` count failed fetches, and the stale-seconds clock ages "last heard". Once the worker answers from its copy, those fetches succeed, so that whole path stays silent and the page shows old data as live. The worker must mark a copied response (a response header such as `X-Plot-Offline-Copy: <stored time as ISO-8601>`, set on a reconstructed `Response`), and the client must read it. Reuse the existing status line and the existing unreachable state: a copied answer counts as unreachable for the controls that the unreachable state already disables, and carries its stored time for the age. Do not build a second offline banner beside the first.

**The status line wording is the plan's:** "Offline: showing the board as read <age> ago". Write controls are disabled with that reason, in line with the repository rule that a control always shows and is disabled with the missing criterion, never hidden. A failed plan read says the same in `DocModal`, not "Failed to load plan: Load failed" (`packages/board/src/app/components/DocModal.tsx:153`).

**What the worker never touches:** any `POST`, `/api/events`, a log read, and every passkey route. A write that fails offline fails; nothing is queued and nothing is written offline. Match by method and path before it calls `respondWith`, so an excluded request goes to the network untouched.

**The copy is per board.** The cache name carries the board's version and the repository (`server.repo` of `/api/board`). On `activate`, delete every cache whose name differs. Where a fresh `/api/board` answer names a different `server.repo` than the copy holds, drop the copy (`[risk-one-origin-serves-another-repo]`: every board defaults to port 7777, so one origin can serve another repository tomorrow). The page says which repository it shows.

**`/sw.js` is served with `Cache-Control: no-cache`.** Otherwise the browser's own HTTP cache holds the old worker and the update rule fails at its root. The manifest and icon routes need no change.

**Plan pages offline are an open question, and the plan gives both outcomes** (`[question-plan-pages-offline]`). A plan opens in `DocModal` as an iframe on `/plan/<file>?embed=1` with `sandbox="allow-same-origin allow-popups"`. Test whether the worker sees that frame's request in Chromium. If yes, keep the pages a person opened. If no, the modal says it is offline in plain words and the Changelog stays as it is. Record which one held in the PR. Do not widen the sandbox to make the first outcome work.

**Rules carried over:** absent is not false. A response with no stored-time header is a live answer, and a header that does not parse is shown as "offline, age unknown", never as zero seconds. Read the exit code and the status, not whether a body is empty.

### Done when

The plan's slice line is the specification: the service worker, the stored time on a copy, the offline status line, disabled writes, and the update rule with its test. Lift these, which a naive implementation passes without:

- **The update test swaps the board under an installed page.** Install the page with board A, stop A, start board B on the same origin with a different version or repository, and load: the page must show B, and the cache names left must be B's only. A test that only checks `activate` deletes old names passes with a cache-first worker; the swap catches it. Run it against the real server, not a stub, because `/sw.js` caching headers live there.
- **`/sw.js` answers `Cache-Control: no-cache`.** A unit test on the server route; a worker that is correct but served cacheable fails the swap on a real device only.
- **Offline shows the age and disables writes.** Use `context.setOffline(true)` in the browser tests (`[question-browser-tests]`), reload, and assert the status line text with an age, and that each write control is disabled with the reason. Assert the count of write controls is at least the number the page has, because a walk over zero controls passes every check.
- **A reachable board shows no offline line.** Assert the line is absent online, so a worker that always marks its answers fails.
- **A `POST` offline is not answered from a copy.** Assert the request reaches the network and fails.
- **Under a path.** Extend or mirror `the-board-serves-under-a-path.browser.test.ts`: the worker registers at the path's scope and serves its copy there. `/sw.js` at the root would pass the root test and fail this one.

State in the PR what stays a manual device check (iOS airplane mode, Android, Safari on a Mac), as the Tracer's PR did.

Plus:

- A `.changeset/*.md` for `@plot-pm/board` at `minor`, description first, with the `plan:` line in the closing comment block and no `bumps:` block (no skill changes here):

  ```markdown
  ---
  '@plot-pm/board': minor
  ---

  The board registers a service worker that keeps its page, `/api/board` and `/api/fleet`, and shows them with their age and an offline line when the board's machine cannot be reached. It writes nothing while offline.

  <!--
  plan: docs/plans/2026-12-05-the-board-installs-as-an-app.md
  -->
  ```

- Do not commit a generated bundle: `main` rebuilds the board artifact, and `scripts/check-no-bundle-diff.sh` refuses one. Run `pnpm build:board` only to test locally, then restore generated paths.
- For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally.
- This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not apply.
- Any function you write is an arrow function. The board is not migrated, but new code follows the rule. A TSDoc block states what an export does and returns, not the history of the decision.
- Where the offline state is decided (what counts as a copied answer, which controls it disables, how the age reads), put the decision in a pure function and unit-test it; the browser test then proves the badge shows it.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns the service worker source and its route in `packages/board/src/server/`, the registration and the offline state in `packages/board/src/app/` (`main.tsx`, `App.tsx`, `DocModal.tsx`), their tests under `packages/board/test/`, and one changeset. It changes no write route, no gate, no plan format, template, helper script or `docs/plans` layout, and it leaves `app-manifest.ts` and the icons as the Tracer shipped them. `skills/plot-board` belongs to the next slice, `docs/the-board-skill-names-the-install`; write no install steps there.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
