# Juror: correctness

Position: amend

## (a) The defect, verified

Every cited site holds at `5cbec3543`: `EVENTS_URL = '/api/events'` and `SHARE_NAME = 'plot-board-events'` in `lib/event-listener.ts:36-37`, the lock and channel at `:109-112`; `planRoute` at `packages/domain/src/rules/plan-reference.ts:230`; `/story/` at `lib/plan.ts:19` and `/?sprint=` at `lib/plan.ts:160`; `/design/` at `components/StoryModal.tsx:119`; `location.assign(planRoute(file))` at `App.tsx:1001`; `renderMarkdownPage` at `server/board.ts:3934` with `href="/"`; `isSameOrigin` at `server/dispatch.ts:104`; `siteOrRefuse` reading `req.headers.origin` at `server/passkey.ts:174`; `user.id = encode('plot-board')` at `lib/passkey-client.ts:63`. The defect statement is true at the merge base and still true on `origin/main` (`b5103cb69`): `renderMarkdownPage` now sits at `board.ts:4076` with `href="/"` at `:4087`, and `index.ts:984` passes no root. The plan's figure "45 code lines in 29 files" is a merge-base count and is low for `origin/main` (see (d)).

## (b) The Approach against the code

Every claim of the Approach has an implementation on the branch:

- `boardBaseOf` (`packages/board/src/app/lib/board-path.ts`) strips a trailing `index.html`, appends `/`, and collapses leading `/` and `\` to one `/`. `boardBase` reads `location` at call time and answers `/` with no `location`.
- `boardUrlAt`/`boardUrl` prefix a root-relative address and return a `//` URL, an absolute URL, a `#` jump and `''` unchanged. At `/` the output equals the input.
- `canonicalBoardPath` plus `history.replaceState` in `main.tsx` runs before `createRoot`, keeps `search` and `hash`, and leaves `/…/index.html` alone.
- `documentRootOf(pathname, embed)` in `server/board.ts` gives `./` for `?embed=1`, `../` for `/plan/x.md`, `/story/s` and `/design/s%2Fd`, and `../../` for `/design/s/d`. `renderMarkdownPage` writes the back link as `root` and the rewritten links as `root + route.slice(1)`. `index.ts:958` passes the root.
- `boardScoped` covers the lock and channel in `event-listener.ts` and the three keys in `collapse.ts` and `mine-filter.ts`. At `/` the names stay unchanged, so stored settings survive.
- `passkeyUserHandleAt` gives the bytes of `plot-board` at `/` and SHA-256 of `plot-board:<base>` (32 bytes) under a path. The server never reads `userHandle` (`git grep userHandle` finds nothing in `packages/board/src` or `packages/domain/src`), so the handle change cannot break an assertion.
- The source gate `the-page-addresses-the-board-through-its-base.test.ts` and the browser test `the-board-serves-under-a-path.browser.test.ts` exist. The browser test has a stripping proxy, an outside-path recorder, the embed `./` link, the popup back link, the `/` regression case, the `//evil.example/` case and the two-boards stream case.

I found no new defect in the mechanism. Edge cases I checked: `//evil.example/` canonicalizes to `/evil.example/` on the same origin. `/plot/index.html` is not rewritten, and a `srcdoc` `./story/x` still resolves to `/plot/story/x`. `%2F` in a design route is not a path separator for URL resolution, so `../` is correct. A side remark on the Motivation: registration uses `residentKey: 'discouraged'`, so the discoverable-credential overwrite risk is weaker than the plan suggests. The plan already marks it as a spec reading, and the change is harmless either way.

## (c) Slices and tests

One slice. That is acceptable for a change this size, which is mechanical across files. The source gate has a population floor (more than 100 sources, more than 30 `/api/` literals, more than 20 JSX hrefs), so an empty read fails, and that is good. The gate has coverage gaps: it checks `/api/` literals, JSX `href={`, `href="${` and `location.assign(`, but not `window.open(`, `new URL('/…')`, a non-`/api/` root literal handed to `fetch` (for example `/plan/…?embed=1`), or a `src=` attribute. None of these exists in `src/app` today (`git grep` for `window.open`, `location.replace`, `src={` and `'/plan`/`'/story` literals finds no request site). The browser test is the backstop for those shapes. I could not show fails-first by running anything: the worktree has no `node_modules` (vitest failed with `ERR_MODULE_NOT_FOUND`), and installing would break read-only. By construction, the gate fails on today's `origin/main` (see (d)), and the browser test's `asked`/`outside` assertions fail on any un-prefixed request.

