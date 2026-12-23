---
name: plot-board
description: Starts, stops and reports on the local board. It finds the board by the recorded process id and by the port, and refuses where the two disagree.
globs: []
license: CC0-1.0
metadata:
  author: eins78
  repo: https://github.com/plot-pm/plot
  version: 0.7.0
compatibility: >-
  Designed for Claude Code and Cursor. Requires git, bash, curl, lsof and Node
  26. No git-host CLI is needed — the board reads plans from git, and only
  PR and CI enrichment degrades without one.
---

# Plot: Board

The board is a resident process, and until 2026-09-05 the only command that
started it was an adoption command's flag. Adoption happens once; starting the
board happens every day. **This command is its door: start it, stop it, ask
whether it is answering.**

**It answers about processes, not about work.** Does a board answer, on which port, since when, and for which checkout — machine facts, with pids. What the plans hold is the board page's answer and [`/plot-reconcile`](../plot-reconcile/)'s report, never this command's.

**The starting logic moved here whole.** `/plot-board-setup --start` resolved
the artifact through `plot-board-probe.sh`, refused when there was none, and
warned when the CWD was not the repository root. All of that is what `--start`
does now. What changed is which command owns it.

**`plot-board-setup --start` is removed, not aliased.** A flag that still works
teaches the wrong command.

**Input:** `$ARGUMENTS` selects one verb.

| Verb | What it does |
|------|--------------|
| `--status` | Does a board answer, on which port, since when, whose checkout it serves. **Starts and stops nothing.** |
| `--start` | Resolve the artifact, start the board, record the tree's root pid, prove it answers, print the URL. |
| `--stop` | Stop the board's process TREE — only when the pidfile and the port agree about which tree that is. |
| `--port N` | Which port to act on, for this run. Without it, `--start` binds the `Board port` key in `## Plot Config` (`CLAUDE.md`, else `AGENTS.md`), and without the key 7777. `--start` records the port it bound in `.plot/state/board.port`, and `--stop` and `--status` ask that recorded port before the key. A key that is not a number is refused. |
| `--wait S` | With `--stop`: seconds to wait before escalating to KILL (default 10). |
| `--dry-run` | With `--start`: report the artifact, port, origins and command. Starts nothing. |

## One process tree

**The board's cost is fixed at two processes**: `node --watch` and the server it supervises. The board reads plans from git and asks the git host for PR and CI state while it runs. No other resident process is needed, and a repository with no board still approves, delivers and releases.

## Model Guidance

| Steps | Min. Tier | Notes |
|-------|-----------|-------|
| 1. Run the verb | Small | One script call; the script owns every refusal |
| 2. Report what it said | Small | Print the output; it is already shaped for reading |
| 3. Read a refusal to the user | Small | Each refusal names the fact that disagrees and its repair |
| 4. Decide what to do about another checkout's board | Mid | Whose board holds the port is a judgment, and stopping one you did not start is a person's call |

> **User interaction:** Use `AskUserQuestion` (Claude Code) / `ask_question` (Cursor).
>
> **No user present?** If `PLOT_UNATTENDED=1` is set, do not call the question tool — never stop a board unattended, and say so in the output. See [Running unattended](../plot/docs/unattended.md).

## Steps

### 1. Ask before acting

```bash
../plot/scripts/plot-boardctl.sh --status [--port N]
```

**It starts nothing and stops nothing** — a status that started what it was
asked about could never report an absence. Its first line names the port it
asked and where that port came from: `--port`, the record `--start` wrote, the
`Board port` key, or the default. Exit 0 means something is listening
on the port, 1 means nothing is, so a caller can gate on it without parsing
prose.

It reports three facts, and the third is the one that matters most:

```
port: 7777
pidfile: 9518 (running) — started Fri Sep  5 19:02:11 2026
port 7777: pid 27674 listening
answers: yes — serving THIS repository (/Users/…/plot)
```

