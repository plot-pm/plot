#!/usr/bin/env bash
# Plot helper: fleet control — the door to the supervisor and the agents.
# Usage: plot-fleetctl.sh --status
#        plot-fleetctl.sh --once
#        plot-fleetctl.sh --start [N] [--dry-run]
#        plot-fleetctl.sh --restart [--agents] [--dry-run] [--wait SECONDS]
#        plot-fleetctl.sh --stop [--wait SECONDS]
#   --status    is the supervisor alive, how many agents are running, how long
#               each has been idle — with pids. Starts nothing. Exit 0 when the
#               supervisor is loaded, 1 when it is not, so a caller can gate on
#               it without parsing prose. Where it is NOT loaded it names which
#               of two failures this is — a machine with no unit, or a unit
#               launchd was never told about — and prints that state's own
#               repair. The two read identically and cost differently.
#   --once      one supervisor tick against the live estate, then exit. THE
#               GATE: the tick decides and performs nothing, so this is free and
#               proves the daemon works before any unit is installed.
#   --start [N] probe, fill the unit, load it, then bring up N free agents
#               through `plot-dispatch.sh --start`. N is optional and passed
#               through: the count and its default live there. It RECORDS THAT
#               IT FINISHED, in `.plot/state/fleet-start.done` — a completion
#               marker and not a lock, so absence is the signal and no timer
#               tells a kill from a crash.
#   --restart   load the current fleetd bundle into the running supervisor and
#               signal no agent: `launchctl kickstart -k` on launchd, `systemctl
#               --user restart` on systemd. Prints the old and new supervisor
#               pid and the bundle's commit. Refuses wherever --start refuses,
#               and when no unit is loaded. Fills nothing, writes no marker,
#               starts no agent.
#   --agents    with --restart: after the reload, stop each FREE loop and name
#               every agent kept, with the reason. A free loop is alive and holds
#               no slice, no open PR, no PLOT-BLOCKED marker and no uncommitted
#               work. A desk with a branch stops through `plot-dispatch.sh --stop`;
#               a detached desk stops by its pid, once that pid's start matches
#               the recorded one — a recycled pid is refused, never signalled. A
#               fact that cannot be read keeps the agent. Refuses an unattended
#               caller (PLOT_UNATTENDED=1) before it reloads anything.
#   --stop      stop every dispatched agent through `plot-dispatch.sh --stop`,
#               reporting each branch as it goes, then unload the supervisor.
#               The supervisor goes LAST — it is what would notice a desk
#               falling idle, so a stop that fails partway leaves a watcher over
#               what remains.
#   --wait S    seconds to wait for one worker to exit (default 30). Past the
#               bound the branch is reported still running and the run carries
#               on; nothing is waited on forever.
#   --dry-run   with --start: report what would be filled, loaded and started;
#               with --restart: report the unit, the pid and the commit, and
#               with --agents the agents it would stop and keep;
#               write nothing, load nothing, start nothing, signal nothing.
#               every other mode refuses it and exits 1, before it acts.
# Output: prose for a person, one line per thing acted on. Exit 0 on success.
#
# IT PROBES BEFORE IT ACTS AND REFUSES RATHER THAN REPAIRING — the discipline
# /plot-board-setup already applies. Four refusals, each a measurement:
#
#   no plot-fleetd.mjs         nothing to start; a broken Plot installation
#   node is not Plot's pinned major, or Plot's pin is unreadable
#                              THE UNIT BAKES $NODE IN PERMANENTLY. Measured
#                              2026-09-05: `command -v node` on the operator's
#                              machine answered 26.7.0 against a repo pinned to
#                              24, and the filled unit would have carried that
#                              path until someone re-filled it by hand.
#   platform is neither launchd nor systemd
#                              there is no unit to fill
#   a unit with that label is already loaded
#                              launchd keys by LABEL; a second repository needs
#                              a distinct one, and loading over the first would
#                              silently supervise the wrong estate.
#
# --stop IS AN ORCHESTRATION, NOT A SECOND STOP RULE. There is exactly one rule
# for stopping an agent and it lives in `plot-dispatch.sh --stop`. That command
# refuses a bare invocation — "Refusing to guess — stopping the wrong worker
# discards its work" — and a fleet-level stop that signalled everything itself
# would be a second, laxer rule for the same act. Naming each branch in turn is
# not guessing: the fleet knows which agents it has.
#
# EACH AGENT KEEPS ITS DESK AND ITS CLAIM, because `plot-dispatch --stop` keeps
# them. This ends processes and decides nothing about disk; what may be removed
# is `plot-reap.sh`'s question, on its own five measurements.
set -uo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# shellcheck source=plot-worker-state.sh
. "$script_dir/plot-worker-state.sh"

git rev-parse --git-dir >/dev/null 2>&1 || { echo "plot-fleetctl: not a git repository" >&2; exit 1; }; repo_root=$(git rev-parse --show-toplevel)

# THE LABEL IS OVERRIDABLE, AND THE DEFAULT IS UNCHANGED. `supervisor_loaded`
# asks launchd about the label, which is MACHINE-GLOBAL: no `HOME` override
# reaches it, so a sandbox on a machine whose fleet is loaded reads that fleet
# as its own — see the migration block below for the renamed default.
#
# PRECEDENCE: `PLOT_FLEET_LABEL` when set and non-empty, else the `Fleet
# label` config key, else the default. The variable stays first because
# `test/reconcile/fleetctl.test.ts` uses it to name a label launchd has
# never seen; a key that outranked it would read the operator's live fleetd
# again. A failed or absent key read is not a value — it falls through to
# the default, same as `plot-boardctl.sh`'s `Board port` read.
LABEL="${PLOT_FLEET_LABEL:-$(PLOT_REPO_ROOT="$repo_root" "$script_dir/plot-config.sh" get "Fleet label" "pm.plot.fleetd" 2>/dev/null)}"
LABEL="${LABEL:-pm.plot.fleetd}"
UNIT_DIR="$script_dir/../units"

# THE SYSTEMD UNIT'S NAME, DERIVED FROM THE LABEL. launchd keys a job by the
# label inside the plist; systemd keys a unit by its FILENAME, so a second
# checkout needs a second filename. Every `systemctl` call and the install
# target take this answer — a hardcoded name wrote two checkouts into one file
# and made refusal 4 ask about a unit it did not name (#1053).
#
# THE MAPPING IS THE DOMAIN'S (`rules/unit-name.ts`), asked through the
# old-label bundle. The default labels keep their own unit names, a custom
# label an operator installed under an old prefix keeps its mapping forever so
# `--stop`/`--status` find the filename `--start` gave it, and
# `units/README.md` documents the shape for a second repository.
# A BUNDLE THAT CANNOT BE ASKED IS NOT AN EMPTY NAME: under systemd an empty
# `$UNIT_NAME` would write `.service`, so the run stops here.
UNIT_NAME=$(node "$script_dir/board/plot-old-label.mjs" unit-name "$LABEL" </dev/null) || [ "$(uname -s)" != Linux ] || exit 1

# THE SUPERVISOR SHIPS BESIDE THIS SCRIPT, NOT IN THE REPOSITORY IT SUPERVISES.
# `$repo_root` is the consumer's checkout, and a repository that consumes Plot
# as a plugin has no `skills/plot/` of its own. Built from `$repo_root`, this
# path refused `--once` in such a repository while the bundle sat, tracked,
# beside this file in the plugin (#969). Every other bundle caller in
# `skills/plot/scripts/` resolves from its own directory; this was the one that
# did not, and `scripts/check-bundle-resolution.sh` now holds that at zero.
fleetd="$script_dir/board/plot-fleetd.mjs"

# PLOT'S OWN ROOT, which is where Plot's `.nvmrc` lives. In this repository it
# is `$repo_root` too, which is why the two could be confused here.
plot_root="$(cd "$script_dir/../../.." && pwd)"
plot_nvmrc="$plot_root/.nvmrc"

# ---------------------------------------------------------------------------
# Probes
# ---------------------------------------------------------------------------

# Which init system supervises a user process here. `none` is a refusal rather
# than a fallback: there is no unit to fill, and inventing a `nohup` path would
# be Plot supervising a supervisor — the regress the OS terminates.
platform() { case "$(uname -s)" in
    Darwin) command -v launchctl >/dev/null 2>&1 && { echo launchd; return; } ;;
    Linux)  command -v systemctl >/dev/null 2>&1 && { echo systemd; return; } ;;
  esac
  echo none
}

# The major PLOT pins. `.nvmrc` is the one place that says it; the two
# `engines` blocks say `>=26`, which is a floor rather than the pin.
#
# PLOT'S PIN, NOT THE CONSUMER'S. The unit runs Plot's bundle, so Plot's pin is
# the one that decides whether the interpreter fits. Read from `$repo_root`,
# a consumer with no `.nvmrc` got an empty pin and refusal 2 was skipped
# without a word — the one refusal that keeps a wrong node out of a unit.
pinned_major() {
  tr -d ' \tv\n' < "$plot_nvmrc" 2>/dev/null | cut -d. -f1
}

# Is the label loaded? Answered by the init system, never by a pidfile: a
# pidfile outlives its process, and this question has an authoritative answer.
#
# IT RETURNS 0 OR 1 AND NEVER THE INIT SYSTEM'S OWN CODE. `launchctl print`
# answers 113 for a label it does not hold, and this function's status was the
# `case`'s last command — so `--status`, whose last two lines are
# `supervisor_loaded; exit $?`, exited 113 where the board reads 1. Measured
# here against a spare label: `rules/supervisor-reading.ts` gates on 0 loaded
# and 1 not, and anything else renders as a run it could not interpret.
#
# The default label masked it. `launchctl print` answers 1 for some absences
# and 113 for others, so the bug was reachable only from a label this machine
# had never held — which is exactly the shape a test must use, and why it
# survived until the label became overridable.
supervisor_loaded() { case "$(platform)" in
    launchd) launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 && return 0 ;;
    systemd) systemctl --user is-active --quiet "$UNIT_NAME" && return 0 ;;
  esac
  return 1
}

# The supervisor's pid, or empty. Asked separately from liveness because a
# loaded-but-not-running job is a real state and the two answers differ.
supervisor_pid() { case "$(platform)" in
    launchd) launchctl print "gui/$(id -u)/$LABEL" 2>/dev/null \
               | sed -n 's/^[[:space:]]*pid = \([0-9]*\).*/\1/p' | head -1 ;;
    systemd) systemctl --user show "$UNIT_NAME" -p MainPID --value 2>/dev/null \
               | grep -v '^0$' ;;
  esac
}

# The working directory of the LOADED job, or empty.
#
# THE LOADED JOB, NOT THE PLIST. A plist on disk may not be the job launchd
# holds, and a file read cannot see a job installed by hand elsewhere. launchd
# prints the key as `working directory`, lowercase with a space; `grep
# WorkingDirectory` over the same output finds nothing.
#
# `gui/`, like `supervisor_loaded`: the unit is a LaunchAgent, and `system/`
# answers *Could not find service* for it.
#
# The systemd arm is read, not run: no Linux machine was available to verify
# it, and one hardcoded unit name means it can never name another checkout.
#
# Exit status is always 0. The pipeline ends in `head`, and the trailing
# `return 0` keeps launchctl's 113 from reaching a caller.
supervisor_workdir() { case "$(platform)" in
    launchd) launchctl print "gui/$(id -u)/$LABEL" 2>/dev/null \
               | sed -n 's/^[[:space:]]*working directory = \(.*\)$/\1/p' | head -1 ;;
    systemd) systemctl --user show "$UNIT_NAME" -p WorkingDirectory --value 2>/dev/null \
               | head -1 ;;
  esac
  return 0
}

