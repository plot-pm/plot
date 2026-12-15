# Keeping `plot-fleetd` alive

`plot-fleetd` supervises the agents a repository registered. Something has to supervise it, and that something is the operating system: `launchd` on macOS, `systemd` on Linux.

This directory holds one unit file for each, plus the install steps. Both are templates — replace the placeholders and install. The plist carries six (`__LABEL__`, `__REPO_ROOT__`, `__NODE__`, `__NODE_DIR__`, `__HARNESS_DIR__`, `__FLEETD__`); the systemd unit carries five, because a systemd unit has no label field. `__NODE_DIR__` is the directory of `__NODE__`. It goes first on the unit's `PATH`, so every child the daemon starts (the worker loop, `pnpm`, `node --test`) runs the same node major as the daemon. `__HARNESS_DIR__` is the directory that holds the agent harness (`claude`, or the name in `PLOT_HARNESS`). It goes second, so a worker runs the same harness binary as the operator's shell, and every other binary in that directory also comes before the fixed list.

**`/plot-fleet --start` automates every step below**, and adds five refusals this page cannot enforce: a missing artifact, a `node` that is not the pinned major, a harness that `command -v` cannot resolve, no init system, and a label already loaded. `/plot-fleet --start` fills `__FLEETD__` with the `plot-fleetd.mjs` of the install that `installed_plugins.json` names for this repository, so a start from an older cached copy still names the current version; where the registry answers anything but `installed`, or that install holds no bundle, it fills the path of the copy that ran it and prints the registry word. After `/plugin update`, `/plot-fleet --status` prints `STALE UNIT` for a unit that still names the old bundle, and `/plot-fleet --start` reloads it. While an agent runs, `--start` names each running agent and refuses, because the unload stops them; run `/plot-fleet --stop`, then `/plot-fleet --start`. Follow the steps by hand when you want to see what it does. A second checkout needs no hand steps: `PLOT_FLEET_LABEL` gives it its own launchd label or its own systemd unit, as described below — or the checkout's `CLAUDE.md` declares a `Fleet label` key in `## Plot Config`, read when the variable is unset. The variable always wins when both are set.

## Why the OS and not Plot

*"Is a process that should be running actually running?"* is a machine-side question. Answering it with another Plot component would need a supervisor for that component too. `launchd` and `systemd` terminate the regress: they are already running, they already restart processes, and they need no help from Plot to do it.

```
launchd/systemd  ── restarts ──►  plot-fleetd
plot-fleetd      ── spawns   ──►  agents        ── run ──►  workers
```

Plot's own `Machine` entity is **not** this supervisor. It answers *is there room?* through `hasRoomToDispatch` and initiates nothing. The daemon asks the machine before spawning; the machine never tells the daemon anything.

## What restarts are for, and what they are not for

The daemon holds nothing between ticks. Every tick re-reads the registry directory and the desks its manifests name, and the previous tick's decision is never consulted. So a `kill -9` costs one tick's readings and no state — measured on 2026-09-04, a daemon killed two seconds into a 3.4 s tick was followed by a whole tick reaching the identical decision, with no state file written.

That is what makes an OS supervisor sufficient. There is no journal to replay, no lock to break, and no half-applied write to reconcile. Restarting the process **is** the recovery.

**A tick that cannot complete does not need a restart.** A git that will not fork, a registry directory removed mid-pass, a host adapter that rejects — each is reported on stderr and the loop takes its next tick a minute later, which re-reads everything from disk. The OS supervisor's restart is for a process that is *gone*, which is why both units restart unconditionally.

## Install — macOS (`launchd`)

Run these from the repository you want supervised.

