#!/usr/bin/env bash
# A BUNDLE OTHER THAN THE BOARD SERVER HOLDS NO GIT EMAIL READ.
#
# The privacy hook reads the text of every script a Bash call names and
# refuses the call where that text holds `user.email`. Measured 2026-12-21:
# 17 of the 55 bundles under `skills/plot/scripts/board/` held it, and the hook
# refused `plot-ask.mjs merge`, `plot-deliver-command.mjs` and
# `plot-state-cut.mjs --land`. Only `board-server.mjs` reads the email, through
# the `GitIdentity` adapter that `packages/board/src/server/index.ts` builds.
#
# THE GATE READS FRESHLY BUILT BUNDLES. A PR carries no bundle
# (`check-no-bundle-diff.sh`), so the committed ones are `main`'s. CI runs this
# after "Build the board bundles". Where a source under the source directories
# is newer than the oldest bundle read, the bundles are stale: the gate names
# `pnpm build:board` and reads nothing. Under `CI` a stale reading fails.
#
# Usage: check-bundle-identity-reads.sh [<bundle-dir> [<source-dir>...]]
#   <bundle-dir>  default skills/plot/scripts/board
#   <source-dir>  default packages/domain/src packages/board/src

set -uo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
dir=${1:-$root/skills/plot/scripts/board}
if [ "$#" -gt 1 ]; then
  shift
  sources=("$@")
else
  sources=("$root/packages/domain/src" "$root/packages/board/src")
fi
pattern='user.email'
exempt='board-server.mjs'

if [ ! -d "$dir" ]; then
  echo "check-bundle-identity-reads: no bundle directory: $dir" >&2
  exit 1
fi

bundles=()
for file in "$dir"/*.mjs; do
  [ -e "$file" ] || continue
  [ "$(basename "$file")" = "$exempt" ] && continue
  bundles+=("$file")
done
if [ "${#bundles[@]}" -eq 0 ]; then
  echo "check-bundle-identity-reads: no bundle to read in $dir; run pnpm build:board" >&2
  exit 1
fi

oldest=$(ls -tr "${bundles[@]}" | head -n 1)
newer=$(find "${sources[@]}" -type f -name '*.ts' -newer "$oldest" 2>/dev/null | head -n 1)
if [ -n "$newer" ]; then
  echo "check-bundle-identity-reads: stale: $newer is newer than $(basename "$oldest"); run pnpm build:board, then this gate"
  [ -n "${CI:-}" ] && exit 1
  exit 0
fi

matches=$(grep -lF -- "$pattern" "${bundles[@]}")
code=$?
case "$code" in
  1)
    echo "check-bundle-identity-reads: ${#bundles[@]} bundles hold no '$pattern'"
    exit 0
    ;;
  0)
    echo "check-bundle-identity-reads: these bundles hold '$pattern'; only $exempt may read the git email:" >&2
    printf '  %s\n' $matches >&2
    echo "  Build the read through the GitIdentity port in packages/board/src/server/index.ts, not in a module an entry imports." >&2
    exit 1
    ;;
  *)
    echo "check-bundle-identity-reads: grep could not read the bundles in $dir (exit $code)" >&2
    exit 1
    ;;
esac