# The bundle path a LOADED job's own argv names, or empty. Read from the job
# launchd/systemd actually holds, never from a unit file on disk — the same
# reason `supervisor_workdir` reads the loaded job: a plist may not be what is
# bootstrapped, and this answers what IS running, which is what a migration or
# a missing-bundle report must act on.
supervisor_bundle_path() { case "$(platform)" in
    launchd) launchctl print "gui/$(id -u)/$LABEL" 2>/dev/null \
               | awk '/^\targuments = \{/{f=1; next} f && /\.mjs$/{bundle=$0; sub(/^[ \t]+/, "", bundle); print bundle; exit} /^\t\}/{f=0}' ;;
    systemd) systemctl --user show "$UNIT_NAME" -p ExecStart --value 2>/dev/null \
               | grep -o '[^ ]*\.mjs' | head -1 ;;
  esac
  return 0
}

# Which repository the loaded supervisor serves: one line, `this <path>`,
# `another <path>`, or `unknown`. `this` names the job's own working directory.
#
# A REPOSITORY, NOT A CHECKOUT. The estate is one per repository: its desks, its
# claims and its state home hang off the main checkout, whichever worktree the
# supervisor was started in, and `--start` fills the unit with the checkout it
# runs in. So the two directories are compared through their main checkouts
# (`plot_repo_root`), and a job whose directory is any worktree of this
# repository is `this` for every root. Comparing the job's directory with one
# checkout made `--status` (the worktree it ran in) and `--restart` and `--stop`
# (the main checkout) disagree about the same job.
#
# PHYSICAL PATHS ARE COMPARED, as `plot-boardctl.sh --status` does, so a
# checkout reached through a symlink is still this one. A directory that cannot
# be entered, or that is no checkout, is its own root: nothing proves it is this
# repository's, so it reads `another`.
#
# EMPTY IS `unknown`, NEVER `this`. An empty reading comes from a label launchd
# does not hold, a job in another user's domain, or a hand-written unit without
# the key. Reading any of them as *this repository* would invite an overwrite of
# a supervisor that is not this checkout's.
supervisor_checkout() { # $1=root to compare against, default $repo_root
  local served here there word root="${1:-$repo_root}"
  served=$(supervisor_workdir)
  [ -n "$served" ] || { echo unknown; return 0; }
  here=$(cd "$root" && plot_repo_root)
  there=$(cd "$served" 2>/dev/null && plot_repo_root) || there="$served"
  [ "$here" = "$there" ] && word=this || word=another
  printf '%s %s\n' "$word" "$served"
}

# ---------------------------------------------------------------------------
# Every Plot process on this machine
# ---------------------------------------------------------------------------
#
# `--status` above answers about ONE label. Measured 2026-09-29: it printed one
# healthy supervisor while 17 `plot-fleet-scan.sh` processes from five
# installations loaded the machine, spawned by BOARDS, and no reading showed
# them. This block finds supervisors, boards and top-level scans by PROCESS,
# never by label — `LABEL` accepts any string, so a label search misses
# `com.quatico.ewz.registryd` and still claims it looked.
#
# NOTHING READ FROM ANOTHER PROCESS REACHES A SHELL EVALUATOR. The snapshot
# holds every user's command lines. The domain rule emits candidate paths as
# data; bash tests each as a variable. No awk `system()`, no `eval`, no `sh -c`: measured
# 2026-09-30, `system("test -x \"" $0 "\"")` ran `$(touch …)`, backticks and
# `$(( $( ) ))` out of a stranger's argv. The `lsof` cwd and the cgroup line are
# handled the same way.

# `plot_processes_block` pipes `ps axww -o pid=,ppid=,uid=,args=` rows into
# `plot-fleetctl-start.mjs candidates`, which classifies them. It prints one
# `C<TAB>pid<TAB>ppid<TAB>uid<TAB>kind<TAB>argv0<TAB>path` line per candidate,
# where argv0 is `-` unless it holds a space (then the caller must find an
# executable regular file there), and one `S<TAB>pid` line per `systemd --user`
# process, which is the Linux subreaper an orphan reparents to. The rule is
# `processCandidates` in `rules/process-candidates.ts`, told the scan script's
# name by this script; it returns text and runs nothing. A bundle that cannot
# answer prints nothing, so the block is silent.

# The working directory of a pid, or empty for *cannot determine*. `$1` is the
# kernel (`uname -s`). An empty `lsof` answer is cannot-determine whatever its
# exit code: for another user's process it prints nothing and exits 1.
#
# `lsof` IS READ UNDER A DEADLINE AND NEVER WAITED FOR. Measured 2026-10-10:
# with another app running `lsof` storms, each call sat in uninterruptible
# kernel wait for minutes, so `--status` never ended and the board killed it.
# `read -t` stops reading at `lsof_until` (`$SECONDS`, set once per block) and
# leaves the call behind, because a signal cannot end a process in that wait.
# The left-behind pipeline holds no stream of this script's, so a caller that
# waits for stdout and stderr to close is not held either.
# Every call after the deadline is cannot-determine without asking, and so is
# a call for a pid whose `lsof` an earlier run left behind: a second one would
# only join the pile (80 stuck at once, 2026-10-10).
# `ps_args` is the block's one `ps axww -o args=` read, taken before the
# candidate loop: one read per block, not one per candidate pid.
process_cwd() { # $1=kernel $2=pid
  local cwd="" left=$(( ${lsof_until:-$((SECONDS + 2))} - SECONDS ))
  case "$1" in
    Darwin) [ "$left" -gt 0 ] && ! grep -qE "(^|/)lsof -a -p $2 -d cwd -Fn( |\$)" <<< "${ps_args:-}" && IFS= read -r -t "$left" cwd < <(exec 2>/dev/null </dev/null; lsof -a -p "$2" -d cwd -Fn | sed -n 's/^n//p') ;;
    Linux)  cwd=$(readlink "${PLOT_PROC_ROOT:-/proc}/$2/cwd" 2>/dev/null) ;;
  esac
  cwd=${cwd//$'\t'/?}
  printf '%s' "${cwd//$'\n'/?}"
}

# The second `--status` block: every Plot supervisor, board and top-level scan
# on this machine except the supervisor the first block names (`$1`, its pid,
# or empty). Prints NOTHING when every one serves this checkout and no scan is
# orphaned — a foreign installation serving this checkout is the normal shape
# of an adopting repository, so it is silent. Never prints a line starting
# with `summary:`, which is the board's contract.
#
# A SECOND MODE, for `--stop`'s first refusal: $2, a comparison root, prints
# its own header plus ready `PLOT_FLEET_LABEL=<label> plot-fleetctl.sh --stop`
# lines — one per supervisor row that serves THAT root, so a refused `--stop`
# can still point at the checkout(s) it may stop. A Linux row with a
# `unit <name>` label (no `launchctl`-style bare label) prints no command,
# because `PLOT_FLEET_LABEL` selects by label and a systemd unit name is not
# one. Prints "no supervisor serving this checkout was found" when the
# comparison root matches none.
plot_processes_block() { # $1=pid to skip, $2=comparison root for --stop's command-line mode
  local skip="${1:-}" cmd_root="${2:-}" kernel=$(uname -s 2>/dev/null) here tag pid ppid uid kind a0 path verified="" top rows=""
  local orph cwd serves inst full suffix label owner lc="" lc_read=0 line seg noisy=0 lsof_until=$((SECONDS + 2)) ps_args=$([ "$kernel" = Darwin ] && ps axww -o args= 2>/dev/null)
  here=$(cd "${cmd_root:-$repo_root}" && pwd -P)
  # A candidate path serves the checkout this call is ASKING ABOUT: `$here`
  # always, plus `$repo_root` too in the no-`cmd_root` (plain `--status`) mode,
  # where either spelling of this checkout is accepted.
  matches_cmd_root() { [ "$1" = "$here" ] || { [ -z "$cmd_root" ] && [ "$1" = "$repo_root" ]; }; }
  while IFS=$'\t' read -r tag pid ppid uid kind a0 path; do
    case "$tag" in
      S) verified+="S"$'\t'"$pid"$'\n' ;;
      C) if [ "$a0" != "-" ] && ! [[ -f "$a0" && -x "$a0" ]]; then continue; fi
         verified+="C"$'\t'"$pid"$'\t'"$ppid"$'\t'"$uid"$'\t'"$kind"$'\t'"$path"$'\n' ;;
    esac
  done < <(ps axww -o pid=,ppid=,uid=,args= 2>/dev/null | node "$script_dir/board/plot-fleetctl-start.mjs" candidates plot-fleet-scan.sh 2>/dev/null)
  [ -n "$verified" ] || return 0
  # A process is reported only where its parent is not of the same kind: that
  # folds a `node --watch` board's child and a scan's subshells. Orphaned is a
  # parent that exited — ppid 1, or the `systemd --user` subreaper.
  top=$(printf '%s' "$verified" | awk -F'\t' '
    $1 == "S" { sd[$2] = 1; next }
    { n++; P[n] = $2; PP[n] = $3; U[n] = $4; K[n] = $5; A[n] = $6; kind[$2] = $5 }
    END {
      for (i = 1; i <= n; i++) {
        if (kind[PP[i]] == K[i]) continue
        print K[i] "\t" P[i] "\t" ((PP[i] == 1 || (PP[i] in sd)) ? 1 : 0) "\t" U[i] "\t" A[i]
      }
    }')
  while IFS=$'\t' read -r kind pid orph uid path; do
    [ -n "$pid" ] || continue
    [ "$pid" = "$skip" ] && continue
    cwd=$(process_cwd "$kernel" "$pid")
    if [ -z "$cwd" ]; then
      owner=$(id -un "$uid" 2>/dev/null) || owner=$uid
      [ -n "$owner" ] || owner=$uid
      serves="cannot determine (owner $owner)"
    elif matches_cmd_root "$cwd"; then
      serves="THIS repository"
    else
      serves=$cwd
    fi
    case "$path" in
      /*) full=$path ;;
      *)  full=""; [ -n "$cwd" ] && full="$cwd/$path" ;;
    esac
    case "$kind" in
      board)      suffix=/skills/plot/scripts/board/board-server.mjs ;;
      supervisor) suffix=/skills/plot/scripts/board/plot-fleetd.mjs ;;
      *)          suffix=/skills/plot/scripts/plot-fleet-scan.sh ;;
    esac
    inst="cannot determine"
    old_suffix=/skills/plot/scripts/board/plot-registryd.mjs
    matched=""
    case "$full" in
      ?*"$suffix") matched=$suffix ;;
      # THE OLD SUFFIX IS KEPT INDEFINITELY: another, unrelated installation
      # may still run the old-named bundle forever (it has its own lifecycle,
      # not this checkout's to force), and `--status` must still name whose
      # checkout it is rather than reporting it as undetermined.
      ?*"$old_suffix") [ "$kind" = supervisor ] && matched=$old_suffix ;;
    esac
    if [ -n "$matched" ]; then
      full=${full%"$matched"}
      if matches_cmd_root "$full"; then
        inst="THIS repository"
      else
        case "$full" in
          "${HOME:-/nonexistent}"/*) inst="~${full#"$HOME"}" ;;
          *) inst=$full ;;
        esac
      fi
    fi
    label=""
    if [ "$kind" = supervisor ]; then
      case "$kernel" in
        Darwin)
          [ "$lc_read" = 1 ] || { lc=$(launchctl list 2>/dev/null); lc_read=1; }
          label=$(printf '%s\n' "$lc" | awk -F'\t' -v p="$pid" '$1 == p { print $3; exit }') ;;
        Linux)
          line=$(grep '^0::' "${PLOT_PROC_ROOT:-/proc}/$pid/cgroup" 2>/dev/null | head -1)
          seg=${line##*/}
          case "$seg" in *?.service) label="unit ${seg%.service}" ;; esac ;;
      esac
      label=${label//$'\t'/?}
    fi
    [ "$serves" = "THIS repository" ] || noisy=1
    [ "$kind" = scan ] && [ "$orph" = 1 ] && noisy=1
    rows+="$kind"$'\t'"$pid"$'\t'"$orph"$'\t'"$serves"$'\t'"$inst"$'\t'"$label"$'\n'
  done <<< "$top"
  if [ -n "$cmd_root" ]; then
    echo "  this checkout's own supervisor(s), if any, may still be stopped:"
    printf '%s' "$rows" | awk -F'\t' -v label="$LABEL" '$1 == "supervisor" && $4 == "THIS repository" { n++; if ($6 !~ /^unit /) print "    PLOT_FLEET_LABEL=" label " plot-fleetctl.sh --stop" } END { if (n == 0) print "  no supervisor serving this checkout was found" }'
    return 0
  fi
  [ "$noisy" = 1 ] || return 0
  printf '%s' "$rows" | node "$script_dir/board/plot-fleetctl-start.mjs" processes
}

