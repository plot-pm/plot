# plot-board — developer notes

Board control: the door to the local Kanban board. `SKILL.md` is the
agent-facing instruction; this file is why it looks the way it does.

Design: [`DESIGN-process.md`](../../docs/stories/the-master-agent-holds-the-fleet/DESIGN-process.md).
Plan: `docs/plans/2026-09-05-a-process-is-started-by-its-own-command.md`.

## Where the starting logic came from

`/plot-board-setup --start` — removed in the same commit that added this command, **not aliased**. A flag that still works teaches the wrong command.

The behaviour moved whole: resolve the artifact through `plot-board-probe.sh`,
refuse on `artifact_source: none`, warn when `cwd_is_root` is false, start from
the repository root, and prove the board answers by fetching `/api/board` rather
than by reading an exit code. **What changed is which command owns it.**

`plot-board-setup` keeps adoption: probe, propose, write config, verify,
summarise. Its step 4b still starts a board — through `plot-board-verify.sh`,
which reaps the server it started. That is a different act from `--start`, whose
whole purpose is to leave one running, and the two do not merge.

## Split: skill vs script

Per Manifesto Principle 3, *skills interpret and adapt; scripts collect and
report*:

| Layer | Responsibility |
|-------|----------------|
| `skills/plot/scripts/plot-boardctl.sh` | Every fact, every refusal, the start, the tree walk, the ordered stop. Deterministic; a small model can run it and read its output. |
| `skills/plot-board/SKILL.md` | When to run which verb, how to read a refusal to a person, and what to do about a board belonging to another checkout. |

The refusals live in the script rather than in prose, because CLAUDE.md's *Gates
Over Rules* asks the question that decides it: can an agent answer *"did I check
that the pidfile and the port agree?"* without checking? In prose, yes. In the
script, `--stop` cannot reach a `kill` without both facts agreeing.

## The two-fact rule, and why neither fact alone

**A pidfile outlives its process.** A stale pidfile names a process that is gone or — worse — one whose pid has since been recycled onto something unrelated. Acting on it alone can end an arbitrary process.

**The port finds whichever board answers.** Several worktrees run boards side by
side; that is normal and the server supports it by reporting `already running`
rather than taking a held port. So the board on 7777 is not necessarily this
repository's. Measured 2026-08-18 on this machine: 7777 was held by a *different
Plot installation* serving 3 cards against a checkout holding 59 plans.

**Together they identify a tree.** The pidfile says which tree; the port says
that tree is actually serving. Neither claim is interesting alone.

## The agreement is an ANCESTRY, not an equality

Measured 2026-09-05 and again on 2026-09-06, on the operator's live board:

```
 9518  9490  node --watch skills/plot/scripts/board/board-server.mjs
27674  9518  node skills/plot/scripts/board/board-server.mjs
```

`pnpm board` runs the server under `node --watch`, which supervises the child
that binds the port. `lsof -ti tcp:7777` answers **27674**, the child, while
`--start` records the tree's **root**. An equality check would refuse every
healthy board of this shape.

So the rule is: **the port's listener must be the recorded pid, or descend from
it.** A single-process board satisfies it on the first hop; the two-process
shape satisfies it on the second. Both were exercised by hand on 2026-09-06.

**Process group is not the tree.** Measured on the same board: 9518 and 27674
share pgid 8005 — which belongs to the *shell that started them*, not to the
board. A `kill -PGID` would have signalled that shell's other children too.
Ancestry is the relation that describes the board; the process group describes
whoever happened to launch it.

## Why the tree walk is one `awk` pass

The first implementation read `ps -eo pid=,ppid=` into a variable and looped in
shell, forking `awk` twice per line to split the columns.

**Measured 2026-09-06 on this machine: `ps -eo pid=` lists 1109 processes, and
that loop took 10.6 s for a single pass.** With a frontier loop around it, a
`--stop` that should take under a second exceeded a 120-second bound and was
killed before it printed its first line. The rewritten walk — one `ps`, one
`awk` — takes **0.055 s**, and a full `--stop` takes 0.95 s.

This is not a micro-optimisation filed under tidiness. **A busy development machine has a process table that size**, so the slow form fails hardest on the machine the command exists for, and it fails as a hang rather than as an error.

