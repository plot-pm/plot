---
name: plot-fleet
description: >-
  Fleet control — start, stop and report on the supervisor and the agents that
  run on this machine. Probes before it acts and refuses rather than repairs.
  Use on /plot-fleet.
globs: []
license: CC0-1.0
metadata:
  author: eins78
  repo: https://github.com/plot-pm/plot
  version: 1.6.8
compatibility: >-
  Designed for Claude Code and Cursor. Requires git, bash and Node at the major
  Plot pins in its own `.nvmrc`. Installing the unit needs launchd (macOS) or systemd
  (Linux); every other verb works without either.
---

# Plot: Fleet

Plot runs long-lived processes, and until 2026-09-05 none had a command that
owned it. The supervisor was started by copying a unit file out of a README.
This command is its door: **start it, stop it, ask whether it is alive.**

**It answers about processes, not about work.** Is the supervisor running, how
many agents are up, how long each has been quiet — machine facts, with pids.
What the *slices* are doing is [`/plot-pulse`](../plot-pulse/)'s question, and
the split is what separates the two commands: this one is about what runs here,
that one about what the estate holds.

**This name was the pulse's until 2026-09-05.** No alias was left behind — the
name is reused rather than retired, and a `/plot-fleet` answering a pulse would
give the old behaviour to somebody asking for fleet control.

**Input:** `$ARGUMENTS` selects one verb.

| Verb | What it does |
|------|--------------|
| `--status` | Is the supervisor alive, which agents run, how long each has been quiet, which other Plot processes run on this machine, and what automatic verification did. Each desk line also prints the board's state of that desk, marked `(differs)` where the board and the shell disagree. A dead worker on a branch the PR index settles as merged prints `merged (PR #N)` in place of its worker state: the restart controller refuses `merged` for it, so offer no restart. **Starts nothing.** |
| `--once` | One supervisor tick against the live estate, then exit. **The gate.** |
| `--start [N]` | Probe, fill the unit, load it, then bring up N free agents. |
| `--restart` | Load the current fleetd bundle into the running supervisor and signal no agent. Prints the old pid, the new pid and the bundle's commit. |
| `--restart --agents` | Reload the supervisor as `--restart` does, then stop each free loop and name every agent kept, with the reason. Refuses `PLOT_UNATTENDED=1`. |
| `--stop` | Stop every dispatched agent through `/plot-dispatch --stop`, then unload the supervisor. |
| `--wait S` | With `--stop`: seconds to wait per worker (default 30). |
| `--dry-run` | With `--start` and `--restart` only: report what would be filled, loaded and started, or which unit would reload with its pid and the bundle commit; with `--restart --agents`, also the agents it would stop and keep. Writes and signals nothing. Every other mode refuses it and exits 1. |

## Two processes, two commands, no edge between them

`DESIGN-process.md` settles this: **fleet control and the board are independent
systems that share a machine.** Either runs without the other, neither is a
component of the other, and the two process trees share no edge.
[`/plot-board`](../plot-board/) is the board's door; this is fleet control's.
Neither may become a dependency of the other.

Fleet control is **`1 + 2N`**: one supervisor, and per agent one worker and one
monitor. Only fleet control has a multiplier — the board's processes are fixed
however large the fleet.

## Model Guidance

| Steps | Min. Tier | Notes |
|-------|-----------|-------|
| 1. Run the verb | Small | One script call; the script owns every refusal |
| 2. Report what it said | Small | Print the output; it is already shaped for reading, the machine block included |
| 3. Read a refusal to the user | Small | Each refusal names its own repair |
| 4. Decide whether a stop is wanted | Mid | Stopping a fleet discards nothing but ends work in flight; `--restart --agents` stops only free loops, and its output names every agent kept |

