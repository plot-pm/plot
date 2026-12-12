#!/usr/bin/env bash
# THE GATE THAT KEEPS MARKETPLACE PATHS OUT OF SHIPPED SCRIPTS AND DOCS.
#
# `~/.claude/plugins/marketplaces/<marketplace>/` is the git checkout of the
# marketplace. It tracks the default branch and can carry unreleased commits.
# The plugin a session loads is the `installPath` that
# `~/.claude/plugins/installed_plugins.json` records, under `cache/`.
#
# Measured 2026-12-10 with 2.45.0 installed at user scope: five Plot entries
# read the marketplace checkout and ran unreleased code. The plan
# `every-plot-entry-runs-the-installed-plugin` moved them onto the installed
# copy; this gate fails a later change that builds a `marketplaces/` path again.
#
# WHAT IT COUNTS: a line that BUILDS a path into the marketplace checkout.
#   - `.claude/plugins/marketplaces`, after `~`, `$HOME`, `${HOME}` or any root
#   - a variable composed with it: `$x/marketplaces`, `${x}/marketplaces`
#   - a command substitution composed with it: `$(…)/marketplaces`
#   - a string argument `'marketplaces'` passed to a call such as `join(root, …)`
# The bare word is not counted. A sentence such as "the `marketplaces/` copy
# stays last" names the directory and builds nothing.
#
# COMMENTS AND EXPLANATIONS ARE NOT PATH BUILDS. A line whose first
# non-blank characters are `#`, `//`, `/*` or `*` is skipped, and so is a
# trailing shell `#` comment. In a markdown file, a sentence that says the
# directory is "the marketplace's git checkout" is the one declared prose
# exception: it explains the checkout, which the adoption guide must do. The
# rest of that line is still checked, sentence by sentence.
#
# NO COUNT AND NO OVERRIDE. A hit fails. The allowlist below is the only
# exception, and each entry carries its reason.
#
# ---------------------------------------------------------------------------
# THE ALLOWLIST
# ---------------------------------------------------------------------------
#
# `packages/domain/src/rules/plugin-install.ts` — THE RULE THAT CLASSIFIES A
#   `marketplaces/` COPY. `runningFromMarketplace` and the artifact search must
#   name the directory to recognise it.
#
# `packages/board/src/server/entry/plugin-artifact.ts` — THE PROBE'S LAST-RESORT
#   FALLBACK. It lists the copies under the plugin root and marks the ones under
#   `marketplaces/`, so the rule can search them last
#   (`[question-fallback-marketplace]`). If that question is answered the other
#   way, this entry goes.
#
# `skills/plot/scripts/plot-board-probe.sh` — REPORTS PROVENANCE. Its comments
#   say why the checkout is searched last.
#
# `scripts/check-marketplace-paths.sh` — THIS GATE. It names the forms it
#   refuses.

set -uo pipefail

# The tree to check. Defaults to this script's repo, which is what CI runs.
# An explicit root lets a test point the gate at a fixture.
# See test/reconcile/check-marketplace-paths.test.mjs.
cd "${1:-$(dirname "${BASH_SOURCE[0]}")/..}" || exit 2

# What an operator or agent runs from: the skills (scripts, SKILL.md,
# README.md, the `units/` templates), the hooks, the adoption guide, this
# repository's own tooling, and the package sources the bundles are built from.
# Out of scope: `docs/plans/`, `docs/stories/`, `docs/runs/` and
# `docs/superpowers/` are dated records, and test directories name the path on
# purpose as fixtures.
ROOTS='skills hooks scripts packages docs/adoption-guide.md'

ALLOWED='packages/domain/src/rules/plugin-install.ts
packages/board/src/server/entry/plugin-artifact.ts
skills/plot/scripts/plot-board-probe.sh
scripts/check-marketplace-paths.sh'