# Seconds since the supervisor last wrote its log, or empty when there is no
# log or its mtime cannot be read. Empty is not zero: no reading is not a fresh
# tick. Evidence only — the staleness judgement is `rules/supervisor-reading.ts`.
# A supervisor process started before this change keeps writing `registryd.log`
# while `fleetd.log` sits empty or stale, so the log with the newer mtime is read.
#
# #1580, INVESTIGATED AND CLOSED WITH NO CODE CHANGE: does a freshly-created,
# empty `fleetd.log` read as a fresh tick? `[ -f "$log" ]` is true for a
# zero-byte file, so its real mtime is read and age comes back near zero —
# which answers "fresh" for a file with no tick in it yet.
#
# This is already correct rather than a gap, because of how `fleetd.log` is
# written (`process-log.ts`'s `processLog`): the file is opened with `O_APPEND`
# lazily, on the FIRST write, not at daemon start — so before any tick
# completes the path does not exist yet, and this function's own `[ -f ]`
# check answers empty (no reading), never "fresh". And a currently-live
# `fleetd.log` is never old content's empty husk either: rotation always
# `renameSync`s the previous file to `.1` before the new one is opened, so a
# zero-byte `fleetd.log` is always a BRAND-NEW file, and "age near zero" is
# simply true of it. There is no window in which an empty file carries a
# stale mtime from a prior incarnation.
tick_age_seconds() {
  local log touched old="$repo_root/.plot/logs/registryd.log"
  log="$repo_root/.plot/logs/fleetd.log"; if [ ! -f "$log" ] || [ "$old" -nt "$log" ]; then log="$old"; fi
  [ -f "$log" ] || return 0
  # GNU FIRST, AND THE ORDER IS THE WHOLE FIX. `-f` means `--format` on BSD and
  # `--file-system` on GNU, and BOTH EXIT 0 — measured 2026-09-25 on Alpine,
  # where `stat -f %m <file>` prints a filesystem report and succeeds, so a
  # `||` fallback never fires and `touched` becomes that report with the real
  # mtime appended. The arithmetic below then fails on a non-numeric operand
  # and the field vanishes. An exit code cannot separate these two `stat`s;
  # only asking GNU first can, because `-c` is unambiguous — BSD rejects it.
  touched=$(stat -c %Y "$log" 2>/dev/null || stat -f %m "$log" 2>/dev/null) || return 0
  [ -n "$touched" ] || return 0
  echo $(( $(date +%s) - touched ))
}

# ---------------------------------------------------------------------------
# The completion marker — did the LAST `--start` finish?
# ---------------------------------------------------------------------------
#
# A COMPLETION MARKER, NOT A LOCK FILE. A lock says *a run is in progress* and
# answers wrongly for a run that died: nothing removes it, so every later reader
# sees a run that is still going. The question here is *did the last run
# finish*, and for that ABSENCE IS THE SIGNAL — no timer, no heuristic, and
# nothing that has to tell a kill from a crash.
#
# `plot-estate-changed.sh` draws the same distinction: "a clock would answer
# 'was it recent?' when the question is 'did it change?'".
#
# The measured failure, 2026-09-09: `--start` fills the unit, verifies it,
# bootstraps, then cuts agent desks — and cutting desks is the slow part, one
# `git worktree add` each. A run interrupted there leaves unit present, launchd
# unaware, agents partly started. That state had no name, so `--status` printed
# `not loaded` and an operator read it as *never installed*.
#
# MACHINE-LOCAL, under `.plot/state/`, for `plot-boardctl.sh:83`'s reason: it
# records what one laptop did, and a checked-in copy would tell another clone
# that its fleet was started.
start_marker() { printf '%s' "$repo_root/.plot/state/fleet-start.done"; }

# THE STOP MARKER — did a person end the fleet with `--stop`? `--stop` writes it
# only after a confirmed unload, and `--start` removes it before it works, so a
# crash or an interrupted start never leaves one. Machine-local for the reason
# above.
stop_marker() { printf '%s' "$repo_root/.plot/state/fleet-stopped"; }

# Where the unit for this label WOULD live, per platform. Read rather than
# written: `--status` asks whether a file is there and must install nothing.
unit_target() {
  case "$(platform)" in
    launchd) printf '%s' "$HOME/Library/LaunchAgents/$LABEL.plist" ;;
    systemd) printf '%s' "$HOME/.config/systemd/user/$UNIT_NAME.service" ;;
  esac
}

# The init system's command that prints the job under `$LABEL`, for a refusal
# to name.
read_cmd() {
  case "$(platform)" in
    launchd) printf 'launchctl print gui/$(id -u)/%s' "$LABEL" ;;
    *)       printf 'systemctl --user show %s' "$UNIT_NAME" ;;
  esac
}

# Runs the command every 0.5 s while it succeeds, bounded by `--wait`. Returns
# 0 once it fails and 1 while it still succeeds at the bound.
poll_while() {
  local started=$SECONDS
  while [ $(( SECONDS - started )) -lt "$wait_bound" ]; do "$@" || return 0; sleep 0.5; done
  return 1
}

# Whether the agent at the desk $1 is running.
desk_running() { [ "$(plot_worker_state "$1" | cut -f1)" = running ]; }

# `--restart --agents`: one line per live agent, and a stop for each free loop.
# THIS READS FACTS AND ACTS; `agentDecision` decides. A fact that cannot be read
# is sent as unreadable and keeps the agent.
agents_pass() {
  local wt rd pid br out
  resolve_wt_root
  echo "agents:"
  for wt in "$wt_root"/"$wt_prefix"*; do
    rd=$(_plot_pid_readings "$wt"); pid=$(cut -f1 <<<"$rd"); br=$(git -C "$wt" branch --show-current 2>/dev/null)
    [ -d "$wt" ] && [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || continue
    out=$(node "$script_dir/board/plot-fleetctl-start.mjs" agents "$dry_run" "$(basename "$wt")" "$pid" "$(plot_worker_state "$wt" | cut -f1)" "$br" \
      "$(ls -d "$wt"/PLOT-BLOCKED* 2>/dev/null)" "$(git -C "$wt" status --porcelain >/dev/null 2>&1 && desk_dirt "$wt" | grep -c .)" \
      "$([ -z "$br" ] || "$script_dir/plot-host.sh" pr-state "$br" 2>/dev/null)" "$(cut -f2 <<<"$rd")" "$(cut -f3 <<<"$rd")" \
      "$(plot_pid_is_current "$pid" "$(cut -f2 <<<"$rd")" "$(cut -f3 <<<"$rd")" && echo yes || echo no)") || out="keep	  $(basename "$wt") (pid $pid)  kept — the decision could not be asked"
    printf '%s\n' "${out#*$'\t'}"
    [ "${out%%$'\t'*}" = stop ] && [ "$dry_run" = 0 ] || continue
    if [ -n "$br" ]; then "$script_dir/plot-dispatch.sh" --stop "$br" >/dev/null 2>&1 || { echo "    refused by plot-dispatch --stop — see: plot-dispatch.sh --stop $br"; continue; }; else kill "$pid"; fi
    poll_while desk_running "$wt" && echo "    stopped" || echo "    still running after ${wait_bound}s"
  done
}

# One line per desk whose agent process is alive, `  <desk> (pid <pid>)`, the
# same pid reading `agents_pass` takes. Prints nothing when no agent runs.
running_agents() {
  resolve_wt_root
  for wt in "$wt_root"/"$wt_prefix"*; do
    pid=$(_plot_pid_readings "$wt" | cut -f1)
    [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && printf '  %s (pid %s)\n' "$(basename "$wt")" "$pid"
  done
  return 0
}

# Unloads the job under `$LABEL`, then polls until the init system no longer
# holds the label, bounded by `--wait`. Returns 0 once the label is gone and 1
# while it is still loaded at the bound. Sets `unload_rc` to the unload
# command's own status, which a refusal names; the poll decides, because
# `bootout` can return before the label is released (see `--stop`).
unload_supervisor() {
  case "$(platform)" in
    launchd) launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null ;;
    systemd) systemctl --user disable --now "$UNIT_NAME" >/dev/null 2>&1 ;;
  esac
  unload_rc=$?
  poll_while supervisor_loaded
}

# A BUNDLE THAT CANNOT BE ASKED IS A BROKEN INSTALLATION. Prints the refusal
# that names the condition in $1, then the optional lines in $2 (`\n` escapes
# read), and returns 1.
broken_install() {
  printf "plot-fleetctl: %s\n%b  Every bundle is tracked in git, so this is a broken or partial installation of Plot.\n  Reinstall or update the Plot plugin. In a development checkout of Plot, run 'pnpm build:board'.\n" "$1" "${2:-}" >&2
  return 1
}

# THE ONE SHARED CALLER FOR EVERY VERB the bundle at `board/plot-old-label.mjs`
# answers: `retire`/`status` (the old-label migration, `$OLD_LABELS`)
# and `start`/`start-default`/`stop`/`serves` (this label's own job). $1 is the
# verb; $2 is the root to compare `supervisor_checkout` against, default
# `$repo_root` — `--stop` passes `plot_repo_root` instead (see below). Prints
# the bundle's word on stdout, or nothing when no job is loaded under `$LABEL`.
# A `start`/`start-default`/`stop` refusal's explanatory text is the bundle's
# OWN stderr write, passed through rather than suppressed — this caller only
# reads the word back. Returns 1 after naming the bundle when the rule cannot
# be asked at all — a failed call is never read as `proceed`.
old_label_action() {
  local rule="$script_dir/board/plot-old-label.mjs" verb="$1" root="${2:-$repo_root}"
  supervisor_loaded || return 0
  supervisor_checkout "$root" | node "$rule" "$verb" "$LABEL" "$(platform)" "$(read_cmd)" "$root" && return 0
  [ -f "$rule" ] || broken_install "no old-label rule at $rule" || return
  broken_install "the old-label rule at $rule gave no answer" "  node on PATH: $(command -v node || echo none)\n"
}

# TRUE WHEN THE VERB MUST NOT PROCEED — the one reading every caller that only
# needs a yes/no takes, with the same arguments as `old_label_action`. It is
# true both when the bundle answers `refuse` and when the bundle CANNOT BE
# ASKED, because a command substitution keeps only stdout: a broken install
# returns 1 with an empty stdout, and a bare `[ "$(old_label_action ...)" =
# refuse ]` reads that empty word as permission to act. Callers that need the
# word itself (`retire_old_label`) still read it off the assignment.
old_label_refuses() {
  local action
  action=$(old_label_action "$@") || return 0
  [ "$action" = refuse ]
}