**The snapshot matters as much as the speed.** One `ps` reading means the walk
happens over a table that cannot move under it; asking per pid would let a child
spawned between two readings read as absent.

## Liveness is read from `ps`, not from `kill -0`

**`kill -0` succeeds on a zombie.** A process that has exited and whose parent
has not reaped it stays in the process table, and every liveness check built on
the signal alone reads it as running — forever.

**Measured 2026-09-06, and it was `--stop` that found it.** The stop signalled
its tree, every process exited, and the wait loop then spun the full bound and
reported *"still running after KILL"* against a pid that was already dead. The
launching shell was blocked in a call and could not reap, which is the ordinary
case whenever a board is started by a script that then waits on something else.

So `alive()` asks `kill -0` first — cheap, and it answers *no such pid* without
a fork — and then reads `ps -o stat=`, where a `Z` state means gone. An empty
state means the pid went between the two questions, which is also gone.

**This is the same failure direction the estate documents elsewhere**: being
wrong in the reassuring direction. A liveness check that says *running* about a
dead process makes `--stop` report a failure it did not have, and would make a
future `--status` show a board nobody can reach.

## Killing only the port-holder: what actually happens

The plan says a port-only kill lets `node --watch` restart the child. **Measured
2026-09-06, that is not what happens**: a SIGTERM to the port-holder killed it,
and the watcher went on running — reparented to init, holding no port, doing
nothing. `--watch` respawns on a **file change**, not on its child's death.

The conclusion is unchanged and the reason is worth recording accurately: a
port-only stop leaves a survivor that looks exactly like a running board to
`ps`, and the next `--start` then finds a free port and a confusing tree. **The
tree is what stops.**

## What `--status` reads, and the third fact

`--status` reports the pidfile, the port's listener, and `server.repo` from
`/api/board`. That third field is the board's own realpath for the checkout it
serves, and it is the only fact that says **whose** board holds the port.

It costs one HTTP request against a board that is already up, which is why
`--status` can afford it where a heavier ownership check could not. The 30-second
timeout is measured: a cold first fetch against a 59-plan repo took 8.7–9.5 s on
2026-08-19 against a warm ~1.7 s, so a 10-second ceiling turns a healthy board
into a reported failure on a loaded machine.

## What this command is not

- **Not an estate report.** The board page and `/plot-reconcile` answer what the plans hold; nothing here reads a plan.
- **Not adoption.** `/plot-board-setup` writes the config and verifies the
  prerequisites, once per repository.

## Writing from another machine

The board serves its write endpoints only on a loopback bind (`localhost`, `127.0.0.1`, `::1`). On any other bind, `HOST=0.0.0.0` included, it serves reads and answers every write endpoint with 403. No variable opens the write endpoints on a non-loopback bind: `PLOT_BOARD_ALLOW_REMOTE_WRITES` did until issue #3311, and the board now names it in the refusal and otherwise ignores it.

Two routes reach a loopback board from another machine:

- **`tailscale serve`** proxies a tailnet address to the loopback port, and `PLOT_BOARD_ORIGINS` names the served origin (for example `https://machine.tailnet.ts.net`) so that the write endpoints admit the page's requests. This route trusts the tailnet's access rules: every device and user that the rules let reach the machine can write.
- **An SSH tunnel**, `ssh -L <port>:localhost:<port> <machine>`, forwards a local port to the board, and the browser opens `http://localhost:<port>`. This route trusts the SSH account: whoever can log in as that account can write.

`/plot-board --start` passes the board the origins of the first of these that is not empty:

1. `PLOT_BOARD_ORIGINS` exported in the shell, for one run.
2. A `PLOT_BOARD_ORIGINS=https://machine.tailnet.ts.net` line in `.env`, for this machine. The checkout's own `.env` is read first, then the main checkout's, so a worktree finds it. `.env` is gitignored, which keeps a machine's address out of the shared repository.
3. The `Board origins` key in `## Plot Config`, for an origin every clone shares: `- **Board origins:** https://board.example.com`.

An entry counts only where it equals the origin a browser reports: scheme and host in lower case, no default port, no path, no trailing slash. `--start` names an entry that does not, with the form that would count, and leaves it out, as the board would. `--status` prints the origins and their source.

