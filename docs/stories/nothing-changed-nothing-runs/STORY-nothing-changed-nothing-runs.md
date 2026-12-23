---
title: Nothing changed, nothing runs
author: jwloka
issue: https://github.com/plot-pm/plot/issues/3170
status: done
archived: 2026-12-19
created: 2026-11-05
updated: 2026-11-16
---

# Nothing changed, nothing runs

Panel rounds: 1

## Objective

The board and the fleet start no process unless something changed. A board that no visible browser tab shows starts zero processes. fleetd starts a process only in answer to a change: a file under `.git` or a desk, a worker that ends, a host answer that differs from the last one, or a deadline that passes. Every rule reads one snapshot of answers, and only fleetd writes it.

## Why Now

On 2026-11-05 the operator's 16-core machine ran at load 13–17 for hours. `syspolicyd` used about 80 % CPU and `trustd` about 20 %, because macOS checks every new process, and the Plot processes started them at about 225 per second across three repos (3 boards, 3 fleetds). Stopping two repos' boards and fleetds brought load to about 7.

With only the plot repo's board and fleetd running, a 20-second sample counted about 1,800 new processes, about 90 per second. This count covers the whole process tree, desk-side monitors included. Of those, about 900 were `bash`, 315 `sleep`, about 200 `git`, about 200 text tools (`grep`, `cut`, `gsed`, `tr`, `awk`) and about 46 `node`. The sample names no instrument and records no desk or PR count, so Phase 1 measures a reproducible baseline and does not try to match this figure.

A 30-second sample of the two processes' direct children:

| Process | Direct children in 30 s | Largest items |
|---|---|---|
| board (nobody looking) | about 75 | 40 `git`, 8× `git rev-parse --show-toplevel`, 4× `plot-fleetctl.sh --status`, `plot-host.sh backend`, ref listings, per-desk worker-state probes |
| fleetd | about 160 | about 60 `bash -c . plot-worker-state.sh …` probes (one per desk per pass), 44 `git`, `plot-host.sh pr-list` per state |

The board does no work. It helps a person orient, so it has no reason to cost the machine anything while nobody looks at it.

## Decisions Taken in Scoping

- **A board that no visible browser tab shows starts zero processes.** It may take a second or two to catch up when a tab opens. — jwloka, 2026-11-05
- **The rule is "no process unless something changed", not a fixed budget per minute.** This holds for the fleet while agents work too. — jwloka, 2026-11-05
- **The target architecture is a change-driven observer (route B), delivered in the order of route A:** first the process-count gate and a baseline, then the cheap wins, then the snapshot and its channel, then the board as a pure reader, then the largest sources one by one, then change-driven triggers in place of the tick. — jwloka, 2026-11-05
- **Aggregate and replace scripts so fewer processes obtain the same information.** Ask once and share the answer; never re-ask an answer that is fixed for the process lifetime; read files instead of starting git where git keeps the answer in a file; batch what still needs git; talk to the host in-process. — jwloka, 2026-11-05
- **A git library inside Node (route C) is excluded.** See Excluded from Scope. — jwloka, 2026-11-05

## Target Shape

**"Nothing runs" means no new program image.** The counted event is `execve`, because `syspolicyd` checks each new image. An in-process timer, a file read, a syscall and an HTTPS request from inside a long-lived process are allowed. A new image (`git`, `bash`, `ps`, `gh`, `node`, `sleep`) is allowed only in answer to a trigger. A bash subshell that forks without `exec` is not counted; Phase 1 may record forks as a secondary figure.

**One observer, one snapshot.** fleetd observes and holds one snapshot per repository in memory: refs, worktrees and desks, desk files, worker records, plan content, the agent registry, PR rows, issue rows, the default-branch reading and the config. The snapshot holds answers, not verdicts. fleetd publishes it over the channel, and every reader, fleetd's own rules and the board alike, derives its verdicts from those answers with the same domain rules. The board subscribes and asks the world nothing while a fleetd runs.

**Placement under *The Layering Rule*.**

- The snapshot is a domain entity of readings, in the "readings as values" shape (`reap(readings, input)`). fleetd's composition root holds the instance.
- A file watch reaches the world through a new port the domain owns, and a watcher adapter implements it. `packages/*/src` holds no `fs.watch` today, so this is a new adapter kind.
- The table "which change makes which reading stale" is a pure domain rule. It never lives in `packages/fleet/src/shared/`, which would repeat `registry.ts`: a decision and a spawn site outside the domain.
- Per-desk liveness and cleanliness reach the world only through the `Processes` port. That includes the board's path through `registry.ts` (`bashLiveness`, `bashCleanliness`, `execFile` at `registry.ts:510`).

**Persisted files keep their roles.** The snapshot is not persisted. The index files `index/github.json` and `index/issues.json` hold bought answers. `default-branch.json` is the one verdict file `CLAUDE.md` licenses. `last-pulse.json` is the fleet bridge: it holds a `FleetReading` pulse with eligibility and wave verdicts, made safe by an age bound (`BRIDGE_MAX_AGE_MS = 15 min`, `fleet-state-file.ts:17`). It is a bridged verdict, not an index file.

**Re-ask before acting.** Every rule that asks the host again immediately before an action (`plot-ask.mjs merge` pinned to a head, `reviewPr`, destructive decisions on `mergedAt`) keeps doing so. Every destructive local action re-reads its local evidence immediately before it acts and never acts on the snapshot alone:

- a worktree removal (`git worktree remove --force`, `trees-git.ts:539`) re-reads that desk's `git status` and its `PLOT-BLOCKED` marker;
- a signal to a recorded pid re-reads the pid's identity, as `desk-monitors-shell.ts:93` does today with the pid's command;
- a ref deletion and a claim release re-read the ref they delete.

An action is itself a trigger, so its re-read is an action-time process and the idle count does not include it. The CLI controllers (`plot-ask.mjs`, `plot-dispatch-command.mjs`, `plot-continue-command.mjs`) run on demand and are out of the idle count.

**A shown tab is a visible SSE client.** The board counts clients on `GET /api/events` (`EventHub.clients()`, `channel-events.ts:39`). The page shares one `EventSource` across a browser's tabs (`event-listener.ts:31-66`) and today keeps it while a tab is hidden. The page closes its stream when the Page Visibility API reports hidden and reopens it when visible, and its 30 s `/api/board` and 4 s `/api/fleet` polls (`App.tsx:48-49`) stop while hidden. With zero clients and no fleetd, the board holds no timer that starts processes. A plain HTTP request (`/api/board`, `/api/fleet`, `plot-boardctl.sh --status`) gets one fresh read when the board's view is cold, and does not keep the board watched.

**Triggers, not a tick.** fleetd re-reads only what a trigger names:

