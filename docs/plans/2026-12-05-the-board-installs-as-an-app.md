# The board installs as an app

> A phone or a desktop browser adds the board to its Home Screen or Dock as an app of its own, and that app opens the last board it read when the board's machine cannot be reached.

## Status

- **State:** Released
- **Type:** feature
- **Assignee:** eins78
- **Approved:** 2026-12-12, jwloka, plan-PR #3939 merged
- **Sprint:** plot-runs-what-is-installed
- **Review:** pr
- **Impl:** own branches
- **Started:** 2026-12-12, Jan Wloka, `feature/the-board-page-names-its-manifest`
- **Started:** 2026-12-12, Jan Wloka, `feature/the-board-opens-offline`
- **Started:** 2026-12-12, Jan Wloka, `docs/the-board-skill-names-the-install`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-15, v3.0.0

## Changelog

- The board is installable. Its page names a web app manifest and icons, so "Add to Home Screen" on iOS and Android and "Add to Dock" in Safari give an app with the repository's name that opens without browser chrome.
- An installed or open board keeps the last page and board state it read. With the board's machine out of reach it shows them with their age and a line that says the board is offline. Nothing is written while offline.

<!-- Board impact: the page gains a manifest link, icon links and a service worker registration; the server gains three GET routes (manifest, icons, service worker). No write route, no gate, no plan format, template, helper script or docs/plans layout changes. -->

## Motivation

The board is read on a phone already: its page fits 320 px, and since v2.38.0 a board reached through a declared `https://` origin, such as a `tailscale serve` address, holds a passkey of its own. What it lacks is the step from "a tab in a browser" to "the app I open". The page (`packages/board/index.html`) names no manifest and no touch icon, and nothing under `packages/board/src` registers a service worker, so a phone keeps a bookmark with a screenshot as its icon, and a board whose machine sleeps shows the browser's own error page.

On 2026-12-05 and 2026-12-06 the operator tried it on an iOS phone behind a `tailscale serve` origin. The board was a local build, not upstream code: v2.35.1 with a local patch that gives a tailnet origin a passkey and a sign-in (it predates v2.38.0 and is not the v2.38.0 route), plus a manifest, an icon and a service worker of about 120 lines. What the trial shows, and no more:

- "Add to Home Screen" gave an app that opens with no address bar.
- Safari on iOS made a passkey for the board's tailnet host and used it. Both ran in Safari, before the install.
- In airplane mode the installed app opened and showed the board. A plan page failed with "Failed to load plan: Load failed"; the trial kept only the page and two reads.
- A link to the board tapped in another app opened Safari, not the installed app.
- On 2026-12-06, after the sign-in of the day before had ended, a sign-in started inside the installed app worked with the passkey (Touch ID). At the same time Safari on the same phone was signed out: the installed app and Safari keep separate sessions.

Not tried: upstream's own passkey route on a phone (the enrolment code from `localhost`, then the assertion at a release approval), live updates (the trial board and the running fleetd spoke different snapshot protocols), Android, and desktop browsers.

## Design

### Approach

- **The server serves three more things from memory**, like the page: `GET /manifest.webmanifest`, the icons, and `GET /sw.js`. They sit beside the page route in `packages/board/src/server/index.ts` and are plain reads: no write route and no gate changes, and they answer on any bind like every other read.
- **The manifest is made per board.** `name` and `short_name` carry the repository the board serves (`server.repo` of `/api/board`), so two boards on one phone are two apps a person can tell apart. `start_url` and `scope` are `./`, relative to the manifest, so a board that is later served under a path installs with that path as its scope; `display` is `standalone`. One board is one origin today, so one install is one board; nothing in this plan makes one app for several boards (`[question-a-list-of-boards]`).
- **Icons.** The three bars of today's inline favicon, as an SVG and as PNG files in the sizes iOS and Android ask for, built into the bundle. iOS takes its icon from `apple-touch-icon`, which must be a PNG.
- **The service worker asks the network first** and answers from its copy only when the request fails. It keeps the page, `GET /api/board` and `GET /api/fleet`; whether it can keep the rendered plan pages is `[question-plan-pages-offline]`. It never touches a `POST`, `/api/events`, a log read or a passkey route.
- **A copy says that it is a copy.** A response from the copy carries its stored time. The page shows one status line, "Offline: showing the board as read <age> ago", through the status line the board already has, and disables its write controls with that reason. A failed plan read says the same, not "Load failed".
- **An updated board replaces its copy.** Network first means a reachable board always serves its own page. The cache name carries the board's version and the repository, the worker deletes other names when it activates, and `/sw.js` is served with `Cache-Control: no-cache`.
- **The board skill names the install.** `skills/plot-board` gains the steps for iPhone, Android and Safari on a Mac, and says that each board registers its own passkey on the device.