**`tailscale funnel` must not front the board.** It publishes the address to the internet, and a request through it reaches the loopback port like any other proxied request, so anyone who finds the URL can approve, deliver and release plans.

## A passkey from another machine

A release approval needs a passkey, and a passkey binds to the origin that registered it. The board keeps one credential per RP id in `.plot/state/passkey.json`, and each board keeps its own.

Two routes register and use the `localhost` credential from another machine:

- **On the board's machine**, open `http://localhost:<port>`.
- **Through an SSH tunnel**, run `ssh -L <port>:localhost:<port> <machine>` and open `http://localhost:<port>`.

A declared `https://` origin, for example `https://machine.tailnet.ts.net` from `tailscale serve`, holds a credential of its own, with the origin's host as its RP id. To register it:

1. On the board's machine, open Settings at `http://localhost:<port>` and press *Issue an enrolment code* for the origin. With no browser there, run `curl -X POST -H 'Origin: http://localhost:<port>' -d '{"origin":"https://machine.tailnet.ts.net"}' http://localhost:<port>/api/passkey/enrol`.
2. Within 120 s, open Settings on the declared origin, enter the code, and register.

The code works once, for the one origin it names. The enrol route answers only a request whose `Origin` is `http://localhost:<port>`, whose `Host` is `localhost:<port>`, and which carries no `X-Forwarded-*`, `Forwarded`, `Via` or `Tailscale-*` header. `tailscale serve` adds those headers to every request, and they are what keeps a tailnet client from issuing a code. A proxy that adds none of them must not front the board. An `http://` or IP origin keeps the `localhost` limit.

## Where the pidfile lives, and why there

`.plot/state/board.pid` — machine-local and gitignored. A pid names a process on one laptop; a checked-in one would tell another clone that its board is running, and in the worst case name a pid that matches some unrelated process there.

`.plot/state/board.port` holds the port `--start` bound, in a file of its own because `recorded_pid` reads every digit of `board.pid`. `--stop` and `--status` ask it after `--port N` and before the `Board port` key; `--start` never reads it. A missing, empty or non-numeric record reads as no record. The port is recorded rather than asked of `lsof` for the recorded pid, so it stays a fact independent of the pid: a recycled pid would otherwise agree with itself.

The log goes to `.plot/logs/board.log`, which `.gitignore` excludes. Untracked and unignored is the worst of both: it shows up in `git status`, and a `git add -A` carries a console log into the repo.

## Environment and access