# THE OLD DEFAULT LABELS, newest first, and only for the new default: a label an
# operator set is theirs and has no old label to migrate. `com.plot-pm.fleetd`
# was the default until the rename to `pm.plot.fleetd`, `com.plot-pm.registryd`
# before that. A label's unit name is `plot-` and its last word. systemd keys a
# unit by filename and both defaults are `plot-fleetd`, so there the old fleetd
# label IS the current unit and is not listed: it would read as a second supervisor.
OLD_LABELS=
[ "$LABEL" != pm.plot.fleetd ] || OLD_LABELS="com.plot-pm.fleetd com.plot-pm.registryd"
[ "$(platform)" != systemd ] || OLD_LABELS=${OLD_LABELS#com.plot-pm.fleetd }

# Retires a supervisor loaded under an old default label, for `--start`'s
# migration and for `--stop`. Only one serving THIS checkout is touched: it is
# unloaded through `unload_supervisor`, and its unit file and the start marker
# are removed only once the unload is confirmed. One serving another checkout is
# that checkout's and is left alone. A dry run names the step and changes
# nothing. Returns 1 after printing why when the old label is still loaded at
# the bound, when which checkout it serves cannot be read, or when the old-label
# rule cannot be asked.
retire_old_label() {
  for old in $OLD_LABELS; do (LABEL=$old UNIT_NAME=plot-${old##*.}; retire_one_old_label) || return 1; done
}
retire_one_old_label() {
  local action
  action=$(old_label_action retire) || return 1
  [ "$action" != refuse ] || { printf "plot-fleetctl: '%s' (the old default label) is loaded, and which checkout it serves cannot be determined\n  %s names no working directory for it, so it is left loaded and nothing runs beside it.\n  Read it: %s\n" "$LABEL" "$(platform)" "$(read_cmd)" >&2; return 1; }
  [ "$action" = unload-and-remove ] || return 0
  [ "$dry_run" = 0 ] || { echo "would migrate the old label '$LABEL' — it serves this repository: unload it, then remove its unit file"; return 0; }
  echo "plot-fleetctl: unloading the old label '$LABEL' — it serves this repository"
  unload_supervisor || { printf "plot-fleetctl: '%s' did NOT unload within %ss (the unload exited %s) — it is still loaded\n  Its unit file is kept, so two supervisors would serve one estate. Read it: %s\n" "$LABEL" "$wait_bound" "$unload_rc" "$(read_cmd)" >&2; return 1; }
  # THE STOP MARKER STAYS: `--stop` writes it for this label's unload before it
  # reaches this migration, and `--start` removes it itself.
  rm -f "$(unit_target)" "$(start_marker)"
  [ "$(platform)" != systemd ] || systemctl --user daemon-reload 2>/dev/null
  echo "  unloaded and removed"
}

# THE TWO READINGS, RESOLVED TOGETHER — which is what settles the fresh-clone
# case. `.plot/state/` is machine-local and gitignored, so a machine that never
# ran `--start` has no marker either; the marker ALONE cannot tell that machine
# from an interrupted one. The unit file separates them:
#
#   unit file   start marker   stop marker   state
#   absent      —              —             not-installed   → /plot-fleet --start
#   present     absent         absent        interrupted     → one launchctl bootstrap
#   present     present        absent        installed
#   present     absent         present       stopped         → /plot-fleet --start
#   loaded      —              —             running
#
# The stop marker is read before the start marker. The two never coexist:
# `--stop` removes the start marker where it writes the stop marker, and
# `--start` removes both before it works.
#
# LOADED IS TESTED FIRST and the marker is not consulted for it. A fleet that is
# running is running whatever the last run recorded — this machine's own
# supervisor was loaded on 2026-09-09 with no marker beside it, and a reading
# that took the marker as authoritative would have called a healthy fleet
# interrupted.
# THE LABEL AND THE PROCESS ARE TWO READINGS, and `fleet_install_state` takes
# both rather than asking for them, because the `--status` arm has already paid
# for them. Measured 2026-09-22 on this estate, twice in ninety minutes: the
# label was loaded, `launchctl list` printed `-` in its FIRST column — which is
# launchd saying *no pid* — and no `registryd.mjs` process existed. `--status`
# answered `running` on both occasions while dispatched slices sat unserved.
#
# A LOADED LABEL WITH NO PID IS ITS OWN STATE, not a variant of `running`.
# Accepting `running` beside `exit 1` would move the same contradiction one
# field deeper: a caller reading `install=running` while the command exits 1
# must decide which to believe, and that decision is the defect being removed.
#
# `KeepAlive: true` DOES restart the daemon — measured, `runs` counted
# 38 → 39 → 40 in about forty seconds. So this state is most often a throttled
# crash loop, and a crash-looping label reports `running` at every moment
# BETWEEN restarts, which is most of them. Waiting for a restart is not the
# repair; reporting the reading is.
#
# BOTH READINGS ARE OPTIONAL AND THIS PROBES WHEN IT IS NOT TOLD. `--status`
# has already paid for them and passes them in, honouring the budget its own
# comment states; `--stop`'s `state:` line and the test seam call it bare, and
# both must keep answering exactly what they answered before. A required
# parameter would have changed those two answers silently.
#
# @param $1 - `loaded`/`unloaded` where the caller already asked; omitted to probe
# @param $2 - the supervisor's pid where the caller already asked, or empty for none
fleet_install_state() {
  local loaded="${1-}" pid="${2-}"
  if [ -z "$loaded" ]; then
    if supervisor_loaded; then loaded=loaded; pid=$(supervisor_pid); else loaded=unloaded; fi
  fi
  if [ "$loaded" = "loaded" ]; then
    [ -n "$pid" ] && { echo running; return; }
    echo "loaded-not-running"
    return
  fi
  local unit word=interrupted
  unit=$(unit_target)
  if [ -n "$unit" ] && [ -f "$unit" ]; then
    [ -f "$(start_marker)" ] && word=installed
    [ -f "$(stop_marker)" ] && word=stopped
    echo "$word"
    return
  fi
  echo not-installed
}

# ---------------------------------------------------------------------------
# The fleet's worktrees — where --stop and --status learn which agents exist
# ---------------------------------------------------------------------------
#
# THE SAME RULE `plot-dispatch.sh` ASKS, because the two must enumerate the
# same population: a stop that missed a desk would report a fleet stopped while
# a worker kept writing to it. Both ask `deskRoot` through `plot-desk-root.sh`,
# for the MAIN checkout, and neither keeps a fallback default. The prefix is
# empty. A `plot-wt-*` desk an older dispatch made beside the repo is not under
# the desk root, so `--status` and `--stop` do not enumerate it; stop such a
# worker with `plot-dispatch --stop <branch>`, which asks `git worktree list`.
# shellcheck source=plot-desk-root.sh
. "$script_dir/plot-desk-root.sh"
# Asked only by the two verbs that enumerate desks, so the probes and their
# refusals answer first and a sourced test reaches them without a desk root.
resolve_wt_root() { # sets wt_root, wt_prefix; exits 3 when unaskable
  local main top
  main=$(plot_repo_root)
  wt_root=$(plot_desk_root "$main") && wt_root=$(cd -- "$wt_root" 2>/dev/null && pwd -P || printf %s "$wt_root") || { echo "plot-fleetctl: cannot resolve where the fleet's worktrees are — nothing was done." >&2; exit 3; }
  # A linked worktree that is neither the main checkout nor one of its desks
  # shares only the git directory; the estate named above is not its own (#1439).
  # THE ONE WORKTREE THAT IS: the one the loaded supervisor serves. A fleet
  # started there belongs to this estate, and the job's own directory is the
  # only proof. It is compared as a file (`-ef`), so a symlinked spelling still
  # matches, and an absent or empty reading is no file and matches nothing — a
  # path comparison would enter `cd ""`, which succeeds and stays put.
  top=$(cd -- "$(git rev-parse --show-toplevel 2>/dev/null)" 2>/dev/null && pwd -P) || top=""
  [ -z "$top" ] || [ "$top" = "$main" ] || [ "${top#"$wt_root"/}" != "$top" ] || [ "$top" -ef "$(supervisor_workdir)" ] || { echo "plot-fleetctl: run from $top, which is not part of the estate at $main (desks under $wt_root) — nothing was done." >&2; exit 3; }
  wt_prefix=""
}

# SOURCEABLE, so a test can take the probes and the fill without an init system.
# The same guard `plot-worker-loop.sh` uses, and for the same reason: the
# refusals are the thing worth asserting, and three of the four are decided
# before anything is written. Sourcing stops here; nothing below runs.
#
# CI IS `ubuntu-latest` ONLY, so the launchd arm can never be exercised there —
# and that is the arm a macOS operator uses. The fill and the parse ARE
# assertable on Linux, which is what this guard makes reachable.
if [ -n "${PLOT_FLEETCTL_SOURCED:-}" ]; then
  return 0 2>/dev/null
fi

mode=""
start_count=""
dry_run=0
agents=0
# THIRTY SECONDS, and it is a bound rather than a deadline. A worker signalled
# mid-prompt finishes the syscall it is in and exits; the two measured here took
# 2.1 s and 0.4 s. The bound exists for the one that does not, so a fleet stop
# ends in a fact rather than a stalled terminal.
wait_bound=30

while [ $# -gt 0 ]; do
  case "$1" in
    # Two DIFFERENT mode flags refuse; the same flag twice is one mode.
    # Only a bare number after --start is consumed, the same rule
    # `plot-dispatch.sh --start` applies, so `--start --dry-run` means what it reads as.
    --status|--once|--start|--stop|--restart)
              [ -z "$mode" ] || [ "$mode" = "${1#--}" ] || { echo "plot-fleetctl: --$mode and $1 are different modes; give one; nothing was done" >&2; exit 1; }
              mode=${1#--}
              case "$1:${2:-}" in
                --start:|--start:*[!0-9]*) ;;
                --start:*) start_count="$2"; shift ;;
              esac ;;
    --wait)   wait_bound="${2:?--wait needs a value}"
              case "$wait_bound" in
                ''|*[!0-9]*) echo "plot-fleetctl: --wait needs a number, got '$wait_bound'" >&2; exit 1 ;;
              esac
              shift ;;
    --dry-run) dry_run=1 ;;
    --agents) agents=1 ;;
    -h|--help) sed -n '2,/^# Output:/p' "$0"; exit 0 ;;
    *) echo "plot-fleetctl: unknown argument '$1'" >&2; exit 1 ;;
  esac
  shift
done

[ -n "$mode" ] || { echo "plot-fleetctl: one of --status, --once, --start, --restart, --stop is required" >&2; exit 1; }
[ "$dry_run" = 0 ] || [ "$mode" = start ] || [ "$mode" = restart ] || { echo "plot-fleetctl: --dry-run works with --start and --restart only, not --$mode; nothing was done" >&2; exit 1; }
[ "$agents" = 0 ] || [ "$mode" = restart ] || { echo "plot-fleetctl: --agents works with --restart only, not --$mode; nothing was done" >&2; exit 1; }