```bash
# 1. Where things are. Run `nvm use` first if you use nvm — the daemon needs Node 26.
REPO_ROOT="$(git rev-parse --show-toplevel)"
NODE="$(command -v node)"
NODE_DIR="$(dirname "$NODE")"
HARNESS_DIR="$(dirname "$(command -v "${PLOT_HARNESS:-claude}")")"   # check it printed a directory
FLEETD="$REPO_ROOT/skills/plot/scripts/board/plot-fleetd.mjs"
LABEL="pm.plot.fleetd"   # launchd keys the job by this string

# 2. The log directory the unit writes to.
mkdir -p "$REPO_ROOT/.plot/logs"

# 3. Fill the template into your LaunchAgents directory.
mkdir -p ~/Library/LaunchAgents
sed -e "s|__LABEL__|$LABEL|g" \
    -e "s|__REPO_ROOT__|$REPO_ROOT|g" \
    -e "s|__NODE__|$NODE|g" \
    -e "s|__NODE_DIR__|$NODE_DIR|g" \
    -e "s|__HARNESS_DIR__|$HARNESS_DIR|g" \
    -e "s|__FLEETD__|$FLEETD|g" \
    "$REPO_ROOT/skills/plot/units/pm.plot.fleetd.plist" \
    > ~/Library/LaunchAgents/$LABEL.plist

# 4. Load it. It starts immediately and on every login.
launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/$LABEL.plist
```

Check it:

```bash
launchctl print "gui/$(id -u)/pm.plot.fleetd" | head -20
tail -f .plot/logs/fleetd.log        # the tick lines
tail -f .plot/logs/fleetd.err        # the ticks that could not be taken
```

Stop it, or reload it after editing the file:

```bash
launchctl bootout "gui/$(id -u)/pm.plot.fleetd"
```

**Two repositories need two labels.** `launchd` keys a job by the `Label` inside the plist, not by the filename: two files with one `Label` are one job, and the second `bootstrap` fails with `5: Input/output error`. Give the second checkout its own label when you start it:

```bash
PLOT_FLEET_LABEL=pm.plot.fleetd.other-repo skills/plot/scripts/plot-fleetctl.sh --start
```

`--start` fills the label into the plist and names the file after it. Set the same variable for `--status` and `--stop` in that checkout — or declare a `Fleet label` key in that checkout's `## Plot Config` instead, read whenever the variable is unset, so `--status` and `--stop` resolve the same label with no variable to remember to set each time. Two checkouts that share a label by mistake are still told apart at `--stop`: it reads which repository the loaded job serves and refuses to unload one that is not this repository's, rather than booting out whatever the label happened to resolve to. A job started in a linked worktree of this repository is this repository's.

**An installed unit does not update itself.** A unit installed before `__LABEL__` existed keeps the label it was loaded under, and `--stop` under a new override cannot find it. Boot it out by its old label, remove its file, and start again under the override:

```bash
launchctl bootout "gui/$(id -u)/pm.plot.fleetd"
rm ~/Library/LaunchAgents/pm.plot.fleetd.plist
PLOT_FLEET_LABEL=<new> skills/plot/scripts/plot-fleetctl.sh --start
```

Alternatively, set `PLOT_FLEET_LABEL` to the old label, which adopts the existing unit.

## Install — Linux (`systemd`)

Run these from the repository you want supervised.

```bash
# 1. Where things are. Run `nvm use` first if you use nvm — the daemon needs Node 26.
REPO_ROOT="$(git rev-parse --show-toplevel)"
NODE="$(command -v node)"
NODE_DIR="$(dirname "$NODE")"
HARNESS_DIR="$(dirname "$(command -v "${PLOT_HARNESS:-claude}")")"   # check it printed a directory
FLEETD="$REPO_ROOT/skills/plot/scripts/board/plot-fleetd.mjs"

# 2. Fill the template into your user units directory.
mkdir -p ~/.config/systemd/user
sed -e "s|__REPO_ROOT__|$REPO_ROOT|g" \
    -e "s|__NODE__|$NODE|g" \
    -e "s|__NODE_DIR__|$NODE_DIR|g" \
    -e "s|__HARNESS_DIR__|$HARNESS_DIR|g" \
    -e "s|__FLEETD__|$FLEETD|g" \
    "$REPO_ROOT/skills/plot/units/plot-fleetd.service" \
    > ~/.config/systemd/user/plot-fleetd.service

# 3. Enable and start it.
systemctl --user daemon-reload
systemctl --user enable --now plot-fleetd
```

