# The board serves under a path

> A board opened at `https://<host>/<prefix>/`, behind a proxy that strips `<prefix>`, loads its page, calls its API, holds its live stream and opens its documents under that prefix; a board at `/` requests and links the same addresses as before.

## Status

- **State:** Released
- **Type:** feature
- **Assignee:** eins78
- **Approved:** 2026-12-10, jwloka, plan-PR #4126 merged
- **Sprint:** the-review-findings-close
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Delivered:** 2026-12-11
- **Released:** 2026-12-11, v2.46.0

## Changelog

- The board works behind a reverse proxy that mounts it under a path and strips that path, such as `tailscale serve --set-path /plot http://localhost:7777`. The page takes its base from its own address, so its API calls, its live event stream, the plan, story and design pages and the links between them stay under the path, and `/plot` opens as `/plot/`. A board at `/` requests and links the same addresses as before.
- Two boards behind one origin keep separate live streams and separate stored view settings (folded rows, Mine), and register their passkeys under separate user handles.
- A board moved from `/` to a path starts with default folded rows and Mine, and its registered passkey keeps working. When several boards share one origin, leave `/` unmounted and run a version that serves under a path on every board behind it.

<!-- Board impact: the client builds every board address through one function, `boardUrl`; the server's plan, story and design pages link relative to where they are shown. No route, contract, plan format, template, helper script or docs/plans layout changes. Docs: skills/plot-board/SKILL.md › Remote access. -->

## Motivation

The operator wants a list of the boards one machine runs, with a switch between them inside one installed app (2026-12-06). The shape chosen for it puts the boards of one machine behind one origin, each under its own path. This plan is the first step: a board that works under a path. The switcher, the mount of several boards and a process that serves several repositories are not part of it.

Measured on `origin/main` at `5cbec3543` on 2026-12-06 and re-measured at `efa405e4a` on 2026-12-10:

- **The client names its addresses from the origin's root.** 49 code lines in 31 files under `packages/board/src/app` (comments and tests excluded) pass a `/api/…` literal to `fetch`, a `post`, `send` or `fetcher` helper or `EventSource` (`lib/event-listener.ts:36`). Anchors take `/plan/<file>` from `planRoute` (`packages/domain/src/rules/plan-reference.ts:230`), `/story/<slug>` (`lib/plan.ts:19`), `/design/…` (`components/StoryModal.tsx:119`) and `/?sprint=<slug>` (`lib/plan.ts:160`); `App.tsx:1002`, `:1015` and `:1030` call `location.assign(planRoute(file))`. Under `/plot/` every one of them leaves the prefix.
- **The server's document pages link to the root.** `renderMarkdownPage` (`packages/board/src/server/board.ts:4076`) writes the back link as `href="/"` (`:4087`) and rewrites document links to `/plan/…` and `/story/…`.
- **The shared stream is per origin.** The tab that holds the Web Lock `plot-board-events` opens the one `EventSource` and relays it on the `BroadcastChannel` of the same name (`lib/event-listener.ts:109`). With two boards behind one origin, a tab of the second board waits on the first board's lock, opens no stream of its own and refetches on the first board's events.
- **Stored settings and the passkey user are per origin too.** The folded rows and Mine live under fixed `localStorage` keys (`lib/agent-rows/collapse.ts`, `lib/agent-rows/mine-filter.ts`). Every board registers its passkey with the user handle `plot-board` (`lib/passkey-client.ts:63`); WebAuthn lets an authenticator replace a discoverable credential with the same relying-party id and user handle, so a second board's registration on the same host could remove the first board's passkey from the device (spec reading, not tried on a device).
- **The proxy in use strips the path and says nothing about it.** `tailscale serve` trims the mount point before it proxies (`ipn/ipnlocal/serve.go`, `serveWebHandler`: *"Trim the mount point from the URL path before proxying. (#6571)"*, `http.StripPrefix`). A request for `/plot/api/board` reaches the board as `/api/board`, and a request for exactly `/plot` reaches it as `/`, with no redirect. It sets `X-Forwarded-Host`, `X-Forwarded-Proto` and `X-Forwarded-For`, and no prefix header. So the board cannot learn its prefix from a request.
- **Not on `main`:** a web app manifest and a service worker. #3939 plans both (`the-board-installs-as-an-app`), with a relative scope so that a board can later live under a path.
- **Main added seven root addresses since `5cbec3543`.** Four components new on main pass a `/api/…` literal to an injected `fetcher` or `send` helper: `AmendControls.tsx:105`, `:110`, `:111`, `PrHoldControl.tsx:48`, `:49`, `RouteDecideControl.tsx:41` and `TicketPlanRetryControl.tsx:38`. A grep of every `/api/` literal on `efa405e4a` against the slice branch finds no other uncovered one, and main added no `href={…}`, `location.assign` or `EventSource` call outside the ones the branch wraps.