LITERAL_FORM='\.claude/plugins/marketplaces'
VAR_FORM='\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/marketplaces'
SUB_FORM='\)/marketplaces'
ARG_FORM="[,(][[:space:]]*['\"\`]marketplaces['\"\`/]"
PATTERN="($LITERAL_FORM|$VAR_FORM|$SUB_FORM|$ARG_FORM)"

# The files to scan. `packages/` contributes only its `src/` trees;
# `skills/plot/scripts/board/*.mjs` is generated bundle output that embeds the
# rule's TSDoc and is rebuilt on every merge, so it is not scanned.
files=$(
  for r in $ROOTS; do
    [ -e "$r" ] || continue
    case "$r" in
      packages) find packages -path '*/node_modules' -prune -o -type f -path 'packages/*/src/*' -print ;;
      *) find "$r" -path '*/node_modules' -prune -o -type f -print ;;
    esac
  done 2>/dev/null \
    | grep -vE '(^|/)(dist|test|tests|__tests__)/' \
    | grep -vE '^skills/plot/scripts/board/[^/]*\.mjs$'
)

scanned=$(printf '%s\n' "$files" | grep -c .)
if [ "$scanned" -eq 0 ]; then
  echo "::error::check-marketplace-paths scanned zero files under $(pwd)."
  echo "The gate found none of: $ROOTS"
  echo "A gate that scans nothing passes everything. Run it from the repository root,"
  echo "or update ROOTS in scripts/check-marketplace-paths.sh if a directory moved."
  exit 1
fi

# The sentences of a line, one per output line: split after a full stop
# followed by a blank.
sentences() { awk '{ n = split($0, a, /\. /); for (i = 1; i <= n; i++) print a[i] }'; }

violations=""
exempt=0

while IFS= read -r hit; do
  [ -n "$hit" ] || continue
  file=${hit%%:*}
  rest=${hit#*:}
  line=${rest%%:*}
  body=${rest#*:}

  if printf '%s\n' "$ALLOWED" | grep -qxF "$file"; then
    exempt=$((exempt + 1))
    continue
  fi

  trimmed=$(printf '%s' "$body" | sed 's/^[[:space:]]*//')
  case "$trimmed" in
    '#'*|'//'*|'/*'*|'*'*) continue ;;
  esac

  code=$body
  case "$file" in
    *.sh|*.bash) code=$(printf '%s' "$body" | sed -E 's/[[:space:]]#.*$//') ;;
  esac

  case "$file" in
    *.md)
      code=$(printf '%s\n' "$code" | sentences | grep -v "marketplace's git checkout")
      ;;
  esac

  if printf '%s\n' "$code" | grep -qE "$PATTERN"; then
    violations="${violations}${file}:${line}: ${body}
"
  fi
done <<EOF
$(printf '%s\n' "$files" | tr '\n' '\0' | xargs -0 grep -nE -- "$PATTERN" /dev/null 2>/dev/null)
EOF

echo "files scanned for marketplace paths: $scanned (allowlisted hits: $exempt)"

if [ -n "$violations" ]; then
  echo "::error::a shipped script or doc builds a path into the marketplace checkout."
  echo
  echo "~/.claude/plugins/marketplaces/<marketplace>/ is the marketplace's git"
  echo "checkout and can carry unreleased commits. The plugin a session loads is"
  echo "the installPath that ~/.claude/plugins/installed_plugins.json records,"
  echo "under ~/.claude/plugins/cache/<marketplace>/plot/<version>/."
  echo
  echo "Resolve a bundle beside the running script (\$script_dir/board/<name>.mjs),"
  echo "or ask the install rule (board/plot-plugin-install.mjs) for the installed copy."
  echo
  echo "If a file genuinely must name the checkout to classify it, allowlist it"
  echo "by name in scripts/check-marketplace-paths.sh and say there why."
  echo
  echo "Paths built into the marketplace checkout:"
  printf '%s' "$violations"
  exit 1
fi

echo "Marketplace paths: clean."
