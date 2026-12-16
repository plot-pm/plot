#!/usr/bin/env bash
# Launcher of the public controller gate: it refuses a public controller-owned
# action (`approve`, `deliver`, `release`, …) with no controller receipt, and a
# merge of a PR that a person's hold holds. The decision lives in
# `controllerInvocation` and the rules beside it
# (packages/domain/src/rules/controller-gate.ts), reached through
# `board/plot-gate.mjs`. The work actions, the merge pin and the CI-suite arm
# are the work entry's `work-controller` gate, which `plot-work-gates.sh`
# reaches. This resolves the bundle, passes the hook JSON on stdin and the exit
# code through, and decides nothing.
# A missing bundle, or no `node` on PATH, ALLOWS the call and says so: exiting 2
# here would block every Bash call, including the one that repairs the install.
set -uo pipefail
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
bundle="$script_dir/board/plot-gate.mjs"
[ -f "$bundle" ] || {
  echo "plot-controller-gate: $bundle is missing — the gate went UNVERIFIED; update the plot plugin in this repository, or — in the plot repository itself — run: pnpm build:board" >&2
  exit 0
}
command -v node >/dev/null 2>&1 || { echo "plot-controller-gate: node is not on PATH, so $bundle cannot run — the gate went UNVERIFIED" >&2; exit 0; }
exec node "$bundle" controller "$@"