> **User interaction:** Use `AskUserQuestion` (Claude Code) / `ask_question` (Cursor).
>
> **No user present?** If `PLOT_UNATTENDED=1` is set, do not call the question tool — never run `--stop` unattended, and say so in the output. `--restart` stops no agent and is allowed; `--restart --agents` stops agents and refuses. See [Running unattended](../plot/docs/unattended.md).

## Steps

### 1. Prove it works before installing anything

```bash
../plot/scripts/plot-fleetctl.sh --once
```

**This is the gate.** The supervisor decides and performs nothing — the tick
names every write it would make and makes none — so one tick against the live
estate is free, and it proves the daemon runs before a unit is installed. A
completed tick prints its counts:

```
plot-fleetd tick agents=3 left=3 reap=0 correct=0 person=0 defer=0 handed=0 held=477 idle=4 already-merged=11 merge-unknown=0 no-brief=3 not-claimable=463 no-free-agent=0 cost=24959ms
```

`held=` counts the slices the pass **refused**, and the five keys after it say why — every hold every time, so a `no-brief=0` is a measurement rather than a missing key. Measured 2026-09-06 on this estate: `not-claimable=463` of 477 held, which is what a `handed=0` alone could never say. `--once` also names the branches under each hold; the looping daemon prints the counts and stops there. Under `no-brief`, each branch line names the ref and path the queue read, `no brief at <ref>:<path>`, as `plot-dispatch` prints it: the state ref's tip where `State branch` is declared and that ref holds the brief, `origin/<base>` for a sprint slice, and `origin/<default>` otherwise.

A tick that could not complete prints `incomplete` with a reason and exits 1.
A tick that throws prints a separate `plot-fleetd: <name> failed: ...` line on
stderr — the loop's own catch, not the `incomplete` status, and the other line
a reader of `--once` output can see. Read either reason before installing: a
unit that reloads a daemon which cannot tick is a crash loop with a restart
policy.

### 2. Ask before starting

```bash
../plot/scripts/plot-fleetctl.sh --status
```

**It starts nothing** — a status that started what it was asked about could
never report an absence. Exit 0 means the supervisor is loaded, 1 means it is
not, so a caller can gate on it without parsing prose.

**Then print the verification block.** Run this after the status script and print its output below the status:

```bash
node ../plot/scripts/board/plot-verify.mjs status
```

It reads `.plot/state/auto-verify-in-flight.json`, which the supervisor's verify pass writes, and starts nothing. It prints whether verification is halted, the plan whose run is going, the reason the fleet gave per Delivered plan for starting no run (`off`, `starved`, `no-free-agent`, `queue-unread`, `running`, `hand-run`, `tracer`, `halted`, `stopped`, `waiting`), and each plan that waits on a person with its restart command `/plot-deliver --verify <slug>`. It prints nothing when the fleet recorded nothing. The same reading is the `verification` field of the board's `/api/fleet` payload.

**Then print the design block, the same way.** Run this after the verification block and print its output below it:

```bash
node ../plot/scripts/board/plot-design.mjs status
```

