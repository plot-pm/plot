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
# failure the check exists to name. The version grammar is `nodeMajor`'s
# (`packages/domain/src/rules/stack.ts`): `v` optional, dot-separated digits,
# anchored at both ends; this reads the minor beside the major, which a floor of
# 22.18 needs and `nodeMajor` does not answer.
#
# ABSENT IS NOT OLD. A `node --version` that fails or names no version refuses
# with that reason and never as "too old". `PLOT_NODE_VERSION` replaces the
# reading, so a test proves the refusal without installing an old Node.
#
# Each function exits 0 or 1 and prints its refusal on stderr. `plot_ts` reads
# the version once per process and reuses the verdict.

plot_node_floor() { # <caller>
  local v="${PLOT_NODE_VERSION-}" read="answered" rest major minor=0
  [ -n "$v" ] || v=$(node --version 2>/dev/null) || read="could not be run, and answered"
  plot_node_ver=$v rest=${v#v}
  major=${rest%%.*}
  [ "$major" = "$rest" ] || { minor=${rest#*.}; minor=${minor%%.*}; }
  case "$major.$minor" in
    .* | *. | *[!0-9.]*)
      echo "$1: 'node --version' $read '$v', which names no version. Plot's shipped scripts need node 22.18 or newer." >&2
      return 1 ;;
  esac
  [ "$major" -gt 22 ] || { [ "$major" -eq 22 ] && [ "$minor" -ge 18 ]; } && return 0
  echo "$1: node $v is older than 22.18, the lowest node that runs Plot's shipped .ts scripts. Install node 22.18 or newer." >&2
  return 1
}

plot_ts() { # <script.ts> [args…]
  [ -n "${plot_node_ok-}" ] || plot_node_floor "${1##*/}" || return 1
  plot_node_ok=1
  node "$@"
}