Check it (`plot-fleetd` is the default unit name; a checkout started under `PLOT_FLEET_LABEL` has its own, see below):

```bash
systemctl --user status plot-fleetd
journalctl --user -u plot-fleetd -f            # the tick lines
journalctl --user -u plot-fleetd -p err -f     # the ticks that could not be taken
```

Stop it, or reload it after editing the file:

```bash
systemctl --user restart plot-fleetd    # after an edit, following daemon-reload
systemctl --user disable --now plot-fleetd
```

**A stop or a restart of the unit leaves running agents alive.** The unit sets `KillMode=process`, so systemd signals the daemon and nothing else; a crash that `Restart=always` recovers leaves them alive too. The agents stay in the unit's cgroup, so `systemctl --user status plot-fleetd` lists them under the unit until they exit. To stop the agents, run `/plot-fleet --stop`, which calls `plot-dispatch.sh --stop` once per dispatched agent and unloads the supervisor last.

**A user service, not a system one.** The daemon reaps worktrees and reads `~/.claude` transcripts, both of which belong to the person who dispatched the agents. Running it as root would give it write access to every desk on the machine to save typing `--user`.

**Surviving logout** needs one more command, because a user service stops when the last session ends:

```bash
sudo loginctl enable-linger "$USER"
```

**Two repositories need two units, and `PLOT_FLEET_LABEL` names the second** — or that checkout's `Fleet label` config key, read when the variable is unset. systemd keys a unit by its filename, so `/plot-fleet` derives the filename from the label. The default label `pm.plot.fleetd` keeps `plot-fleetd.service`. Any other label under that prefix loses a leading `pm.plot.fleetd.`, has each character systemd refuses in a unit name replaced by `-`, and gains the prefix `plot-fleetd-`: `PLOT_FLEET_LABEL=pm.plot.fleetd.<name>` installs `plot-fleetd-<name>.service`. The two older prefixes keep working the same way, so a unit installed before the rename to `pm.plot.*` stays addressable under its old label: `PLOT_FLEET_LABEL=com.plot-pm.fleetd.<name>` still installs `plot-fleetd-<name>.service`, and `PLOT_FLEET_LABEL=com.plot-pm.registryd.<name>` still installs `plot-registryd-<name>.service`. `--start`, `--status` and `--stop` all use that name, so run each under the same label. By hand, copy the file to `plot-fleetd-<name>.service` and enable that name; nothing in the unit is shared. A unit installed that way is the one `/plot-fleet` finds under the matching label. A label you set yourself, through `PLOT_FLEET_LABEL` or the `Fleet label` key, is kept exactly, including one that starts with `com.plot-pm.`. A unit still loaded under an old default label, `com.plot-pm.fleetd` (the default until the rename to `pm.plot.fleetd`) or `com.plot-pm.registryd`, and serving this checkout is handled under the new default: `--status` reports it, `--start` unloads it and removes its unit file before it installs `pm.plot.fleetd`, and `--stop` unloads it. On launchd that is a different job and file name. On systemd the old and new default are the same file, `plot-fleetd.service`, so there is no second unit to retire. Each unload is confirmed within the `--wait` bound before the unit file goes; an unconfirmed unload, or a job whose checkout cannot be read, is refused.

## Reading the log

A tick that completed:

```
plot-fleetd tick agents=3 left=3 reap=0 correct=0 person=0 defer=0 cost=3496ms
```

A tick that could not:

```
plot-fleetd tick incomplete reason="spawn git ENOMEM" cost=812ms next=re-reads
```

