#!/usr/bin/env bash
# A RELATIVE IMPORT IN TYPESCRIPT NAMES THE FILE IT LOADS.
#
# Node resolves a specifier only as written, so `node packages/x/src/y.ts`
# fails on `from './decision.js'` where the file is `decision.ts`. The plan
# `plot-runs-as-typescript-on-node-26` rewrote 7,059 such specifiers in 2,279
# files on 2026-12-12; this gate stops new ones. It refuses a relative `.js`
# specifier on a line the change adds to a `.ts` or `.tsx` file, where the
# specifier resolves to a `.ts` or `.tsx` file at HEAD and no `.js` file exists
# there. The import positions are `from`, `import(`, a bare `import`,
# `vi.mock(`, `vi.importActual(` and `require(`.
#
# IT STORES NO LIST. It reads the lines the change adds, as
# `check-js-allowlist.sh` does, so a line that exists on the base passes.
# There is no override and no environment variable.
#
#   check-ts-specifiers.sh [pr [<base ref>]]  HEAD against `git merge-base HEAD <base ref>`
#                                             (default: origin's default branch)
#   check-ts-specifiers.sh push <before>      HEAD against <before>, the CI event's `before` SHA
#
# AN UNREADABLE BASE OR DIFF FAILS, never passes.
set -euo pipefail

here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib-default-ref.sh
source "$here/lib-default-ref.sh"

fail() { echo "check-ts-specifiers: $*" >&2; exit 1; }

mode=${1:-pr}
case "$mode" in
  pr)
    ref=${2:-$(default_ref)}
    git rev-parse -q --verify "$ref^{commit}" >/dev/null || fail "$(absent_ref_reason "$ref")"
    base=$(git merge-base HEAD "$ref") || fail "no merge base between HEAD and $ref"
    [ -n "$base" ] || fail "no merge base between HEAD and $ref"
    ;;
  push)
    base=${2:-}
    [ -n "$base" ] || fail "push needs the event's before SHA as its second argument"
    git rev-parse -q --verify "$base^{commit}" >/dev/null || fail "before SHA '$base' is not a commit in this clone"
    ;;
  *) fail "usage: check-ts-specifiers.sh [pr [<base ref>] | push <before-sha>]" ;;
esac

diff=$(git diff -U0 --no-color --no-renames --diff-filter=AM "$base" HEAD -- '*.ts' '*.tsx') \
  || fail "cannot diff $base against HEAD"

# One line per relative `.js` specifier in an import position on an added
# line: <file> TAB <line> TAB <specifier without .js>.
found=$(printf '%s\n' "$diff" | awk '
  BEGIN { pos = "(^|[^[:alnum:]_$])(from[[:space:]]+|import[[:space:]]*\\([[:space:]]*|import[[:space:]]+|vi\\.mock[[:space:]]*\\([[:space:]]*|vi\\.importActual[^(]*\\([[:space:]]*|require[[:space:]]*\\([[:space:]]*)" }
  /^\+\+\+ b\// { file = substr($0, 7); next }
  /^@@/ { split($3, a, ","); line = substr(a[1], 2) + 0; next }
  /^\+/ {
    text = substr($0, 2)
    while (match(text, pos "[\047\"]\\.\\.?/[^\047\"]*\\.js[\047\"]")) {
      m = substr(text, RSTART, RLENGTH)
      text = substr(text, RSTART + RLENGTH)
      sub(/^.*[\047"]\./, ".", m)
      sub(/\.js[\047"]$/, "", m)
      printf "%s\t%d\t%s\n", file, line, m
    }
    line++
  }
')

# Resolves <dir>/<relative> to a repository path, or fails above the root.
resolve() {
  local dir=$1 rel=$2 part out=()
  local IFS=/
  # shellcheck disable=SC2206
  local parts=($dir $rel)
  for part in "${parts[@]}"; do
    case "$part" in
      ''|.) ;;
      ..) [ "${#out[@]}" -gt 0 ] || return 1; unset 'out[${#out[@]}-1]' ;;
      *) out+=("$part") ;;
    esac
  done
  printf '%s' "${out[*]}"
}

exists() { git cat-file -e "HEAD:$1" 2>/dev/null; }

refused=''
count=0
while IFS=$'\t' read -r file line spec; do
  [ -n "$file" ] || continue
  count=$((count + 1))
  dir=$(dirname -- "$file")
  [ "$dir" = . ] && dir=''
  target=$(resolve "$dir" "$spec") || continue
  exists "$target.js" && continue
  for ext in ts tsx; do
    if exists "$target.$ext"; then
      refused+="  $file:$line: '$spec.js' names $target.$ext; write '$spec.$ext'"$'\n'
      break
    fi
  done
done <<< "$found"

if [ -z "$refused" ]; then
  echo "TypeScript specifiers: clean ($count relative .js specifiers on added lines read, base $(git rev-parse --short "$base"))"
  exit 0
fi

echo "check-ts-specifiers: this change adds a relative .js specifier for a TypeScript file against $(git rev-parse --short "$base"):" >&2
printf '%s' "$refused" >&2
echo "  Node resolves a specifier only as written. Name the .ts or .tsx file; tsc accepts it under allowImportingTsExtensions." >&2
exit 1