# ---------------------------------------------------------------------------
# --status: processes, not work
# ---------------------------------------------------------------------------
#
# WHAT IS RUNNING HERE, not what the estate holds — that is /plot-pulse's
# question, and the split is the one that separated the two commands. Nothing is
# started: a status that started what it was asked about could never report an
# absence.
if [ "$mode" = "status" ]; then
  plat=$(platform)
  echo "platform: $plat"
  # THE STATE IS CAPTURED ONCE PER ARM, NOT ASKED AGAIN ON THE SUMMARY LINE.
  # `fleet_install_state` opens with `supervisor_loaded`, so calling it a second
  # time to compose the summary would ask launchd twice per status — and the
  # board's whole reading is bounded at 5,000 ms against a measured 4726–9770 ms
  # with three agents. Each arm below already knows its own answer.
  #
  # `none` IS SET HERE AND NOWHERE ELSE, because the `none` arm returns before
  # `fleet_install_state`'s case ever runs: the state machine cannot name a
  # machine with no init system, and that is the state whose printed repair the
  # board gets wrong. `--start` refuses it by design at REFUSAL 3.
  install_state=none
  tick_age=$(tick_age_seconds)
  # BOTH READINGS, TAKEN ONCE. The label and the process are different facts and
  # the arm needs both in three places — the prose, the `install=` field and the
  # exit code — so each is asked for exactly once here. `supervisor_loaded` was
  # called four times in this arm, twice AFTER the message was printed, and the
  # last of those composed the exit code: a change to the prose alone printed
  # the right sentence and still exited 0.
  sup_loaded=1
  sup_pid=""
  old_note=""
  if [ "$plat" != "none" ]; then
    supervisor_loaded && sup_loaded=0
    # A JOB STILL UNDER THE OLD DEFAULT LABEL IS THIS FLEET'S SUPERVISOR when it
    # serves this checkout, so the reading below is taken from it and says so.
    for old in $OLD_LABELS; do
      [ "$sup_loaded" = 0 ] || case "$(LABEL=$old UNIT_NAME=plot-${old##*.} old_label_action status)" in
        note) LABEL=$old UNIT_NAME=plot-${old##*.} sup_loaded=0 old_note="  under the old label; /plot-fleet --start migrates it" ;;
      esac
    done
    [ "$sup_loaded" = 0 ] && sup_pid=$(supervisor_pid)
  fi
  if [ "$plat" = "none" ]; then
    echo "supervisor: no init system here — neither launchd nor systemd"
  elif [ "$sup_loaded" = 0 ] && [ -n "$sup_pid" ]; then
    install_state=running
    echo "supervisor: running (pid $sup_pid) — $LABEL"
    [ -z "$old_note" ] || echo "$old_note"
    old_label_action serves
    # A pid is not a tick: measured 2026-09-23, this arm printed `running`
    # over a 25-hour-old log. The age is evidence and the state word stays.
    [ -z "$tick_age" ] || echo "  last tick: ${tick_age}s ago (a busy tick writes at most every 60 s)"
    # THE RUNNING PROCESS ALREADY HOLDS THE OLD FILE OPEN, so a bundle removed
    # out from under it is invisible to the pid check above — the process does
    # not notice until it next restarts and the file is gone. Named here rather
    # than repaired: the fix is a rebuild or reinstall, a person's call. The
    # spawn-contract line below cannot name it: its drift reading needs a hash
    # of the bundle, and a removed file has none.
    bundle=$(supervisor_bundle_path)
    node "$script_dir/board/plot-plugin-install.mjs" --stale-unit "$bundle" "$(plot_repo_root)" "${PLOT_PLUGIN_ROOT:-}" 2>/dev/null
    [ -n "$bundle" ] && [ ! -f "$bundle" ] && printf '  BUNDLE MISSING: %s no longer exists — the loaded unit still names it\n    Rebuild it, or reinstall: /plot-fleet --stop, then /plot-fleet --start\n' "$bundle"
    # `plot-ask.mjs spawner` (#2728, docs/plans/2026-10-26-a-board-or-fleetd-
    # older-than.md) reads `fleetd-start.json`, compares it against the gate's
    # own answer through `spawnerStatus`, and hashes the bundle fresh — so a
    # rebuilt bundle shows up as drift and a stale spawn contract as `stale:`.
    # The bundle prints the finished lines; a missing `plot-ask.mjs` prints
    # nothing. REPORT ONLY: nothing below restarts, reloads or repairs anything.
    PLOT_REPO_ROOT="$repo_root" node "$script_dir/board/plot-ask.mjs" spawner "$sup_pid" --lines 2>/dev/null
  elif [ "$sup_loaded" = 0 ]; then
    # THE LABEL IS HELD AND NOTHING IS BEHIND IT. Measured twice in ninety
    # minutes on 2026-09-22: `--status` said `running`, no `registryd.mjs`
    # process existed, and `launchctl list` showed the label with `-` in its
    # first column — launchd's own way of saying *no pid*. An operator was told
    # the fleet was healthy while dispatched slices sat unserved.
    #
    # THE TWO READINGS PRINT ON SEPARATE LINES rather than folding into one
    # verdict. That is what `plot-boardctl.sh --status` does and it is the only
    # part of that precedent which applies: its two-facts-must-agree rule
    # belongs to `--stop`, where a wrong guess kills a process.
    install_state="loaded-not-running"
    printf 'supervisor: LOADED, NOT RUNNING (%s) — %s holds the label and no process is behind it\n  label:   loaded\n  process: absent\n' "$LABEL" "$(platform)"
    [ -z "$old_note" ] || echo "$old_note"
    old_label_action serves
    # THE TICK AGE IS EVIDENCE AND NEVER THE VERDICT. A log's mtime says when
    # the daemon last wrote, and a healthy supervisor between ticks has not
    # written for up to 60 s — so a reader gets the number and this derives
    # nothing from it.
    [ -z "$tick_age" ] || echo "  last tick: ${tick_age}s ago (a busy tick writes at most every 60 s)"
    # A LOADED UNIT IS STALE WITH NO PROCESS BEHIND IT TOO: after `/plugin
    # update` removes the old cache directory, the job it names exits at once.
    node "$script_dir/board/plot-plugin-install.mjs" --stale-unit "$(supervisor_bundle_path)" "$(plot_repo_root)" "${PLOT_PLUGIN_ROOT:-}" 2>/dev/null
    printf '  Most often a crash loop: KeepAlive restarts it and it exits again, so the label stays held.\n  Read why before restarting: %s (startup and crash output: fleetd.err, or the journal under systemd)\n  then repair it: /plot-fleet --stop, then /plot-fleet --start\n' "$repo_root/.plot/logs/fleetd.log"
  else
    # THREE STATES WHERE THERE WERE TWO, AND THE REPAIR IS PRINTED. The two
    # failures read identically to a person and cost differently: an operator
    # who reads *not loaded* and runs `--start` on a machine whose unit is
    # already filled pays for the wrong repair, and on one already running
    # agents may add more. Measured 2026-09-09 — the fleet was stopped for
    # hours, `launchctl list` showed no job, the plist sat on disk correct at
    # 5344 bytes, and one `launchctl bootstrap` restored it.
    #
    # THE EXIT CODE AND THE `summary:` LINE ARE UNCHANGED. Both are the board's
    # contract (`rules/supervisor-reading.ts`: 0 loaded, 1 not, the summary line
    # proving the code was the script's), so this widens the PROSE and nothing a
    # machine reads. What renders the third state on the board belongs to
    # `bug/the-board-says-the-fleet-is-stopped`.
    install_state=$(fleet_install_state unloaded)
    case "$install_state" in
      interrupted)
        unit=$(unit_target)
        echo "supervisor: NOT LOADED ($LABEL) — the unit is installed and launchd does not know it"
        echo "  A --start filled this unit and did not finish. Tell launchd about it:"
        case "$plat" in
          launchd) echo "    launchctl bootstrap gui/\$(id -u) $unit" ;;
          systemd) echo "    systemctl --user enable --now $UNIT_NAME" ;;
        esac
        echo "  Nothing needs re-cutting: /plot-fleet --start also does this, and starts agents too."
        ;;
      # THE ONE THAT LIED, and it lied about the machine rather than the fleet.
      # `installed` means the unit is on disk AND the last `--start` recorded
      # that it finished — `--stop` removes that marker only after a successful
      # unload (see the `--stop` arm below). So this state is reached exactly
      # when a completed start was followed by the supervisor dying or being
      # booted out ON ITS OWN: a crash, a logout, an OS update.
      #
      # It read *not installed — no unit on this machine*, which is false about
      # the machine and hides an unexplained death. An operator told the unit is
      # absent does not open the supervisor's log, and a supervisor that crashed
      # once will crash again after `--start`. The log is named here for that
      # reason: the repair is the same command, the DIAGNOSIS is what differs.
      installed)
        printf 'supervisor: STOPPED (%s) — a --start finished here and the supervisor is gone since\n  Nothing unloaded it: --stop clears this marker only after a clean unload.\n  So it died on its own — a crash, a logout, or an OS update.\n  Read why before restarting: .plot/logs/fleetd.log (startup and crash output: fleetd.err, or the journal under systemd)\n  then start it: /plot-fleet --start\n' "$LABEL"
        ;;
      stopped)
        printf 'supervisor: stopped (%s) — /plot-fleet --stop ended this fleet\n  start it: /plot-fleet --start\n' "$LABEL"
        ;;
      *)
        printf 'supervisor: not installed (%s) — no unit on this machine\n  start it: /plot-fleet --start\n' "$LABEL"
        ;;
    esac
  fi

  resolve_wt_root
  n_run=0 n_other=0
  # THE BOARD'S STATE OF EACH DESK, asked once for all of them through the
  # bundle, so a desk the two readers see differently prints both and
  # `differs`. A missing bundle prints no board state.
  board_states=$(PLOT_REPO_ROOT="$repo_root" node "$script_dir/board/plot-ask.mjs" desk-states "$wt_root"/"$wt_prefix"* 2>/dev/null)
  # HOW LONG QUIET is the domain's newest live signal (`deskQuietSeconds`), the
  # board's reading. An empty field or a failed call prints no quiet, never 0.
  desk_quiet=$(PLOT_REPO_ROOT="$repo_root" node "$script_dir/board/plot-ask.mjs" desk-quiet "$wt_root"/"$wt_prefix"* 2>/dev/null) || desk_quiet=""
  for wt in "$wt_root"/"$wt_prefix"*; do
    [ -d "$wt" ] || continue
    # A DETACHED DESK IS NAMED RATHER THAN BLANK. `--start` cuts a free agent's
    # desk detached at origin/<main>, so an empty branch here is the normal
    # state of an agent holding no slice — not a broken reading.
    br=$(git -C "$wt" branch --show-current 2>/dev/null)
    [ -n "$br" ] || br="(detached) $(basename "$wt")"
    row=$(plot_worker_state "$wt")
    st=$(printf '%s' "$row" | cut -f1)
    pid=$(printf '%s' "$row" | cut -f2)
    board=$(printf '%s\n' "$board_states" | awk -F '\t' -v w="$wt" -v s="$st" '$1 == w { printf "  board: %s%s", $2, ($2 == s ? "" : " (differs)") }')
    if [ "$st" = "running" ]; then
      n_run=$((n_run + 1))
      quiet=$(printf '%s\n' "$desk_quiet" | awk -F '\t' -v w="$wt" '$1 == w && $2 ~ /^[0-9]+$/ { printf " — quiet %ss", $2 }')
      # A WAITING AGENT IS NAMED AS WAITING, because `quiet 2400s` on a worker
      # that is doing exactly what it should reads as a worker that stopped.
      # The loop writes `.plot-worker.limited` while it waits out a usage
      # limit; the reset is the first field and the same instant as ISO text is
      # the second, so this compares integers and prints the text.
      #
      # ONLY WHILE THE RESET IS AHEAD OF NOW. A record outliving its reset —
      # a worker SIGKILLed mid-wait, which leaves no trap to remove it — would
      # otherwise report a wait nothing is serving, for as long as the desk
      # stands. A past reset falls through to the quiet reading, which is the
      # honest one for a process that should have resumed and did not.
      if [ -r "$wt/.plot-worker.limited" ]; then
        lim_reset=$(cut -f1 < "$wt/.plot-worker.limited" 2>/dev/null | head -n1)
        lim_iso=$(cut -f2 < "$wt/.plot-worker.limited" 2>/dev/null | head -n1)
        # `${lim_reset##*[!0-9]*}` is empty for an empty or non-numeric reset.
        [ -n "${lim_reset##*[!0-9]*}" ] && [ "$lim_reset" -gt "$(date +%s)" ] && quiet=" — waiting on a usage limit until $lim_iso"
      fi
      echo "  $br  running (pid $pid)$quiet$board"
    else
      n_other=$((n_other + 1))
      # A DEAD WORKER ON A MERGED BRANCH prints the bundle's third field,
      # `merged (PR #N)`, in place of its worker word: nothing is left to restart.
      printf '%s\n' "$board_states" | awk -F '\t' -v w="$wt" -v l="  $br  $st${pid:+ (pid $pid)}$board" -v m="  $br  " -v b="$board" '$1 == w && $3 != "" { l = m $3 b } END { print l }'
    fi
  done
  [ $((n_run + n_other)) -gt 0 ] || echo "  (no fleet worktrees under $wt_root)"
  # ON THIS LINE AND NOT BESIDE IT. The board tests for this line's PRESENCE to
  # decide `summarised` (`server/supervisor-reading.ts`, a substring test on
  # `summary:`), and that is what separates a script that finished from one
  # killed at a bounded wait. A field on its own line would be absent from
  # exactly the runs that most need explaining, and would weaken the
  # `unknown`/`down` split the whole rule exists for. An appended `key=value`
  # cannot break a substring test.
  #
  # THE EXIT CODE IS UNCHANGED — 0 loaded, 1 not. `supervisorState` gates on
  # exactly those two and answers `unknown` for everything else, so encoding the
  # state in the code would render `unknown` from every machine in the new
  # state. The state travels as a field precisely so the code does not have to.
  # BOTH FIELDS READ THE CAPTURE, and `supervisor=` follows the PROCESS rather
  # than the label. A loaded label with nothing behind it is not `up`: the
  # question a caller asks is *can I rely on it*, and there the answer is no.
  sup_word=down
  [ "$install_state" = running ] && sup_word=up
  # `tick_age=` ONLY IN THE RUNNING ARM, and only where a log exists. The board
  # reads an absent field as no reading, so a missing log never becomes 0.
  tick_field=""
  [ "$install_state" != running ] || [ -z "$tick_age" ] || tick_field=" tick_age=$tick_age"
  # THE CONTROLS IN FORCE, BEFORE `summary:` AND NEVER ON IT (#3838): the
  # switches and the cap through the store's reader, `(config)` on a switch the
  # file does not hold, and the file's path. The bundle exits 0 on every reading.
  node "$script_dir/board/plot-fleet-controls.mjs" "$repo_root"
  echo "summary: agents_running=$n_run agents_other=$n_other supervisor=$sup_word install=$install_state$tick_field"
  # EVERY PLOT PROCESS ON THE MACHINE, AFTER THE SUMMARY AND NEVER BEFORE IT.
  # The board reads the first `summary:` line; this block changes neither that
  # line nor the exit code below. It prints under every platform arm, `none`
  # included, because a board runs on a host with no init system.
  skip_pid=""
  [ "$install_state" = running ] && skip_pid=$sup_pid
  plot_processes_block "$skip_pid"
  # THE EXIT CODE COMES FROM THE CAPTURE, NEVER FROM A FRESH PROBE. This line
  # read `supervisor_loaded; exit $?` — a fourth call to the init system that
  # recomputed the verdict from the label alone, so a loaded-but-dead
  # supervisor printed the truth and still exited 0. The code a board branches
  # on was decided after the message and disagreed with it.
  #
  # THE CODE STAYS 0/1 AND DOES NOT CARRY THE NEW STATE. `supervisorState`
  # gates on exactly those two and answers `unknown` for everything else, so a
  # third code would render *could not ask* from precisely the machines that
  # most need an alarm. The state travels in `install=`.
  [ "$install_state" = running ] && exit 0
  exit 1
