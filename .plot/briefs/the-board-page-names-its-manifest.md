## Implementation brief — the-board-installs-as-an-app (slice: Tracer)

- **Plan (canonical):** `docs/plans/2026-12-05-the-board-installs-as-an-app.md` on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #3939 merged
- **Branch:** `feature/the-board-page-names-its-manifest` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves)
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

First slice of three. `feature/the-board-opens-offline` waits on this slice's merge; `docs/the-board-skill-names-the-install` is the last.

### What to build

The board page (`packages/board/index.html`) names no web app manifest and no touch icon, so a phone's "Add to Home Screen" keeps a bookmark with a screenshot. Add the three things an install needs, and no service worker: a manifest route, icon routes, and the links in the page head. The server serves them from memory beside the page route (`packages/board/src/server/index.ts:1012`, the `/` and `/index.html` arm), as plain GETs under the existing `req.method !== 'GET'` refusal — no write route, no gate change.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**The manifest is made per board.** `name` and `short_name` carry the repository the board serves. `server.repo` of `/api/board` is `opts.repoRoot` (`server-info.ts:333`), a filesystem path and not a name, so take its basename. Two boards on one phone must be two apps a person can tell apart. An empty or unreadable root yields no invented name: fall back to `Plot board`, the page's current title.

**`start_url` and `scope` are `./`, `display` is `standalone`.** Relative to the manifest, so a board served under a path installs with that path as its scope. This is not hypothetical: `test/integration/the-board-serves-under-a-path.browser.test.ts` already serves the board behind a prefix-stripping proxy, and `app/lib/board-path.ts` holds the page's relative addressing. The `<link rel="manifest">` and icon `href`s in the page head must be relative (`manifest.webmanifest`, not `/manifest.webmanifest`), or an installed board under `/boards/garden` asks the proxy's root and gets a 404. Prove it in that proxy test or one like it.

**Icons are the three bars of today's inline favicon** (`index.html:6-9`: slate, green, violet at heights 12, 9, 6). Ship an SVG and PNG files in the sizes iOS and Android ask for. iOS takes `apple-touch-icon` only as a PNG; an SVG there is ignored, so a "works in Chromium" pass proves nothing for iOS. The PNGs are built into the bundle and served from memory like the page: the artifact is one self-contained file with no filesystem static serving (`index.ts:56-58`), so no path-traversal surface appears. Do not add a filesystem static route.

**No service worker in this slice.** `GET /sw.js`, the stored time and the offline line belong to `the-board-opens-offline`. A manifest with no worker still installs on iOS and Android; adding the worker here would hide which of the two is what the device check proves.

**Open questions this slice answers, in the PR and not in the plan.** `[question-icon-formats]`: is one SVG with `sizes: any` plus one 180 px PNG enough? `[question-vite-and-the-manifest-link]`: does `viteSingleFile` accept a `<link rel="manifest">` whose target exists only at run time? If not, add the link by script from `main.tsx` and say so. `[question-passkey-on-a-phone]`: upstream's passkey route from a phone. Record each answer on a device or name the device it was not tried on; never write "should work".

**Rules carried over unchanged:** a board answers on any bind like every other read, so the three routes need no origin or gate exemption — check that a request with a foreign `Origin` or `Host` is treated as `/api/board` is, rather than adding a bypass. Absent is not false: an unreadable repo name yields the fallback name and no error. `/api/events` and every `POST` stay as they are.

### Done when

The plan has no `## Done when` section. The specification is the slice's line and `Proves:`: the build accepts the manifest link, iOS and Android install the board under the repository's name, and a passkey use inside the installed app works or is named as a limit. Tests that catch a naive pass:

- Server test (`packages/board/test`): `GET /manifest.webmanifest` answers 200 with `application/manifest+json`, `name` equal to the basename of the served root, `start_url` and `scope` `./`, and icons whose `src` resolve and answer 200 with `image/png` or `image/svg+xml`. A board served from a root named `tiny-garden` yields `tiny-garden`, so a hardcoded `Plot board` fails. A `POST` to each route answers 405.
- Page test: the built page's `<head>` holds the manifest link and an `apple-touch-icon` link whose `href`s start with no `/`. This catches the absolute-path form that passes on `localhost:7777` and fails under a path.
- Under-a-path test: with the stripping proxy, the manifest and an icon load through the prefix.
- The PNG is a PNG: assert the 8-byte signature and the declared size, since a mislabelled SVG with a `.png` name passes a status check and fails on iOS.
- PR body: a device check list with the device, OS version and result for iOS Safari, Android Chrome and Safari on macOS (Add to Dock), and the three answers named above.

Plus: add a changeset for `@plot-pm/board` (description first, `bumps:` block last; the plan line `plan: docs/plans/2026-12-05-the-board-installs-as-an-app.md` goes in the block). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. `pnpm build:board` tests the bundle locally; restore the generated bundle paths before you push, because `scripts/check-no-bundle-diff.sh` refuses a PR that carries one.

This slice touches no `.sh` file under `skills/`, so `scripts/check-shell-lines.sh` has nothing to charge. If it comes to touch one, pay for the growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, never `gh pr create`; it records `→ #<number>` in the plan. Do not edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

Owned: `packages/board/index.html`, `packages/board/src/server/index.ts` (the three GET arms), a new server module for the manifest and icons, the icon assets and their build step in `packages/board/build.mjs` / `vite.config.ts`, and their tests under `packages/board/test`.

Not owned: a service worker, `sw.js`, any offline status line or disabled control (`feature/the-board-opens-offline`); `skills/plot-board` install steps (`docs/the-board-skill-names-the-install`); any write route, gate or login. Other branches in flight in the sprint `plot-runs-what-is-installed` run `every-plot-entry-runs-the-installed-plugin`; it is about the plugin's entry points, not the board page, but check `git log origin/main -- packages/board/index.html` before you start.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
