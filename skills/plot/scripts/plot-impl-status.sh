#!/usr/bin/env bash
# Plot helper: Get implementation PR states for a slug
# Usage: plot-impl-status.sh <slug>
# Reads the plan file for <slug> (date-prefixed, in the configured Plan
# directory) from the remote default branch and checks PR states.
# Cross-repo (split-home) aware: a Branches annotation `→ owner/repo#12` is
# looked up in that repo via plot-host.sh; bare `→ #12` stays local. All host
# access goes through plot-host.sh (gh or bb — never called directly here).
# Output: JSON {prs: [{number, state, draft, url, repo}]}
#
# Designed for small-model consumption: structured JSON output, no interpretation needed.

set -euo pipefail

SLUG="${1:?Usage: plot-impl-status.sh <slug>}"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLAN_DIR="$(bash "$HERE/plot-config.sh" get "Plan directory" "docs/plans/")"
PLAN_DIR="${PLAN_DIR%/}"

# Read plan file from main (not CWD) so PR links are always current.
# On impl branches the local copy is stale — it lacks the → #N annotations
# written when PRs are created (by the implementing session per its
# /plot-implement brief, or back-filled by /plot-deliver step 4).
#
# Find the date-prefixed plan file via the active or delivered symlink index
# `|| true` on the pipeline, not just `2>/dev/null` on the git call: under
# `set -euo pipefail` a failing `git symbolic-ref` kills the script at this line
# and the fallback below never runs. A FRESH CLONE has no `origin/HEAD` — it is
# set by `clone` only when the remote advertises it — so this aborted with
# exit 128 and no output in exactly the repos a test harness creates.
DEFAULT_BRANCH="$( { git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||'; } || true)"
[ -n "$DEFAULT_BRANCH" ] || DEFAULT_BRANCH=main
PLAN_PATH=$(git ls-tree --name-only "origin/$DEFAULT_BRANCH" "$PLAN_DIR/" 2>/dev/null \
  | grep -E "[0-9]{4}-[0-9]{2}-[0-9]{2}-${SLUG}\.md$" | head -1)
if [ -n "$PLAN_PATH" ]; then
  PLAN_CONTENT=$(git show "origin/$DEFAULT_BRANCH:${PLAN_PATH}" 2>/dev/null || true)
else
  PLAN_CONTENT=""
fi

if [ -z "$PLAN_CONTENT" ]; then
  echo '{"error": "Plan file not found on main", "prs": []}'
  exit 0
fi


# The plan's slice sections name each branch on a claim line — a `- `feature/x``
# list item or a `### Name (Branch: x, PR: #N)` heading — and optionally the PR
# that carried it: `→ #N` or `PR: #N` in this repository, `→ owner/repo#N` or
# `PR: owner/repo#N` in another. The annotation is OPTIONAL — a worker is told
# to append it and, measured 2026-08-23, in most plans did not. So a branch with
# one resolves by that number (a cross-repo one in that repository), and a
# branch WITHOUT one falls back to matching its NAME against the heads of merged
# PRs — the derivation plot-reconcile-scan.sh applies in section 2. All host
# access stays inside plot-host.sh.
#
# THE DOMAIN READS THE CLAIMS, through board/plot-slice-claims.mjs and
# `branchClaims` (packages/domain/src/rules/cross-repo-reference.ts), which
# `deliverabilityOf` reads too. One row per (reference, branch): a branch named
# in several repositories, or with several PRs in one, is one row per PR and
# each is checked; a branch naming none is one row with reference `-`. This
# script held its own sed/grep copy of that reading until 2026-10-28, and the
# copy kept only the first PR per branch name. Both dialects (`## Branches`
# list items, `## Waves`/`## Slices` headings) are read under all three section
# headings, for the reasons measured 2026-08-27 and 2026-09-04: reading one
# dialect left 126 Waves plans with no branch at all, and absent read as false.
#
# A MISSING OR FAILING BUNDLE IS AN ERROR, never an empty plan: an empty branch
# set reports as a plan with nothing to deliver.
BRANCH_LINES=$(printf '%s\n' "$PLAN_CONTENT" | node "$HERE/board/plot-slice-claims.mjs" 2>/dev/null) || {
  echo '{"error": "board/plot-slice-claims.mjs could not read the plan", "prs": []}'
  exit 0
}

if [ -z "$BRANCH_LINES" ]; then
  echo '{"error": "No branches found in plan", "prs": []}'
  exit 0
fi

