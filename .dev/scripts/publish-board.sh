#!/usr/bin/env bash
# publish-board.sh <board-dir> — publish @plot-pm/board to npm (stable / `latest`)
# Called by: create-release.sh, after the GitHub release step.
#
# The board is a first-class npm package; the skills package `plot` is NOT
# published to npm (it ships via the plugin marketplace), so this publishes the
# board only. Auth is TOKENLESS via OIDC trusted publishing (id-token: write on
# the release job, npm >= 11.5.1); --provenance emits a public build-provenance
# attestation. The step is:
#   • gated       — publishes ONLY a version that changesets actually released,
#     i.e. one with an entry in the board CHANGELOG. This prevents a plain
#     changeset-free push (e.g. the merge of an infra PR) from publishing the
#     hand-set debut version (0.2.0) to `latest`. The debut is published
#     manually; the first AUTO stable publish is the first changeset-driven
#     board bump (>= 0.2.1);
#   • prerelease-safe — skips any -rc/prerelease version (RC ships via the
#     board-rc job, to the `rc` tag, never `latest`);
#   • idempotent  — skips a version already on the registry (this publish step
#     re-runs on every changeset-free push to main), mirroring the tag guard.
# `prepack` (packages/board/package.json) rebuilds the gitignored dist/ at pack.
#
# NPM'S REFUSAL DECIDES, NOT `npm view`. The registry read lags a publish: for
# 3.3.1, run 52311166820 on the booking commit `63ee33175` asked `npm view` for
# 0.39.0 about 2 minutes after the release merge `667e2466f` had published it,
# got no answer, and `npm publish` refused with E409 "Cannot publish over
# previously staged version". The `npm view` guard stays only because it avoids
# a publish attempt in the common case. A refusal skips only where it names
# BOARD_VERSION as a whole string; every other failure exits with npm's code.
set -euo pipefail

BOARD_DIR="${1:?usage: publish-board.sh <board-dir>}"
BOARD_VERSION=$(jq -r '.version' "$BOARD_DIR/package.json")
BOARD_CHANGELOG="$BOARD_DIR/CHANGELOG.md"
node --version; npm --version   # echo resolved versions for publish-auth triage

if printf '%s' "$BOARD_VERSION" | grep -q -- '-'; then
  echo "  npm: board version ${BOARD_VERSION} is a prerelease — 'latest' publishes only final versions; skipping (RC ships via the board-rc job)"
  exit 0
fi
if [ ! -f "$BOARD_CHANGELOG" ] || ! grep -qxF "## ${BOARD_VERSION}" "$BOARD_CHANGELOG"; then
  echo "  npm: @plot-pm/board@${BOARD_VERSION} has no changesets CHANGELOG entry — not a changeset-driven release; skipping (debut/hand-set versions are published manually)"
  exit 0
fi
if npm view "@plot-pm/board@${BOARD_VERSION}" version >/dev/null 2>&1; then
  echo "  npm: @plot-pm/board@${BOARD_VERSION} already published — skipping"
  exit 0
fi

echo "  Publishing @plot-pm/board@${BOARD_VERSION} to npm (OIDC + provenance)..."
code=0
output=$(cd "$BOARD_DIR" && npm publish --provenance --access public 2>&1) || code=$?
printf '%s\n' "$output"

if [ "$code" -eq 0 ]; then
  echo "  ✓ Published @plot-pm/board@${BOARD_VERSION}"
  exit 0
fi

# E409: Cannot publish over previously staged version "<v>"
staged=$(printf '%s\n' "$output" | sed -n 's/.*Cannot publish over previously staged version "\([^"]*\)".*/\1/p' | head -n 1)
if [ -n "$staged" ] && [ "$staged" = "$BOARD_VERSION" ]; then
  echo "  npm: @plot-pm/board@${BOARD_VERSION} is staged on the registry (npm refused the publish: E409) — skipping"
  exit 0
fi

# E403: You cannot publish over the previously published versions: <v>[, <v>…].
published=$(printf '%s\n' "$output" | sed -n 's/.*You cannot publish over the previously published versions:\(.*\)$/\1/p' | head -n 1)
if [ -n "$published" ]; then
  IFS=',' read -r -a versions <<< "$published"
  for v in "${versions[@]}"; do
    v="${v//[[:space:]]/}"
    v="${v%.}"
    if [ -n "$v" ] && [ "$v" = "$BOARD_VERSION" ]; then
      echo "  npm: @plot-pm/board@${BOARD_VERSION} is already published (npm refused the publish: E403) — skipping"
      exit 0
    fi
  done
fi

echo "  npm publish failed for @plot-pm/board@${BOARD_VERSION} (exit ${code})" >&2
exit "$code"
