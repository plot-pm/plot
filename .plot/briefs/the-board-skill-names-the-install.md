## Implementation brief — the-board-installs-as-an-app (slice: the board skill names the install)

- **Plan (canonical):** `docs/plans/2026-12-05-the-board-installs-as-an-app.md` on `main`
- **Approved:** 2026-12-12, jwloka, plan-PR #3939 merged
- **Branch:** `docs/the-board-skill-names-the-install` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** per repo convention (`Auto-review: true`, reviewed through the review app)

Order: this is the third and last slice. Both slices above it are merged: `feature/the-board-page-names-its-manifest` (#4201, manifest, icons, page links) and `feature/the-board-opens-offline` (#4210, service worker, offline line, disabled writes). Nothing waits on this slice except `/plot-deliver`.

### What to build

A person who wants the board as an app has nowhere to look. `skills/plot-board/SKILL.md` documents start, stop and status, the environment and the passkey, and says nothing about "Add to Home Screen". The two slices above made the board installable and offline-capable; this slice writes down how to install it and what the install cannot do. It adds prose only. It changes no code, no script, no route.

Add one section to `skills/plot-board/SKILL.md`, **`## Installing the board as an app`**, between `Environment and access` and `Records line` (the install depends on the origin section above it). Add a matching `## Installing the board as an app` section to `skills/plot-board/README.md` for the developer notes: where each statement comes from, as the README's *Environment and access* section does. Keep the SKILL.md section instructions and facts; keep the provenance in the README.

The section holds, in this order:

1. **What an install gives.** An app named after the served repository (the basename of the served root; `Plot board` where it yields none), opening without browser chrome, with `start_url` and `scope` of `./`. When the board's machine cannot be reached, the app shows the last page and the last `/api/board` and `/api/fleet` it read, and the open plan pages, under the line "Offline: showing the board as read <age> ago" with every write control disabled.
2. **Steps per platform**, one numbered list each: iPhone (Safari, Share, Add to Home Screen), Android (Chrome, menu, Install app), Safari on a Mac (File, Add to Dock). The board must be reached through an address the browser accepts: `http://localhost:<port>` on the board's machine, or a declared `https://` origin such as a `tailscale serve` address (see *Remote access* above). Link to that section; do not repeat its steps.
3. **The passkey belongs to the origin and the device.** Each board registers its own passkey on each device. A passkey registered in Safari at an origin is the same relying party inside the app installed from that origin; the installed app and Safari keep separate sign-in sessions. A second board is a second origin and needs its own passkey. Link to *Release approval*.
4. **The two limits**, each as a plain statement a person can act on: a link to the board that is tapped in another app opens the browser, not the installed app, and the browser's session is not the app's; and no write works offline. Nothing is queued: a button pressed offline is disabled, and a request that fails is not retried.
5. **One app per board.** Each board is its own origin, so two boards are two apps. A list of boards inside one app is not built (`[question-a-list-of-boards]` in the plan).

### Settled decisions — do not re-derive them

**State only what a build or a trial measured, and name what was not tried.** The plan's own rule, and the reason this slice has a device check to read first. The Tracer's PR body (#4201) records its device check table as `not tried` on all three platforms, and `[question-passkey-on-a-phone]` as not tried: the worker had no phone. The 2026-12-05/06 trial established, on an iOS phone behind `tailscale serve`, with a local build that is not upstream code: the installed app opened without an address bar; a sign-in started inside the installed app worked with Touch ID; Safari and the installed app kept separate sessions; a link tapped in another app opened Safari. It did NOT try Android, a desktop browser, or upstream's own passkey route from a phone. Read #4201's and #4210's current device tables before you write (`gh pr view 4201`, `gh pr view 4210`): if a person has filled a row since, use it. Where a row is still `not tried`, the skill says "not confirmed on <device>" in those words. Never write "should work".

**Do not widen the claims past the code.** The service worker keeps four reads and nothing else (`keptReadOf`, `packages/board/src/server/service-worker.ts`): the page, `api/board`, `api/fleet`, and an embedded plan page (`plan/<file>?embed=1`). Plan pages are kept: the offline browser test (`the-board-opens-offline.browser.test.ts`) opens one offline in Chromium, so `[question-plan-pages-offline]` resolved to *yes*. Chromium is the only browser that ran it; say a plan page opens offline "where the browser's worker sees the frame's request" if you name Safari. A log read, `/api/events`, every `POST` and every passkey route reach the network untouched, so a log view and live updates stop offline. Say that.

**The offline line is the board's own words.** Quote "Offline: showing the board as read <age> ago" exactly as `offlineLine` (`packages/board/src/app/lib/offline-copy.ts`) writes it, after you read that function. A wording the skill invents drifts from the page.

**The board serves under a path, so the install scope can be a path.** `start_url` and `scope` are relative. A board mounted at `/boards/garden/` installs with that scope (`the-board-serves-under-a-path.browser.test.ts` holds it). Say so in one sentence under the platform steps, because a person on a shared `tailscale serve` origin installs the board at its path, not at `/`.

**Update rule, one sentence.** A reachable board always serves its own page (network first), so an update needs no reinstall. A board whose repository changed on the same origin drops its copy. Do not describe the cache internals; that is README material.

**Rules carried over:** absent is not false. A section that says "nothing is stored offline" where the code stores four reads is the failure this brief exists to prevent.

### Done when

The plan's slice line is the specification: install steps per platform, the passkey per board and device, and the two limits, in `skills/plot-board`. Lift these, which a naive implementation passes without:

- **Every platform step list names a menu path a person can follow** and one sentence of what they see after (the app icon, no address bar). A list of "tap Share" with no result fails a person on a new iOS release.
- **Every claim about the offline state matches `keptReadOf` and `offlineLine`.** Re-read both before the last edit; a statement that the board stores "everything" or "the plan pages are not kept" is false against the code.
- **Each claim that a device confirmed is traceable to the trial or a filled device row**; every other claim says "not confirmed". Count them in the PR body: N confirmed, M not confirmed.
- **No hard-wrapped prose** (the repository's markdown rule): one paragraph or list item is one line. The rest of `SKILL.md` wraps at 80 columns in its early sections and not in `Environment and access`; follow the latter for the new text.
- **Writing:** active voice, imperative for steps, present tense for descriptions, no idiom (user instructions' ASD-STE100 rule).

Plus:

- **Model Guidance table.** `SKILL.md` has a `## Model Guidance` table. Add a row only if the section adds a step an agent runs. It adds none, so leave the table; say in the PR that you checked.
- **A changeset** `.changeset/*.md` for `plot`, with the description first and the `bumps:` block last, and the `plan:` line in the same closing comment: `'plot': minor` and `bumps: skills: plot-board: minor` (a new section is a minor). Do not edit `metadata.version` by hand. Run `./scripts/check-changeset-packages.sh`.
- **Generated files:** `AGENTS.md` mirrors `CLAUDE.md` only; this slice does not touch `CLAUDE.md`, so no `check-agents-md.sh --write`. Do not commit a generated bundle (`scripts/check-no-bundle-diff.sh`).
- **Local checks:** commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints; the suites in `CI suites` run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.
- This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not apply, and no TypeScript, so the arrow-function rule does not apply.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Do not run `gh pr create` and do not edit the plan by hand. Push the first real commit as soon as it exists. In the PR body, list the device table as you found it and the `confirmed / not confirmed` count.

### Scope guard

This branch owns `skills/plot-board/SKILL.md`, `skills/plot-board/README.md` and one changeset. It changes no code, no script, no route, no plan, no `CLAUDE.md`.

Other branches in flight on the same plan: none; #4201 and #4210 are merged. Do not edit `packages/board/**` to make a sentence true. If the code and the sentence disagree, write the sentence the code supports and report the gap in the PR.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