## (d) What must change

The branch is about 1020 commits behind `origin/main`, and `origin/main` added seven `/api/` call sites under `packages/board/src/app` since `5cbec3543`. The branch does not cover any of them:

- `components/AmendControls.tsx:105` `send('amend', '/api/amend', …)`
- `components/AmendControls.tsx:110` `send('hold', '/api/edit-hold-lift', …)`
- `components/AmendControls.tsx:111` `send('hold', '/api/edit-hold', …)`
- `components/PrHoldControl.tsx:48` `send('/api/pr-hold-lift', …)`
- `components/PrHoldControl.tsx:49` `send('/api/pr-hold', …)`
- `components/RouteDecideControl.tsx:41` `fetcher('/api/route-decide', …)`
- `components/TicketPlanRetryControl.tsx:38` `fetcher('/api/ticket-plan-retry', …)`

`origin/main` added no new JSX `href`, `href="${`, `location.assign`, `EventSource`, `BroadcastChannel`, `navigator.locks` or `localStorage` site in `src/app` (checked over added lines in `git diff -U0 5cbec3543 origin/main`). The server diff adds no root-absolute link or redirect (no added `href="/`, `Location:` or `writeHead(30x`). After a rebase, the gate fails on exactly these seven sites, which is the gate working. The plan and branch must still name and fix them before approval rather than leave them for CI to find.

Layering: I found no violation. `board-path.ts` holds browser-only address and storage naming in the app layer and spawns nothing. `documentRootOf` is a pure function in `server/board.ts`. It is HTTP plumbing rather than a lifecycle rule or a rendered view state, so the domain rule does not claim it. Moving it to `packages/domain` is optional.

## Amendments

1. Rebase the branch onto `origin/main`. Resolve `renderMarkdownPage` (now `board.ts:4076`), `index.ts:984` and the `menus.tsx`, `rows.tsx`, `TupleRow.tsx`, `WorkerLogModal.tsx` and `release-finish.ts` overlaps. Do not commit generated bundles, per `scripts/check-no-bundle-diff.sh`.
2. Wrap the seven new call sites listed in (d) in `boardUrl(...)` at the literal, as the gate demands, for example `send('amend', boardUrl('/api/amend'), …)` and `fetcher(boardUrl('/api/route-decide'), …)`. Their injected-`fetcher` unit tests stay green because `boardUrl` is the identity at `/`.
3. Re-measure and restate the Motivation's count ("45 code lines in 29 files") and its line citations against the rebased base, or label them explicitly as measured at `5cbec3543`.
4. Optional, because the browser test backstops it: extend the source gate to require `boardUrl(` as the first argument of `fetch(` and `new EventSource(`, and to refuse a `'/plan/'`, `'/story/'` or `'/design/'` literal passed to a request or navigation site. A future non-`/api/` request then fails the unit tier and not only the browser tier.

## What I read and ran

Read: the plan; `board-path.ts`; the branch diff of `server/board.ts`, `server/index.ts`, `main.tsx`, `passkey-client.ts`, `event-listener.ts`, `App.tsx`, `DocModal.tsx` and `StoryModal.tsx`; the source gate test in full; the browser test's proxy and its assertions; `packages/board/index.html`.

Ran (in the worktree):

- `git diff --stat origin/main...HEAD -- packages/`
- `git show 5cbec3543:<file> | sed -n …` for each cited line
- `git diff -U0 5cbec3543 origin/main -- packages/board/src/app | grep -E '^\+.*(/api/|href=|EventSource|location\.|localStorage|BroadcastChannel|locks\.request|src=|/plan/|/story/|/design/)'`
- `git grep -n "'/api/…'" origin/main -- packages/board/src/app` for the seven sites
- the same added-line grep over `packages/board/src/server` and `packages/domain/src`
- `git grep userHandle`
- `git grep -E "window\.open|location\.(href|replace)|src=\{"`
- `npx vitest run` on the five new or changed unit tests, which failed with `ERR_MODULE_NOT_FOUND` because the worktree has no `node_modules`; I did not install