It reads `.plot/state/auto-design-in-flight.json`, which the supervisor's spec pass writes, and starts nothing. It prints whether a Design plan's spec run is going, the reason the fleet gave per Design plan for starting no run (the same vocabulary as `specStart`'s refusals: `off`, `running`, `declined`, `halted`, `stopped`, `waiting`, plus the slot refusals `queue-unread`, `no-free-agent`, `starved`), and each plan that waits on a person with its restart command `node ../plot/scripts/board/plot-design.mjs restart <slug>`. It prints nothing when the fleet recorded nothing. The same reading is the `design` field of the board's `/api/fleet` payload, read beside `verification`.

**A second block follows the `summary:` line when another checkout is involved.**
It lists every Plot supervisor, board and top-level scan on this machine, found
by process rather than by label, each with the checkout it serves (its cwd) and
the installation it runs from (its argv). Scans are grouped by that pair, and a
scan whose parent has exited is counted as orphaned. The block prints only when
a process serves another checkout or a scan is orphaned. A board from a plugin
installation serving this checkout is the normal shape of an adopting
repository and prints nothing. The block changes neither the exit code nor the
`summary:` line:

```
plot processes on this machine:
  supervisor  pid 10931  com.plot-pm.registryd.ewz-kus-portal
    serves:     /Users/jwloka/Quatico/ewz/ewz-kus-portal
    installed:  ~/.claude/plugins/cache/plot-marketplace/plot/2.21.0
  board       pid 35248
    serves:     THIS repository
    installed:  ~/.claude/plugins/cache/plot-marketplace/plot/2.21.0
  scans       1 in flight, 0 orphaned
    serves:     /Users/jwloka/Quatico/ewz/ewz-kus-portal
    installed:  ~/.claude/plugins/cache/plot-marketplace/plot/2.21.0
```

A row whose cwd cannot be read prints `serves:     cannot determine (owner <user>)`
and is never omitted. The block reports and signals nothing: orphaned scans are
[#1084](https://github.com/plot-pm/plot/issues/1084)'s to remove.

### 3. Start the fleet

```bash
../plot/scripts/plot-fleetctl.sh --start [N]
```

**`--start` brings up BOTH the supervisor and the agents**, because a
supervisor with no agents does nothing. It fills the platform's unit template,
verifies the fill, loads it, and then calls `plot-dispatch.sh --start` for the
agents. `N` is optional and passed straight through: **the count and its
default of three live in `/plot-dispatch`**, which also owns the machine bound
and reports any shortfall.

**Before the agents, `--start` restarts the branches the last `--stop` recorded** in `.plot/state/fleet-stopped.json`, each through the restart controller, and prints one line per branch. A recorded desk that no longer exists is skipped and leaves the record: `<branch>: skipped — worktree gone`, or `worktree gone, branch merged` where the PR index names a merged PR. `plot-restart-command <branch>` cuts a new desk on request. Where a restart fails or the record cannot be written back, the pass exits 1 and `--start` prints `plot-fleetctl: restart of stopped branches exited 1 — see above` to stderr, then starts the agents and exits as before.

Nothing on the machine changes until every probe passes.

### 4. Read the refusal

**Five refusals, each a measurement.** Each names its own repair; read it to the
user rather than working around it.

| Refusal | The repair |
|---------|-----------|
| no `plot-fleetd.mjs` | reinstall or update the Plot plugin — the bundle is tracked, so its absence is a broken installation; `pnpm build:board` only in a development checkout of Plot |
| `node` is not Plot's pinned major, or Plot's pin is unreadable | put that major first on `PATH` (`nvm install N && nvm use N`), then run it again; an unreadable pin is a broken installation |
| platform is neither launchd nor systemd | run the daemon by hand; there is no unit to fill |
| a unit with that label is already loaded | the refusal names the checkout the loaded job serves: **this** repository → `--restart` to load new code, or `--stop`, then `--start`; **another** checkout (named by path) → give this checkout its own label and leave that one running (`PLOT_FLEET_LABEL`, or the `Fleet label` config key); **cannot determine** → read the job with `launchctl print` before stopping anything; the **default label** `pm.plot.fleetd` (or the older default `com.plot-pm.fleetd`) serving **this** repository while a `Fleet label` is configured → `PLOT_FLEET_LABEL=pm.plot.fleetd plot-fleetctl.sh --stop` (the old label for the old one), on launchd remove `~/Library/LaunchAgents/pm.plot.fleetd.plist` (or `com.plot-pm.fleetd.plist`), then `--start` — a plain `--stop` acts on the configured label, prints `supervisor was not loaded`, stops this checkout's dispatched agents and leaves the default-label job loaded |
| the configured `Worker command` was refused every write it tried | fix the worker command's permissions, then run `--start` again — a dispatched agent under the same command would meet the same refusal |

**`--stop` has its own refusal over the same reading, worded differently.** `--start`'s table above is about a CONFLICT before loading a new job; `--stop`'s is about an UNLOAD that would end work that is not this repository's. Reading **another** checkout → run `--stop` there instead, or give this checkout its own label; reading **cannot determine** → read the job by hand before stopping it. Either refusal leaves the job loaded, signals no agent, writes no stop record, and keeps the start marker — the run it would have ended is not this repository's to end. See step 5.

**`--status`, `--stop` and `--restart --agents` refuse to run from a linked worktree that is not part of the estate.** The estate is the main checkout, its desks, and the one worktree the loaded supervisor serves. A scratch worktree of the same repository that the supervisor does not serve is none of these: the run exits 3 and names the estate it would have reached, before it reads a desk. The check reads the loaded job, so it cannot tell a scratch worktree from the supervisor's own when the job names that worktree.

**The node refusal is the one that is easiest to talk past, and must not be.**
The unit bakes `$NODE` in **permanently**. Measured 2026-09-05: `command -v
node` on the operator's machine answered 26.7.0 against a repo pinned to 24, so
a filled unit would have carried a wrong interpreter until someone re-filled it
by hand — and its failure arrives as a daemon that keeps restarting, long after
anybody is watching.

**The fill is verified rather than assumed.** A surviving `__PLACEHOLDER__`
means the unit is removed and the run refuses, and on macOS `plutil -lint` must
also pass before `launchctl bootstrap` is called.

**THE WRITE PROBE RUNS BEFORE `launchctl bootstrap`, NOT AFTER.** `--start` runs
the configured `Worker command`'s prompt file once in a scratch desk it cuts
and removes itself, and checks for the file it asked the command to touch — one
prompt file governs every agent, so the probe asks the configured command
string rather than branching on it. **Absent is not false**: only an OBSERVED
missing file after the probe exits refuses; a probe that could not run at all
(no harness, no scratch desk, a timeout) proceeds the same as an observed
success, because nothing was actually tested. A refused probe loads no unit and
starts nothing — the same fault a dispatched agent under that command would
meet, caught before a claim exists rather than read afterward from an ended
agent's marker.

**`--once --start-agents` runs the same probe, and only when it would actually
hand a slice over.** `plot-fleetd`'s tick reads this before `startAgents`
applies a `worker-start` write; a tick whose queue starts nothing never reads
`Worker command` or calls the probe, so a `--once` run against an idle estate
stays free exactly as it always has.

**AN INSTALLED UNIT DOES NOT UPDATE ITSELF.** The same property that bakes
`$NODE` in permanently bakes in everything else the template said on the day it
was filled — a fleet installed before 2026-09-07 runs a supervisor that computes
every hand-over and performs none, because its unit omits `--start-agents`.
Pulling the fix changes the template and nothing on the machine. **Run `--stop`
then `--start` to re-fill it**; that is the whole upgrade path, and there is no
other. The symptom to recognise is a tick reporting `handed=N` while the agents
it named keep an empty `branch:` and go on being quiet.
A unit installed before 2026-10-11 also keeps `ProcessType` Adaptive, which runs the daemon in the background band and times out its scans on a loaded Mac, until `--stop` then `--start`.

### 5. Stop the fleet

```bash
../plot/scripts/plot-fleetctl.sh --stop [--wait SECONDS]
```

**This is an orchestration, not a second stop rule.** There is exactly one rule
for stopping an agent and it lives in `plot-dispatch.sh --stop`. That command
refuses a bare invocation — *"Refusing to guess — stopping the wrong worker
discards its work"* — and a fleet stop that signalled everything itself would be
a second, laxer rule for the same act. Naming each branch in turn is not
guessing: the fleet knows which agents it has, so every call is as specific as
the one an operator would type.

**Before any of that, `--stop` checks whose supervisor it is about to unload.** The resolved label (`PLOT_FLEET_LABEL`, or the `Fleet label` config key) can be shared by two checkouts on one machine, so `--stop` reads which repository the loaded job serves before touching anything. A job whose working directory is the main checkout or any worktree of this repository serves **this** repository, so a fleet started in a linked worktree stops and restarts from any checkout of it. A job in another repository's directory, in a directory that cannot be entered, or one it cannot read refuses outright: no agent is signalled, no stop record is written, the start marker stays, and the refusal lists this checkout's own ready-to-stop supervisors so the right command is one copy away. The run exits 1. A job serving **this** repository proceeds to the agent-stop loop below. The same check runs a second time immediately before the unload itself, closing the window the loop leaves open — another process could load a conflicting job while the agents were being signalled. A refusal on that second read only cancels the unload; it does not hide the agent-stop summary that already ran.

**It reports each branch as it goes, and that is a requirement.** A fleet stop
is the slowest thing this command does — one signal per agent, each waited on —
and a silent wait cannot be told from a hang:

```
stopping 3 agents, then the supervisor
  feature/a  signalled ... exited (2s)
  feature/b  signalled ... exited (0s), 4 uncommitted file(s) kept
  feature/c  signalled ... still running after 30s — kept, see below
  supervisor unloaded
1 agent(s) did not exit within 30s:
  feature/c (pid 4471)
Each desk and claim stands. Look in the worktree, or raise the bound: --wait N
```

**The supervisor goes LAST, and the order is the point.** It is what would
notice a desk falling idle, so unloading it first leaves the agents unwatched
for the length of the shutdown. Stopping the watched before the watcher also
means a stop that fails partway leaves a supervisor running over whatever is
left.

**Each agent keeps its desk and its claim**, because `plot-dispatch --stop`
keeps them. This ends processes and decides nothing about disk; what may be
removed is `/plot-reconcile`'s and `plot-reap.sh`'s question.

**An agent that does not exit is named, not waited on forever.** Past the bound
the branch is reported still running and the run carries on to the next.

**The supervisor's unload is verified to the same bound.** After `bootout` the
run polls until the init system reports the label gone, and only a confirmed
unload clears the start marker and writes the stop marker
`.plot/state/fleet-stopped`. `--status` then reports `install=stopped` and names
`/plot-fleet --start`; `--start` removes the stop marker before it works. At the bound the run reports the supervisor
still loaded, names its pid, and keeps the marker — the supervisor is reported,
never killed, because ending a wedged process is a person's call.

**Exit 1 says at least one agent did not exit, or the unload was not confirmed
within the bound, or both.** Both reports print before the exit: a run where an
agent and the supervisor both fail names both.

### 6. Free agents hold no branch, and are left running

`--start` cuts a free agent's desk **detached** at `origin/<main>` — it has no
branch, because it holds no slice yet. `plot-dispatch --stop` takes a branch,
so `--stop` cannot stop one through the single rule, and it does not invent a
second: it **names them and leaves them running**.

```
  2 free agent(s) hold no branch and are LEFT RUNNING:
    desk-5e49b509 (pid 71200)
```

Stop one by pid if you mean to, or let the `Worker bound` (default eight hours) end it.

### 7. Restart the supervisor, keep every agent

```bash
../plot/scripts/plot-fleetctl.sh --restart [--agents] [--dry-run] [--wait SECONDS]
```

**`--restart` loads the current fleetd bundle into the running supervisor and signals no agent.** On launchd it runs `launchctl kickstart -k gui/<uid>/<label>`, never `bootout` then `bootstrap`: `bootout` of the supervisor killed every agent it had started, and `kickstart -k` left all four worker loops running (measured 2026-10-26). On systemd it runs `systemctl --user restart <unit>`; the unit sets `KillMode=process`, so the restart signals the daemon only. The unit file names the bundle path, so the new process reads the current bundle on start and nothing is filled again.

It prints the old supervisor pid, the new pid and the bundle's commit (`unknown` where the checkout cannot be read). `kickstart -k` returns before the new process has a pid, so the command polls for one, bounded by `--wait`, and exits 1 naming the unit when the pid stays empty or equal to the old one. A pid that cannot be read prints as `unreadable`, never as `0`.

It refuses wherever `--start` refuses — a missing artifact, a `node` that is not `.nvmrc`'s major, no harness, no launchd or systemd, a label held by another checkout, an unwritable `Worker command` — and when **no unit is loaded**: the refusal names `/plot-fleet --start`, because loading is `--start`'s job and a restart that loaded a unit would report a stopped supervisor as a success. It writes no unit, leaves `.plot/state/fleet-start.done` as found, and starts no agent.

**`--restart --agents` reloads as above, then stops each free loop.** A **free loop** is a live agent with no slice handed over (or a slice already merged), no open pull request, no `PLOT-BLOCKED` marker and no uncommitted work in its desk; generated bundle files do not count as work. A desk on a branch stops through `plot-dispatch.sh --stop <branch>`. A detached desk has no branch, so it stops by the pid its manifest records, and only after that pid's own start time matches the recorded one: a recycled pid is refused and never signalled. The command prints one line per live agent: `stopping` for a free loop, `kept` with the reasons for every other (`holds <branch>`, `open PR`, `PLOT-BLOCKED marker`, `uncommitted files (N)`), and `refused` for a recycled pid. A fact the command cannot read — a PR that does not answer, a `git status` that fails, a manifest with no recorded start — keeps the agent and says `unreadable`. A failed reload stops nothing. `PLOT_UNATTENDED=1` refuses the whole command before the reload: stopping an agent is a person's call. `--dry-run` prints the same lines as `would stop` and `would keep` and signals nothing.

## Guardrails

- **`--status` and `--once` change nothing persistent on the machine.** `--once`
  runs a tick, and a tick decides and performs nothing — the one exception is
  the write probe's own scratch desk, cut and removed within the same run
  whenever the tick would hand a `worker-start` write over.
- **Never stop a fleet unattended.** Under `PLOT_UNATTENDED=1`, report what is
  running and stop there; ending work in flight is a person's call. `--restart`
  without `--agents` is allowed: it signals the supervisor alone.
- **Never signal a worker directly.** `plot-dispatch --stop` is the one rule; the one exception is `--restart --agents`, which signals a detached free loop's recorded pid after the start-time check.
  A `pkill -f` over process names is exactly the guess it refuses, and one on
  2026-09-04 killed an operator's board along with the stale jobs it was aimed
  at.
- **Never work around the node refusal** by filling the unit by hand. The wrong
  interpreter is baked in permanently and fails silently later.
- **One supervisor per repository.** launchd keys a job by label, and the label
  carries no repository name. The label comes from `PLOT_FLEET_LABEL` when set,
  else the `Fleet label` config key, else `pm.plot.fleetd` — a second
  checkout on one machine needs one of the first two.

## Common Mistakes

| Mistake | Effect | Prevention |
|---------|--------|------------|
| Running `/plot-fleet` for a slice report | Answers about processes, not slices | That is `/plot-pulse` — this name changed on 2026-09-05 |
| Installing the unit before `--once` passes | A crash loop with a restart policy | `--once` first; it only spends a probe run when it would hand a slice over |
| Filling the unit under the wrong `node` | A daemon that fails after everyone stops watching | The refusal exists for this; run `nvm use` |
| Unloading the supervisor first | The agents shut down unwatched | The script orders it; do not re-order by hand |
| Reading `--stop` as a reap | It ends processes and removes nothing | Desks and claims stand; `/plot-reconcile` owns cleanup |
| Expecting `--stop` to end free agents | They hold no branch, so the one stop rule cannot name them | They are reported; stop by pid or wait out the bound |
