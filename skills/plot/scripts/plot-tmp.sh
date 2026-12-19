# plot-tmp.sh — every temp path a Plot script creates, and the process's only
# EXIT/INT/TERM/PIPE traps. SOURCED, not run.
#
#   . "$SCRIPT_DIR/plot-tmp.sh"
#   plot_tmpdir  work  fleet-ref     # $work  = $TMPDIR/plot-fleet-ref.XXXXXX (a directory)
#   plot_tmpfile err   host-err      # $err   = $TMPDIR/plot-host-err.XXXXXX  (a file)
#   plot_on_exit budget_memo_clear   # a command the exit handler runs
#   plot_ts "$here/plot-x.ts" args…  # checks the Node floor, then runs node
#   plot_node_floor plot-dispatch    # the Node floor check alone; 0 meets 22.18
#
# THE TEMPLATE IS THE REASON THIS FILE EXISTS. On macOS, `mktemp` with no
# template and `mktemp -t` both write to `_CS_DARWIN_USER_TEMP_DIR` and ignore
# `TMPDIR` (`man mktemp`). Only an explicit `"${TMPDIR:-/tmp}/plot-<prefix>.XXXXXX"`
# lands under `TMPDIR`, and BSD `mktemp` requires the X's to trail. Every path
# carries the `plot-` prefix, which is the name `plot-reap.sh --sweep-temp`
# removes after a SIGKILL skipped the traps.
#
# ASSIGNMENT BY NAME, NEVER `d=$(plot_tmpdir x)`. The functions assign through
# `printf -v` and print nothing. `scripts/check-temp-paths.sh` refuses the
# substitution form.
#
# THE REGISTRY IS A FILE KEYED BY `$$`, NOT A SHELL ARRAY. `$$` is the owning
# script's pid in every subshell, so a registration made inside `$(…)` or
# `( … ) &` reaches the owner's trap; an array would be a subshell's copy and
# the path would leak. Measured 2026-09-30: `plot-host.sh` creates two spool
# files inside a command substitution.
#
# THE TRAPS ARE INSTALLED HERE, ONCE, AT SOURCE TIME. A trap installed on the
# first call would be installed inside that call's substitution and remove the
# path when the substitution closed. `PLOT_TMP_LOADED` makes a second source in
# the same process a no-op, because a re-run setup would truncate the live
# registry. INT, TERM and PIPE run the cleanup, clear their own trap and
# re-raise, so the script stops with 130, 143 or 141 rather than running on to
# exit 0. PIPE is among them because a board server stopped with SIGTERM leaves
# its running scripts writing to closed pipes, and SIGPIPE's default action
# skips the EXIT trap.
#
# A script that sources this must not install its own EXIT, INT or TERM trap:
# the last `trap` wins, and that replacement is the defect this file fixes
# (`plot-fleet-scan.sh` left one ~955-file cache per run). Use `plot_on_exit`.

[ "${PLOT_TMP_LOADED:-}" = "$$" ] && { return 0 2>/dev/null || exit 0; }
PLOT_TMP_LOADED=$$

# Fixed at first source: a later `TMPDIR` change in the script does not move it.
# A file already at this path belongs to a dead process that had the same pid,
# and its `c:` commands are not this process's, so it is replaced, never read.
# The file itself is created at the end of this file, after the traps.
PLOT_TMP_REGISTRY="${TMPDIR:-/tmp}/plot-reg.$$"

# One line per entry, in registration order: `p:<path>` or `c:<command>`.
_plot_tmp_register() {
  printf '%s:%s\n' "$1" "$2" >> "$PLOT_TMP_REGISTRY" 2>/dev/null || true
}

