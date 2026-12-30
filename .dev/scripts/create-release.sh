#!/usr/bin/env bash
# create-release.sh — post-merge: create git tags and GitHub Release
# Called by: changesets/action publish step (after version PR merges)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

source "$(dirname "$0")/lib.sh"

VERSION=$(jq -r '.version' "$REPO_ROOT/package.json")
echo "Creating release for v${VERSION}..."

# Create overall version tag
if git rev-parse "v${VERSION}" >/dev/null 2>&1; then
  echo "  Tag v${VERSION} already exists — skipping"
else
  git tag "v${VERSION}"
  echo "  ✓ Tagged v${VERSION}"
fi

# Create per-skill tags for skills whose version tag doesn't exist yet
for skill_dir in "$REPO_ROOT"/skills/*/; do
  [ ! -d "$skill_dir" ] && continue
  skill="$(basename "$skill_dir")"
  skill_md="$skill_dir/SKILL.md"
  [ ! -f "$skill_md" ] && continue

  skill_version=$(extract_version "$skill_md")
  [ -z "$skill_version" ] && continue

  tag_name="${skill}@${skill_version}"
  if git rev-parse "$tag_name" >/dev/null 2>&1; then
    continue  # tag already exists
  fi

  git tag "$tag_name"
  echo "  ✓ Tagged $tag_name"
done

# Push all tags
git push --tags
echo "  ✓ Pushed tags"

# Extract changelog section for this version
changelog_file="$REPO_ROOT/CHANGELOG.md"
if [ -f "$changelog_file" ]; then
  # Extract content between "## X.Y.Z" and the next "## " header (or EOF)
  release_notes=$(awk -v ver="$VERSION" '
    $0 ~ "^## " ver { found=1; next }
    found && /^## / { exit }
    found { print }
  ' "$changelog_file")
else
  release_notes="Release v${VERSION}"
fi

# Create GitHub Release
# Idempotent: skip if the release already exists — the publish step re-runs on
# every changeset-free push to main.
if command -v gh >/dev/null 2>&1; then
  if gh release view "v${VERSION}" >/dev/null 2>&1; then
    echo "  Release v${VERSION} already exists — skipping"
  else
    tmp_notes=$(mktemp)
    # GITHUB REFUSES A BODY OVER 125,000 CHARACTERS, and a release that consumes
    # a large backlog exceeds it. Measured 2026-09-04: v2.13.0's notes were
    # 141,496 characters across 163 changesets, and the API answered
    # `HTTP 422: body is too long`.
    #
    # Truncated to 120,000 with a pointer to the changelog, which is the
    # complete record and is in the tag. The notes are a convenience; the
    # CHANGELOG is the artifact.
    max_body=120000
    if [ "${#release_notes}" -gt "$max_body" ]; then
      printf '%s\n' "${release_notes:0:$max_body}" > "$tmp_notes"
      printf '\n\n---\n\n**These notes are truncated.** The full changelog for this release is in [CHANGELOG.md](https://github.com/plot-pm/plot/blob/v%s/CHANGELOG.md) — %s changesets, %s characters, against the 125,000 limit.\n' \
        "$VERSION" "$(printf '%s' "$release_notes" | grep -c '^- ' || echo '?')" "${#release_notes}" >> "$tmp_notes"
      echo "  notes truncated: ${#release_notes} -> ${max_body} characters"
    else
      printf '%s\n' "$release_notes" > "$tmp_notes"
    fi
    # NEVER FATAL. The release object is a convenience; the tag and the npm
    # publish are the release. `set -e` here meant a 422 on the notes aborted
    # the script BEFORE npm ever ran, so v2.13.0 was tagged and never published.
    if gh release create "v${VERSION}" \
      --title "v${VERSION}" \
      --notes-file "$tmp_notes" \
      --latest; then
      echo "  ✓ Created GitHub Release v${VERSION}"
    else
      echo "  WARN: GitHub Release creation failed — the tag stands and the publish continues"
      echo "  Create it by hand: gh release create v${VERSION} --title 'v${VERSION}' --notes-file CHANGELOG.md"
    fi
    rm -f "$tmp_notes"
  fi
else
  echo "  WARN: gh CLI not available — skipping GitHub Release creation"
  echo "  Run manually: gh release create v${VERSION} --title 'v${VERSION}' --notes-file CHANGELOG.md"
fi

# Publish @plot-pm/board to npm (stable / `latest`); the gates are in the script.
bash "$(dirname "$0")/publish-board.sh" "$REPO_ROOT/packages/board"

echo "Done."