## Design

### Approach

- **The page reads its base from its own address.** `boardBaseOf(pathname)` (`packages/board/src/app/lib/board-path.ts`) is the page's path with a trailing `index.html` removed and a `/` appended where it is missing: `/` and `/index.html` give `/`; `/plot`, `/plot/` and `/plot/index.html` give `/plot/`. The board serves its page only at `/` and `/index.html` of its own namespace, so the page's path names its base. The base is read at call time, never stored, and reads `/` where there is no `location`. **It is always a path on the page's own origin:** leading slashes collapse to one, because the server also answers `//evil.example/` with the page (`new URL(req.url, base)` reads that as a host), and a base of `//evil.example/` would send the page's reads, writes and passkey challenges to that host.
- **Every address the page uses goes through `boardUrl`.** `boardUrl(x)` puts the base in front of a root-relative `x` (`/api/board` → `/plot/api/board`) and returns any other value unchanged: an `https:` URL, a `//` URL, a `#` jump, an empty string. At `/` it returns its input, so a board at the root requests and links exactly what it did. **Routes stay data:** `planRoute` and `planRouteOfDocLink` keep returning `/plan/<file>`, and the conversion happens where a route becomes a request (`fetch`, `EventSource`, `location.assign`) or an anchor's `href`.
- **The address is canonical.** A page opened at `/plot` rewrites its address to `/plot/` with `history.replaceState` before the first render. Addresses the browser resolves against the page then land under the prefix: the plan in the modal, which is a `srcdoc` and resolves against the board page, and later #3939's manifest link and service worker scope.
- **The server's documents link relative to where they are shown.** The full plan, story and design page links back with one `../` per path segment below its route prefix (`/plan/x.md` → `../`; a design page typed as `/design/<story>/<doc>`, which renders today, → `../../`), and writes document links as that root plus the route. The embedded copy (`?embed=1`) is shown in the board page's `srcdoc`, so its links start `./`. At `/` both resolve to the addresses of today.
- **Names the origin shares carry the base.** The Web Lock and `BroadcastChannel` of the shared stream, the `localStorage` keys and the passkey's user handle are `<name>` at `/` and `<name>:<base>` under a path (`boardScoped`); the passkey's user handle is the SHA-256 of `plot-board:<base>` under a path (`passkeyUserHandleAt`), because WebAuthn caps a user handle at 64 bytes. Two boards behind one origin keep their own stream, settings and passkey, and a board at `/` keeps the settings and passkey it holds.
- **The server learns nothing.** No flag, no Plot Config key, no request header: the proxy strips the prefix. Rejected:
  - *An environment variable* (`PLOT_BOARD_BASE=/plot`) would also serve a proxy that forwards the prefix, at the cost of a second setting per board that must match the proxy's.
  - *A Plot Config key* would put a machine's mount into the repository, which every clone shares.
  - *`X-Forwarded-Prefix`* is not sent by `tailscale serve`, the proxy this is for.
  A proxy that forwards the prefix unstripped (nginx `proxy_pass` with no trailing `/`, Caddy `handle` rather than `handle_path`) is not supported, and the skill says to strip it.