| Trigger | Source | What it re-reads |
|---|---|---|
| A ref or `packed-refs` changes | directory watches on the common git dir's `refs/` (recursive) and on the directory that holds `packed-refs`, re-armed on `rename` | the changed refs, then the rules that read them |
| A desk's git state changes | a directory watch on `.git/worktrees/<desk>/` (`HEAD`, `index`) | that desk's status, through one `git --no-optional-locks status` |
| A desk's own files change | a non-recursive directory watch on the desk root: `PLOT-BLOCKED`, `PLOT-CORRECTION.md`, `.plot-worker.*` records (`.plot-worker.exit` is the wrapper's exit record) | that desk's worker record and findings |
| A worker's log grows | file events on the desk's `.plot-worker.log` | the working/idle activity reading |
| A worker ends without a record | the liveness token (Phase 6) | that desk's worker record |
| The host answers something new | an in-process host read whose answer differs, over every field a rule reads, from the last one | the changed PR rows, including a PR whose CI turned green or whose `plotReview` moved |
| A remote change | a host answer that names a new default-branch head, a merged PR or a new or deleted branch | one `git fetch --prune` |
| A deadline passes | an in-process timer set to the next recorded bound (`Claim stale after`, `Slice idle after`, `Worker bound`, `Checks wait`, the fixer bound, the default-branch re-ask, the issue read) | the rule that owns the deadline |
| Plan, sprint or story content changes | directory watches on the plan, sprint and story directories | the plan store readings |
| The agent registry changes | a directory watch on the `Agent registry` path | the registry readings |
| The config file changes | file events on `CLAUDE.md` (through its directory) | the config |
| The safety net | an in-process timer, every 10 minutes | a full read of every source, one `git fetch`, a desk `git status` per desk |

**Remote freshness.** fleetd runs `git fetch` only when the in-process host read reports a change, and on each safety-net pass. A claim pushed from another machine has no PR and no host answer, so it appears within one safety-net interval, 10 minutes. The remote still refuses a second claim push (`refs-remote-git.ts:79`), so a late view of a claim costs staleness, not a double claim.

**Worker liveness.** fleetd is not the parent of a dispatched worker: `plot-dispatch.sh:1507` starts each one under a detached `exec nohup sh -c` wrapper. The wrapper already `wait`s on the agent, writes `.plot-worker.exit` and appends a `gone` or `clear` line into the desk (`plot-dispatch.sh:1455-1470`), so a directory watch on the desk root sees a normal end. The gap is narrower: a wrapper killed by `SIGKILL`, OOM or a reboot writes nothing, and the agent `( $cmd ) &` can outlive it. The start-time check that tells a live worker from a reused pid reads `ps -o lstart` today (`plot-worker-state.sh:345-357`, `process-probe-system.ts:39`). Node has no API for a process's start time and macOS has no `/proc`, so `kill(pid, 0)` alone is not enough, and the start-time check stays until Phase 6 replaces it. Phase 6 moves the wrapper to a node bundle and gives it a liveness token the agent's process group inherits.

**Answers with no process.**

- Fixed for the process lifetime: `rev-parse --show-toplevel`, `--git-common-dir`, the host backend. Read once at start.
- Kept in plain files by git: loose refs, `packed-refs`, each worktree's `HEAD` under `.git/worktrees/*/HEAD`. Read the files, with a corpus test against git (see Phase 5). A repository with `extensions.refStorage=reftable` keeps no loose refs; the file reader detects it and falls back to git.
- Kept in plain files by Plot: `.plot-worker.*` records, `.plot/state/*`, desk markers. Read the files.
- Process liveness: `kill(pid, 0)` answers "no such pid" with no process. A "yes" still needs the start-time check until Phase 6.

**Batched where git is still needed.** One long-lived `git cat-file --batch` (and `--batch-check`) per repository answers every object read. `git worktree list --porcelain` answers for all desks in one call. `git --no-optional-locks status` runs for a desk only when its files changed; the flag stops the read rewriting the index it watches.

**Self-caused events.** fleetd's own `git status` and `git fetch` write files that fleetd watches. fleetd tells a self-caused event from a foreign one by content: a ref event whose SHA equals the snapshot's, or an index event whose checksum equals the last read, changes nothing. fleetd never ignores events for a time window, because a real change in that window would go missing.

**The host in-process.** fleetd reads the host over Node's HTTPS client inside the `host` connector adapter, instead of one `gh` process per question. The reads are those fleetd makes today: open PRs with checks and review statuses, the merged delta (`pr-list --state merged --since`), the `--state all --since` delta for `scanOnce`, the issue read and the default-branch re-ask. The in-process read keeps the partial-answer contracts: the `.list-complete` whole-page claim, and the refusal to fold when a carried OPEN row is absent. GraphQL has no conditional answers, so the read stays unconditional at today's cadence; the goal is zero processes, not zero requests. The connector refreshes its token when it expires: a GitHub App installation token lasts 1 hour. Shell consumers and the merge path keep `plot-host.sh`, so both transports charge one rate budget through the `Budget` port (`adapters/budget/budget-file.ts`, the same ledger `plot-host.sh` writes at `budget.tsv`).

**The per-desk shell probes become domain functions.** The `bash -c . plot-worker-state.sh && plot_worker_state …` calls (`processes-shell.ts:160-173`) and the `plot-agent-monitor.sh` polling loops are the paused Phase 4 of [`the-shell-holds-no-behavior`](../archived/the-shell-holds-no-behavior/STORY-the-shell-holds-no-behavior.md) ("The readings move"). This story gives that phase a measured reason and an order: per-pass readings first.

**Failure modes and their answers.**

