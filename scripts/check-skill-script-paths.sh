#!/usr/bin/env bash
# THE GATE THAT KEEPS SKILL PATHS INSTALLABLE. A skill names Plot's scripts
# relative to its own directory: a spoke says `../plot/scripts/<script>`, the hub
# says `scripts/<script>`.
#
# `skills/plot/scripts/<script>` resolves only in this repository. In an
# adopting repository the plugin lives elsewhere and that path does not exist,
# so every command written that way fails there. Measured 2026-12-01 at
# a9c8f73d2: 23 `SKILL.md` lines started a token with `skills/plot/scripts/`,
# across seven skills, while 17 skills already used `../plot/scripts/`.
#
# The gate refuses a line where `skills/plot/scripts/` STARTS a token: at the
# line start, or after a space, a backtick, a quote or `(`. A prefixed path
# passes — `${PLOT_SCRIPT_DIR}/`, `{scripts}/`,
# `.plot/state/verify/<slug>/tools/skills/plot/scripts/` — because the prefix is
# what makes it resolve. There is no allowlist.
#
# Usage: check-skill-script-paths.sh [root]   (root defaults to the repository)
set -euo pipefail

root="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
bad=""
missing=""

files=()
for f in "$root"/skills/*/SKILL.md; do
  [ -e "$f" ] && files+=("$f")
done
# Absent is not false: a template the gate cannot read is an error, never a pass.
for f in "$root"/skills/plot/templates/worker-prompt.sh "$root"/skills/plot/templates/worker-prompt.md; do
  if [ -e "$f" ]; then files+=("$f"); else missing="$missing  ${f#"$root"/}
"; fi
done

if [ -n "$missing" ]; then
  echo "::error::a file this gate reads does not exist:"
  printf '%s' "$missing"
  exit 1
fi

for f in "${files[@]}"; do
  hits=$(grep -nE "(^|[[:space:]\`\"'(])skills/plot/scripts/" "$f" || true)
  [ -n "$hits" ] || continue
  while IFS= read -r hit; do
    bad="$bad  ${f#"$root"/}:${hit%%:*}: ${hit#*:}
"
  done <<< "$hits"
done

if [ -n "$bad" ]; then
  echo "::error::a skill or prompt template names a script as 'skills/plot/scripts/...'."
  echo "That path resolves only in the Plot repository and fails in an adopting one."
  echo "A spoke SKILL.md names '../plot/scripts/<script>'; the hub (skills/plot/SKILL.md)"
  echo "names 'scripts/<script>'; a prompt template names '\${PLOT_SCRIPT_DIR}/<script>'."
  printf '%s' "$bad"
  exit 1
fi

echo "skill script paths: no skill or prompt template names 'skills/plot/scripts/' as a path start."