# A SIGNAL INSIDE A CREATION WAITS FOR THE REGISTRATION. bash runs a pending
# trap as soon as `$(mktemp …)` returns, before the next line registers the
# path, so a cleanup run there would remove the registry and leave the new path
# unlisted. While `__plot_tmp_busy` is set, the signal handler records the
# signal in `__plot_tmp_pending` and returns; `_plot_tmp_create` handles it once
# the path is registered.
#
# A SUBSHELL HOLDS THE SIGNAL ITSELF. bash resets caught traps in `$(…)` and
# `( … )`, so there the handler above is not installed and a TERM between
# `mktemp` and the registration ends the subshell with the path unlisted. The
# owner's cleanup then runs and cannot remove it. `plot-host.sh`'s
# `pr_list_call` creates `plot-host-prlist-err.*` this way, inside
# `_raw="$(pr_list_call …)"`, and CI run 37052327801 left one when the board
# test teardown sent its process group TERM. Inside a subshell
# (`BASH_SUBSHELL` > 0; bash 3.2 has no `BASHPID`) the creation installs
# handlers that only record the signal, and after the registration it restores
# the defaults and exits with 128 + the signal's number. It does not run the
# cleanup: the registry belongs to the owner, which received the same group
# signal and removes the path when the subshell has ended.
__plot_tmp_busy=''
__plot_tmp_pending=''