# Which branches carry no annotation. Only those are named to the host below,
# as the repeated `--branch` arguments the one pr-list call below takes — and
# only a non-empty BRANCH_ARGS fetches anything at all.
BRANCH_ARGS=()
while IFS='	' read -r REF BR; do
  [ "$REF" = "-" ] && BRANCH_ARGS+=(--branch "$BR")
done <<< "$BRANCH_LINES"

# The merged-PR head list, fetched ONCE for the whole plan — one `pr-list` call
# regardless of how many branches are unresolved — and only when some branch is
# un-annotated; an annotated-only plan pays nothing. Loaded at TOP LEVEL, not
# lazily inside a `$(...)`: a function that set this from within command
# substitution would set it in a subshell and the value would not survive,
# re-fetching per branch. Lines are "<number>\t<head>", from the host adapter's
# structured pr-list. A failed or unavailable host leaves it empty, and an
# un-annotated branch then simply does not resolve — never fabricated as merged.
#
# NAMED BY BRANCH, NOT A BLIND LISTING. Every unresolved branch above is passed
# as a repeated `--branch` argument to this one call rather than asking an
# unscoped listing and matching heads locally. The CALL COUNT stays at one, but
# on Bitbucket naming branches routes `plot-host.sh` to `bb_branch_sweep`, which
# runs one request per named branch inside that single invocation — so the
# REQUEST count inside this one call is no longer constant in branch count; it
# scales with how many branches are unresolved. On GitHub several `--branch`
# values still filter the one listing call server-side.
MERGED_HEADS=""
if [ "${#BRANCH_ARGS[@]}" -gt 0 ]; then
  # --limit 500: the host CLI pages at 30 by default, too shallow to reach an
  # old plan's merge; the same headroom plot-reconcile-scan.sh uses.
  MERGED_HEADS=$(bash "$HERE/plot-host.sh" pr-list --state merged --limit 500 "${BRANCH_ARGS[@]}" 2>/dev/null \
    | jq -r 'select((.state // "MERGED") | ascii_upcase == "MERGED") | "\(.number)\t\(.head)"' 2>/dev/null || true)
fi

# The merged PR whose head is this branch. Echoes its number, or nothing.
merged_pr_for_branch() { # $1=branch → number | ""
  [ -n "$MERGED_HEADS" ] || return 0
  printf '%s\n' "$MERGED_HEADS" | awk -F'\t' -v b="$1" '$2 == b { print $1; exit }'
}

# Build JSON array of PR states via the host adapter, one entry per branch that
# resolves to a real (non-NONE) PR.
RESULT="["
FIRST=true
append() { # $1=compact PR JSON
  if [ "$FIRST" = true ]; then FIRST=false; else RESULT="${RESULT},"; fi
  RESULT="${RESULT}$1"
}

while IFS='	' read -r REF BR; do
  REF="${REF#-}"

  if [ -n "$REF" ]; then
    # Annotated line: resolve by number. A cross-repo prefix asks
    # `board/plot-pr-state.mjs`, whose host adapter finds the host that
    # repository lives on (#2158); a same-repo number asks the host directly.
    NUM="${REF##*#}"
    REPO="${REF%#*}"
    if [ -n "$REPO" ]; then
      PR_JSON=$(node "$HERE/board/plot-pr-state.mjs" "$NUM" "$REPO" 2>/dev/null || echo '{"state":"NONE"}')
    else
      PR_JSON=$(bash "$HERE/plot-host.sh" pr-state "$NUM" 2>/dev/null || echo '{"state":"NONE"}')
    fi
    [ "$(echo "$PR_JSON" | jq -r .state)" = "NONE" ] && continue
    append "$(echo "$PR_JSON" | jq -c --arg repo "$REPO" --arg branch "$BR" '. + {repo: $repo, branch: $branch}')"
  else
    # Un-annotated line: match the branch name against merged PR heads. A hit is
    # a merged PR by construction; a miss resolves nothing and the branch is
    # reported by its absence — the delivery gate then refuses and names it.
    NUM=$(merged_pr_for_branch "$BR")
    [ -n "$NUM" ] || continue
    # Confirm state and url via pr-state, so the shape matches the annotated
    # path exactly (same host, same fields) rather than trusting the list row.
    PR_JSON=$(bash "$HERE/plot-host.sh" pr-state "$NUM" 2>/dev/null || echo '{"state":"NONE"}')
    [ "$(echo "$PR_JSON" | jq -r .state)" = "NONE" ] && continue
    append "$(echo "$PR_JSON" | jq -c --arg branch "$BR" '. + {repo: "", branch: $branch}')"
  fi
done <<< "$BRANCH_LINES"
RESULT="${RESULT}]"

jq -n --argjson prs "$RESULT" '{prs: $prs}'
