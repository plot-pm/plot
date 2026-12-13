# plot-node-floor.sh — the one Node version check of the shell launchers.
# SOURCED, not run.
#
#   . "$here/plot-node-floor.sh"
#   plot_ts "$here/plot-x.ts" args…    # checks the floor once, then runs node
#   plot_node_floor plot-dispatch      # the check alone; 0 meets 22.18
#
# THE FLOOR IS 22.18 FOR THE SHIPPED SCRIPTS AND BUNDLES ONLY. Node 22.18 is the
# lowest Node that runs a `.ts` file without a flag; Node 20 answers one with
# `ERR_UNKNOWN_FILE_EXTENSION`, which names nothing. Dispatch and the fleet keep
# their own exact pin on `.nvmrc`'s major (`rules/node-pin.ts`,
# `plot-fleetctl.sh`), and this file does not move it.
#
# THE CHECK IS SHELL BECAUSE IT GUARDS NODE ITSELF. A bundle that judged the
# version would run on the Node it judges, and below the floor that run is the
# failure the check exists to name. The reading is `plot-board-probe.sh`'s
# `node --version` read, moved here so the probe and the launchers share it; the
# comparison is `sort -V`, because a floor of 22.18 is a minor and the existing
# readers (`nodeMajor`, `node_floor`, `pinned_major`) each answer a major only.
#
# ABSENT IS NOT OLD. A `node --version` that fails or prints no `vX.Y.Z`
# refuses as unreadable and never as "too old". `PLOT_NODE_VERSION` replaces
# the reading, so a test proves the refusal without installing an old Node.
#
# Each function returns 0 or 1 and prints its refusal on stderr. `plot_ts`
# checks once per process and reuses the verdict.

plot_node_floor() { # <caller>
  plot_node_ver=${PLOT_NODE_VERSION-}
  [ -n "$plot_node_ver" ] || plot_node_ver=$(node --version 2>/dev/null) || plot_node_ver=""
  case "$plot_node_ver" in
    v[0-9]*.[0-9]*.[0-9]*) printf '%s\n' 22.18.0 "${plot_node_ver#v}" | sort -V -C && return 0
      echo "$1: node $plot_node_ver is older than 22.18, the lowest node that runs Plot's shipped .ts scripts. Install node 22.18 or newer." >&2 ;;
    *) echo "$1: cannot read a version from 'node --version' (it gave '$plot_node_ver'). Plot's shipped scripts need node 22.18 or newer." >&2 ;;
  esac
  return 1
}

plot_ts() { # <script.ts> [args…]
  [ -n "${plot_node_ok-}" ] || plot_node_floor "${1##*/}" || return 1
  plot_node_ok=1
  node "$@"
}