`origins:` (the second line) names the origins `--start` passes the board and where they came from — see [Environment and access](#environment-and-access). A board already running keeps the origins it started with.

**`answers:` names whose board holds the port.** It reads `server.repo` from
`/api/board` — the realpath of the checkout that board serves. Two boards on one
machine are indistinguishable by pid or port alone; this is the fact that tells
them apart, and it is what turns *a board is running* into *your board is
running*.

### 2. Start the board

```bash
../plot/scripts/plot-boardctl.sh --start [--port N]
```

It resolves the artifact through `plot-board-probe.sh` and starts it from the
repository root. **It refuses when `artifact_source` is `none`** — there is
nothing to start, and it reports that rather than repairing it: a repository
that needs setup should be told to run `/plot-board-setup`.

**A board already on the port is not started over.** The script asks whose it
is and stops. Where it is this repository's, there is nothing to do; where it is
another checkout's, it says so and refuses. **Never stop a board you did not
start without asking** — it may be another worktree's, and several boards
running side by side is the normal case, not a fault.

**Exit 0 is not evidence.** The server treats a busy port as a report rather
than a crash — it prints `Plot board already running at …` and exits 0 — so a
start proved by its exit code proves nothing. Measured 2026-08-18: port 7777 was
held by a different Plot installation, the command reported *already running*
and exited 0, and the operator's board was not running at all. `--start`
therefore fetches `/api/board` and reports the checkout it names.

Warn when the CWD is not the repository root: the board compares realpaths, so
one started from a subdirectory serves an empty estate and says nothing about
why. The script warns and starts from the root.

### 3. Stop the board

```bash
../plot/scripts/plot-boardctl.sh --stop [--port N] [--wait SECONDS]
```

**Two facts must agree.** `--start` writes the pid; `--stop` reads it *and*
asks the port who is listening. It stops only when the two describe the same
process tree.

**The port is the one `--start` bound.** `--start` writes it to `.plot/state/board.port` beside the pid, and `--stop` asks `--port N`, else that record, else the `Board port` key, else 7777. Measured 2026-12-21 (#4356): a board started with `--port 7778` beside another checkout's board on 7777 could not be stopped while `--stop` asked 7777. The listener on the recorded port must still be the recorded pid or descend from it. A successful stop removes both files; a refusal keeps both as the evidence for a second attempt.

**Neither fact is sufficient alone.** A pidfile outlives its process, so a pid read from one needs `ps` beside it, and a recycled pid is the worse half of that. And the port alone finds whichever board
answers, which on a machine running several is not necessarily this
repository's.

**The board is a tree, not a pid.** Measured 2026-09-05 on the live board:

```
 9518  9490  node --watch <plot>/skills/plot/scripts/board/board-server.mjs
27674  9518  node <plot>/skills/plot/scripts/board/board-server.mjs
```

`node --watch` (9518) supervises the child that binds the port (27674). So the
pidfile holds the **root** and the port answers with a **descendant**, and the
agreement is that ancestry rather than an equality — which would refuse every
healthy board of this shape.

**Killing only the port-holder leaves the tree half-alive.** Measured
2026-09-06: a SIGTERM to the child killed it, the watcher went on running
reparented to init, and nothing served the port. To `ps` that survivor looks
exactly like a running board.

### 4. Read the refusal

**Four disagreements, each named rather than guessed through.** Read the
refusal to the user; each names the fact that disagrees and what to look at.

| Refusal | What it means |
|---------|---------------|
| pidfile names a pid that is not running | The board is already gone, or the record outlived it. Clear the record. |
| the port is held and no pidfile exists | Something is serving that port and `/plot-board` did not start it — another checkout's, or one started by hand. Ask `--status` whose it is. |
| the recorded pid is alive and nothing holds the port | The process is alive and not serving, so its identity is unproven. Look at it before ending it. |
| the recorded pid is alive and the port's holder does not descend from it | Two boards are involved, or the pid was recycled. Stopping either on this evidence would be a guess. |

## Environment and access

The variables below set where the board listens, which requests it accepts and what it serves. The board reads further variables, such as `PLOT_UNATTENDED` and `PLOT_EXIT_WITH_PARENT`, that this section does not list. `/plot-board --start` and `pnpm board` start the board with the environment of the calling shell. Export a variable before the start. Restart a running board to change one. `/plot-board --start` sets `PORT` and `PLOT_BOARD_ORIGINS` itself, from the sources the table names.

### Variables

| Variable | Default | Effect |
|----------|---------|--------|
| `PORT` | `7777` | The port the board listens on. `0` lets the operating system choose a free port. `/plot-board --start` sets `PORT` itself from `--port N`, the `Board port` key or 7777, so an exported `PORT` does not reach a board that command starts. `pnpm board` uses an exported `PORT`, then the key, then 7777. |
| `HOST` | unset | The address the board listens on. Unset, the board listens on `::1` and `127.0.0.1`. Set, it listens on that one address. A value other than `localhost`, `127.0.0.1` or `::1` makes the board refuse every write route with HTTP 403. No variable lifts that refusal. |
| `PLOT_BOARD_ORIGINS` | unset | A comma-separated list of origins from which the board accepts write requests, in addition to `http://localhost:<port>`, `http://127.0.0.1:<port>` and `http://[::1]:<port>`. An entry counts only when it equals the origin that a browser reports for the page: scheme and host in lower case, no port when it is the default for the scheme, no path and no trailing slash. The board ignores any other entry. A declared `https://` origin can also register a passkey of its own (see [Release approval](#release-approval)). The variable does not change the address the board listens on. `/plot-board --start` takes the first non-empty one of: an exported `PLOT_BOARD_ORIGINS`, a `PLOT_BOARD_ORIGINS=` line in the checkout's `.env` (else the main checkout's), and the `Board origins` key in `## Plot Config`. It does not merge them. `.env` is gitignored, so it holds an origin that names one machine, such as a `tailscale serve` address; the key holds an origin every clone shares. `--start` and `--status` print the origins and their source, and `--start` names each entry the board would ignore together with the form that counts. `pnpm board` uses an exported `PLOT_BOARD_ORIGINS` only. |
| `PLOT_BOARD_ALLOW_REMOTE_WRITES` | unset | No effect since issue [#3311](https://github.com/plot-pm/plot/issues/3311). Until then the value `i-understand` opened the write routes on a non-loopback `HOST`. Where the variable is set, the refusal of the write gate names it and says that it opens nothing. |
| `PLOT_BOARD_MOCK` | unset | The exact value `1` makes the board serve built-in example plans and agent rows instead of the repository's. Any other value has no effect. |
| `PLOT_REPO_ROOT` | the working directory of the board | The repository whose plans the board serves. |
| `PLOT_SCRIPTS_DIR` | the parent of the directory that holds the board artifact | The directory of Plot's helper scripts. Development and tests override it. |

### Exposure

By default the board listens on loopback only, so no other machine reaches it. Every process of every user account on the machine reaches it: the board reads neither the address of the caller nor the user of the calling process.

| Configuration | Who sends a write request | Who reads |
|---------------|---------------------------|-----------|
| `HOST` unset (default) | Every process on the machine | Every process on the machine |
| `HOST` on loopback, behind a reverse proxy, with `PLOT_BOARD_ORIGINS` | Every process on the machine, and every client the proxy admits | The same |
| `HOST` on loopback, reached through an SSH tunnel | Every process on the machine, and everyone who can log in to the tunnel's account | The same |
| `HOST` not loopback | Nobody: the board answers HTTP 403 | Every client that reaches the port |

In every row, the same-origin check refuses a write request from a browser page of another site, unless `PLOT_BOARD_ORIGINS` declares the origin of that page.

### Write routes

A write route is a `POST` route in the `WRITE_ROUTES` table of `packages/board/src/server/index.ts`. Its routes include ones that approve, supersede, implement and deliver plans, move plans and stories between phases, create ideas, stories and plans, start a plan interrogation, record, approve and finish a release, hold a PR and lift the hold, and register a passkey. Three checks apply to the caller.

1. **The write gate.** The board compares `HOST` with `localhost`, `127.0.0.1` and `::1`. For any other value, it answers every write route with HTTP 403. The gate reads the configured address, not the address of the caller. Read routes (`GET`) have no gate, and the board checks neither `Host` nor `Origin` on them.
2. **The same-origin check.** Every write handler runs it. It refuses a request whose `Sec-Fetch-Site` header is anything other than `same-origin`. It refuses a request whose `Origin` header is not an accepted origin (see `PLOT_BOARD_ORIGINS`). **A request with neither header passes.** A browser sets these headers on its own requests, and page JavaScript cannot change them. A client that is not a browser, such as `curl`, sends neither header and passes.
3. **The passkey.** `POST /api/release-approve` requires a verified passkey assertion and answers `person-unproven` without one. `POST /api/release` verifies an assertion when the request carries one. Without one, the `PLOT_UNATTENDED` setting of the board process applies. No other write route takes an assertion. The passkey routes are described in [Release approval](#release-approval).

### Remote access

The board serves its write routes only on loopback, so a writer on another machine reaches a loopback board through a proxy or a tunnel. The README section [Writing from another machine](README.md#writing-from-another-machine) describes both routes and whom each one trusts.

1. Leave `HOST` unset, or set it to `localhost`, `127.0.0.1` or `::1`.
2. For `tailscale serve` or another reverse proxy, export `PLOT_BOARD_ORIGINS` with the origin that browsers use to open the proxy, for example `export PLOT_BOARD_ORIGINS=https://machine.tailnet.ts.net`. Separate several origins with commas. The board ignores an entry that has a default port, a path or a trailing slash. An SSH tunnel (`ssh -L <port>:localhost:<port> <machine>`) needs no declared origin, because the browser opens `http://localhost:<port>`.
3. Stop the board if it runs (`--stop`), then start it from the same shell (`--start`).
4. Configure the proxy to forward requests to `http://localhost:<port>` and to pass the `Origin` and `Sec-Fetch-Site` request headers of the browser unchanged. A request that reaches the board without these headers passes the same-origin check.
5. To serve the board under a path, for example beside other boards on one origin, mount it so that the proxy removes the path before it forwards: `tailscale serve --set-path /<name> http://localhost:<port>` does. The page takes its base from its own address, so the board needs no setting for the path, and `/<name>` opens as `/<name>/`. `PLOT_BOARD_ORIGINS` still names the origin, with no path. A proxy that forwards the path unchanged is not supported: the board answers 404 for every address under it. When several boards share one origin, leave `/` unmounted and run a version of Plot that serves under a path on every board behind it: a board of an older version, mounted under a path, sends every read and write to the origin's root, where a board at `/` accepts them and acts on its own repository. A board moved from `/` to a path starts with default folded rows and Mine, because its stored settings live under new keys, and its registered passkey keeps working.
6. Open the proxy origin, or `http://localhost:<port>` at the tunnel's end, in a browser.

`PLOT_BOARD_ORIGINS` restricts no caller. It lets a browser page at the declared origin pass the same-origin check. The board authenticates no client of the proxy. The proxy decides who reaches the board, and every client it admits can use every write route that needs no passkey. **`tailscale funnel` must not front the board**: it publishes the address to the internet.

### Release approval

A passkey binds to the origin that registered it. The board keeps one credential per relying-party id in `.plot/state/passkey.json`.

- **`http://localhost:<port>`** registers and uses the credential with the relying-party id `localhost`, without an enrolment code. Open it on the board's machine or at the end of an SSH tunnel.
- **A declared `https://` origin**, such as the origin of `tailscale serve`, holds a credential of its own, with the origin's host as its relying-party id. Its registration requires a single-use enrolment code from `POST /api/passkey/enrol`, valid for 120 s and for that one origin. The enrol route answers only a request whose `Origin` is `http://localhost:<port>`, whose `Host` is `localhost:<port>`, and which carries no `X-Forwarded-For`, `X-Forwarded-Host`, `X-Forwarded-Proto`, `Forwarded`, `Via` or `Tailscale-*` header, and refuses any other request as `enrolment-not-local`. The README section [A passkey from another machine](README.md#a-passkey-from-another-machine) gives the steps.
- **Any other origin**, `http://127.0.0.1:<port>`, an `http://` proxy origin and an IP origin included, carries no passkey. `POST /api/passkey/challenge`, `POST /api/passkey/register` and `POST /api/release-approve` refuse a request from it as `origin-not-local`, and the settings view names the limit.

`POST /api/passkey/register` accepts the first credential for a relying-party id. Replacing a registered credential requires an assertion from it. `POST /api/passkey/challenge` issues a challenge when a passkey is registered and asks for no assertion. A credential verifies only on the origin that registered it.

#### A lost localhost passkey

Where no browser on the board's machine holds the `localhost` credential, Replace and release approval cannot complete on `http://localhost:<port>`, and `POST /api/passkey/remove` refuses `localhost` as `remove-origin`. Remove the credential from a terminal on the board's machine:

1. Run `node ../plot/scripts/board/plot-ask.mjs passkey-remove` from the root of the board's repository. The command reads `.plot/state/passkey.json` under `PLOT_REPO_ROOT`, or under the working directory where that variable is unset, and names that path in its answer.
2. Read the answer. `removed` and `absent` exit 0. `unaskable` exits 1 and leaves a file that does not parse as it is. `unattended` exits 1 under `PLOT_UNATTENDED=1`, before the command reads anything.
3. Open Settings on `http://localhost:<port>` and register a new passkey at once. Until then the first registration from `localhost` needs no proof, as on a fresh install.

The command removes the `localhost` credential only. The credential of a declared origin stays, and the Settings view on `http://localhost:<port>` removes it. No HTTP route removes the `localhost` credential, because every process on the machine reaches the board's write routes.

## Installing the board as an app

A board installs as an app from the browser. The steps below need no change on the board's machine beyond the address in step 2. "Confirmed" names a device on which a person tried the step; every other statement comes from the board's code and is not confirmed on a device.

### What an install gives

- An app named after the served repository: the basename of the board's repository root, or `Plot board` where the root yields none.
- An app that opens without browser chrome: no address bar and no tabs. Confirmed on an iPhone (Safari, Add to Home Screen, trial of 2026-12-05). Not confirmed on Android or on a Mac.
- `start_url` and `scope` of `./`, so the app opens the board at the address it was installed from.
- An offline copy. The board's service worker asks the network first and answers from its copy only when the board's machine cannot be reached. The copy holds three reads and nothing else: the page, the last `/api/board` answer, and each plan page that was opened while the board could be reached. Offline, the page shows the line "Offline: showing the board as read <age> ago", where `<age>` is `<n> s`, `<n> min`, `<n> h` or `<n> d`, and every write control is disabled with the reason "offline — the board's machine cannot be reached, and nothing is written while offline". A plan page from the copy shows "Offline: showing this plan as read <age> ago". A plan page that was not opened before shows "Offline: the board's machine cannot be reached, and this plan was not read while it could be." A log view, live updates (`/api/events`), every `POST` and every passkey route need the network, so offline a log does not open and the board does not update. A plan page opens offline in Chromium; in Safari it opens offline only where the browser's worker sees the frame's request, which is not confirmed on a device.
- Updates with no reinstall. A reachable board always serves its own page first, so the app shows the board's current version. A board whose repository changed on the same origin drops the copy of the old repository.

### Steps per platform

Open the board at an address the browser accepts: `http://localhost:<port>` on the board's machine, or a declared `https://` origin, such as a `tailscale serve` address (see [Remote access](#remote-access)). Another machine reaches the board only through such an origin.

**iPhone, Safari:**

1. Open the board's address in Safari.
2. Tap Share.
3. Tap Add to Home Screen, then Add.

The home screen shows an icon with the repository's name, and the app opens with no address bar. The app with no address bar is confirmed on an iPhone in the trial of 2026-12-05; the board's own icon on the home screen is not confirmed on a device.

**Android, Chrome:**

1. Open the board's address in Chrome.
2. Tap the menu (⋮).
3. Tap Install app, then Install.

The launcher shows an icon with the repository's name, and the app opens with no address bar. Not confirmed on Android.

**Mac, Safari:**

1. Open the board's address in Safari.
2. Choose File › Add to Dock, then Add.

The Dock shows an icon with the repository's name, and the app opens in a window with no address bar. Not confirmed on a Mac.

A board served under a path installs with that path as its scope: a board mounted at `/boards/garden/` installs as an app of `/boards/garden/`, not of the origin's root. On a shared `tailscale serve` origin, open the board at its path before you install it.

### The passkey per board and device

A passkey belongs to one origin on one device. Each board registers its own passkey on each device ([Release approval](#release-approval) gives the routes).

- A passkey registered in Safari at an origin has the same relying party inside the app installed from that origin, because the app runs the page at that origin. Confirmed on an iPhone in the trial of 2026-12-06: a sign-in started inside the installed app worked with Touch ID. That trial used a local build's sign-in, not the board's release approval. The board's own enrolment and release approval from a phone are not confirmed on a device.
- The installed app and Safari keep separate sign-in sessions. Confirmed on an iPhone in the trial of 2026-12-06.
- A second board is a second origin and needs its own passkey.

### The two limits

- **A link opens the browser, not the app.** A link to the board that is tapped in another app opens the browser, and the browser's session is not the app's. Confirmed on an iPhone in the trial of 2026-12-05. To act in the app, open the app and go to the page there.
- **No write works offline.** Nothing is queued: a button is disabled while the board's machine cannot be reached, and a request that fails is not retried. Press the button again when the board is reachable.

### One app per board

Each board is its own origin, or its own path on a shared origin, so two boards are two apps. Install each board on its own. A list of boards inside one app is not built (`[question-a-list-of-boards]` in the plan `the-board-installs-as-an-app`).

## Records line

The board shows `Records: N ahead of <default> · sync PR: none|#N` where a `State branch` is declared, and a row naming the removed-key fix order where `plot/state` is stranded with no key. Both come from the domain; the view only shows them.

## Guardrails

- **`--status` changes nothing on the machine.** It reads a pidfile, asks the
  port, and fetches one URL.
- **Never stop the board by pattern match.** On 2026-09-04 a
  `pkill -f 'board-server.mjs'` killed an operator's board along with the stale
  jobs it was aimed at. A pattern over process names matches every board on the
  machine, including other checkouts'. The two-fact rule refuses exactly that
  guess, and the refusal is the feature.
- **Never kill only the port-holder.** The tree is what stops.
- **Never stop a board unattended.** Under `PLOT_UNATTENDED=1`, report what is
  running and stop there.
- **Never stop a board this repository did not start.** It may be another
  worktree's. A `Board port` key gives this checkout its own board instead,
  and `--port N` does the same for one run.
- **This command answers no estate question.** The board page and `/plot-reconcile` report what the plans hold.

## Common Mistakes

| Mistake | Effect | Prevention |
|---------|--------|------------|
| Running `/plot-board` for an estate report | Answers about processes, not plans | Open the board, or run `/plot-reconcile` |
| Reading `--start`'s exit 0 as *your board is up* | A different installation's board holds the port | `--start` fetches `/api/board` and names the checkout it serves |
| Stopping a board by port alone | Ends whichever board answered, possibly another checkout's | Two facts must agree; `--stop` refuses otherwise |
| `pkill -f board-server` | Kills every board on the machine | Measured on 2026-09-04; never do this |
| Killing the port-holder only | The watcher survives with nothing serving | The tree is what stops |
| Looking for `/plot-board-setup --start` | It was removed on 2026-09-06 | Use `/plot-board --start`; setup keeps only adoption |
| Starting the board from a subdirectory | The board compares realpaths and serves an empty estate | `--start` warns and starts from the repository root |