| Failure | Answer |
|---|---|
| A file watch follows the old inode after git renames a lock file over the target | Watch directories only, never files; re-arm on `rename`. A test commits twice and asserts the second commit triggers too. |
| Dropped or coalesced events (FSEvents `MustScanSubDirs`, inotify `IN_Q_OVERFLOW`); Node's `fs.watch` reports neither | The 10-minute safety net is mandatory. It logs a line when it finds a difference the triggers missed, so drift is visible. |
| Watch limits (Linux `max_user_watches`, a launchd job's low `ulimit -n` on macOS) | Watch `refs/`, `worktrees/*/` and the desk roots, never `.git/` recursively (`objects/` alone holds 256 directories). A watch that fails to arm marks the observer degraded. |
| Sleep and wake; wall-clock jumps | Timers measure elapsed time on the monotonic clock, which stops while macOS sleeps. Deadlines stay recorded in wall time. fleetd compares the two clocks on an in-process interval; on a wake or a jump it re-checks every deadline against the wall clock and runs one full read. A test injects the clock. |
| A reftable repository | The ref file reader detects `extensions.refStorage=reftable` and falls back to git. |
| fleetd restarts and missed events | Startup runs one full read, which re-derives every desk's finding. |
| The watcher wedges while the host read keeps the heartbeat fresh | The heartbeat carries observer fields (watches armed, last event handled, last safety-net pass). A reader trusts the snapshot only while those fields are fresh. |
| fleetd is dead and no tab is open | Nothing observes until launchd or systemd restarts fleetd (`KeepAlive`, `plot-fleetctl.sh:679`). Desk findings such as `stalled` and `waiting` are not produced in that time (see Open Points). |
| No fleetd and no tab | The board leaves everything stale. No process writes `index/github.json` or `default-branch.json`, so every board-free merge refuses as `default-branch-stale` until a tab opens or a fleetd starts. The index never says `pr: 'none'`, so this fails closed. Nobody loosens the staleness check to "fix" it. |

## Current Plan

### Phase 1: The gate and the baseline ✅

- ✅ The gate counts `execve` events per named scenario on a recorded fixture. A scenario states its fixture size beside its number: desks, open PRs, host. Scenarios: an idle board with no tab; an idle board with one visible tab; an idle fleetd per completed pass; fleetd with N idle desks; one desk commit; one PR whose CI turns green. Delivered by `process-census-gate` (#3243, #3253): S1–S6 plus the per-source rows P1–P4.
- ✅ The gate runs on Linux CI under `strace -f -e trace=execve,execveat`, which follows every descendant, including the detached `nohup sh -c` wrapper. A step checks that `strace` is present on the runner. Linux `execve` is the accepted proxy for the macOS cost (`syspolicyd`); jwloka decided it on 2026-11-05 and confirmed it on 2026-11-08 (see Decisions). The operator's macOS figure comes from a documented manual measurement. Delivered by #3247 (the `process-census` job); #3257 fixed the parent attribution on Ubuntu's padded `strace` lines.
- ✅ fleetd is measured per completed pass of all four loops (tick, scan, PR reader, issue reader, `registryd-main.ts:3221-3224`), delimited by fleetd's own log line, with the idle reader running. `--once` builds no idle reader (`registryd-main.ts:2804-2811`), so it is not the measured mode. Where a loop takes an injected clock (`startPulse(clockSystem(), …)`), the test drives the pass through it rather than a wall-clock window. Delivered by #3253; the loops now sit at `registryd-main.ts:3251-3254`, and a pass is delimited by `reportTick`'s log line because the tick waits on `sleep`, not the injected clock.
- ✅ The gate compares each count against the merge base, as `check-shell-lines.sh` does, and stores no number. A non-zero count may carry a stated tolerance; a count that is structurally 0 has none. Delivered by #3247; #3264 set the noise tolerance at 10 % + 2 for a count whose merge base is above 0.
- ✅ Every zero target in Measures is written as an expected failure (`it.fails`). Each later plan names the assertion it turns into a required pass. Delivered by #3253; a row that turns green carries `green: true` in `census-rows.ts` (#3258).
- ✅ Fixtures: GitHub with a stub `gh` on `PATH`; Bitbucket with a stub `bb` and a stub tracker; N desks with a stub worker that starts nothing (for example a long `read` on a FIFO). After Phase 7, the stubs become an injectable base URL and a local HTTPS server, because a `PATH` stub no longer sees an in-process call. Delivered by #3253; a desk also needs a registry manifest for a pass to reach `processes.isAlive`.
- ✅ Record the baseline on `main` in this story, GitHub and Bitbucket. Recorded in Measures from CI on #3237 (`d1117a0a8`, `007f1e427`), with `main` and sprint-head figures per fixture.

### Phase 2: Cheap wins ✅

Each item stands alone and turns one Phase 1 assertion green.

- ✅ No tab, no pulse. `ensureCache` starts a 5 s pulse (`fleet.ts:3225`) that nothing stops. The board stops it when `clients()` is 0 and no plain request arrived within a bound, and restarts it on the next request or SSE attach. The board then stops heartbeating the reader lock, so a `plot-pr-reader.mjs` it started exits after `HEARTBEAT_STALE_MS` (2 min, `reader-election.ts:137`). Delivered by `no-tab-no-pulse` slices *Server pulse* (#3251) and *PR reader* (#3260): a cold read starts no pulse and no PR reader, and the reader ends within one beat of the last client leaving. S1 reads 0 on GitHub and Bitbucket.
- ✅ The page closes its SSE stream and stops its polls while hidden. Delivered by *Hidden page* (#3252). S2 reads 0.
- ✅ The desk monitors nap without `sleep`. `plot_monitor_wait` runs an external `sleep 1` per second per monitor (`plot-monitor-subject.sh:193-203`). A builtin wait, for example `read -t 1` on a held-open descriptor, starts no process and runs on bash 3.2. Delivered by *Builtin nap* (#3259). P1 reads 0.
- ✅ `processesShell.isAlive` starts `bash -c "kill -0 <pid>"` (`processes-shell.ts:158-159`); `process.kill(pid, 0)` answers with no process, as `process-probe-system.ts` already does. Delivered by *Liveness syscall* (#3258). P2 reads 0.
- ✅ Fixed answers read once per process lifetime: `--show-toplevel`, `--git-common-dir`, the host backend. Delivered by `fixed-answers-once` (#3261, #3262, #3270): adapters memoise the answers and pass `PLOT_REPO_ROOT` and `PLOT_GIT_COMMON_DIR` to the scripts they start; scripts and bundles reuse them for the same repository. P3 and P4 read 0.
- ✅ The warm read on Bitbucket no longer waits on a stray `sleep 10`: `bb_fetch_base_bounded` ends its watcher's process group (#3269). Found by S1 on Bitbucket.

### Phase 3: The snapshot and the channel ✅

- ✅ The snapshot entity in `@plot-pm/domain`, the watch port the domain owns, a watcher adapter, and the domain rule that maps a change to the readings it makes stale. In this phase the existing tick fills the snapshot; the watches arm in Phase 8. Delivered by `the-snapshot-entity`: *Entity* (#3279), *Watch port* (#3282), *Fleetd fills* (#3285).
- ✅ A versioned channel contract. The channel carries findings today (`WelcomeSchema.current`, `channel-message.ts:15-18`), and the board ignores event bodies and refetches `/api/board` (`channel-events.ts:9-13`). New message kinds: a full snapshot on welcome for a late joiner, deltas after it, a generation number so a reader detects a missed delta and resynchronises, and a protocol version. The board does not reload its bundle when `main` moves, so a board and a fleetd from different commits share one socket; on a version mismatch the reader says so and falls back to its own reader. Delivered by `the-channel-carries-readings`: *Contract* (#3283) and *Fleetd publishes* (#3288); `SNAPSHOT_PROTOCOL` is 2 since *View from snapshot* (#3289), held by the protocol fixture gate.
- ✅ fleetd liveness that does not depend on activity. Three checks infer liveness from data age today: `OWNED_BRIDGE_MAX_AGE_MS = 180 s` (`scan-owner.ts:10`), `HEARTBEAT_STALE_MS = 2 min` (written only on a PR beat with a host backend, so a repository with no git host has none), and `BRIDGE_MAX_AGE_MS = 15 min` (the CLI controllers refuse past it). Under write-on-change an idle repository ages out all three. fleetd writes a heartbeat on an in-process timer, under a key that exists with no host backend, carrying the observer fields. `fleetOwnsScan`, the bridge consumers and the board read that heartbeat in place of data age. Delivered by `fleetd-heartbeat-not-data-age`: *Heartbeat* (#3287), *Readers* (#3286), *Follow-ups* (#3298: scan ownership follows the scan loop, the bridge and heartbeat resolve to the main checkout), *Issue index* (#3302).
- ✅ The board stops running `plot-fleetctl.sh --status` on every tick (`fleet.ts:2873`, 0.46–1.42 s per call, it walks every desk). It reads fleetd's heartbeat and the channel's own 10 s heartbeat (`channel-socket.ts:33`) instead. Delivered by the heartbeat *Board* slice (#3284): the script runs only when the heartbeat is not `live`, a fleetd is not supervised, or a loop is late.

### Phase 4: The board is a pure reader ✅

- ✅ While fleetd's heartbeat is fresh, the board reads the snapshot from the channel, derives its verdicts with the domain rules, and starts nothing. The agent registry, the supervisor reading and plan content travel in the snapshot; today the board reads them itself every beat (`fleet.ts:2836-2875`). Delivered by `board-reads-the-channel`: *View from snapshot* (#3289), *Serve from snapshot* (#3291), *Census zero* (#3299); repairs #3301 and #3303. S3 reads 0. `GET /api/board` still reads plans from the ref and starts about 5 `git` processes per request; S3 sends none (Open Question 2 of that plan).
- ✅ With no fleetd and a visible tab, the board keeps its own reader, at the cost Phase 1 measures. When the last tab leaves, it stops that reader. Delivered by `no-tab-no-pulse` (#3251, #3260); *Serve from snapshot* (#3291) holds it with a regression row.

### Phase 5: The largest sources ✅

Order inside the phase follows the Phase 1 measurement: largest share first.

- ✅ Refs, `packed-refs`, worktree `HEAD`s and worker records read from files. Loose-over-packed precedence, peeled tags, symbolic refs and per-worktree refs are git's rules, so the file reader is a declared duplicate with a corpus test against git, and it falls back to git on reftable. Delivered by `refs-from-files` (#3316, #3326).
- ✅ One `git cat-file --batch` per repository. Delivered by `one-cat-file-batch` (#3334, #3341).
- ✅ The per-desk `plot-worker-state.sh` probes become domain functions over the snapshot, through the `Processes` port, the board's `registry.ts` path included. Each replaced function gets a corpus test against `plot_worker_state`. `plot_worker_activity` runs `sleep 0.4` per running desk per probe (`plot-worker-state.sh:1101-1110`) under fleetd; the activity reading moves to file events on `.plot-worker.log`. Delivered by `desk-probes-in-domain` (#3319, #3324, #3337, #3346).
- ✅ The GitHub reads in-process: open PRs, the merged and `--since` deltas, the issue read and the default-branch re-ask. "Differs" covers every field a rule reads. A new gate holds the second transport: an HTTPS request to a host only from `packages/domain/src/adapters/host/`, because `check-host-cli-callers.sh` greps only `*.sh` for `gh`/`bb`. Reads and writes share the `Budget` port. Each rule copied out of `plot-host.sh` (6,050 lines) is a declared duplicate with a corpus test. The connector refreshes its token on expiry. Delivered by `github-reads-in-process` (#3338, #3347, #3371, #3375, #3377).
- ✅ Until Phase 6, the AgentMonitor still calls `plot-host.sh pr-state <branch>` per desk every 300 s (`plot-agent-monitor.sh:257-264`); the gate counts it. Ended by `liveness-token`, slice *Monitor in fleetd* (#3365).

### Phase 6: Worker liveness without a process ✅

**The problem.** fleetd must know when a worker dies, to restart its slice, release its claim or reap its desk. The wrapper writes an exit record on a normal end, but a wrapper killed by `SIGKILL`, OOM or a reboot writes nothing, and its agent can outlive it. Today the start-time check reads `ps -o lstart`, and the same pid-start question decides the reader election (`rules/reader-election.ts`, through `process-probe-system.ts`), the implement lock (`rules/implement-lock.ts`) and the continue lock (`rules/continue-lock.ts`). On 2026-11-05 the monitors' `sleep` calls were the largest single item in the census (315 in 20 s); Phase 2 removes that share.

- ✅ First step: the worker wrapper moves from the inline `nohup sh -c` string to a node bundle started through `adapters/detached/detached-node.ts`. macOS `sh` has no `flock` and cannot listen on a socket, and adding the contract to `plot-dispatch.sh` would grow the shell that `check-shell-lines.sh` ratchets. Delivered by `node-worker-wrapper` (#3325, #3335, #3356).
- ✅ The liveness token is a descriptor the agent's process group inherits, for example the write end of a named FIFO. fleetd opens the read end with `O_NONBLOCK`; end-of-file means no holder is left. A socket or lock held by the wrapper alone would read "gone" while the agent lives, and a restart would then put two writers on one branch. The plan tests pid reuse and a killed wrapper with a live agent. Delivered by `liveness-token`, slice *Worker token* (#3361).
- ✅ The reader election, the implement lock and the continue lock use the same kind of token, or the plan names each one it leaves on `ps` and why. Delivered by `liveness-token`, slice *Locks* (#3364).
- ✅ The per-desk `plot-agent-monitor.sh` loops end; what they watch moves into fleetd's triggers. Their final pass after an agent exits (`plot-agent-monitor.sh:552-569`) moves to fleetd's startup full read and desk-root watch. Delivered by `liveness-token`, slice *Monitor in fleetd* (#3365).

### Phase 7: The other connectors in-process 🟡

**The problem.** Plot also reads Bitbucket (`bb`), Jenkins (`jen`) and a separately configured issue tracker such as Jira (`issue-refresh.ts`). Each read starts a CLI process today, and `readBitbucketListing`'s refused-delta retry starts one `pr-list --branch` per tracked branch.

- 🟡 One plan per connector moves its reads into the connector adapter over Node's HTTPS client. Each connector keeps its own budget and rate-limit bookkeeping and refreshes its own credentials on expiry. Order: by use in the operator's repositories; Bitbucket and Jira first for ewz-kus-portal. The Bitbucket baseline from Phase 1 is the number each plan moves. Bitbucket and Jira: delivered by `bitbucket-and-jira-read-in-process`, released in v2.34.0. Jenkins (`jen`): Draft plan `jenkins-reads-in-process` (#3464).

### Phase 8: Triggers replace the tick ✅

- ✅ The watches arm, and fleetd waits on the triggers in *Target Shape* and re-reads only what a trigger names. The `git fetch --prune` on every 5 s scan (`fleet-scan.ts:32`, `:713`) ends; a fetch runs only on a host change or a safety-net pass. Delivered by `triggers-replace-the-tick`, slices *Watches*, *Quiet beats* and *Scan*.
- ✅ fleetd's own `git` probes for the fleet-size decision (5 `git rev-parse --git-dir` samples per measurement, `machine-system.ts:9`, `registryd-main.ts:633`) run on a dispatch decision only. Delivered by `triggers-replace-the-tick`, slice *Fleet size*.
- ✅ Deadline timers re-check against the wall clock on wake and on a clock jump. Delivered by `triggers-replace-the-tick`, slice *Deadlines*.
- ✅ The 10-minute safety net runs a full read and logs every difference the triggers missed. Delivered by `triggers-replace-the-tick`, slice *Safety net*.

## Measures

Each row has one unit. A baseline names its fixture. Baselines come from the Linux census in CI on the sprint PR #3237 at `d1117a0a8` (2026-11-08), which ran HEAD's census rows against the sprint head and against its merge base with `main` (`3f452aae4`).

| Measure | Unit | Baseline | Target |
|---|---|---|---|
| Whole tree, plot board + fleetd + desks, idle | new processes per second | about 90 (2026-11-05 census; fixture not recorded) | 0 between changes |
| Board, no tab, no fleetd (S1) | `execve` per minute | `main` 1549 (GitHub), 1926 (Bitbucket); sprint head 0 (GitHub), 0 (Bitbucket; 772 before #3269) — 0 desks, 5 open PRs | 0 |
| Board, one visible tab, fleetd running (S3) | `execve` per minute | `main` 1429; sprint head 1248 — GitHub, 0 desks, 5 open PRs. 2026-11-09: `main` 1212, sprint `the-board-reads-the-channel` 0, census fleetd under `systemd-run --user` (#3277, run 42595561157) | 0 |
| fleetd, idle repository (S4) | `execve` per completed pass, N desks, M open PRs | `main` 1291.5 (GitHub, 0 desks), 2868.5 (GitHub, 3 desks), 2879.5 (Bitbucket, 3 desks); sprint head 1099.5, 2560.5, 2662 — 5 open PRs | 0, except the safety-net pass. `Scan on trigger` (2026-11-12) ends the scan on an idle beat, the `git fetch` included (P8). Linux census on its PR, base then head: 453 → 172 (GitHub, 0 desks), 775.5 → 446 (GitHub, 3 desks), 1805 → 1240 (Bitbucket, 3 desks); P8 5 → 0, 5 → 0, 2.5 → 0 `Jira cutover` (2026-11-13) reads Jira issues in-process (P11: an idle pass starts no `curl` and no `plot-host.sh issue-list`, `ticket-projects` or `spend-rate --connector jira`). The `execve` figure on the Bitbucket fixture comes from the Linux census on its PR, which runs under `strace`; no figure is recorded here before that run. `Tick waits` (2026-11-13) ends the supervision tick on idle passes: a census pass runs one tick at start and none after. Until 2026-11-15 each idle pass still started 5 direct processes from the PR beat: `git ls-remote origin refs/heads/main` from the default-branch read, and `plot-config.sh` ×3 and `plot-plan-meta.sh` from the IndexMonitor's plan-store read. `Idle beat spawns nothing` (2026-11-15) gates both. The default-branch read asks `ls-remote` only where the local `origin/<default>` ref or the PR index's newest `mergedAt` changed, or where the held reading is due (`refreshOnChange`). The IndexMonitor parses the plans only where `origin/<default>` moved (`sliceBranchesAtTip`). The Linux census on its PR measured S4 at 0 execve per pass on both GitHub fixtures (0 and 3 desks), so S4 is green on GitHub; the Bitbucket fixture (3 desks) still measures 4 per pass (`census-ssh` ×4, `git` ×2, `git-upload-pack` ×2), so S4 stayed expected-to-fail there. The Linux census on this PR records the S4, S5 and S6 figures. The 4 per pass on Bitbucket were one `git ls-remote origin refs/heads/main` over ssh per idle pass: the fixture declares no `CI` key, so every default-branch read read the tip, found the CI `unaskable`, ended `unreadable` and kept no key for `refreshOnChange`. `Bitbucket idle pass spawns nothing` (2026-11-15) ends the default-branch read before the tip read where no CI system is declared (`build.system()` answers `''`), so S4 is green on every fixture. Since #3452 the S4 row is a required pass on all three fixtures, and the census on the integration PR #3460 passed it before the merge to `main` (2026-11-16). |
| fleetd, idle repository, Bitbucket cutover (S4) | `execve` per completed pass, Bitbucket fixture, 3 desks, 5 open PRs | merge base 1803.5 (8 `bb` images per pass); Bitbucket cutover 1274 (0 `bb`, 0 `plot-host.sh pr-list`), measured by the CI census on 26996059a (2026-11-12). GitHub, 3 desks: 776 at the merge base, 775 at the cutover | 0, except the safety-net pass |
| fleetd, idle repository with `CI: jenkins` (P12) | `execve` of `jen` and of `plot-host.sh` `pr-list`, `runs`, `run-for-sha`, `runs-for-sha` or `pr-state` per completed pass, Bitbucket fixture, 3 desks, 5 open PRs | Row P12 measured 0 on the Linux census of CI run 43939512746 (commit `33b585c86`): the idle passes start no `jen` and no Jenkins `plot-host.sh` read, so the row also holds the lower bound of more than 0 in-process Jenkins requests. The `Cutover` slice of `jenkins-reads-in-process` sets the row `green: true`: the zero holds over both idle passes and more than 0 in-process Jenkins requests fall in the three passes (the idle passes 2 and 3 read no listing on this fixture on either transport, measured on CI run 44316759954),  the store `checks` words equal the shell run's including one bound green word, and the in-process Jenkins requests do not exceed the shell run's `jen api`, `jen job view` and `jen job list` calls (token-route requests are reported apart). The Jenkins fixture records S4 and does not assert it at zero: declaring `CI` lets the default-branch read reach its tip read | 0 after the `Cutover` slice; S4 on the Jenkins fixture recorded, not asserted |
| Refresh-token rotation at the Jenkins realm, `client_id=cli` (Cutover of `jenkins-reads-in-process`) | yes or no per question | Measured 2026-11-18 at `https://id.quatico.dev/realms/quatico` on a throwaway device-flow session, not the `jen` session: one refresh from refresh token R1, a second refresh from R1, then one refresh from R1's successor R2. The realm rotates refresh tokens (R2 differs from R1). Reuse of R1 after the rotation answers `ok` and does not revoke the session, because the refresh from R2 also answers `ok`. The access token's `iss` equals the realm URL. The session was logged out afterwards (HTTP 204). | The Cutover proceeds. While the realm keeps refresh-token revocation off, a lost race with `jen` answers `ok` and costs no `invalid_grant` |
| fleetd, safety-net pass | `execve` per pass | Phase 1 fixture | measured, then held by the gate |
| A board page turned hidden (S2) | `execve` per minute | `main` 1546; sprint head 0 — GitHub, 0 desks, 5 open PRs | 0 |
| One PR whose CI turns green (S6) | `execve` per change | `main` 2992; sprint head 2671 — GitHub, 3 desks, 5 open PRs. `Scan on trigger` census run, base then head: 779 → 742 | measured, then held by the gate |
| Monitor naps (P1), `kill -0` probes (P2), fixed answers as direct children (P3) and in the tree (P4) | `execve` per minute (P1) or per pass | `main` P1 58.7, P2 6, P3 19.5–22 (board 13), P4 9–64; sprint head 0 on every fixture | 0 |
| One desk commit (S5) | `execve` per change | `main` 2883; sprint head 2562 — GitHub, 3 desks, 5 open PRs. `Scan on trigger` census run, base then head: 780 → 749 | measured, then held by the gate |

## Open Points

- ✅ Gate proxy, gate tolerance, desk findings with no fleetd, and connector credentials: decided by jwloka on 2026-11-05. See Decisions.

## Decisions

| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-11-05 | The story's rule is "no process unless something changed" | A fixed budget invites spending it. The board does no work, so its fair cost at rest is zero. — jwloka |
| 2026-11-05 | Route B (change-driven observer), delivered in route A's order (gate first) | Only B meets the rule literally. A's order makes each step show its number and keeps each plan small. — jwloka |
| 2026-11-05 | "Nothing runs" means no new process; in-process timers, file reads, syscalls and HTTPS requests are allowed | The cost measured on 2026-11-05 is per new process (`syspolicyd`, process start). A timer costs neither. — master session's call from the builder check |
| 2026-11-05 | The snapshot lives in fleetd's memory and travels over the channel; it is not persisted | *Answers, never verdicts* refuses a persisted verdict. A persisted snapshot of refs is not forbidden, but git answers refs for free, so persisting them buys nothing. — master session's call, rationale corrected after the panel |
| 2026-11-05 | Re-ask-before-action rules stay | An action is a trigger, and those re-asks protect merges and deletions. — master session's call |
| 2026-11-05 | A deadline passing is a trigger, through an in-process timer | Stale claims, idle slices, worker bounds and `Checks wait` are rules over elapsed time; a timer starts no process. — master session's call |
| 2026-11-05 | A connected tab is an SSE client on `/api/events`; a plain HTTP request gets one cold read | Polling scripts would otherwise keep the board watched forever. — master session's call |
| 2026-11-05 | The host read stays unconditional GraphQL, in-process | GraphQL has no ETag, and the REST alternative costs several requests per pass. The goal is zero processes. — master session's call |
| 2026-11-05 | The story ends in several plans; Bitbucket, Jenkins and the issue tracker move in-process too, one plan per connector | The rule holds for every repository, not only GitHub ones. — jwloka |
| 2026-11-05 | Worker liveness gets its own phase and plans | It needs a new contract between the worker wrapper and fleetd. — jwloka |
| 2026-11-05 | The gate counts desk-side processes too | The largest single item measured (`sleep` from the monitor naps) runs under the desk; `plot_worker_activity`'s `sleep 0.4` runs under fleetd. — master session's call, attribution corrected after the panel |
| 2026-11-05 | A hidden or background tab does not count as shown: the page closes its SSE stream when hidden and reopens it when visible | The rule says "shows". A forgotten tab would otherwise keep the board watched all night. — jwloka |
| 2026-11-05 | fleetd runs `git fetch` only when the in-process host read reports a change; a safety-net full read runs every 10 minutes and bounds how late a claim pushed from another machine appears | A local watch cannot see a remote change, and a fetch every 5 s is several processes. The remote still refuses a second claim. — jwloka |
| 2026-11-05 | With no fleetd and no tab, the board may leave everything stale (no fresh readings; board-free merges refuse as stale) until a tab opens; it catches up then | The consumers fail closed: the index never says `pr: 'none'`, and `plot-ask.mjs merge` refuses `default-branch-stale`. — jwloka |
| 2026-11-05 | The worker wrapper moves from `sh` to a node bundle first, as the first step of the worker-liveness phase | macOS `sh` has no `flock` and cannot listen on a socket. — jwloka |
| 2026-11-05 | The channel carries answers (readings); each reader derives its verdicts | *Every rendered state is a domain property*: one set of rules derives verdicts in fleetd and on the board alike, and no verdict is shipped as a cache. — jwloka |
| 2026-11-05 | Connectors refresh tokens on expiry; "token read once at start" goes | GitHub App installation tokens last 1 hour, and a user token changes on re-login. — master session's call, accepted by jwloka |
| 2026-11-05 | The working/idle activity reading comes from file events on the worker log | CPU time has no change event; the log grows while an agent works. — master session's call, accepted by jwloka |
| 2026-11-05 | One fleetd per repository stays | `plot-registryd` is the old name of the per-repository fleetd (`packages/fleet/build.mjs` builds `plot-fleetd.mjs` from `registryd-main.ts`), not a machine-wide process. One fleetd per repository keeps repositories independent. — master session's call, accepted by jwloka |
| 2026-11-05 | Reconciled juror disagreements (see `panel.md`): the board reads the channel, not the persisted bridge; the liveness token is inherited by the agent's process group; deadlines are recorded in wall time and re-checked on wake | Each pick and its reason is in the panel record. — panel, round 1 |
| 2026-11-05 | The Phase 1 gate counts `execve` on Linux CI as the proxy for the macOS `syspolicyd` cost; the macOS figure stays a manual measurement | Exact counting on macOS needs root. — jwloka |
| 2026-11-05 | The gate allows a tolerance on non-zero counts and holds structural zeros strictly | A loaded runner makes non-zero counts jitter; a zero has no jitter. — jwloka |
| 2026-11-05 | While fleetd is stopped, desk findings (`stalled`, `waiting`) may go unproduced until it restarts | No fleet means nothing acts on them; a desk keeps no process-free self-report. — jwloka |
| 2026-11-05 | A long-lived fleetd may hold Bitbucket, Jira and Jenkins credentials in-process and refreshes each on expiry | One CLI call per refresh would bring back a process per poll. — jwloka |

## Key Findings

### 2026-11-05 — The Developer Tools exemption does not stop the per-process check

**Expected:** adding cmux and each fleetd's `node` binary to System Settings → Privacy & Security → Developer Tools stops `syspolicyd` checking the fleet's processes.

**Discovered:** after both exemptions and fleetd restarts, `syspolicyd` still logged about 3,400 "violates validation category policy" entries per 15 seconds, one per new process, and `sudo killall syspolicyd` brought it back to 80 % within two minutes. The count fell only when boards and fleetds stopped.

**Impact:** no machine setting removes the cost. Only fewer processes do.

### 2026-11-05 — Four jurors amend the story

**Expected:** the story names every source of new processes and a safe target shape.

**Discovered:** four jurors (layering, safety, testability, seams) each returned `amend`. The story missed sources (`git fetch --prune` every 5 s, desk marker files, the board's `plot-fleetctl.sh --status` per tick, `sleep 0.4` under fleetd), put the board's reader before the snapshot existed, and named no answer for renamed files, dropped events, sleep or self-triggering. Two claims were false: the wrapper already writes an exit record, and the WorkerMonitor process was already removed.

**Impact:** the phases now run gate, cheap wins, snapshot and channel, board reader, sources, liveness, connectors, triggers. See [`panel.md`](panel.md).

## Candidate Plans

| Candidate plan | Phase | What it changes | Slices | Size | Risk | Depends on |
|---|---|---|---|---|---|---|
| process-census-gate | 1 | `execve` count per scenario under `strace -f` on Linux CI, fixtures with stub `gh`, `bb`, tracker and worker, zero targets as expected failures | 3–4 | L | medium: counts jitter with retries and back-off on a loaded runner | — |
| no-tab-no-pulse | 2 | The board stops its pulse and reader with zero visible clients; the page closes SSE and stops polls while hidden | 2 | M | medium: a fleet-less board stops writing the indexes, so board-free merges refuse until a tab opens | process-census-gate |
| monitors-nap-without-sleep | 2 | Builtin wait in `plot_monitor_wait`; `isAlive` through `process.kill` | 1 | S | low: bash 3.2 `read -t` takes whole seconds only | process-census-gate |
| fixed-answers-once | 2 | `--show-toplevel`, `--git-common-dir` and the host backend read once per process | 1–2 | S | low: a cached answer outlives a moved repository | process-census-gate |
| the-snapshot-entity | 3 | Snapshot entity, watch port, watcher adapter and change-to-stale rule in `@plot-pm/domain`, filled by the existing tick | 2–3 | L | medium: a missing reading in the snapshot shows as a silent wrong row | process-census-gate |
| the-channel-carries-readings | 3 | Versioned channel messages: snapshot on welcome, deltas, generation, resync | 2 | M | high: board and fleetd from different commits share one socket | the-snapshot-entity |
| fleetd-heartbeat-not-data-age | 3 | Timer heartbeat with observer fields replaces the 180 s, 2 min and 15 min age checks and the board's `plot-fleetctl.sh --status` | 2–3 | M | high: a misread heartbeat lets the board and fleetd both scan, or makes the CLI controllers refuse | the-snapshot-entity |
| board-reads-the-channel | 4 | The board serves from the snapshot, derives verdicts in the domain, spawns nothing while fleetd lives | 3 | L | high: render parity across 8,151 lines of `fleet.ts` | the-channel-carries-readings, fleetd-heartbeat-not-data-age |
| refs-from-files | 5 | Refs, `packed-refs`, worktree `HEAD`s and worker records read from files, reftable fallback, corpus test against git | 2 | M | medium: a second implementation of git's ref rules drifts | the-snapshot-entity |
| one-cat-file-batch | 5 | One long-lived `git cat-file --batch` per repository | 1–2 | M | medium: a wedged batch process blocks every object read | the-snapshot-entity |
| desk-probes-in-domain | 5 | `plot_worker_state` (1,506-line script) becomes domain functions through the `Processes` port, `registry.ts` included; activity from worker-log events | 3–5 | XL | high: worker-state semantics drift; overlaps `the-shell-holds-no-behavior` Phase 4 | the-snapshot-entity |
| github-reads-in-process | 5 | HTTPS GitHub adapter for open, merged and `--since` reads, issue read and default-branch re-ask; host-API gate; shared budget; corpus tests; token refresh | 4–5 | XL | high: partial-answer semantics (`.list-complete`, absent OPEN row) lost silently | the-snapshot-entity |
| node-worker-wrapper | 6 | The `nohup sh -c` wrapper at `plot-dispatch.sh:1507` becomes a node bundle through `detached-node.ts` | 2 | M | high: every dispatch runs through it, and exit records must keep their shape | process-census-gate |
| liveness-token | 6 | An inherited FIFO token replaces `ps -o lstart` for workers, reader election, implement and continue locks; the AgentMonitor loops end | 3–4 | L | high: a false "gone" puts two writers on one branch | node-worker-wrapper |
| bitbucket-reads-in-process | 7 | HTTPS Bitbucket adapter for the listing pair and the branch-sweep retry | 3 | L | high: credentials of another tool; page-length rules | github-reads-in-process |
| tracker-reads-in-process | 7 | HTTPS Jira reads in the tracker connector | 2 | M | medium: separate account and budget | github-reads-in-process |
| jenkins-reads-in-process | 7 | HTTPS Jenkins reads with device-flow bearer refresh | 2 | M | medium: bearer expiry | github-reads-in-process |
| triggers-replace-the-tick | 8 | Watches arm, fetch only on change, deadline timers with wake re-check, 10-minute safety net, self-trigger by content | 4–5 | XL | high: a missed change stays invisible until the safety net | board-reads-the-channel, refs-from-files, desk-probes-in-domain, github-reads-in-process, liveness-token |

Basis: slice counts and sizes come from the files each plan touches on `main` (line counts of `fleet.ts`, `plot-host.sh`, `plot-worker-state.sh`, `plot-dispatch.sh`, `registryd-main.ts`), the callers named in this story, and one test layer per slice; they are estimates to within one size step, not measurements.

## Excluded from Scope

| Item | Reason | Revisit If |
|------|--------|------------|
| A git library inside Node (`isomorphic-git`, libgit2 bindings) | Under the change-driven observer, git runs only on a change and through one batch process, so a library saves little. A pure-JS status is slow on this repository, it re-implements worktree and ignore semantics, and native bindings break across the pinned Node major. | The Phase 1 gate shows git calls still dominate after Phase 6. |
| Machine settings (Gatekeeper exemptions, `syspolicyd` restarts) | Measured to have no lasting effect; see Key Findings. | — |
| A machine-wide watcher process for all repositories | One fleetd per repository stays (Decisions). A machine-wide watcher needs a new launchd/systemd unit and couples repositories' failures. | Watch limits per user block several fleetds on one machine. |

## Session Log

### 2026-11-05 — The machine at load 17

The operator reported the machine dying. Load was 13–17 on 16 cores; `syspolicyd` ran at about 80 % CPU. Exempting cmux and the three fleetds' `node` binaries, and restarting `syspolicyd`, changed nothing lasting. Stopping the quatico-business-tools and quaweb-website boards and fleetds and the agent-skills fleetd brought load to about 7. A process census then measured about 90 new processes per second from the plot board and fleetd alone.

**Key outcomes:**

- jwloka set the rule: no process unless something changed; a board with no tab starts zero.
- jwloka chose the change-driven observer, delivered gate first.
- The restart of the agent-skills fleetd (plugin 2.29.0) overwrote the plot repository's launchd job; the bug is fixed after 2.29.0. An old plugin in one repository can still stop another repository's fleet.

### 2026-11-05 — Panel round 1

Four jurors read the story through the lenses layering, safety, testability and seams. All four returned `amend`. jwloka made six decisions on the open questions, and the story took 36 amendments, each confirmed against `main` before it was written. The panel record is [`panel.md`](panel.md).

**Key outcomes:**

- The phase order now builds the snapshot and its versioned channel before the board reads it, and moves three cheap wins ahead.
- fleetd liveness no longer depends on data age, and the board stops running `plot-fleetctl.sh --status` per tick.
- Destructive local actions re-read their evidence before they act.
- The gate counts `execve` per scenario on Linux CI; the macOS proxy stays an open point.
- A Candidate Plans table estimates 18 plans.

### 2026-11-08 — The first full census

Sprint `nothing-runs` built Phases 1 and 2: the census gate (#3243, #3247, #3253, with fixes #3257 and #3264), *no-tab-no-pulse* (#3251, #3252, #3260), *monitors-nap-without-sleep* (#3258, #3259) and two slices of *fixed-answers-once* (#3261, #3262). CI on #3237 at `d1117a0a8` counted every row against `main`.

**Key outcomes:**

- An idle board with no tab or a hidden tab starts 0 processes per minute on GitHub, down from about 1550.
- The monitor naps, the `kill -0` probes and the fixed git and host answers (P1–P4) read 0 on every fixture.
- An idle Bitbucket board first read 772 processes per minute. The cause was the warm read: `bb_fetch_base_bounded` left its watcher's `sleep 10` holding stdout, so every PR read with an open row waited 10 s and the read ran into the census window. #3269 kills the watcher's process group, and CI at `007f1e427` read S1 on Bitbucket at 0.
- An idle fleetd pass fell by about 11 % (S4); its zero waits on Phase 8. A board with a tab and fleetd running fell by about 13 % (S3); its zero waits on Phase 4.
- The gate allows 10 % + 2 on a count whose merge base is above 0 and holds a zero strictly; two runs on unchanged code moved S1 by 8.8 %.
- 2026-11-08: the four plans of Phases 1 and 2 were delivered on `sprint/nothing-runs` after CI on #3237 passed in full at `a269f54d6`, `process-census` included.

### 2026-11-09 — The board reads the channel

Sprint `the-board-reads-the-channel` built Phases 3 and 4 in four plans and 15 slices, plus `quality-gates-fail-fast`. CI on #3277 (run 42595561157) counted every row against `main`.

**Key outcomes:**

- An idle board with a visible tab and fleetd running starts 0 processes per minute (S3), down from 1212 on `main`. The row is now a required pass.
- The census fleetd runs under `systemd-run --user`, so S3 measures the operator setup. The GitHub runner's own `INVOCATION_ID` had leaked into every step, so a hand-started fleetd already read as supervised; the sandbox now removes the systemd variables.
- Three residual sources in S3 were removed: a `git for-each-ref` per PR beat for issue rows, the identity read every 60 s, and one `plot-config.sh` read.
- The census runs as two parallel halves in about 12.5 minutes instead of about 26, and a red static gate ends a run after the `gates` job (77–80 s).
- PRs into a sprint branch run no CI, so four defects reached the sprint PR: the domain vendor gate (#3301), the actor-name and teardown gates (#3301), and a config reading recorded by reference (#3303).
- Open: S4 (an idle fleetd pass) is unchanged; its zero waits on Phase 8. `GET /api/board` still starts processes.

### 2026-11-16 — The idle pass reaches main

The integration branch `sprint/idle-and-supersede` carried #3446, #3449–#3452, #3455–#3458 and #3461 into `main` as #3460 (merged 2026-11-16 12:09, CI green on `e4bcde734`). fleetd on this machine was restarted on that build with no agents.

**Key outcomes:**

- S4 (an idle fleetd pass) is a required pass at 0 `execve` on the GitHub fixtures (0 and 3 desks) and the Bitbucket fixture (3 desks).
- The S8 census instability ended with #3454: the harness waits until the scan has ended before it counts.
- On this machine, a 60 s `ps` sample at 5 Hz saw 66 processes that fleetd started, about 1.1 per second. The sample misses short processes, so it is a lower bound and does not compare with the 139 to 188 per second measured on 2026-11-15, which counted every start.
- The largest remaining source was 12 `plot-host.sh pr-state` calls per minute for the branch of a closed repair episode. `repairStartTick` read the PR state, the rerun's CI runs and a containment answer before `redMainStep`, which answers `none` for a `done` or `exhausted` record. #3463 returns before those reads.
- Other sources in the same sample: 7 `plot-plan-meta.sh` and 4 `git log origin/main … docs/plans` per minute. Their cause is not read yet.
- Phases 5, 6 and 8 are ✅. Phase 7 is 🟡: Jenkins reads have no plan.
- Open: measure the idle rate again after #3463 is on `main`, with `main` quiet, and record a whole-tree figure.

### 2026-11-16 — Release 2.34.0

Release PR #3444 merged at 16:12 as `9721f079e`, and `692295c12` recorded v2.34.0. The release booked `bitbucket-and-jira-read-in-process`, `triggers-replace-the-tick` and `a-merge-ignores-an-unanswered-human` as Released. The booking closed #3327 and this story's issue #3170, because two of the released plans name #3170 in their `Issue:` field.

**Key outcomes:**

- After #3463 reached `main`, a 60 s `ps` sample at 5 Hz saw 0 host calls from fleetd. The closed repair episode no longer asks `plot-host.sh pr-state`.
- The same sample saw 6 `plot-plan-meta.sh` and 6 `git log origin/main … docs/plans` per minute. Two free agents and one slice waiting for a hand-over ran during the sample, so it is not an idle figure.
- On the release PR at `7795279e1`, `census-compare` failed S6 once (HEAD 881 against a limit of 648.8, merge base 588) and passed on a full re-run of the same commit. The release PR changes only versions and changelogs, so S6 varies between runs by more than its tolerance.
- Phase 7 has a Draft plan for Jenkins, `jenkins-reads-in-process` (#3464).
- Open: approve and build `jenkins-reads-in-process`; measure an idle fleetd with no free agents and no eligible slice, and record a whole-tree figure; read the cause of the `plot-plan-meta.sh` and `git log` calls. #3170 was reopened on 2026-11-16 and stays open until the story closes.