Out of scope, each a plan of its own if it is wanted: a login on write routes of a served board (issue #3311), push notifications, a list of the boards a person runs with a switch between them (`[question-a-list-of-boards]`), and a signature of an approval that is kept in the repository.

### Open Questions

- [ ] `[decision-installable-at-all]` Does Plot want the board to be an installable app, with a service worker to maintain? The review of this plan is that decision.
- [ ] `[question-passkey-on-a-phone]` Does upstream's passkey route work from a phone: the enrolment code issued on `localhost`, the registration at the declared origin within its 120 s, and the assertion at a release approval? The trial ran a different, local route. The tracer runs this one on a device.
- [x] `[question-passkey-inside-the-app]` Does a passkey use that starts inside the installed iOS app work? **Answer:** yes, in the trial of 2026-12-06: a sign-in started in the installed app worked with Touch ID. **Reason:** the installed app runs the page at the board's own origin, so the passkey's relying party is the same as in Safari. The trial used the local patch's sign-in, not upstream's release approval; `[question-passkey-on-a-phone]` covers that.
- [ ] `[question-plan-pages-offline]` A plan opens in `DocModal` as an iframe on `/plan/<file>?embed=1` with `sandbox="allow-same-origin allow-popups"`. Does a service worker see that frame's request in Safari and Chromium? If yes, the worker keeps the pages a person opened. If no, the modal says "offline" in plain words and the Changelog stays as it is.
- [ ] `[risk-one-origin-serves-another-repo]` Every board defaults to port 7777, so `http://localhost:7777` can serve one repository today and another tomorrow. An installed app would then carry the old name, and its copy would show the old repository. The copy is keyed by repository and dropped when `server.repo` differs; the installed name cannot be changed from the page, so the page says which repository it shows.
- [ ] `[question-icon-formats]` Which icon files do current iOS, Android Chrome and Safari on macOS need for an install: is one SVG with `sizes: any` plus one 180 px PNG enough? The tracer answers it on real devices.
- [ ] `[question-vite-and-the-manifest-link]` Does the single-file client build accept a `<link rel="manifest">` whose target exists only at run time? If not, the page adds the link by script.
- [ ] `[question-what-the-copy-holds]` Is the list in "The service worker asks the network first" the right one? Each read it keeps is a read a person may see stale; each one it leaves out fails offline.
- [ ] `[risk-a-stale-page-outlives-its-board]` A service worker that serves an old page after the board is updated or removed is the classic fault of this feature. The update rule above is the answer; the offline slice proves it with a test that swaps the board under an installed page.
- [ ] `[risk-links-open-the-browser]` On iOS a link to the board opens Safari, not the installed app, and Safari keeps its own session, so the link lands on a board that is not signed in (trial of 2026-12-06). This plan accepts it and the board skill says it.
- [ ] `[question-a-list-of-boards]` The operator's stated main value of a Plot app is the list of boards a person runs and an easy switch between them. This plan gives one app per board, because each board is its own origin (one port per repository). A list inside one installed app needs either several boards behind one origin, each under a path, with a switcher in the page, or a native shell around the pages. The first needs the board to work under a path: today its page and its calls use absolute paths (`/api/…`). This plan only keeps that door open (a relative manifest scope); which shape, and whether Plot wants it, is a plan of its own.
- [ ] `[question-browser-tests]` The board's browser tests run in one Chromium. Can they cover the install criteria and an offline read (`context.setOffline`), and what stays a manual device check?

## Slices

### Tracer

- `feature/the-board-page-names-its-manifest` — the manifest and icon routes, the links in the page, and a device check list in the PR; no service worker <!-- builds: a web app manifest route and icon routes of the board server --> → #4201
  Layers: board server routes → page head → the phone's install
  Proves: the build accepts the manifest link, iOS and Android install the board under the repository's name, and a passkey use inside the installed app works or is named as a limit
  Status: Not started

### Implementation

- `feature/the-board-opens-offline` — the service worker, the stored time on a copy, the offline status line, disabled writes, and the update rule with its test <!-- builds: the board's service worker (sw.js) and its offline status line --> → #4210

### Docs

- `docs/the-board-skill-names-the-install` — install steps per platform, the passkey per board and device, and the two limits (links open the browser, no writes offline) in `skills/plot-board` → #4214

## Notes

- 2026-12-05: written from the operator's device trial of the same day. The trial build is not upstream code and is not the tracer; the tracer is written against `main`.
- The Type (`feature`) and the start in `Draft`, not `Design`, were set by the author of this draft and not asked. The person who opens the plan PR confirms both.
- A native shell around the page was weighed and set aside for now; it is not part of this plan.
- Deliverable search (`plot-deliverable-search.sh`) for "web app manifest", "service worker", "manifest.webmanifest" and "apple-touch-icon": no candidate in `packages/` or `skills/`.