# _plot_tmp_create VAR prefix [-d] — create, register, assign to VAR.
_plot_tmp_create() {
  local __plot_tmp_new __plot_tmp_rc __plot_tmp_sub=''
  __plot_tmp_busy=1
  if [ "${BASH_SUBSHELL:-0}" -gt 0 ]; then
    __plot_tmp_sub=1
    trap '__plot_tmp_pending="INT 2"' INT
    trap '__plot_tmp_pending="TERM 15"' TERM
    trap '__plot_tmp_pending="PIPE 13"' PIPE
  fi
  # `mktemp` IGNORES THE GROUP SIGNAL. It is a process of its own in the
  # script's group, and the handlers above do not reach it: a group TERM after
  # it creates the path and before it prints the name ends it, and the name
  # never reaches the registry. CI run 38169324238 left one
  # `plot-host-prlist-err.*` this way (#1582). Ignored signals pass to the child,
  # so it always prints the name; this shell still records the signal.
  if [ "${3:-}" = -d ]; then
    __plot_tmp_new=$(trap '' INT TERM PIPE; mktemp -d "${TMPDIR:-/tmp}/plot-$2.XXXXXX")
  else
    __plot_tmp_new=$(trap '' INT TERM PIPE; mktemp "${TMPDIR:-/tmp}/plot-$2.XXXXXX")
  fi
  __plot_tmp_rc=$?
  # THE PATH IS REGISTERED WHEN IT EXISTS, whatever the status says. bash 3.2
  # reports 143 for `$(mktemp …)` when a trap ran during it, although `mktemp`
  # created the path and printed it; a status-only test leaves that path
  # unlisted.
  if [ -n "$__plot_tmp_new" ] && { [ -e "$__plot_tmp_new" ] || [ "$__plot_tmp_rc" -eq 0 ]; }; then
    _plot_tmp_register p "$__plot_tmp_new"
  fi
  __plot_tmp_busy=''
  if [ -n "$__plot_tmp_sub" ]; then
    trap - INT TERM PIPE
    [ -z "$__plot_tmp_pending" ] || exit $((128 + ${__plot_tmp_pending#* }))
  elif [ -n "$__plot_tmp_pending" ]; then
    # shellcheck disable=SC2086 # "<name> <number>", split on purpose
    _plot_tmp_on_signal $__plot_tmp_pending
  fi
  [ "$__plot_tmp_rc" -eq 0 ] || return 1
  printf -v "$1" '%s' "$__plot_tmp_new"
}

# plot_tmpdir VAR prefix — create a directory, register it, assign it to VAR.
plot_tmpdir() {
  _plot_tmp_create "$1" "$2" -d
}

# plot_tmpfile VAR prefix — create a file, register it, assign it to VAR.
plot_tmpfile() {
  _plot_tmp_create "$1" "$2"
}

# plot_on_exit command — run `command` (one line) when the process ends.
plot_on_exit() {
  _plot_tmp_register c "$*"
}

# Runs every registered command and removes every registered path, in
# registration order, then removes the registry. Runs once: the registry is
# gone afterwards, so a second call finds nothing.
#
# PIPE is ignored for the cleanup: the process is ending, and a registered
# command that writes to a closed stdout or stderr must not stop the removals.
_plot_tmp_cleanup() {
  local __plot_tmp_line
  [ -n "${__plot_tmp_owned:-}" ] && [ -f "$PLOT_TMP_REGISTRY" ] || return 0
  trap '' PIPE
  while IFS= read -r __plot_tmp_line; do
    case $__plot_tmp_line in
      c:*) eval "${__plot_tmp_line#c:}" ;;
      p:*) rm -rf -- "${__plot_tmp_line#p:}" 2>/dev/null ;;
    esac
  done < "$PLOT_TMP_REGISTRY"
  rm -f -- "$PLOT_TMP_REGISTRY" 2>/dev/null
  return 0
}

_plot_tmp_on_exit() {
  local __plot_tmp_rc=$?
  _plot_tmp_cleanup
  exit "$__plot_tmp_rc"
}

# $1 is the signal name, $2 its number. `kill` re-raises it with the default
# disposition; the `exit` is reached only if the shell defers the delivery.
_plot_tmp_on_signal() {
  if [ -n "$__plot_tmp_busy" ]; then
    __plot_tmp_pending="$1 $2"
    return 0
  fi
  trap - EXIT "$1"
  _plot_tmp_cleanup
  kill -"$1" "$$"
  exit $((128 + $2))
}

trap _plot_tmp_on_exit EXIT
trap '_plot_tmp_on_signal INT 2' INT
trap '_plot_tmp_on_signal TERM 15' TERM
trap '_plot_tmp_on_signal PIPE 13' PIPE

# THE REGISTRY IS CREATED AFTER THE TRAPS, so no signal lands between the file
# and the handler that removes it. It is replaced under the creation deferral:
# until `__plot_tmp_owned` is set, a file at this path is a dead process's and
# the cleanup leaves it unread.
__plot_tmp_busy=1
rm -f -- "$PLOT_TMP_REGISTRY" 2>/dev/null
: > "$PLOT_TMP_REGISTRY" 2>/dev/null || true
__plot_tmp_owned=1
__plot_tmp_busy=''
if [ -n "$__plot_tmp_pending" ]; then
  # shellcheck disable=SC2086 # "<name> <number>", split on purpose
  _plot_tmp_on_signal $__plot_tmp_pending
fi

# THE NODE FLOOR OF THE SHIPPED SCRIPTS, checked here because every launcher
# that runs a `.ts` file sources this file. Node 22.18 is the lowest Node that
# runs a `.ts` file without a flag; Node 20 answers one with
# `ERR_UNKNOWN_FILE_EXTENSION`, which names nothing. Dispatch and the fleet keep
# their own exact pin on `.nvmrc`'s major (`rules/node-pin.ts`,
# `plot-fleetctl.sh`), and this check does not move it.
#
# The check is shell because it guards Node itself: a bundle that judged the
# version would run on the Node it judges. The reading is `plot-board-probe.sh`'s
# `node --version` read, moved here so the probe and the launchers share it; the
# comparison is `sort -V`, because a floor of 22.18 is a minor and `nodeMajor`,
# `node_floor` and `pinned_major` each answer a major only.
#
# A `node --version` that fails or prints no `vX.Y.Z` refuses as unreadable,
# never as older. `PLOT_NODE_VERSION` replaces the reading, so a test proves the
# refusal without an old Node. `plot_node_floor` returns 0 or 1, sets
# `plot_node_ver` and prints its refusal on stderr; `plot_ts` returns 1 on that
# refusal and the script's own code otherwise.
#
# `plot_node_min` is the floor's one copy: `plot_node_floor` compares against
# it, and `plot-board-probe.sh` reports it as `node_shipped_floor` for
# `proposeNode` to judge.
plot_node_min=22.18.0
plot_node_floor() { # <caller>
  plot_node_ver=${PLOT_NODE_VERSION:-$(node --version 2>/dev/null)}
  case "$plot_node_ver" in
    v[0-9]*.[0-9]*.[0-9]*) printf '%s\n' "$plot_node_min" "${plot_node_ver#v}" | sort -V -C && return 0
      echo "$1: node $plot_node_ver is older than ${plot_node_min%.0}, the lowest node that runs Plot's shipped .ts scripts. Install node ${plot_node_min%.0} or newer." >&2 ;;
    *) echo "$1: cannot read a version from 'node --version' (it gave '$plot_node_ver'). Plot's shipped scripts need node ${plot_node_min%.0} or newer." >&2 ;;
  esac
  return 1
}

plot_ts() { # <script.ts> [args…]
  plot_node_floor "${1##*/}" || return 1
  node "$@"
}
