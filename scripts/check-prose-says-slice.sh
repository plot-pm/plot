#!/usr/bin/env bash
# THE GATE THAT KEEPS THE SHIPPED PROSE ON SLICE. The binding spec
# (docs/stories/the-master-agent-holds-the-fleet/DESIGN-slice.md) calls one
# branch of one plan a Slice; a wave is the fleet's cohort across plans.
#
# Measured 2026-11-30: the plan template taught authors to add `### Wave 3`, and
# 13 `SKILL.md` files said `wave` for a slice — 154 substrings, 145 whole words.
# The plan the-shipped-prose-says-slice fixed the text once; this gate refuses
# the next edit that writes the word again.
#
# The gate scans the two plan templates and every `skills/*/SKILL.md`,
# frontmatter included, and refuses `wave` as a case-insensitive SUBSTRING, so
# `waves`, `Wave 3`, `wave-name` and `WAVE` all count. Three places are exempt:
# an inline code span, a fenced code block (a line that starts, after optional
# indentation, with ``` or ~~~ toggles it), and a line carrying
# `<!-- cohort -->`. A blockquote is not a fence. There is no allowlist of files
# or words. A wire key such as `waves[]` stays in backticks.
#
# Absent is not false: a scanned file that does not exist or cannot be read
# fails the gate, and so does an empty scan set. An unclosed fence leaves the
# rest of its file unscanned, and the gate names that file.
#
# Usage: check-prose-says-slice.sh [root]   (root defaults to the repository)
set -euo pipefail

root="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
bad=""
missing=""
notes=""

files=()
for f in "$root"/skills/plot/templates/plan.md "$root"/.plot/templates/plan.md; do
  if [ -r "$f" ]; then files+=("$f"); else missing="$missing  ${f#"$root"/}
"; fi
done
for f in "$root"/skills/*/SKILL.md; do
  [ -e "$f" ] || continue
  if [ -r "$f" ]; then files+=("$f"); else missing="$missing  ${f#"$root"/}
"; fi
done

if [ -n "$missing" ]; then
  echo "::error::a file this gate reads does not exist or cannot be read:"
  printf '%s' "$missing"
  exit 1
fi

skills=0
for f in "${files[@]}"; do
  case "$f" in */SKILL.md) skills=$((skills + 1)) ;; esac
done
if [ "$skills" -eq 0 ]; then
  echo "::error::this gate found no skills/*/SKILL.md under $root — an empty scan proves nothing."
  exit 1
fi

for f in "${files[@]}"; do
  rel="${f#"$root"/}"
  out=$(awk -v rel="$rel" '
    /^[[:space:]]*(```|~~~)/ { fenced = !fenced; next }
    fenced { next }
    index($0, "<!-- cohort -->") { next }
    {
      text = $0
      gsub(/`[^`]*`/, "", text)
      if (index(tolower(text), "wave")) print "HIT " rel ":" NR ": " $0
    }
    END { if (fenced) print "UNCLOSED " rel }
  ' "$f")
  [ -n "$out" ] || continue
  while IFS= read -r line; do
    case "$line" in
      "HIT "*) bad="$bad  ${line#HIT }
" ;;
      "UNCLOSED "*) notes="$notes  ${line#UNCLOSED }
" ;;
    esac
  done <<< "$out"
done

if [ -n "$notes" ]; then
  echo "note: a fence opens and never closes, so the rest of each file below is unscanned:"
  printf '%s' "$notes"
fi

if [ -n "$bad" ]; then
  echo "::error::shipped prose says 'wave' where the spec says 'slice'."
  echo "One branch of one plan is a Slice. A wave is the fleet's cohort across plans:"
  echo "a sentence about that cohort carries '<!-- cohort -->' on its line. A wire key"
  echo "such as 'waves[]' goes in backticks."
  printf '%s' "$bad"
  exit 1
fi

echo "prose says slice: ${#files[@]} files carry no unmarked 'wave' outside code."