- **Boards of mixed versions must not share an origin with a board at `/`.** A board of an older Plot version, mounted under a path, sends every read and write to the origin's root. With a board at `/`, those requests pass that board's same-origin check and act on the wrong repository; with nothing at `/`, they get the proxy's 404 and the page shows its unreachable overlay. Each repository serves the bundle of its own Plot version, so this holds during every upgrade and every rollback of this change. So when several boards share one origin, leave `/` unmounted and run a version that serves under a path on every board behind it.
- **A board moved from `/` to a path starts with default folds and Mine.** Its stored settings live under new keys. Its registered passkey keeps working, because an assertion names the credential by id (`lib/passkey.ts:52`, `allowCredentials`); a new registration under the path adds a second credential under the new user handle.
- **Writes and passkeys keep their checks.** The same-origin check (`packages/board/src/server/dispatch.ts:104`) and the passkey site (`packages/board/src/server/passkey.ts:174`) read the `Origin` header, which carries no path, so `PLOT_BOARD_ORIGINS` names the proxy's origin with no path, as it does today.
- **A gate holds the rule.** A unit test reads `packages/board/src/app` and fails on an `href={…}` or a `location.assign` that does not go through `boardUrl` (a `#` jump aside) and on a `/api/` literal that is not a direct argument of `boardUrl`. The source gate sees literal call-site addresses only: an address passed through a variable (`send(path)` where `path` comes from a prop or a map) passes it, and only the browser test catches that address. A browser test opens a real board behind a stripping proxy and fails on any request that leaves the prefix and on any link in the page, a plan page or an embedded plan that resolves outside it.
- **Docs.** `skills/plot-board/SKILL.md` › Remote access names the path mount: strip the prefix, for example `tailscale serve --set-path /<name> http://localhost:<port>`, and declare the origin with no path. It names the mixed-version hazard and tells the operator to leave `/` unmounted when several boards share one origin, and it says that a board moved from `/` to a path starts with default folds and Mine and keeps its passkey.
- **Order against #3939.** This plan is the prerequisite of #3939 (`the-board-installs-as-an-app`) for path scope. This plan provides `boardUrl` and the canonical trailing-slash address and nothing of the manifest or the service worker. #3939's manifest link, its `start_url` and `scope` of `./`, and its service worker registration through `boardUrl('/sw.js')`, whose default scope is then the base, are #3939's work and follow the same rule. Both plans edit `skills/plot-board/SKILL.md`: this plan › Remote access, #3939 its install steps.

### Open Questions

- [x] `[decision-how-the-base-reaches-the-board]` Does the board learn its prefix from a flag, a config key, a proxy header, or the page's own address? **Answer:** the page's own address, and the proxy strips the prefix. **Reason:** it needs no setting per board and fits `tailscale serve` as it is. Decided on 2026-12-06 within the operator's go to implement path serving.
- [ ] `[question-404-names-the-mount]` Behind a proxy that does not strip the prefix, every request reaches the board with the prefix, matches no route and gets a 404 with an empty body. Does that 404 carry a one-line body that names the mount as a likely cause (`Plot board: no route for <path>. A proxy that mounts the board under a path must strip the path.`), with a test that requests `/x/` and reads it? It is optional and needs no setting.
- [ ] `[question-two-boards-one-passkey-name]` Under a path the passkey's user handle is derived from the base, but its `name` and `displayName` stay `plot` and `Plot board`, so a device that keeps two boards' passkeys for one host lists both under the same name. The switcher's plan decides whether they carry the board's name.

## Slices

### Serve under a path

- `feature/the-board-serves-under-a-path` — the page reads its base from its own address and builds every address through `boardUrl`; the server's documents link relative; the shared stream, stored settings and passkey user carry the base; a source gate and a browser test behind a stripping proxy; the 7 root addresses main added (`AmendControls.tsx:105`, `:110`, `:111`, `PrHoldControl.tsx:48`, `:49`, `RouteDecideControl.tsx:41`, `TicketPlanRetryControl.tsx:38`) go through `boardUrl` <!-- builds: boardUrl, the board page's base-relative address --> <!-- tests: board-path.test.ts — boardBaseOf and boardUrl at `/` and under a path, `//evil.example/` collapses to one slash; the-page-addresses-the-board-through-its-base.test.ts — every `/api/` literal, `href={…}` and `location.assign` goes through boardUrl; document-root.test.ts — `../` and `../../` back links; passkey-user-handle.test.ts and event-listener.test.ts — scoped names; the-board-serves-under-a-path.browser.test.ts — no request or link leaves the prefix behind a stripping proxy --> → #3943

## Notes

- 2026-12-06: written on the operator's go to implement path serving and open a PR. The Type (`feature`) was set by the author.
- Split from PR #3943 on 2026-12-10 so the plan is approved before its code; taken over by jwloka at the author's request.
- Panel round 1 (`.plot/panels/2026-12-06-the-board-serves-under-a-path/panel.md`) answered `amend` unanimously; its amendments are applied here. The slice branch is 1116 commits behind `origin/main` at `efa405e4a`; its rebase meets one textual conflict, `packages/board/test/integration/stubbed-tests-start-no-board.test.ts`, which is resolved by recounting.
- Deliverable search (`plot-deliverable-search.sh`) for `boardUrl`, `boardBase`, `base path` and `path prefix`: no candidate.
- `tailscale serve` was read in its source, not run: this plan changes no proxy on any machine.