The two are deliberately different lines rather than the same line with zeros. A tick that decided nothing and a tick that could not decide have identical counts and mean opposite things: one is a quiet estate, the other is a supervisor that is not supervising. `next=re-reads` is the recovery — the following tick reads the registry and the desks again from disk, and nothing carries over from the tick that failed.

Incomplete ticks go to **stderr**; completed ones go to stdout. Both units route the two streams separately, so watching the error stream alone shows exactly the ticks that could not be taken.

## Running it by hand

The unit is a convenience. The daemon is the same program either way:

```bash
node skills/plot/scripts/board/plot-fleetd.mjs --once      # one tick, then exit
node skills/plot/scripts/board/plot-fleetd.mjs --dry-run   # accepted; every run is one
node skills/plot/scripts/board/plot-fleetd.mjs --max 3     # act on at most three agents
node skills/plot/scripts/board/plot-fleetd.mjs --interval 30
node skills/plot/scripts/board/plot-fleetd.mjs --start-agents  # and start them
node skills/plot/scripts/board/plot-fleetd.mjs --sweep-temp    # and sweep temp paths hourly
```

`--once` exits `1` when the tick could not complete and `0` when it did, which is what an operator and a `Type=oneshot` unit read. The looping form never exits on an incomplete tick — its failure signal is the log, and exiting would hand the OS supervisor a restart it does not need for a reading that will be taken again in a minute.

**Deciding is the default and performing is opt-in.** The tick names every write it would make and makes none, so running it against a live estate is safe at any time.

**`--start-agents` is the one exception**, and it is the one write this daemon performs. A tick with a queue nothing can take starts free agents towards the board's own **Parallel agents** cap, read fresh every tick so the stepper and the daemon cannot give two answers to one question. Three desks per tick bound how fast it grows; the cap bounds how far. Every other write the tick names — a reap, a correction, a blocked marker, an assignment — is still decided and never performed, and a run without the flag changes nothing on the machine.

**`--sweep-temp` is the second write**, and it is opt-in too. At most once an hour, keyed by the modification time of `.plot/state/temp-sweep.at`, a tick runs `plot-reap.sh --sweep-temp --yes`: it removes this user's `$TMPDIR/plot-*` entries and dead-pid budget memos older than `Temp sweep after` hours (default 24), which a SIGKILL left behind. Both unit templates pass it.

Both unit templates pass `--start-agents` and `--sweep-temp`: the plist as `ProgramArguments` entries, the systemd unit in `ExecStart`. The long-running unit is the one place where a deciding-only daemon is nobody's intent. A person who wants one removes the flag from that line and reloads the unit.

## If it does not start

**`launchctl` reports the job but no log appears.** The unit's `PATH` must contain `node`, `git` and `gh`; `launchd` gives a job a minimal one. Check the arch prefix — the template lists `/opt/homebrew/bin` first, which is wrong for an Intel Mac.

**`systemctl --user status` shows `status=203/EXEC`.** `ExecStart`'s node path does not exist. An `nvm`-managed node lives under `~/.nvm/versions/node/<version>/bin/node`, and that path changes when you install a new version — the unit needs re-filling after an upgrade.

**The log says `supervising` and then nothing.** That is a correct quiet daemon. The first tick line arrives immediately; the next arrives 60 seconds later.

**Every tick reports incomplete with the same reason.** The reading is genuinely broken rather than transient. Reproduce it with `--once` in a terminal, where the same reason prints and the exit code is `1`.

**Old `registryd.*` logs remain after the rename.** Nothing rotates `.plot/logs/registryd.log`, `registryd.err` and their `.1`–`.3` generations any more, and they can hold about 40 MB per repo. After `/plot-fleet --stop` and `/plot-fleet --start` move the supervisor to `fleetd.log`, move them to the trash: `trash .plot/logs/registryd.*`.
