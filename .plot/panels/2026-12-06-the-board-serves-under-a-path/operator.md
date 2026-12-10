# Operator juror

Position: amend

## Lens

Operator: what a person configures (proxy, `PLOT_BOARD_ORIGINS`, `skills/plot-board/SKILL.md` › Remote access) and what they see at `/`, under a path, behind a proxy that does not strip, after an upgrade, with two boards on one origin, and after a rollback.

## (a) The defect, against origin/main

True on `origin/main` (fetched 2026-12-10). The client still names root addresses: `git grep` finds `/api/` literals in 40 files under `packages/board/src/app` on `origin/main` against 36 at `5cbec3543`, so the population grew and the plan's "45 code lines in 29 files" is a `5cbec3543` count, not a current one. `renderMarkdownPage` on `origin/main` (`board.ts:4087`) still writes `href="/"`. `SHARE_NAME = 'plot-board-events'` (`event-listener.ts:37`) and the fixed passkey handle `'plot-board'` (`passkey-client.ts:63`) are unchanged. No manifest or service worker is on `origin/main`, as the plan says. The server answers the page only at `/` and `/index.html` (`index.ts:1012` on main), which is the premise `boardBaseOf` rests on.

## (b) The Approach, from the operator's seat

At `/`: unchanged. `boardUrlAt('/', x)` returns `x`, `boardScopedAt('/', name)` returns `name`, and the passkey handle at `/` stays the bytes of `plot-board`. Existing folds, Mine and a registered passkey survive the upgrade. I confirmed the functions by running them (see below).

Under a stripping proxy: works as claimed. `/plot` is answered with the page by the proxy, and `main.tsx` rewrites it to `/plot/` before the first render; the page is one inlined file (`vite-plugin-singlefile`), so no asset request leaves the prefix before the rewrite runs. API, SSE, plan/story/design pages and the back link stay under the prefix; `documentRootOf` gives `../` for `/plan/x.md`, `/story/s` and `/design/s%2Fd.md` and `../../` for `/design/s/d.md`. `PLOT_BOARD_ORIGINS` keeps naming the origin with no path, and the same-origin and passkey checks read only `Origin`, so the operator configures nothing new on the board.

Behind a proxy that does not strip: fails visibly, not half-working. `/plot/…` reaches the board as `/plot/…`, matches no route and gets `res.writeHead(404); res.end()` (`index.ts:992` on the branch). The SKILL text says exactly this. The 404 has an empty body, so the person sees a browser's bare "not found" page with no hint that the mount is the cause.

Two boards on one origin, both on this version: separate lock and channel (`plot-board-events:/a/`), separate `localStorage` keys, separate passkey handles (SHA-256, 32 bytes), and the passkey store is per repository (`passkeyFile(repoRoot)`), so neither board sees the other's registration. Assertions use `allowCredentials` (`lib/passkey.ts:52`), so the user handle only matters at registration.

The new defect the Approach does not name: **a board on an older Plot version, mounted under a path on an origin where another board is mounted at `/`, sends every read and every write to the root board.** Each repository serves the board bundle of its own Plot version, so a mixed fleet is the normal case during an upgrade, and it is also the rollback case. The older page at `/b/` loads (the proxy strips `/b`), then fetches `/api/board`, `/api/events` and POSTs `/api/approve`, `/api/dispatch` and so on at the origin's root. With a board at `/`, those reach that board, pass its same-origin check (same origin, declared), and act on the wrong repository. With nothing at `/`, they get the proxy's 404 and the board shows its unreachable overlay, which is visible and safe. The SKILL text does not tell the operator to keep `/` free when boards share an origin, and the plan's two-boards bullet does not mention mixed versions.

Rollback of this branch alone: a board at `/` is unaffected. A board under a path falls into the case above. Scoped `localStorage` keys are orphaned and harmless. A passkey registered under a path keeps working with an older client, because assertion goes by credential id.

Moving an existing board from `/` to a path: folds and Mine reset to defaults (new keys), and a re-registration creates a second credential on the device under a new handle, leaving the old one orphaned. Small, but an operator will notice the reset and nothing tells them why.

The `#3939` paragraph claims the canonical rewrite makes "#3939's manifest link" land under the prefix. A `<link rel="manifest">` in the served HTML is processed by the browser independently of the module script; whether it resolves against `/plot` or the rewritten `/plot/` depends on when the browser reads it. That is a claim about another plan that this branch cannot test and should not assert.