[`SKILL.md`](SKILL.md#environment-and-access) documents the board's address and access variables (`PORT`, `HOST`, `PLOT_BOARD_ORIGINS`, `PLOT_BOARD_ALLOW_REMOTE_WRITES`, `PLOT_BOARD_MOCK`, `PLOT_REPO_ROOT`, `PLOT_SCRIPTS_DIR`), the exposure of the write routes, the checks on a write request and the passkey limit per origin. The two sections above, [Writing from another machine](#writing-from-another-machine) and [A passkey from another machine](#a-passkey-from-another-machine), give the remote routes. The statements there come from `plot-boardctl.sh` and the `board` script of `package.json` (how each sets `PORT`), `plot-board-origins.ts` (where `--start` takes `PLOT_BOARD_ORIGINS` from) and from these files in `packages/board/src/server/`: `index.ts` (`PORT`, `HOST`, `PLOT_REPO_ROOT`, `PLOT_SCRIPTS_DIR`, the bind addresses, the `WRITE_ROUTES` table), `write-gate.ts` (the write gate and the refusal that names `PLOT_BOARD_ALLOW_REMOTE_WRITES`), `dispatch.ts` (`PLOT_BOARD_ORIGINS` and the same-origin check), `passkey.ts` (the passkey routes, the enrol route and the relying party per origin) and `estate.ts` (`PLOT_BOARD_MOCK`).

## Installing the board as an app

[`SKILL.md`](SKILL.md#installing-the-board-as-an-app) gives the install steps, the offline copy, the passkey per board and device, and the two limits. The statements there come from these sources.

**From the code**, in `packages/board/src/`:

- `server/app-manifest.ts`: `appManifestFor` names the app after the basename of the served root (`appNameOf`), with `Plot board` (`FALLBACK_APP_NAME`) where the root yields none, and sets `start_url` and `scope` to `./` and `display` to `standalone`.
- `server/service-worker.ts`: `keptReadOf` keeps four `GET` reads under the worker's scope and nothing else: the page (`''` or `index.html`), `api/board`, `api/fleet`, and `plan/<file>?embed=1`. `workerMain` asks the network first, stores a successful answer with its time in the copy header, and answers the copy only where `fetch` rejects. It names each cache after the scope, the board's version and the served repository, deletes every other cache of its scope on `activate`, and deletes the copy where an `/api/board` answer names another repository. A log read, `/api/events`, every `POST` and every passkey route never match `keptReadOf`, so they reach the network untouched.
- `app/lib/offline-copy.ts`: `offlineLine` writes "Offline: showing the board as read <age> ago", and "Offline: showing this plan as read <age> ago" for a plan page, `ageWords` writes the age, `OFFLINE_REASON` is the reason every write control carries offline, and `docFailureText` writes the sentence for a plan page that has no copy. Nothing in the board queues a write or retries a failed one.

**From the tests**, in `packages/board/`: `test/integration/the-board-opens-offline.browser.test.ts` opens a plan page offline in Chromium, which answers `[question-plan-pages-offline]` with yes for Chromium. Safari did not run it. `test/integration/the-board-serves-under-a-path.browser.test.ts` resolves the manifest, `start_url` and `scope` under `/boards/garden`.

**From the trial** of 2026-12-05 and 2026-12-06, recorded in the plan `docs/plans/2026-12-05-the-board-installs-as-an-app.md`: on an iPhone behind a `tailscale serve` origin, with a local build that is not upstream code, Add to Home Screen gave an app with no address bar, a sign-in started inside the installed app worked with Touch ID, Safari and the installed app kept separate sessions, and a link tapped in another app opened Safari. The trial did not try Android, a desktop browser, or the board's own enrolment and release approval from a phone.

**Not confirmed on a device:** the device check of PR #4201 reads `not tried` for iPhone, Android and Mac, and PR #4210 records no device check. So the board's own icon, Android's Install app, Safari's Add to Dock, a plan page offline in Safari, and `[question-passkey-on-a-phone]` are not confirmed. `SKILL.md` says "not confirmed" for each. Replace a "not confirmed" with the device and the date once a person tries it.

## Testing

`test/reconcile/boardctl.test.ts` drives the script against fabricated
repositories: each of the four `--stop` disagreements, the ancestry rule against
a real two-process tree, the artifact refusal, `--status`'s exit code, and the
recorded port: two stand-in boards, where `--stop` in the second checkout stops
its own board and leaves the first one answering.

**A test must never leave a server running**, which is why the suite starts no
board of its own except one it stops in the same test, on an OS-chosen free
port. The refusal cases need no server at all — they are about pidfiles and
ports, and a `nc`-style listener or a sleeping process stands in for a board
wherever only a pid and a socket are being asserted.

**The full start/stop cycle was walked by hand on 2026-09-06** in this worktree,
against ports 7893 and 7894, with the operator's own board on 7777 running
throughout and untouched by every case. That walk is what produced the two
measurements above.

## Known gaps

- **A half-dead tree cannot be stopped by this command.** Watcher alive, child
  gone, port free: `--stop` refuses, because the port cannot confirm the tree.
  That is the two-fact rule behaving exactly as specified, and it leaves the
  operator with a live process and no verb for it. Ending it needs either a
  third fact (the tree's own command line) or an explicit `--force` that names
  the pid — both of which are a change to the stop rule and belong in their own
  slice with their own argument about what a name-based stop may destroy.
- **`--stop` signals the tree as read at one instant.** The board spawns transient helper processes during a refresh, so a helper started between the walk and the signal survives its parent. It is transient and exits on its own, and
  the stop re-asks the port rather than trusting the signal, which is the check
  that decides success.
- **Two boards serving the *same* checkout are not distinguishable by
  `server.repo`.** The ownership fact separates checkouts, not processes within
  one. The pidfile separates those, which is why both facts are read.
