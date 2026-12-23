#!/usr/bin/env bash
# PUBLIC PLOT KEEPS THE REMOVED PARTS OUT, AND THE MOVE SET MAY ONLY SHRINK.
#
# The plan `public-plot-narrows-to-planning` removes the parts that run work
# autonomously: 942 source files on `0d43a2b00`, named by the globs of its
# `### Move set` table minus its kept list. `scripts/planning-core-removals.txt`
# holds that set, one group per `group` line with its state, `present` or
# `removed`. Measured 2026-12-15 by deleting the set in a throwaway worktree:
# 88 kept domain files, 70 kept board files and 8 node-ts files failed
# typecheck, 6 kept shell scripts loaded a removed script, and `ci.yml` named
# `packages/fleet` or `@plot-pm/fleet` on 20 lines. This gate holds those
# numbers and lets them only fall. It refuses where:
#
#   (0) a manifest row's count differs from the `Removed` cell of the table row
#       it names in the plan. The count is checked against the table, never
#       against the tree.
#   (1) a file outside the set imports, sources or spawns a path in the set,
#       counted per directory: `packages/domain/src` (outside `adapters/`),
#       `packages/domain/src/adapters`, `packages/board/src`,
#       `skills/plot/scripts` and `.github/workflows`. An import of a file of a
#       group marked `removed` is refused outright; every other count may only
#       fall, a script or bundle named in a string included, since a kept
#       file may name a script the plugin ships. An import is resolved to a
#       path and the path is matched against the globs; a stem is never
#       grepped. A file inside the set is no importer.
#   (2) a group marked `removed` holds a tracked file, its `add` lines
#       included, or the number of tracked files the globs of the `present`
#       groups match grows. A file on an `add` line is not counted as growth.
#   (3) for a group marked `removed`, a public SKILL.md, README.md, CLAUDE.md,
#       AGENTS.md or hooks/hooks.json names one of its skills, scripts or bundles.
#   (4) for a group marked `removed`, packages/board/dist/bundle-inputs.json
#       lists one of its sources for a shipped bundle. A missing map is "rule 4
#       not asked", printed as one line, and not a pass.
#   (5) a `keep` line of the manifest matches no tracked file.
#
# The rules live in `scripts/planning-core.ts`; this script resolves the base.
#
# IT STORES NO NUMBER. A stored baseline drifts, makes two PRs that each shrink
# the set conflict on one line, and invites a switch that turns it off. The
# "before" is read from git. There is no override, no allowance literal and no
# environment variable: this script reads none.
#
#   check-planning-core.sh [pr [<base ref>]]  HEAD against `git merge-base HEAD <base ref>`
#                                             (default: origin's default branch)
#   check-planning-core.sh push <before>      HEAD against <before>, the CI event's `before` SHA,
#                                             so a push of several commits is one range
#
# A REVERT PASSES, recognised by its tree and not its subject: the change's net
# diff restores every path one commit on the default branch touched, to the blob
# that commit's parent held, and touches nothing else.
#
# A PUSH TO main IS REPORTED, NOT REFUSED. A pushed commit cannot be refused
# after it lands; `push` mode fails the run and names the references, and the
# next push measures only its own range.
#
# AN UNREADABLE BASE FAILS, never passes. A MISSING MANIFEST FAILS, never passes.
set -euo pipefail

here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib-default-ref.sh
source "$here/lib-default-ref.sh"

fail() { echo "check-planning-core: $*" >&2; exit 1; }

# Prints the abbreviated sha of a default-branch commit the range from $1 to HEAD
# exactly reverses, or nothing.
reverted_commit() {
  local base=$1 changed r p ok
  changed=$(git diff --name-only "$base" HEAD)
  [ -n "$changed" ] || return 0
  while IFS= read -r r; do
    [ -n "$r" ] || continue
    [ "$(git diff-tree --no-commit-id --name-only -r "$r" | sort)" = "$(echo "$changed" | sort)" ] || continue
    ok=1
    while IFS= read -r p; do
      [ "$(git rev-parse -q --verify "HEAD:$p" 2>/dev/null || true)" = "$(git rev-parse -q --verify "$r^:$p" 2>/dev/null || true)" ] || { ok=0; break; }
    done <<< "$changed"
    if [ "$ok" = 1 ]; then git rev-parse --short "$r"; return 0; fi
  done < <(git rev-list -n 300 --max-parents=1 "$base" -- $(echo "$changed" | head -1))
}

mode=${1:-pr}
case "$mode" in
  pr)
    ref=${2:-$(default_ref)}
    git rev-parse -q --verify "$ref^{commit}" >/dev/null || fail "$(absent_ref_reason "$ref")"
    base=$(git merge-base HEAD "$ref") || fail "no merge base between HEAD and $ref"
    [ -n "$base" ] || fail "no merge base between HEAD and $ref"
    if rev=$(reverted_commit "$base") && [ -n "$rev" ]; then
      echo "check-planning-core: pr: this change reverses $rev exactly, which passes."
      exit 0
    fi
    desc="merge base $(git rev-parse --short "$base")"
    ;;
  push)
    base=${2:-}
    [ -n "$base" ] || fail "push needs the event's before SHA as its second argument"
    if ! git rev-parse -q --verify "$base^{commit}" >/dev/null; then
      git fetch --no-tags origin "$base" >/dev/null 2>&1 || true
      if ! git rev-parse -q --verify "$base^{commit}" >/dev/null; then
        git rev-parse -q --verify "HEAD^1^{commit}" >/dev/null || fail "before SHA '$base' is not a commit in this clone, and HEAD has no parent to fall back to"
        echo "check-planning-core: before SHA '$base' is not in this clone; the range starts at HEAD^1 because '$base' is not in the clone."
        base=$(git rev-parse HEAD^1)
      fi
    fi
    desc="push start $(git rev-parse --short "$base")"
    ;;
  *) fail "usage: check-planning-core.sh [pr [<base ref>]] | push <before-sha>" ;;
esac

exec node "$here/planning-core.ts" check "$base" "$desc"
