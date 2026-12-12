#!/usr/bin/env bash
# NEW CODE IS TYPESCRIPT, AND CONVERTED CODE CARRIES NO SUPPRESSION.
#
# `main` added 49 hand-written `.mjs` files in the 30 days before 2026-12-05
# and four more in the three days after, while the plan
# `plot-runs-as-typescript-on-node-26` converts them to `.ts`. This gate stops
# the growth. It refuses two things:
#
#   1. A tracked `.js`, `.mjs` or `.cjs` file that the change ADDS against its
#      base, outside `skills/plot/scripts/board/` (the generated bundles, E1)
#      and `.changeset/changelog-functions.js` (the CommonJS changesets
#      plugin, E2). A rename to a JavaScript name counts as an addition.
#   2. `@ts-nocheck`, `@ts-ignore`, `@ts-expect-error` and `as any` in any
#      converted file at HEAD. The converted files are the ones
#      `scripts/tsconfig.node-ts.json`'s `include` matches, read through
#      `node scripts/convert-js.ts --list`, so the codemod and this gate read
#      one list. The check is zero, not a ratchet.
#
# IT STORES NO LIST. The "before" is read from git, as in
# `check-shell-lines.sh`: an existing JavaScript file passes, and a new one
# does not. There is no override and no environment variable.
#
#   check-js-allowlist.sh [pr [<base ref>]]  HEAD against `git merge-base HEAD <base ref>`
#                                            (default: origin's default branch)
#   check-js-allowlist.sh push <before>      HEAD against <before>, the CI event's `before` SHA
#
# A REVERT PASSES: where every non-merge commit in the range has a subject that
# begins `Revert "`, the subject `git revert` writes, the gate passes.
#
# AN UNREADABLE BASE OR LIST FAILS, never passes.
set -euo pipefail

here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib-default-ref.sh
source "$here/lib-default-ref.sh"

fail() { echo "check-js-allowlist: $*" >&2; exit 1; }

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
  *) fail "usage: check-js-allowlist.sh [pr [<base ref>] | push <before-sha>]" ;;
esac

subjects=$(git log --no-merges --format=%s "$base..HEAD") || fail "cannot read the commits from $base to HEAD"
if [ -n "$subjects" ] && ! printf '%s\n' "$subjects" | grep -qv '^Revert "'; then
  echo "check-js-allowlist: every commit since $(git rev-parse --short "$base") is a revert, which passes."
  exit 0
fi

added=$(git diff --name-only --no-renames --diff-filter=A "$base" HEAD) || fail "cannot diff $base against HEAD"
new_js=$(printf '%s\n' "$added" | grep -E '\.(js|mjs|cjs)$' \
  | grep -v -e '^skills/plot/scripts/board/' -e '^\.changeset/changelog-functions\.js$' || true)

list=$(node "$here/convert-js.ts" --list) || fail "node scripts/convert-js.ts --list failed, so the converted files are unknown"
found=''
files=()
while IFS= read -r f; do
  [ -n "$f" ] && files+=("$f")
done <<< "$list"
if [ "${#files[@]}" -gt 0 ]; then
  status=0
  found=$(git grep -n -E '@ts-(nocheck|ignore|expect-error)|(^|[^[:alnum:]_$.])as[[:space:]]+any([^[:alnum:]_$]|$)' HEAD -- "${files[@]}") || status=$?
  # git grep: 0 matched, 1 matched nothing, anything else failed.
  case "$status" in
    0) ;;
    1) found='' ;;
    *) fail "git grep over the converted files exited $status" ;;
  esac
fi

if [ -z "$new_js" ] && [ -z "$found" ]; then
  echo "No new JavaScript: clean (${#files[@]} converted files read, base $(git rev-parse --short "$base"))"
  exit 0
fi

if [ -n "$new_js" ]; then
  echo "check-js-allowlist: this change adds JavaScript against $(git rev-parse --short "$base"):" >&2
  printf '%s\n' "$new_js" | sed 's/^/  /' >&2
  echo "  Write the file as TypeScript (.ts) that Node runs by type stripping, or convert it:" >&2
  echo "    node scripts/convert-js.ts <file>" >&2
fi
if [ -n "$found" ]; then
  echo "check-js-allowlist: a converted file suppresses a type error:" >&2
  printf '%s\n' "$found" | sed -e 's/^HEAD://' -e 's/^/  /' >&2
  echo "  Type the value instead. @ts-nocheck, @ts-ignore, @ts-expect-error and 'as any' are refused in the files scripts/tsconfig.node-ts.json includes." >&2
fi
exit 1