Small edge: a path with a doubled trailing slash (`/plot//`) gives base `/plot//` and requests `/plot//api/board`, which the proxy forwards as `//api/board`; the board parses that as host `api` and answers 404. It fails visibly; I note it only.

## (c) Slices and tests

One slice, plan and code on one branch, matching `Impl: same branch`. The tests are the right shape and fail on `main` by construction: the source gate (`the-page-addresses-the-board-through-its-base.test.ts`) reads the population and fails on any `/api/` literal, JSX `href={…}`, HTML `href="${…}"` or `location.assign(…)` that does not start with `boardUrl(`, and it checks that it read a non-empty population. On `main` it would report every one of the roughly 40 files. The browser test runs a real board behind a stripping proxy and asserts the `/plot` → `/plot/` rewrite, the SSE response under the prefix, the plan modal's `srcdoc` link, the popup's back link, a write past the same-origin check, the root board's unchanged addresses, the `//evil.example/` collapse, and two mock boards on one origin each opening their own stream.

Gaps: no test proves a non-stripping proxy gets a 404 rather than a page (the SKILL claims it); no browser test asserts that two boards keep separate stored settings (unit tests cover `boardScopedAt`); nothing covers the mixed-version case, which is a docs matter rather than a test.

Code against plan: matches, with one drift. The gate also covers `location.assign(…)`, and the plan's "A gate holds the rule" bullet names only `href` and `/api/`. After a rebase onto `origin/main` the gate will flag the call sites added since `5cbec3543`; that is the gate doing its job, but the branch is about 1020 commits behind and that rebase is real work.

## (d) Amendments

1. In `skills/plot-board/SKILL.md` › Remote access step 5, and in the plan's two-boards bullet, state that when several boards share one origin, every board on it must run a Plot version that serves under a path, and that `/` should stay unmounted: an older board under a path sends its reads and writes to whatever is mounted at `/`, and with nothing there it shows as unreachable instead. Name the same consequence in a rollback line of the plan.
2. In the plan's "A gate holds the rule" bullet, name `location.assign(…)` as the gate's fourth shape, so the plan matches the test.
3. In the SKILL text or the changelog, state that a board moved from `/` to a path starts with default folds and Mine, and that its registered passkey keeps working (assertion is by credential id).
4. Remove or narrow the claim that the rewrite carries "#3939's manifest link" under the prefix; say instead that #3939 must place or verify its manifest link after the rewrite, or carry its own test for `/plot` without a slash.
5. Refresh the Motivation counts against the current `origin/main` at the time of the rebase, or state that they are `5cbec3543` counts.
6. Optional: give the board's final 404 a one-line body (`Plot board: no route for <path>. A proxy that mounts the board under a path must strip the path.`). It costs one line, needs no setting, and turns the non-stripping case from a bare 404 into an explained one. If adopted, add a test that requests `/x/` and reads that body.

## What I read and ran

Read: the plan; `git diff --stat 5cbec3543..HEAD`; the diffs of `skills/plot-board/SKILL.md`, `packages/board/src/server/board.ts`, `src/server/index.ts`, `src/app/lib/{board-path,event-listener,passkey-client,archived-toggle}.ts`, `src/app/lib/agent-rows/collapse.ts`, `src/app/main.tsx`, `DocModal.tsx`, `PlanModal.tsx`, `StoryModal.tsx`, `App.tsx`, the changeset; `packages/board/vite.config.ts` and `index.html` (single-file build); `src/server/passkey.ts` (per-repo store, `Origin`-based site); `src/app/lib/passkey.ts:52` (`allowCredentials`); the browser test `test/integration/the-board-serves-under-a-path.browser.test.ts`; the source gate test; test names in `board-path`, `document-root`, `passkey-user-handle`, `event-listener` unit tests.

Ran (read-only):
- `git grep -nE "['\"\`]/api/" <rev> -- packages/board/src/app` and `git grep -lE …` at `5cbec3543` and `origin/main` (36 vs 40 files).
- `git grep` on `origin/main` for `href="/"`, `plot-board-events`, `'plot-board'`, `localStorage`, manifest and service worker, and the server's page route.
- `node --input-type=module -e "await import('./packages/board/src/app/lib/board-path.ts') …"` (Node 26.13.1, type stripping) over `/`, `/index.html`, `/plot`, `/plot/`, `/plot/index.html`, `//evil.example/`, `/\evil.example/`, `/plot//`, and the `documentRootOf` expression over the four document route shapes.

Not run: the vitest suites and the browser test. The worktree has no `node_modules`, and installing would write outside the one file this juror may write. No board, fleet or proxy was started, stopped or touched.