fi

# ---------------------------------------------------------------------------
# --once: the gate
# ---------------------------------------------------------------------------
if [ "$mode" = "once" ]; then
  [ -f "$fleetd" ] || broken_install "no supervisor artifact at $fleetd" || exit 1
  exec node "$fleetd" --once
fi

# ---------------------------------------------------------------------------
# --start: probe, fill, load, then the agents
# ---------------------------------------------------------------------------
if [ "$mode" = "start" ] || [ "$mode" = "restart" ]; then
  # THE UNIT NAMES THE APPLICABLE INSTALL, not the copy that ran `--start`
  # (`unitFleetd`, `rules/plugin-install.ts`): a start from an older cached
  # version otherwise keeps launching it after `/plugin update`. Every word but
  # `installed` keeps this copy's bundle, and the line names the word.
  IFS=$'\t' read -r plugin_word unit_fleetd < <(node "$script_dir/board/plot-plugin-install.mjs" --fleetd "$script_dir" "$(plot_repo_root)" "${PLOT_PLUGIN_ROOT:-}" 2>/dev/null)
  fleetd=${unit_fleetd:-$fleetd}
  echo "fleetd: $fleetd (registry ${plugin_word:-unread})"

  # REFUSAL 1 — nothing to start.
  [ -f "$fleetd" ] || broken_install "no supervisor artifact at $fleetd" '  The unit would name a file that does not exist.\n' || exit 1

  # REFUSAL 2 — the wrong node. The unit bakes this path in permanently.
  node_bin=$(command -v node) || {
    echo "plot-fleetctl: no node on PATH — the unit needs an absolute path to it" >&2
    exit 1
  }
  # AN ABSENT PIN REFUSES. `.nvmrc` is tracked in Plot's repository and ships
  # in the plugin, so its absence is a broken installation — and reading it as
  # "no pin" is exactly how this refusal went silent in every consumer.
  want=$(pinned_major)
  if [ -z "$want" ]; then
    printf "plot-fleetctl: cannot read Plot's node pin at %s\n  The unit bakes '%s' in permanently, and without the pin nothing checks it.\n  Plot tracks .nvmrc in git, so this is a broken or partial installation of Plot.\n  Reinstall or update the Plot plugin, then run this again.\n" "$plot_nvmrc" "$node_bin" >&2
    exit 1
  fi
  have=$(node --version 2>/dev/null) || have=""; have=${have#v}; have=${have%%.*}
  if [ "$have" != "$want" ]; then
    printf "plot-fleetctl: node on PATH is %s, Plot pins %s (%s)\n  The unit bakes '%s' in permanently, so a wrong one here is a\n  daemon that keeps failing after you have moved on.\n  Fix it: put node %s first on PATH (with nvm: nvm install %s && nvm use %s),\n  then run this again.\n" "${have:-unreadable}" "$want" "$plot_nvmrc" "$node_bin" "$want" "$want" "$want" >&2
    exit 1
  fi

  # REFUSAL 2b — no harness. The unit bakes the directory in permanently.
  #
  # THE DIRECTORY TRAVELS ON `PATH`, NOT AS `PLOT_HARNESS`. `plot-dispatch.sh`
  # exports `PLOT_HARNESS="$launch_harness"` on every launch, and that is empty
  # unless a charter names a harness — so a value the unit set there is
  # overwritten before the worker prompt reads it, and the prompt falls back to
  # a bare `command -v claude`. `PATH` reaches the worker unchanged, so putting
  # the resolved directory first makes that lookup answer this binary.
  #
  # THE EXIT CODE DECIDES, NOT THE OUTPUT. `command -v` exits non-zero and
  # prints nothing for a missing name. It prints a bare word for a builtin or a
  # function, which names no directory, so a non-absolute answer refuses too.
  # THE DECISION IS THE DOMAIN'S (`startProbeRefusal`, through
  # `plot-fleetctl-start.mjs probe`): a harness that does not resolve to an
  # absolute path refuses; so does another executable of the harness's name in
  # node's directory, because the unit puts that directory first; and so does
  # REFUSAL 3, no init system to hand the daemon to. A bundle that cannot run
  # exits non-zero and refuses too.
  harness_name=${PLOT_HARNESS:-claude}
  harness_bin=$(command -v "$harness_name") || harness_bin=""
  plat=$(platform)
  node "$script_dir/board/plot-fleetctl-start.mjs" probe "$harness_name" "$harness_bin" "${PLOT_HARNESS:-}" "$node_bin" "$plat" "$fleetd" || exit 1
  harness_dir=$(dirname "$harness_bin")

  # THE OLD DEFAULT LABELS ARE MIGRATED, NOT ORPHANED, and only on the new
  # default's own `--start` — a custom label never reaches this branch. A unit
  # still loaded under `com.plot-pm.fleetd` or `com.plot-pm.registryd` and serving THIS checkout is the
  # same fleet under its old name. One whose checkout cannot be read is refused,
  # as refusal 4 refuses it, because installing beside it may run two
  # supervisors over one estate.
  # `--restart` retires nothing: it reloads the unit that is loaded.
  [ "$mode" = restart ] || retire_old_label || exit 1

  # REFUSAL 4 — the label is taken. launchd keys a job by LABEL, so loading a
  # second repository's unit over the first supervises the wrong estate without
  # saying anything.
  #
  # THE REFUSAL NAMES WHOSE SUPERVISOR HOLDS THE LABEL, and it refuses on all
  # three answers. Only the text differs; nothing is unloaded or written.
  #
  # THE DEFAULT LABEL IS CHECKED TOO, when a configured `Fleet label` resolved
  # `$LABEL` away from it. A checkout that declared the key but still has a
  # supervisor loaded under the default — e.g. right after the key was added
  # but before anything unloaded that unit — is invisible to a check that only
  # asks about `$LABEL`: `--start` would load a SECOND supervisor, and two
  # supervisors would watch one estate's queue concurrently. The default label
  # is asked in a subshell that sets `$LABEL` and `$UNIT_NAME` to the default,
  # because every `supervisor_*` function reads those globals rather than
  # taking a parameter — the same shadowing `retire_old_label` uses for the
  # old default.
  #
  # ONLY `this <dir>` REFUSES for the default label. A default-label
  # supervisor serving another checkout, or one whose checkout cannot be read,
  # does not block this checkout's own label. Both ask the bundle through
  # `old_label_refuses`, which prints the refusal text itself (on stderr) —
  # this arm only reads the verdict back.
  # A BUNDLE THAT CANNOT BE ASKED REFUSES TOO — `old_label_refuses` is true on
  # a broken install as well as on a `refuse` word, so neither arm can load a
  # second supervisor over this estate on an empty answer.
  # `--restart` asks with the `stop` verb: `start` refuses a unit that is loaded
  # whatever it serves, and a restart's unit is loaded by definition. `stop`
  # proceeds for `this` and refuses `another` and `unknown`.
  # A LOADED UNIT OF THIS CHECKOUT THAT NAMES ANOTHER BUNDLE THAN THE INSTALL'S
  # IS RELOADED, the way the old label is migrated above: decided here, unloaded
  # after the write probe, then filled and loaded below. `--status` names such a
  # unit as STALE. `unitReload` decides, in `rules/plugin-install.ts`: only an
  # `installed` answer reloads, because every other word fills this copy's own
  # bundle, which may be older than the loaded one or a desk's; and it refuses
  # while an agent runs, because the unload is `launchctl bootout` or
  # `systemctl --user disable --now`, which stop every agent the supervisor
  # started (see `--restart` below). It prints 1 for a reload and 0 otherwise,
  # and exits 4 on the refusal; a missing or failed bundle reloads nothing.
  if [ "$mode" = start ] && ! old_label_refuses stop "$(plot_repo_root)" 2>/dev/null; then
    reloading=$(running_agents | node "$script_dir/board/plot-plugin-install.mjs" --reload "$(supervisor_bundle_path)" "$(plot_repo_root)" "${PLOT_PLUGIN_ROOT:-}" "$LABEL") || [ "$?" -ne 4 ] || exit 1
  fi
  [ "${reloading:-0}" = 1 ] || ! old_label_refuses "${mode/restart/stop}" "$(plot_repo_root)" || exit 1
  [ "$LABEL" = pm.plot.fleetd ] || [ "$LABEL:$(platform)" = com.plot-pm.fleetd:systemd ] || for old in pm.plot.fleetd com.plot-pm.fleetd; do [ "$old" = "$LABEL" ] || ! LABEL=$old UNIT_NAME=plot-${old##*.} old_label_refuses start-default || exit 1; done

  # REFUSAL 5 — the worker command cannot write. One `-p` run of the project's
  # prompt file in a scratch desk, through `plot-write-probe.mjs`
  # (packages/domain's `writeProbeShell`, behind the `WriteProbe` port — the
  # layering rule keeps this script a thin call-out). A worker handed a claim
  # under the same command would meet the same refusal, so this runs BEFORE
  # `launchctl bootstrap`: a refused probe leaves no unit loaded and pushes no
  # ref. Absent is not false — `plot-write-probe.mjs` exits 0 for an
  # unanswerable probe the same as for an observed yes, so a probe that could
  # not run never blocks a start it did not actually test. An empty or `none`
  # Worker command starts nothing and is not probed (`writeProbeNeeded`); a
  # stale print block proceeds and names its fix (`writeProbeOutcome`).
  #
  # `--restart` refuses an unloaded unit here, after the refusals it shares
  # with `--start` and before the probe, and a dry run stops here with the
  # unit, the pid and the commit (`restartPlan`).
  # THE COMMIT IS THE UNIT'S BUNDLE CHECKOUT'S, read from the loaded job's argv
  # rather than `$repo_root` or `$plot_root` (#3367). The ceiling stops git at
  # the checkout's parent, so a plugin directory with no `.git` answers empty
  # and the report prints `unknown`; the trailing `/.` keeps an unread bundle
  # path from naming the current directory.
  unit_bundle=$(supervisor_bundle_path)
  [ "$mode" = start ] || node "$script_dir/board/plot-fleetctl-start.mjs" restart "$LABEL" "$plat" "$(supervisor_loaded && echo loaded)" "$(supervisor_pid)" "$(GIT_CEILING_DIRECTORIES="${unit_bundle%/*/skills/plot/scripts/board/*}" git -C "${unit_bundle%/skills/plot/scripts/board/*}/." rev-parse --short HEAD 2>/dev/null)" "$dry_run" "$agents" "${PLOT_UNATTENDED:-0}" || exit 1
  # THE CONTROLS IN FORCE, BEFORE THE PROBE AND THE LOAD (#3838), for a start,
  # a restart and either dry run: an operator reads whether the fleet will
  # dispatch before it can. `--status` prints the same line.
  node "$script_dir/board/plot-fleet-controls.mjs" "$repo_root"
  [ "$mode" = start ] || [ "$dry_run" = 0 ] || { [ "$agents" = 0 ] || agents_pass; exit 0; }
  if [ "$dry_run" = 1 ]; then
    printf "state: %s\nwould fill and load %s (%s)\n  node:      %s (major %s, pinned %s)\n  harness:   %s (on the unit's PATH after node's directory: %s)\n  fleetd:    %s\n  repo:      %s\nwould probe: node %s/board/plot-write-probe.mjs '%s'\nwould then start agents: plot-dispatch.sh --start %s\n" "$(fleet_install_state)" "$LABEL" "$plat" "$node_bin" "$have" "$want" "$harness_bin" "$harness_dir" "$fleetd" "$repo_root" "$script_dir" "$("$script_dir/plot-config.sh" get "Worker command" "" 2>/dev/null)" "${start_count:-(default)}"
    exit 0
  fi

  PLOT_REPO_ROOT="$repo_root" node "$script_dir/board/plot-write-probe.mjs" "$("$script_dir/plot-config.sh" get "Worker command" "" 2>/dev/null)" || exit 1

  # THE STALE UNIT IS UNLOADED AFTER EVERY REFUSAL, so a refused start leaves
  # the loaded supervisor running.
  [ "${reloading:-0}" = 0 ] || unload_supervisor || { printf "plot-fleetctl: '%s' did NOT unload within %ss (the unload exited %s)\n" "$LABEL" "$wait_bound" "$unload_rc" >&2; exit 1; }

  # THE RELOAD SIGNALS THE SUPERVISOR ALONE. `reloadCommand` names `kickstart
  # -k` or `systemctl --user restart`, which leave every agent running, where
  # `bootout` killed them. It returns before the new process holds a pid, so
  # the pid is polled, bounded by `--wait`, and `restartReport` decides.
  if [ "$mode" = restart ]; then
    old_pid=$(supervisor_pid)
    reload=$(node "$script_dir/board/plot-fleetctl-start.mjs" reload "$LABEL" "$plat" "$UNIT_NAME") || exit 1
    # A failed reload is reported with its own exit code, and no pid is polled. `$?` expands before `$(read_cmd)` runs.
    # shellcheck disable=SC2086 # the command's words, split on purpose
    $reload || exec node "$script_dir/board/plot-fleetctl-start.mjs" reload-failed "$LABEL" "$?" "$reload" "$(read_cmd)"
    pid_unchanged() { new_pid=$(supervisor_pid); [ "${new_pid:-$old_pid}" = "$old_pid" ]; }
    poll_while pid_unchanged
    node "$script_dir/board/plot-fleetctl-start.mjs" restarted "$LABEL" "$old_pid" "$new_pid" "$(GIT_CEILING_DIRECTORIES="${unit_bundle%/*/skills/plot/scripts/board/*}" git -C "${unit_bundle%/skills/plot/scripts/board/*}/." rev-parse --short HEAD 2>/dev/null)" "$wait_bound" "$(read_cmd)" || exit 1
    [ "$agents" = 0 ] || agents_pass
    exit 0
  fi

  mkdir -p "$repo_root/.plot/logs" "$repo_root/.plot/state"

  # THE MARKER IS CLEARED BEFORE THE WORK, NOT AFTER IT. It records that a run
  # FINISHED, so one left over from a previous run would survive this run's
  # interruption and report the very state this exists to catch. The stop
  # marker goes with it. Between here and the write at the end, every reading
  # is `interrupted` — which is the truth for exactly that window.
  rm -f "$(start_marker)" "$(stop_marker)"

  case "$plat" in
    launchd)
      template="$UNIT_DIR/pm.plot.fleetd.plist"
      target="$HOME/Library/LaunchAgents/$LABEL.plist"
      mkdir -p "$HOME/Library/LaunchAgents"
      ;;
    systemd)
      template="$UNIT_DIR/plot-fleetd.service"
      target="$HOME/.config/systemd/user/$UNIT_NAME.service"
      mkdir -p "$HOME/.config/systemd/user"
      ;;
  esac
  [ -f "$template" ] || { echo "plot-fleetctl: no unit template at $template" >&2; exit 1; }

  # THE LABEL IS FILLED, not only the filename. launchd keys a job by the
  # `Label` inside the plist, so an override that renamed the file alone loaded
  # under the default label (#1051). The systemd unit carries no label and the
  # expression finds nothing there.
  #
  # THE PINNED NODE'S DIRECTORY GOES FIRST ON THE UNIT'S PATH, before the
  # harness directory. The daemon runs `$node_bin`, and every child it starts
  # (the worker loop, pnpm, `node --test`) resolves `node` on this PATH, so a
  # directory ahead of it with another node major (/opt/homebrew/bin, a shim
  # directory) runs the agents on that major. A later copy of the directory in
  # the template's fixed list is removed, and so is the harness entry when the
  # harness lives in the same directory.
  # A DIRECTORY IS ESCAPED BEFORE IT REACHES `sed`: `|` is the delimiter here, `&` and `\` are
  # special in the replacement, `.[]*^$` are special in the pattern, and systemd reads `%` as a specifier, so it doubles.
  pct='%'; [ "$plat" = systemd ] && pct='%%'; esc() { printf '%s' "$1" | sed -e 's/[][\\|&.*^$]/\\&/g' -e "s/%/$pct/g"; }
  node_dir=$(dirname "$node_bin"); [ "$harness_dir" = "$node_dir" ] && harness_dir=""; nd=$(esc "$node_dir"); hd=$(esc "$harness_dir"); nb=$(esc "$node_bin"); rr=$(esc "$repo_root"); fd=$(esc "$fleetd")
  sed -e "s|__LABEL__|$LABEL|g" -e "s|__REPO_ROOT__|$rr|g" -e "s|__NODE__|$nb|g" -e "s|__FLEETD__|$fd|g" \
      -e "/__NODE_DIR__/s|:$nd:|:|g" -e "s|__NODE_DIR__:__HARNESS_DIR__:|$nd:${hd:+$hd:}|g" \
      "$template" > "$target" || { echo "plot-fleetctl: could not write $target" >&2; exit 1; }

  # THE FILL IS VERIFIED, not assumed. A placeholder that survived would install
  # a unit that fails at load with a path nobody typed — the failure the two
  # hand-run checks on 2026-09-05 were there to catch.
  # `grep -c` PRINTS ITS COUNT AND STILL EXITS 1 ON NO MATCH, so a `|| echo 0`
  # appends a SECOND zero and `left` becomes "0\n0" — never equal to "0", so a
  # correctly filled unit was deleted and refused. Measured 2026-09-07: this
  # refused every `--start` on a template with nothing left to fill.
  left=$(grep -c '__[A-Z_]*__' "$target" 2>/dev/null)
  case "$left" in (''|*[!0-9]*) left=0 ;; esac
  if [ "$left" -ne 0 ]; then
    echo "plot-fleetctl: $left placeholder(s) survived the fill in $target" >&2
    grep -n '__[A-Z_]*__' "$target" >&2
    rm -f "$target"
    exit 1
  fi
  echo "filled $target"

  case "$plat" in
    launchd)
      if command -v plutil >/dev/null 2>&1; then
        plutil -lint "$target" >/dev/null 2>&1 || {
          echo "plot-fleetctl: the filled plist does not parse" >&2
          plutil -lint "$target" >&2
          rm -f "$target"
          exit 1
        }
      fi
      launchctl bootstrap "gui/$(id -u)" "$target" || {
        echo "plot-fleetctl: launchctl bootstrap refused $target" >&2
        exit 1
      }
      ;;
    systemd)
      systemctl --user daemon-reload || {
        echo "plot-fleetctl: systemctl --user daemon-reload failed" >&2
        exit 1
      }
      systemctl --user enable --now "$UNIT_NAME" || {
        echo "plot-fleetctl: systemctl --user enable --now $UNIT_NAME failed" >&2
        exit 1
      }
      ;;
  esac
  pid=$(supervisor_pid)
  printf 'supervisor loaded%s — %s\n  log: %s\n' "${pid:+ (pid $pid)}" "$LABEL" "$repo_root/.plot/logs/fleetd.log"

  # EXACTLY WHAT THE LAST "--stop" STOPPED, through the restart controller —
  # never a branch stopped by other means. It runs BEFORE dispatch, so the
  # live-loop count below includes every agent restarted here. A non-zero exit
  # is reported and does not stop the start: the supervisor is loaded already.
  PLOT_REPO_ROOT="$repo_root" node "$script_dir/board/plot-restart-stopped-command.mjs" ||
    echo "plot-fleetctl: restart of stopped branches exited $? — see above" >&2

  # THE AGENTS, because a supervisor with no agents does nothing. The count and
  # its default live in `plot-dispatch.sh --start`, which owns the machine bound
  # and the shortfall report; passing it through keeps one answer to "how many".
  echo "starting agents"
  "$script_dir/plot-dispatch.sh" --start ${start_count:+"$start_count"}
  start_rc=$?

  # THE RECORD THAT THE RUN FINISHED — the whole point of this file. Everything
  # above it can be interrupted, and cutting desks is where a run measurably
  # was: each is a `git worktree add`, twice in one session on 2026-09-09. Any
  # exit before this line leaves no marker, so `--status` names `interrupted`
  # and prints the one-line bootstrap instead of collapsing it into *not
  # installed*.
  #
  # WRITTEN ON THE DISPATCH'S OWN EXIT CODE. A dispatch that refused did not
  # finish, and a marker written regardless would say a run completed that did
  # not — the lie is in the direction nobody checks.
  if [ "$start_rc" = 0 ]; then
    date -u +%Y-%m-%dT%H:%M:%SZ > "$(start_marker)" 2>/dev/null || true
  else
    printf '  agents did not start cleanly — no completion marker written\n  /plot-fleet --status will report this run as interrupted.\n' >&2
  fi
  exit "$start_rc"
fi

# ---------------------------------------------------------------------------
# --stop: every agent through dispatch's rule, then the supervisor
# ---------------------------------------------------------------------------
if [ "$mode" = "stop" ]; then
  resolve_wt_root
  # THE OWNER IS READ BEFORE ANYTHING ELSE, against `plot_repo_root`: the main
  # checkout, whichever desk or worktree this runs in. `supervisor_checkout`
  # resolves a job's directory to its main checkout the same way, so a job in
  # any worktree of this repository reads `this`. `another`/`unknown` REFUSE
  # here: nothing is signalled, no stop record is written, nothing is unloaded,
  # and the start marker is kept — the run this refusal stops is not this
  # repository's to end.
  # A BUNDLE THAT CANNOT BE ASKED REFUSES TOO, through `old_label_refuses`: on
  # an empty answer the unload below would boot out whatever holds the label,
  # which is the bug this read exists to prevent.
  stop_root=$(plot_repo_root)
  if old_label_refuses stop "$stop_root"; then
    plot_processes_block "" "$stop_root"
    exit 1
  fi
  branches="" detached="" n=0 n_detached=0
  for wt in "$wt_root"/"$wt_prefix"*; do
    [ -d "$wt" ] || continue
    row=$(plot_worker_state "$wt")
    [ "$(printf '%s' "$row" | cut -f1)" = "running" ] || continue
    br=$(git -C "$wt" branch --show-current 2>/dev/null)
    if [ -z "$br" ]; then
      # A FREE AGENT HAS NO BRANCH, and `plot-dispatch --stop` takes one. Its
      # refusal to guess is the rule this command orchestrates rather than
      # replaces, so a detached desk is REPORTED and left running — signalling
      # it here would be the second, laxer stop rule the design refuses.
      # Discovered 2026-09-05: `--start` cuts free desks detached at
      # origin/<main>, so this population exists whenever agents were started
      # and no slice has been handed over yet.
      detached="$detached  $(basename "$wt") (pid $(printf '%s' "$row" | cut -f2))"$'\n'
      n_detached=$((n_detached + 1))
      continue
    fi
    branches="$branches$br"$'\n'
    n=$((n + 1))
  done

  if [ "$n" = 0 ]; then
    echo "no agents on a branch; stopping the supervisor"
  else
    echo "stopping $n agent$([ "$n" = 1 ] || echo s), then the supervisor"
  fi
  if [ "$n_detached" -gt 0 ]; then
    echo "  $n_detached free agent(s) hold no branch and are LEFT RUNNING:"
    printf '%s' "$detached"
    echo "  plot-dispatch --stop takes a branch and refuses to guess. Stop one by pid,"
    echo "  or let the Worker bound (default eight hours) end it."
  fi

  still="" stopped_ok=""
  n_still=0
  while IFS= read -r br; do
    [ -n "$br" ] || continue
    wt="$wt_root/$wt_prefix$(printf '%s' "$br" | tr '/' '-')"
    row=$(plot_worker_state "$wt")
    pid=$(printf '%s' "$row" | cut -f2)
    printf '  %s  signalled' "$br"
    # ONE RULE FOR STOPPING AN AGENT, and it is dispatch's. Its output is hidden
    # because this run has its own line per branch; its EXIT CODE is not.
    if ! "$script_dir/plot-dispatch.sh" --stop "$br" >/dev/null 2>&1; then
      printf ' ... refused by plot-dispatch --stop — see: plot-dispatch.sh --stop %s\n' "$br"
      continue
    fi
    started=$(date +%s)
    poll_while desk_running "$wt"
    exited=$?
    elapsed=$(( $(date +%s) - started ))
    if [ "$exited" = 0 ]; then
      # ONLY A CONFIRMED EXIT GOES ON THE RESTART LIST. A branch still running
      # at the bound is not known stopped, so `--start` must not be told it was.
      stopped_ok="$stopped_ok$br"$'\t'"$wt"$'\n'
      # A REBUILT BUNDLE ALONE IS NOT "UNCOMMITTED WORK" — `main` rebuilds and
      # pushes every generated board bundle (`bug/main-builds-its-bundles`,
      # #1249), so a desk that locally rebuilt one to test holds nothing an
      # agent left behind. Excused the same way `desk_dirt` excuses it.
      dirty=$(git -C "$wt" status --porcelain 2>/dev/null | exclude_bundle_paths "$wt" | grep -c . || true)
      if [ "${dirty:-0}" -gt 0 ]; then
        printf ' ... exited (%ss), %s uncommitted file(s) kept\n' "$elapsed" "$dirty"
      else
        printf ' ... exited (%ss)\n' "$elapsed"
      fi
    else
      # NAMED, NOT WAITED ON FOREVER. The run carries on to the next branch and
      # the summary says which did not exit, so a person is left with a fact
      # rather than a stalled terminal.
      printf ' ... still running after %ss — kept, see below\n' "$wait_bound"
      still="$still  $br (pid ${pid:-unknown})"$'\n'
      n_still=$((n_still + 1))
    fi
  done <<EOF
$branches
EOF

  # THE RECORD "--start" READS. Exactly the branches confirmed stopped above —
  # never a branch stopped by a direct `plot-dispatch.sh --stop`, which never
  # runs through this loop. The domain decides what a later `--start` restarts.
  printf '%s' "$stopped_ok" | PLOT_REPO_ROOT="$repo_root" node "$script_dir/board/plot-restart-stopped-command.mjs" --record

  # THE SUPERVISOR GOES LAST. It is what would notice a desk falling idle, so
  # unloading it first leaves the agents unwatched for the length of the
  # shutdown, and a stop that fails partway leaves an unsupervised remainder.
  if supervisor_loaded; then
    # THE UNLOAD IS VERIFIED TO A BOUND, NEVER ASKED ONCE. Measured 2026-09-24:
    # a single `supervisor_loaded` after `bootout` answered *loaded*, this
    # printed `supervisor did NOT unload`, and `launchctl print` moments later
    # exited 113 — the job was gone. The check reported a failure the world did
    # not have, and the marker it kept made the next `--status` announce a crash.
    #
    # THE MECHANISM IS UNDETERMINED AND THE POLL DOES NOT DEPEND ON ONE. No
    # reading exists from inside that window, so three candidates still fit:
    # teardown still running, launchd restarting the job under `KeepAlive`, or
    # `bootout` failing silently. A bounded poll is correct under all three —
    # the first finishes inside the bound, the other two are still loaded at it
    # and are honestly reported as unconfirmed.
    #
    # THE BOUND IS `--wait` AND NOT A NEW CONSTANT. `ExitTimeOut` is unset in
    # the plist, so launchd escalates SIGTERM to SIGKILL after 20 s. On
    # SIGTERM `registryd-main.ts` ends its wait between ticks, stops the clock
    # and the channel, and exits; a second signal exits at once. A teardown
    # therefore ends within the current tick or at the 20 s escalation, and the
    # existing 30 s default covers both with margin.
    #
    # THE POLL IS `unload_supervisor`, shared with the old label's migration
    # and its `--stop` below.
    #
    # THE OWNER IS READ AGAIN, RIGHT HERE — closing the race the first read
    # left open. The agent-stop loop above can run for up to `--wait` seconds
    # per branch, and another process's `--start` can load this exact label
    # for a different checkout while that loop runs. A second `another`/
    # `unknown` refuses the UNLOAD ALONE: `sup_unconfirmed=1` rather than a
    # bare exit, so the agent summary below still prints and the stopped
    # agents are not hidden behind a refusal that is only about the supervisor.
    # A BUNDLE THAT CANNOT BE ASKED REFUSES THE UNLOAD ALONE here, for the same
    # reason an `another`/`unknown` answer does.
    if old_label_refuses stop "$stop_root"; then
      sup_unconfirmed=1
    elif unload_supervisor; then
      echo "  supervisor unloaded"
      # THE MARKER GOES WITH THE SUPERVISOR, and only once it is actually gone.
      # It records that a `--start` finished; a deliberate stop ends the run it
      # described, so leaving it would report `installed` over a fleet somebody
      # chose to end. A unit that did NOT unload keeps its marker, because the
      # run it recorded is still the live one. The stop marker records the
      # deliberate stop, so `--status` reads `stopped` rather than `interrupted`.
      rm -f "$(start_marker)"
      touch "$(stop_marker)"
    else
      # REPORTED, NEVER KILLED. `plot-boardctl.sh --stop` escalates to
      # `kill -KILL` at `:528`; this deliberately does not. Ending a wedged
      # supervisor is a person's call, and the refusal names what to look at.
      #
      # THE PID IS THE READING THAT WAS MISSING on 2026-09-24. A pid different
      # from the one this run signalled says launchd restarted the job under
      # `KeepAlive`; the same pid says the teardown is stuck.
      sup_pid_now=$(supervisor_pid)
      printf '  supervisor did NOT unload within %ss — %s is still loaded (pid %s)\n  The start marker is kept: the run it records is still the live one.\n' "$wait_bound" "$LABEL" "${sup_pid_now:-unknown}"
      # SET, NOT EXITED ON. The agent summary below prints after this block, and
      # an early exit here swallows it when agents and supervisor both fail.
      sup_unconfirmed=1
    fi
  else
    echo "  supervisor was not loaded"
  fi
  # A SUPERVISOR STILL UNDER THE OLD DEFAULT LABEL keeps starting agents under
  # `KeepAlive`, so a stop under the new default unloads it too — only when it
  # serves this checkout, and with the same confirmed unload as the migration.
  retire_old_label || sup_unconfirmed=1

  if [ "$n_still" -gt 0 ]; then
    echo "$n_still agent(s) did not exit within ${wait_bound}s:"
    printf '%s' "$still"
    echo "Each desk and claim stands. Look in the worktree, or raise the bound: --wait N"
  fi
  # ONE EXIT FOR BOTH FAILURES, and both reports print first. Exit 1 says an
  # agent did not exit, or the unload was not confirmed, or both — a stop that
  # printed a failure may never exit 0.
  if [ "$n_still" -gt 0 ] || [ "${sup_unconfirmed:-0}" = 1 ]; then
    exit 1
  fi
  exit 0
fi
