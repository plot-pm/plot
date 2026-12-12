#!/usr/bin/env bash
# Print the helper contract files of one CI half, one per line.
#
#   scripts/contract-half.sh <1|2> [files...]
#
# With no file arguments it reads `test/reconcile/*.test.mjs` and
# `test/reconcile/*.test.ts` from the current directory. A file named in `scripts/contract-halves.txt` takes the half that
# list gives it. Every other file takes `cksum` of its base name, modulo 2,
# plus 1, so a new file lands in a half with no edit. A path is printed as it
# was given.
#
# Exit 0 with the half's files, which can be none; 1 when the list cannot be
# read or the default glob matches no file; 2 on a usage error. A non-zero
# exit prints nothing on stdout, so a caller reads the exit code and never
# takes an empty answer for an empty half.
set -euo pipefail
export LC_ALL=C

usage() {
  echo "usage: scripts/contract-half.sh <1|2> [files...]" >&2
  exit 2
}

[ "$#" -ge 1 ] || usage
half=$1
shift
case "$half" in
  1 | 2) ;;
  *) usage ;;
esac

list="$(cd "$(dirname "$0")" && pwd)/contract-halves.txt"
if [ ! -r "$list" ]; then
  echo "contract-half: cannot read $list" >&2
  exit 1
fi

# `|<file>=<half>|` per listed file: bash 3.2 has no associative array.
table='|'
while read -r h _seconds name; do
  case "$h" in
    1 | 2) table="$table$name=$h|" ;;
  esac
done < "$list"

if [ "$#" -eq 0 ]; then
  # An unmatched glob stays literal in bash, so each pattern is kept only
  # where its first word names a file.
  for pattern in 'test/reconcile/*.test.mjs' 'test/reconcile/*.test.ts'; do
    # shellcheck disable=SC2206
    matched=($pattern)
    [ -e "${matched[0]}" ] && set -- "$@" "${matched[@]}"
  done
  if [ "$#" -eq 0 ]; then
    echo "contract-half: no test/reconcile/*.test.mjs or *.test.ts under $(pwd)" >&2
    exit 1
  fi
fi

out=''
for file in "$@"; do
  base=${file##*/}
  case "$table" in
    *"|$base=1|"*) at=1 ;;
    *"|$base=2|"*) at=2 ;;
    *)
      crc=$(printf '%s' "$base" | cksum)
      at=$(( ${crc%% *} % 2 + 1 ))
      ;;
  esac
  if [ "$at" = "$half" ]; then
    out="$out$file
"
  fi
done
printf '%s' "$out"
