#!/usr/bin/env bash
# Plot helper: reconciliation sweep — deterministic extractor for plan/branch drift.
# Usage: plot-reconcile-scan.sh [--no-fetch] [--no-pr] [--offline]
#   --no-fetch  skip `git fetch`   --no-pr  skip git-host pr list
#   --offline   both (no network)  — used by the ambient /plot hygiene line
# Output: twenty-one-section text report on stdout (each finding carries its exact
#         remediating command as copy-paste text — nothing is executed). A
#         `== blocking sections end ==` line separates the findings that stop a
#         delivery from the shapes somebody fixes; /plot-deliver's gate reads to
#         it. THE BLOCKING SET IS SIX SECTIONS: 1-5, PLUS 24c. It was five
#         until 2026-10-28, when `24c. Unread branch items` joined above the
#         marker — a list item in a slices/branches/waves section naming a
#         branch no claim reads, which a plan can carry while still reporting
#         every OTHER branch verified (#3853, #3819 on ewz-kus-portal: a plan
#         whose branches were mostly cited in prose, never claimed, read as
#         deliverable). It keeps the "24c" label for continuity with its
#         siblings 24/24a/24b, documented together below the marker — the
#         label is documentation, not position; the marker decides blocking.
#         It was six until 2026-09-18, when `6. Delivered but already
#         released` moved below the marker: it asks which release contains a
#         plan, not whether the plan's delivery landed, and on a host that
#         answers no merge commit it reported every delivered plan, so no
#         delivery could clear the gate. Sections below the marker are NOT in
#         printed order — the number is a label and the marker is the
#         boundary.
#         The report is terminated by a machine-countable summary line:
#             summary: drift=0 merged_not_delivered=0 stale=0 claims=0 attention=0 concurrent=0 unreleased_delivered=0 uncut_slices=0 prose_slice_names=0 unplanned_members=0 sprint_unset=0 sprint_mismatch=0 stale_tally=0 index_drift=0 double_claims=0 rounds_drift=0 sprint_index_drift=0 sprint_shipped=0 stated_waits=0 unclaimed_work=0 merged_refs=0 desks=0 no_changeset=0 open_issues=0 unread_headings=0 unread_waits=0 unread_heading_items=0 unread_branch_items=0 pr_source=gh main=main
#         Consumers that only need counts (the /plot dispatcher's hygiene
#         line, /plot-reconcile's Automation Output) read that one line.
# Designed for small-model consumption: mechanical enumeration, no judgment.
#
# Reads the repo's plan files, symlink indexes, and git/git-host ref state and
# emits a twenty-one-section report. This is the COMPUTATIONAL half of the
# reconciliation loop: mechanical, reproducible enumeration. The INFERENTIAL
# half — deciding which drift to fix, which branch is truly stale, whether a
# plan is ready to deliver — is the human's, guided by the /plot-reconcile
# skill that consumes this report.
#
# READ-ONLY. Nothing here moves a symlink, flips a phase, deletes a branch,
# or writes any repo file. Every finding is printed WITH the exact remediating
# command as copy-paste text — never executed. The scan reads origin/* refs
# (after a fetch) plus the local plan tree; it makes no commits and no pushes.
# (The fetch may also set the local origin/HEAD ref when unset — git metadata,
# not repo content.)
#
# Sections:
#   1. Phase<->symlink drift    — plan phase vs active//delivered/ index
#   2. Merged-but-not-delivered — impl branch merged, plan still Approved
#                                 (two signals: the branch is merged into main,
#                                  OR it was the head of a merged PR — the
#                                  latter survives the branch being deleted)
#   3. Stale branches           — merged/orphan remote branches, no open PR,
#                                 plus CLAIMS (empty branches a worker took);
#                                 a branch contained in an open PR is listed
#                                 as in flight and does NOT count as stale
#   4. Concurrent-delivery      — active plans' branch divergence vs main
#   5. Needs attention          — malformed / non-conforming plans, plus
#                                 DANGLING index symlinks (a link pointing at
#                                 nothing is a broken pointer)
#   6. Delivered but released   — delivered plans already inside a release tag.
#                                 PRINTED LAST, below the marker: it asks which
#                                 release contains a plan, not whether the
#                                 delivery landed. Above the marker until
#                                 2026-09-18, where a host answering no merge
#                                 commit made it block every delivery
#   7. Uncut slices           — a `### ` wave heading carrying MORE THAN ONE
#                                 branch line. A wave holds exactly one branch
#                                 (MANIFESTO.md); one holding several is a shape
#                                 /plot-reslice can repair. ACTIONABLE BUT
#                                 NON-BLOCKING — someone runs /plot-reslice, so
#                                 it sits before index drift, and it is kept out
#                                 of the `attention` count for the same reason
#                                 index drift is: nothing is blocked by a shape
#   8. Prose wave names         — a `### ` wave heading written as a sentence,
#                                 not a label. A sentence-length name paints over
#                                 the cells beside it on the board; the fix is to
#                                 rename the heading in the PLAN. ACTIONABLE BUT
#                                 NON-BLOCKING — someone renames it — so it sits
#                                 with the unsliced section and is kept out of
#                                 the `attention` count for the same reason. The
#                                 threshold is the parser's (LONG_WAVE_NAME_MAX);
#                                 this only surfaces the `long_wave_names` field
#   9. Unplanned members        — a sprint member whose slug names no plan.
#                                 REPORTED, AND NOT DRIFT: a slice that merges
#                                 as a PR with no plan file is a normal shape
#                                 here, so this RISES AS WORK SUCCEEDS. It
#                                 carries `unplanned_members=` and is worded
#                                 for what it is, because a reader acts on the
#                                 heading
#  10. Sprint field unset       — a plan listed by a sprint carrying no
#                                 `Sprint:` field. Real, and mechanically
#                                 fixable; the `backfill:` line is copy-paste
#                                 text a PERSON runs, because the field is a
#                                 claim about intent and a script writing one
#                                 would be inventing it. `sprint_unset=`
#  11. Sprint mismatch          — a plan whose `Sprint:` names a DIFFERENT
#                                 sprint than the file listing it. Real, and
#                                 needs a person: a disagreement about what
#                                 shipped where. Prints BOTH names, since a
#                                 reader cannot act knowing one. `sprint_mismatch=`
#                                 These three shared one counter (`sprint_drift=`)
#                                 until 2026-09-11, when it read 57 and nothing
#                                 had ever consumed it. ALL THREE ARE ACTIONABLE
#                                 BUT NON-BLOCKING — someone edits the plan or
#                                 sprint — so they sit with the uncut and prose
#                                 sections and stay out of the `attention` count
#  12. Index drift              — CONVENIENCE level: a plan with no symlink, or
#                                 a phase-less file in the plan directory.
#                                 Since #254 the phase grouping is derived from
#                                 plan content, so nothing depends on these;
#                                 they are browsing gaps, deliberately kept out
#                                 of the `attention` count that gates delivery
#  13. Stale sprint tally       — sprint items left unchecked whose plan is
#                                 delivered or released. Covers CLOSED sprints
#                                 too, because those are the population whose
#                                 tally nothing else will ever recompute. An
#                                 item with no resolvable plan is skipped
#                                 silently — the unplanned-members section
#                                 already catches that. ADVISORY, like it;
#                                 stays out of
#                                 `attention`, gates nothing.
#  14. Double-claimed branches  — a branch listed by MORE THAN ONE plan, naming
#                                 both plans and the wave each lists it under.
#                                 Only meaningful since the matcher anchored
#                                 (#490): before that a dependency CITED in
#                                 prose read as a second claim. A listing MOVED
#                                 to another plan is not a claim, and a group
#                                 where every claimant is terminal (delivered,
#                                 released, superseded, rejected) is history,
#                                 not a decision — neither prints (#1343).
#                                 REPORTS AND NEVER GATES — a double claim is a
#                                 shape for a person to resolve, not a branch
#                                 that cannot move — so it carries
#                                 `double_claims=` and stays out of
#                                 `attention`.
#  15. Stale interrogation rounds — a DRAFT OR DESIGN plan whose recorded `Rounds:` value
#                                 predates its own last amendment, naming the
#                                 round, the commit that last wrote it, and the
#                                 commit that amended the plan after it. A plan
#                                 recording NO round is not a finding: an
#                                 unquestioned plan is honestly unquestioned.
#                                 `Rounds: 0` IS a recorded value. REPORTS AND
#                                 NEVER GATES — a stale round is a hint about a
#                                 badge, not a reason to stop a delivery — so
#                                 it carries `rounds_drift=` and stays out of
#                                 `attention`. Placed after the
#                                 `== blocking sections end ==` marker, which
#                                 is what /plot-deliver's gate reads to.
#  16. Sprint phase vs index    — a sprint whose `Phase:` disagrees with
#                                 `<sprint dir>/active/`: Active with no link,
#                                 or linked while Planned or Closed. TWO
#                                 RECORDS OF ONE FACT, and nothing read the
#                                 pair — measured in both directions twice in
#                                 four days, both found by a person reading the
#                                 directory. Distinct from `sprint_mismatch=`,
#                                 which counts PLANS whose `Sprint:` field
#                                 disagrees; this counts SPRINTS. The phase is
#                                 READ, never derived: a sprint ends when
#                                 somebody says it ended. REPORTS AND NEVER
#                                 GATES — index drift's precedent, since every
#                                 consumer that decides anything reads the
#                                 phase from the file — so it carries
#                                 `sprint_index_drift=` and stays out of
#                                 `attention`.
#  17. Sprint outlived release  — a sprint that is NOT Closed whose declared
#                                 `Release:` has been tagged. Measured:
#                                 `a-half-landed-workflow-says-so` targets
#                                 2.13.0, which shipped as `v2.13.0`, while the
#                                 file reads `Phase: Planning` and none of its
#                                 eight items ever became a plan. The facts come
#                                 from `plot-sprint-release.sh`, which already
#                                 reads a sprint's release and decides nothing —
#                                 a second reader would drift from it. The first
#                                 `N.N.N` in the field is the target, because a
#                                 `Release:` may carry prose after the version.
#                                 REPORTS AND NEVER CLOSES: a shipped release
#                                 says the window passed, not that the work is
#                                 done, so a person closes it. It carries
#                                 `sprint_shipped=` — a third question, distinct
#                                 from `sprint_mismatch=` (plans) and
#                                 `sprint_index_drift=` (phase vs index) — and
#                                 stays out of `attention`.
#  18. Stated waits             — a LIVE slice (Draft or Approved) whose body
#                                 CLAIMS a wait while its branch line carries
#                                 no `waits:`. Two records of one fact, and
#                                 only the annotation reaches the fleet:
#                                 measured 2026-09-06, a slice whose body said
#                                 *"IT WAITS FOR ... (#705)"* read as eligible
#                                 and a person recognising the prose was the
#                                 only thing that stopped it dispatching.
#                                 MATCHES THE CLAIM, NOT THE REFERENCE — the
#                                 drafted rule (a body linking a plan or naming
#                                 a PR) fired on 391 of 477 slices, because
#                                 plans cite each other as context constantly.
#                                 ONE PHRASE, `waits for` / `waits on`, and the
#                                 SUBJECT must be the slice: that anchor is
#                                 what separates a claim from a `--stop` that
#                                 waits for each worker to exit. Backticked
#                                 spans quote the phrase and never claim it.
#                                 REPORTS AND NEVER GATES — the annotation
#                                 names a branch no shell can guess — so it
#                                 carries `stated_waits=` and stays out of
#                                 `attention`.
#  19. Unclaimed work           — a remote branch carrying FILE CHANGES that no
#                                 plan names and no open PR carries. THE
#                                 READING IS FILE CHANGES, NOT COMMITS:
#                                 measured 2026-09-07, seven of twelve such
#                                 branches held only a claim commit and a
#                                 `PLOT-BLOCKED` marker, and those the reaper
#                                 and section 3 already handle. The reading is
#                                 `git diff --name-only main...branch` with
#                                 `PLOT-BLOCKED*` excluded; zero changed files
#                                 is not a finding.
#                                 IT NEVER CLAIMS THE WORK IS UNFINISHED. All
#                                 twelve measured were landed or superseded —
#                                 one of them by a four-line comment quoting
#                                 the branch's own diagnostic output, with the
#                                 instrument deleted. A diagnostic branch is
#                                 exactly where a token search fails: its
#                                 success condition is its own deletion. So the
#                                 finding reports what is measurable — no plan
#                                 names this, no PR carries it — and leaves
#                                 *is it owed?* to the reader.
#                                 IT NAMES THE THREE ANSWERS: open a PR, write
#                                 the plan that claims it, or delete the ref. A
#                                 finding saying only *this exists* leaves the
#                                 reader where the board already left them.
#                                 REPORTS AND NEVER GATES — unclaimed work is a
#                                 legibility gap, not a broken pointer — so it
#                                 carries `unclaimed_work=` and stays out of
#                                 `attention`.
#  24. Unread slice headings    — a slice heading carrying `Branch:` whose wave
#                                 holds no branch, read from the parser field
#                                 `unread_branch_headings`. A narrative empty
#                                 wave carries no `Branch:` and stays silent.
#                                 REPORTS AND NEVER GATES — the plan is not
#                                 broken, its slice is invisible — so it
#                                 carries `unread_headings=` and stays out of
#                                 `attention`.
#  24a. Unread waits            — a `waits:` marker on a branch line whose value
#                                 the parser could not read as a branch, read
#                                 from the parser field `unread_waits`. A marker
#                                 on a prose line (no branch claim) stays silent.
#                                 REPORTS AND NEVER GATES — the annotation is
#                                 unreadable, not the slice broken — so it
#                                 carries `unread_waits=` and stays out of
#                                 `attention`.
#  24b. Unread heading items    — a heading-shape wave's list item that reads as
#                                 a branch claim but names a branch no heading
#                                 in that wave carries, read from the parser
#                                 field `unread_heading_items`. A list item
#                                 naming the branch its own heading already
#                                 claims is read instead, and is silent here.
#                                 REPORTS AND NEVER GATES — the item is
#                                 unattributable, not the slice broken — so it
#                                 carries `unread_heading_items=` and stays out
#                                 of `attention`.
#  24c. Unread branch items     — a list item in a slices/branches/waves
#                                 section that is not a branch claim and yet
#                                 names a branch-prefixed token, read from the
#                                 parser field `unread_branch_items`. Printed
#                                 here with its siblings for documentation
#                                 continuity, but PRINTED ABOVE THE MARKER AND
#                                 BLOCKS DELIVERY, unlike 24/24a/24b: those
#                                 annotate a claim that still reads, so the
#                                 slice is accounted for; this item names a
#                                 branch no claim reads at all, so a plan
#                                 could report every OTHER branch verified
#                                 while this one was never read
#                                 (ewz-kus-portal #3853, #3819). It carries
#                                 its own counter, `unread_branch_items=`, and
#                                 /plot-deliver's gate reads it from ABOVE the
#                                 marker rather than through `attention=`.
#                                 An item is silent where it carries
#                                 `<!-- deferred: … -->` or `<!-- moved -->`,
#                                 or where a claim in the repository it names
#                                 reads every branch token on it.
#
# Configuration is read via plot-config.sh from the adopting project's
# `## Plot Config` (Plan directory, Active index, Delivered index, Branch
# prefixes). Plan files are parsed via plot-plan-meta.sh — the shared plan
# parser — in ONE invocation for all plans (single awk pass), so the sweep
# stays cheap enough for ambient use on every /plot even at ~100 plans.
#
# The main branch is auto-detected from origin/HEAD (self-healing via
# `git remote set-head origin -a` during the fetch) and can be overridden
# with a `## Plot Config` line:
#     - **Main branch:** develop
#
# PR enumeration binds to ORIGIN's git host — gh on GitHub, bb on Bitbucket —
# and degrades to git merge-state alone otherwise (the report header states
# which source was used). Two bundled lists are fetched, both ONE call for the
# whole sweep regardless of plan count: open PRs (section 3) and merged PRs
# (section 2). --no-pr/--offline skip both.
#
# Exit 0 on a completed sweep (an empty section is a valid, healthy result);
# exit 1 only when the sweep cannot run at all (not a git repo).

# No `set -e`: a parse hiccup on one plan file must not abort the whole
# read-only sweep. Keep unset-var and pipe-failure safety.
set -uo pipefail

# Operate on the repo the caller is in (like every plot helper) — NOT the
# script's own checkout: for marketplace installs that would be the plugin
# cache, silently sweeping plot's own repo instead of the adopting project.
repo_root=$(git rev-parse --show-toplevel 2>/dev/null) \
  || { echo "plot-reconcile: not inside a git repository." >&2; exit 1; }
cd "$repo_root" || exit 1

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# Every temp path this scan creates, and its only EXIT/INT/TERM traps.
. "$script_dir/plot-tmp.sh"
cfg() { "$script_dir/plot-config.sh" get "$1" "${2:-}"; }

# Prints one line (+ a rewrite hint) per entry a `plot-plan-meta.sh` field
# reports, and sets REPORT_UNREAD_PAIRS_N to the count. $1=field name,
# $2=jq keys "k1, k2[, k3]", read against each entry with its plan bound as
# $p, $3=printf format (gets basename, k1, k2 and a fourth argument, in that
# order), $4=none-message, $5=the fourth argument (k3 when absent). Every
# value is an argument: none is read as a printf directive.
# Shared by 24a (unread_waits, a literal fourth argument) and 24b
# (unread_heading_items, a k3 note computed from $p.waves). Sets a global rather than
# returning the count on stdout: the per-item lines ARE this function's
# printed report, so a caller cannot capture the count with $(...) without
# swallowing them too.
# Prints TEXT through %b, or FALLBACK and a newline where TEXT is empty.
print_or() { if [ -n "$1" ]; then printf '%b' "$1"; else echo "$2"; fi; }
report_unread_pairs() {
  local field=$1 keys=$2 fmt=$3 none_msg=$4 f k1 k2 k3
  REPORT_UNREAD_PAIRS_N=0
  if [ -n "$plan_json" ]; then
    while IFS="$US" read -r f k1 k2 k3; do
      [ -n "$f" ] || continue
      printf "$fmt" "$(basename "$f")" "$k1" "$k2" "${5-$k3}"
      REPORT_UNREAD_PAIRS_N=$((REPORT_UNREAD_PAIRS_N + 1))
    done < <(printf '%s\n' "$plan_json" \
      | jq -r "select(.phase != \"NONE\") as \$p | .file as \$f | .$field[]? | [\$f, $keys] | join(\"\")")
  fi
  [ "$REPORT_UNREAD_PAIRS_N" -gt 0 ] || echo "  $none_msg"
}

# jq is required: the plan-metadata rows are read through a jq pipe below.
# Without it that pipe yields nothing and every plan-derived section (1, 2,
# 4, 5) would silently report empty — a false "drift=0" clean. Fail loudly
# instead, so a missing jq can never masquerade as a healthy sweep.
command -v jq >/dev/null 2>&1 \
  || { echo "plot-reconcile: jq is required but not found on PATH." >&2; exit 1; }

# Flags (any order, any combination):
#   --no-fetch  skip `git fetch` (offline, or when you just fetched)
#   --no-pr     skip git-host PR enumeration (no `gh/bb pr list` network call) —
#               falls back to git merge-state, same as an absent git-host CLI
#   --offline   both of the above: a fully network-free sweep. Used by the
#               ambient /plot hygiene line so /plot never blocks on the network.
do_fetch=1
do_pr=1
while [ $# -gt 0 ]; do
  case "$1" in
    --no-fetch) do_fetch=0 ;;
    --no-pr)    do_pr=0 ;;
    --offline)  do_fetch=0; do_pr=0 ;;
    *) ;;   # ignore unknown args (keeps $ARGUMENTS pass-through forgiving)
  esac
  shift
done

# ---------------------------------------------------------------------------
# Configuration (## Plot Config, with plot's defaults)
# ---------------------------------------------------------------------------

PLAN_DIR=$(cfg "Plan directory" "docs/plans/"); PLAN_DIR="${PLAN_DIR%/}"
ACTIVE_DIR=$(cfg "Active index" "$PLAN_DIR/active/"); ACTIVE_DIR="${ACTIVE_DIR%/}"
DELIVERED_DIR=$(cfg "Delivered index" "$PLAN_DIR/delivered/"); DELIVERED_DIR="${DELIVERED_DIR%/}"

# "idea/, feature/, bug/, docs/, infra/" -> "idea|feature|bug|docs|infra"
# Hours after which a bare claim is worth a second look. A DURATION, so it is
# deliberately NOT `Sprint stall limit` — that counts iterations without a
# deliverable in a serial run, which is a different quantity. Reusing it would
# have silently read "3 iterations" as "3 hours".
CLAIM_STALE_H=$(cfg "Claim stale after" "24")
PREFIX_RE=$(cfg "Branch prefixes" "idea/, feature/, bug/, docs/, infra/" \
  | tr -d ' /' | tr ',' '|')

# ---------------------------------------------------------------------------
# 0. Fetch (read-only) + main-branch detection + ref state
# ---------------------------------------------------------------------------

if [ "$do_fetch" = 1 ]; then
  git fetch origin --prune >/dev/null 2>&1 || true
fi

# Main branch: `## Plot Config` override, else `default_branch`, which repairs
# an unresolvable origin/HEAD before answering, else `main`.
#
# THE SELF-HEAL HERE COULD NOT SEE THE CORRUPTION IT WAS WRITTEN FOR. It ran
# `set-head` only when the symref was UNSET — and a symref pointing at a branch
# that no longer exists is not unset: it returns a plausible name and exits 0.
# Measured 2026-09-04, that is exactly the state the estate reached twice.
# shellcheck source=plot-default-branch.sh
. "$script_dir/plot-default-branch.sh"
# shellcheck source=plot-desk-dirt.sh
. "$script_dir/plot-desk-dirt.sh"
MAIN=$(cfg "Main branch")
[ -n "$MAIN" ] || MAIN=$(default_branch)

# Branches whose tip is already contained in origin/<main>.
#
# ANCESTRY, AND IT IS EVIDENCE RATHER THAN THE ANSWER. Read alone it is wrong
# about every squash-merged branch there is: the squashed commit is not the
# branch's commit, so the ref stays ahead of main forever. Measured 2026-09-04
# on this estate — ten merged branches still carrying a ref, ancestry
# disagreeing with the host on TEN OF TEN.
#
# `branch_merged` below is what the sections ask. It reads the HOST first, from
# the merged-PR list this scan already fetches in one bundled call, and falls
# back to this set — which stays because it is the answer that survives a host
# nobody can reach, and because a branch pushed straight to main carries no PR
# at all.
#
# The name says what it holds. It said `merged_branches` until 2026-09-04, and
# a set named for the question rather than for its evidence is how the two came
# to be treated as one thing.
#
# plot-ancestry: evidence — handed to `branch_merged`, which asks the host's
# merged-PR list first and reads this only where no PR exists to read.
ancestor_of_main=$(git branch -r --merged "origin/$MAIN" 2>/dev/null \
  | sed 's/^[[:space:]]*//; s#^origin/##' \
  | grep -vE "^($MAIN|HEAD)" )

# All remote impl/idea branches under the configured prefixes.
all_branches=$(git branch -r 2>/dev/null \
  | sed 's/^[[:space:]]*//; s#^origin/##' \
  | grep -E "^($PREFIX_RE)/" )

# Open-PR source branches, from the git-host CLI matching ORIGIN — the
# scan compares origin/* refs, so PR state must come from the same remote (a
# repo can carry extra remotes on other git hosts; letting gh/bb resolve "any"
# remote would silently enumerate the wrong repo's PRs). Unknown host →
# degraded (git merge-state only).
#
# PR_SOURCE states (named states, machine-countable):
#   absent  — no CLI installed matching the host
#   failed  — CLI present but call failed (429, 401, network error)
#   gh/bb   — CLI present, call succeeded (including zero open PRs)
#   off     — deliberately skipped via --no-pr/--offline
#   degraded — legacy state, kept for backwards compatibility when host unknown
#
# PR_ERROR carries the CLI's first stderr line, beside the state. A machine
# reads the state; a human reads the reason.
PR_SOURCE="degraded"
PR_ERROR=""            # first stderr line from the CLI, if failed
open_prs=""            # head branch names, one per open PR
open_pr_heads=""       # "<number> <head>" lines, same PRs — section 3 names the
                       # PR a branch is contained in, which needs the number.

# How many MERGED PRs to fetch for the single-PR-plan check below. The default
# page size (30) is far too small: on plot's own repo it reaches back only to
# #90, so #40 — `idea/kanban-board-v1`, the five-week-late plan this check
# exists to find — is invisible at the default. Too low silently misses old
# plans, which is precisely this check's own failure mode; the cost of going
# high is a single page-walk, not a per-plan call. Measured on plot's repo
# (106 merged PRs): limit 200 ≈ 0.79-0.92 s, limit 500 ≈ 0.81-1.06 s — the
# round trip dominates, so headroom is nearly free. Saturation is REPORTED
# rather than silent (see MERGED_PR_TRUNCATED below).
MERGED_PR_LIMIT=500
merged_pr_heads=""       # "<number> <head>" lines, one per merged PR
# The row count a truncated Bitbucket page ACTUALLY returned, read off
# `plot-host.sh`'s own "possibly truncated (<count> rows, ...)" stderr line
# (`pr_list_report_truncation`) rather than recomputed — Bitbucket's real page
# is 50, not `MERGED_PR_LIMIT`'s 500, and the two notes below must say which
# number was applied. Empty unless a Bitbucket page truncated; GitHub honours
# `--limit`, so its note keeps naming `MERGED_PR_LIMIT` and never sets this.
MERGED_PR_TRUNCATED=0; MERGED_PR_TRUNCATED_COUNT=    # 1/count when the host says the page can't prove completeness

# Drop the leading PR number from "<number> <head>" lines. A branch name may
# contain spaces in principle, so take everything AFTER the first field rather
# than the second field alone.
pr_head_branches() { # $1="<number> <head>" lines → head lines
  printf '%s\n' "$1" | sed -n 's/^[0-9][0-9]*  *//p'
}

# THE HOST IS ASKED THROUGH `plot-host.sh`, never `gh` or `bb` directly.
#
# Until 2026-09-05 this function held its own copy of the backend split: a
# `case` on origin's URL, a `command -v` probe per CLI, two query shapes for
# GitHub and three for Bitbucket (bb >=3.1 field form, the older full-object
# fallback, and their two separate jq parses). Every one of those is a decision
# the adapter already makes, and holding a second copy is how the two came to
# disagree — `plot-host.sh` learned Bitbucket's `DECLINED`-is-`CLOSED`
# normalisation and its rate-limit exit codes, and this copy did not.
#
# `pr-list` answers on both backends and emits ONE shape: JSON lines carrying
# `number` and `head`, already normalised. So the parse below is backend-blind,
# which is what the duplication cost us.
#
# EVERY STATE THIS FUNCTION REPORTED IS STILL REPORTED, and the mapping is the
# only new thing here. The adapter has no `command -v` probe — it calls the CLI
# and lets it fail — so an absent CLI arrives as a failed call whose stderr says
# `command not found`, and that text is what separates `absent` from `failed`.
# Both were exit-0-with-a-state before and both still are: the scan degrades,
# it does not die.
#
# TWO CALLS, NOT ONE. `--state all` would fetch both lists in a single round
# trip, but the two are consumed differently — open PRs gate section 3, merged
# heads answer the single-PR-plan check, and only the merged one is truncation
# -checked against `MERGED_PR_LIMIT`. A merged list capped at 500 and an open
# list capped at nothing cannot share a limit, and a shared page would let
# hundreds of merged PRs crowd out the open ones the scan actually gates on.
#
# THE ERROR TEXT IS THE CLI'S OWN, carried through the adapter's stderr. A
# machine reads `PR_SOURCE`; a person reads `PR_ERROR`, and "HTTP 429" said by
# the host is worth more than any word this scan could substitute.
load_open_pr_branches() {
  local out err rc tmpstderr host_script backend

  host_script="$script_dir/plot-host.sh"
  if [ ! -r "$host_script" ]; then
    PR_SOURCE="absent"; PR_ERROR="plot-host.sh not found beside this script"; return 0
  fi

  # ORIGIN NAMES THE HOST, AND THE ADAPTER TALKS TO IT. These are two different
  # facts and this function now holds only the first.
  #
  # WHY ORIGIN AND NOT `plot-host.sh backend`. The adapter resolves its backend
  # from the `Git host` config key, defaulting to github — a DECLARATION about
  # the repo. This scan needs the host that origin actually points at, because
  # it compares `origin/*` refs and a repo may carry extra remotes on other
  # hosts: letting the CLI resolve "any" remote silently enumerates the wrong
  # repo's PRs. That was this function's original reason for the URL `case` and
  # it is untouched by routing. A Bitbucket checkout that never wrote the config
  # key still reads `pr_source=bb` here, as it always has.
  #
  # `PLOT_HOST` IS HOW THE ANSWER IS CARRIED, and it is the adapter's own
  # documented override — `plot-host.sh:1306`, "$PLOT_HOST (github|bitbucket)
  # wins". So the scan states which host it means and the adapter obeys, rather
  # than each reaching a private conclusion. Exported for the call only; a repo
  # whose config disagrees with its origin is still asking about origin, which
  # is the only remote whose refs this scan reads.
  #
  # `degraded` SURVIVES as the legacy state for an origin on neither host — the
  # host is unknown rather than broken, and git merge-state alone still answers.
  local url host_env slug repo_args
  url=$(git remote get-url origin 2>/dev/null) || return 0
  case "$url" in
    *github.com*) backend="gh"; host_env="github" ;;
    *bitbucket*)  backend="bb"; host_env="bitbucket" ;;
    *) return 0 ;;
  esac

  # PIN THE LIST TO ORIGIN'S REPOSITORY, for the same reason the host is read
  # from origin one comment up: this scan joins the PR list against `origin/*`
  # refs, and a checkout with a second remote on the same host lets an unpinned
  # list enumerate the other repository — every branch would read as having no
  # open PR, and section 3 would call the whole estate orphaned.
  #
  # GitHub only. `bb` is already scoped to the repository it is run in and
  # takes no `-R`, so passing one would fail the call rather than narrow it.
  repo_args=""
  if [ "$backend" = "gh" ]; then
    slug=$(printf '%s' "$url" | sed -E 's#\.git$##; s#^.*[:/]([^/]+/[^/]+)$#\1#')
    [ -n "$slug" ] && repo_args="--repo $slug"
  fi

  plot_tmpfile tmpstderr reconcile-pr-err \
    || { PR_SOURCE="failed"; PR_ERROR="could not create a temp file"; return 0; }

  # SEPARATE call from parse: capture the adapter's own exit status, not jq's.
  # A 429 makes it exit 5; testing `$?` after a pipe loses that.
  out=$(PLOT_HOST="$host_env" bash "$host_script" pr-list --state open $repo_args </dev/null 2>"$tmpstderr")
  rc=$?
  err=$(head -1 "$tmpstderr" 2>/dev/null)
  if [ "$rc" -ne 0 ]; then
    # An absent CLI is a CONFIGURATION, not a fault, and it was `absent` here
    # long before the adapter existed. The adapter cannot tell them apart by
    # exit code — `plot-host.sh` exits 3 for a missing binary and for a genuine
    # transport failure alike — so the CLI's own words decide, the same reading
    # `plot-fleet-scan.sh` makes of the same stderr.
    case "$err" in
      *"command not found"*|*"not found"*|*"No such file or directory"*)
        PR_SOURCE="absent"; PR_ERROR="${backend} not found on PATH" ;;
      *)
        PR_SOURCE="failed"; PR_ERROR="${err:-plot-host.sh exited $rc}" ;;
    esac
    return 0
  fi
  # SUCCESS — empty output is a VALUE (zero open PRs), not a failure.
  #
  # `number` AND `head` from one call: the head alone answers "is this branch
  # the PR's head", the number is needed to name the PR a branch is contained
  # in (section 3). The adapter emits both on every line.
  PR_SOURCE="$backend"
  open_pr_heads=$(printf '%s' "$out" | jq -r 'select(.number != null) | "\(.number) \(.head)"' 2>/dev/null)
  open_prs=$(pr_head_branches "$open_pr_heads")

  # The merged counterpart is NOT fetched here. It is asked after the plans are
  # parsed, by `load_merged_pr_heads`, because the PR index answers it first and
  # the index needs to know which branches the sections will ask about. The
  # host and repository this call resolved travel to it unchanged.
  MERGED_HOST_SCRIPT="$host_script"; MERGED_HOST_ENV="$host_env"; MERGED_REPO_ARGS="$repo_args"
}
MERGED_HOST_SCRIPT=""; MERGED_HOST_ENV=""; MERGED_REPO_ARGS=""
if [ "$do_pr" = 1 ]; then
  load_open_pr_branches
else
  PR_SOURCE="off"   # deliberately skipped (--no-pr/--offline), not a failure
fi

# Open-PR info is trustworthy only from a real git-host listing. When it isn't
# (absent/failed/degraded/off), the stale-branch section leans on git
# merge-state alone — and when pr_source is absent or failed, section 3 is
# suppressed entirely (no rows printed) because the predicate "no open PR"
# cannot be evaluated.
case "$PR_SOURCE" in gh|bb) pr_reliable=1 ;; *) pr_reliable=0 ;; esac

echo "plot-reconcile sweep — $(git rev-parse --short "origin/$MAIN" 2>/dev/null) on origin/$MAIN"
if [ "$pr_reliable" = 1 ]; then
  echo "PR state: $PR_SOURCE pr list (open PRs enumerated)"
elif [ "$PR_SOURCE" = off ]; then
  echo "PR state: skipped (--no-pr) — git merge-state only; no git-host network call."
  echo "          (stale-branch section may over-list branches with an open PR;"
  echo "           run /plot-reconcile without --offline for the precise list.)"
  # The banner names the sections that degrade — the absent/failed arms below
  # set that shape, and section 6 belongs in it. It asked the host once per
  # delivered plan until 2026-09-17, so the promise on the line above was one
  # this scan did not keep.
  echo "          Section 6 (delivered but released) not evaluated — a release"
  echo "          version is the host's answer, and the flag declines to ask."
elif [ "$PR_SOURCE" = absent ]; then
  echo "PR state: ABSENT — no git-host CLI (gh/bb) found on PATH."
  echo "          Section 3 (stale branches) not evaluated — cannot determine which"
  echo "          branches have an open PR without a working CLI."
elif [ "$PR_SOURCE" = failed ]; then
  echo "PR state: FAILED — $PR_ERROR"
  echo "          Section 3 (stale branches) not evaluated — the git-host call failed."
else
  echo "PR state: DEGRADED — no git-host CLI (gh/bb) available; using git merge-state only."
  echo "          (stale-branch section may over-list branches with an open PR;"
  echo "           confirm each before deleting.)"
fi
if [ ! -d "$PLAN_DIR" ]; then
  echo "warning: plan directory '$PLAN_DIR' not found — no plans scanned."
  echo "         (Check the '## Plot Config' section: Plan directory.)"
fi
echo

# ---------------------------------------------------------------------------
# Parse ALL plans once (single parser invocation, single awk pass), then
# flatten to delimited rows:
#   file | phase | phase_raw | phase_alt | phase_alt_raw
#        | branches(space-joined) | prs(comma-joined) | type | sprint
# joined by the ASCII unit separator (0x1f) — NOT tab: tab is IFS whitespace,
# so bash `read` collapses runs of it and empty fields (phase_alt_raw is
# usually empty) would shift every later field left. A non-whitespace IFS
# preserves empty fields. Sections 1, 2, 4, 5, and 9 all read from these rows —
# no re-parsing.
# ---------------------------------------------------------------------------

US=$'\x1f'
plan_rows=""
plan_json=""
set -- "$PLAN_DIR"/[0-9]*.md
if [ -f "${1:-}" ]; then
  # ONE parser invocation for the whole sweep (see the single-pass note above).
  # Captured raw as JSON lines so the unsliced-wave section (7) can read the
  # `waves[]` structure without a second call and without a second parser — the
  # parser is the format contract, and `a-plan-branch-can-be-a-parser-artifact`
  # is the failure a hand-rolled branch count would reproduce.
  plan_json=$("$script_dir/plot-plan-meta.sh" "$@" --prefixes "$PREFIX_RE" 2>/dev/null)
  plan_rows=$(printf '%s\n' "$plan_json" \
    | jq -r '[.file, .phase, .phase_raw, .phase_alt, .phase_alt_raw,
              (.branches | join(" ")), (.prs | map(tostring) | join(",")),
              (.type // ""), (.sprint // "")] | join("\u001f")')
fi

# Branches (space-joined) recorded for a plan file, from the parsed rows.
plan_branches() { # $1=plan file path
  printf '%s\n' "$plan_rows" | awk -F"$US" -v f="$1" '$1 == f { print $6; exit }'
}

# ---------------------------------------------------------------------------
# The merged-PR list — the PR index first, the host for what it cannot answer.
#
# FOUR SECTIONS ASK ONE QUESTION of this list: *did a PR with this head merge?*
# Section 2 asks it of every branch an Approved plan names, sections 3, 19 and
# 20 of every remote branch, and section 21 of every worktree's branch. That set
# is known here, after the plans are parsed, and not before — which is why the
# list is loaded here rather than beside the open list.
#
# THE INDEX IS ASKED FIRST, through `board/plot-pr-index-lookup.mjs`, the bundle
# `plot-impl-status.sh` already reads it with. Never `jq` over the file:
# `decodePrIndex` owns the version check, and a second reader drifts the first
# time `PR_INDEX_VERSION` moves. The bundle resolves the store from
# `--git-common-dir` and honours `PLOT_PR_INDEX_HOME`, so a desk reads the same
# file as the main checkout.
#
# ONLY A MERGED ROW IS TAKEN, because a merged PR cannot revert on the host —
# `PLOT_TERMINAL_CACHE`'s licence, adopted whole. The bundle answers `ask` for
# anything else, and for a branch the store holds no row for: `complete: false`
# records that a missing row may never have been seen, so absence is a reason to
# ask and never an answer.
#
# THE HOST IS ASKED ONCE, AS BEFORE, UNLESS THE INDEX ANSWERED EVERY BRANCH.
# One unanswered branch costs the same single bundled call it always cost; a
# per-branch fallback would cost more than the list it replaces. So the saving
# is the whole call or nothing, and it is whole only when no asked branch is
# still in flight.
#
# WHERE BOTH ANSWER, THE LIST IS THEIR UNION, the host's lines first. The host
# page stops at `MERGED_PR_LIMIT`; the store holds every merged PR a board has
# seen, older ones included, and each of its merged rows is true. Host lines
# first keeps `merged_pr_for_branch` naming the PR the host named, so a store
# adds findings and never changes one. The truncation note still counts the
# host page alone, because that is the page that was cut.
#
# A STALE INDEX ROW CANNOT SHADOW A FRESHER HOST ANSWER. Only MERGED rows enter
# the union, and a merged PR cannot revert, so no later host answer contradicts
# one. The host page lists merged PRs only: a head missing from it says nothing
# about that head, so it has no answer an index row could hide. Where both name
# a head, the host's line is first and `merged_pr_for_branch` prints its number.
#
# IT READS AND NEVER WRITES. What the host answered here is not folded back into
# the store: a second writer beside the board races, since `rename` makes each
# write atomic and not the read-fold-write sequence around it.
#
# NOT ASKED UNDER `--offline`/`--no-pr` OR ON A FAILED OPEN LIST, which is when
# the host call was never made either. Those runs report exactly what they
# reported before the index existed, and sections 20 and 21 are gated on
# `pr_reliable` in both, so a store could not reach them there anyway.
#
# A MISSING BUNDLE, A NODE THAT WILL NOT RUN, OR NO STORE all leave the index
# answer empty, and the host is asked exactly as before.
merged_asked_branches() { # → the branches the sections ask about, one per line
  {
    printf '%s\n' "$all_branches"
    printf '%s\n' "$plan_rows" | awk -F"$US" '$2 == "approved" { print $6 }' | tr ' ' '\n'
    git worktree list --porcelain 2>/dev/null | sed -n 's#^branch refs/heads/##p'
  } | awk -v m="$MAIN" 'NF && $0 != m && $0 !~ /^release\// && !seen[$0]++'
}

load_merged_pr_heads() {
  local asked index_heads="" host_heads="" out lookup unanswered
  [ "$pr_reliable" = 1 ] || return 0

  asked=$(merged_asked_branches)
  unanswered=$(printf '%s\n' "$asked" | grep -c .)
  lookup="$script_dir/board/plot-pr-index-lookup.mjs"
  if [ -n "$asked" ] && [ -f "$lookup" ] && command -v node >/dev/null 2>&1; then
    # One query per branch, `-<TAB><branch>`: match the branch against merged
    # heads. An answered line is `<number>\t<state>\t<draft>\t<url>\t<head>`,
    # an unanswered one `-\task\t...`; only the first carries a number.
    index_heads=$(printf '%s\n' "$asked" | sed 's/^/-	/' \
      | node "$lookup" "$MERGED_HOST_ENV" 2>/dev/null \
      | awk -F'\t' '$1 ~ /^[0-9]+$/ && $2 == "MERGED" { print $1 " " $5 }')
    if [ -n "$index_heads" ]; then
      unanswered=$(printf '%s\n' "$asked" \
        | awk 'NR == FNR { sub(/^[0-9]+ /, ""); have[$0] = 1; next } !have[$0]' \
            <(printf '%s\n' "$index_heads") - \
        | grep -c .)
    fi
  fi

  if [ "$unanswered" -gt 0 ]; then
    # Bundled: ONE call for all plans, so cost is constant in plan count. A
    # failure here is TOLERATED and always was — the merged list feeds advisory
    # checks, and section 2 says so in its own note when the heads are missing.
    # STDERR IS KEPT: `plot-host.sh` already decides completeness
    # (`pr_list_report_truncation`) and prints it as "possibly truncated" —
    # reading that carries the adapter's verdict rather than re-deriving it.
    local host_err=""; plot_tmpfile host_err reconcile-merged-list-err || host_err=""
    if [ -n "$host_err" ] && out=$(PLOT_HOST="$MERGED_HOST_ENV" bash "$MERGED_HOST_SCRIPT" pr-list --state merged --limit "$MERGED_PR_LIMIT" $MERGED_REPO_ARGS </dev/null 2>"$host_err"); then
      host_heads=$(printf '%s' "$out" | jq -r 'select(.number != null) | "\(.number) \(.head)"' 2>/dev/null)
    fi
    # Bitbucket only: GitHub's note keeps naming `MERGED_PR_LIMIT` (its
    # honoured ceiling), so the count is read only on that backend — off the
    # same stderr line plot-host.sh already wrote, not a second call.
    [ -n "$host_err" ] && grep -q 'possibly truncated' "$host_err" 2>/dev/null && { MERGED_PR_TRUNCATED=1; [ "$MERGED_HOST_ENV" = bitbucket ] && MERGED_PR_TRUNCATED_COUNT=$(grep -oE '\([0-9]+ rows' "$host_err" | grep -oE '[0-9]+' | head -1); }
    rm -f "$host_err"
  fi

  merged_pr_heads=$(printf '%s\n%s\n' "$host_heads" "$index_heads" | grep .)
}
load_merged_pr_heads

# Is this remote branch an empty CLAIM — a ref pushed to take work atomically,
# holding no commits of its own? Distinct from "merged" (real work, landed) and
# from "orphan" (real work, never landed).
# `real_commits` counts the commits beyond main that are NOT claim markers. A
# claim marker must be BOTH titled `plot: claim ...` AND empty (its tree equals
# its parent's) — the subject alone is not evidence. A human commit titled
# "plot: claim handling refactor" carrying real files would otherwise read as
# an empty claim, and with a deferred: annotation the reaper would offer to
# DELETE real work. An `unknown` count is not a claim.
is_empty_claim() { # $1=branch
  local ahead real
  git show-ref -q --verify "refs/remotes/origin/$1" </dev/null 2>/dev/null || return 1
  ahead=$(git rev-list --count "origin/$MAIN..origin/$1" </dev/null 2>/dev/null || echo 0)
  # Claim commits are empty markers pushed to take a branch (see
  # plot-dispatch.sh, "THE CLAIM"). A branch carrying only those is claimed but
  # unworked; one carrying any real commit is work in progress, not a claim.
  [ "$ahead" -gt 0 ] || return 1   # nothing of its own → merged work, not a claim
  real=$(real_commits . "origin/$MAIN..origin/$1")
  [ "$real" = "0" ]
}
# A branch with NO commits of its own is deliberately not treated as a claim,
# even though pre-claim-commit fleets produced exactly that shape. Such a
# branch is indistinguishable from merged work — which is why claims carry a
# commit now. Reporting merged branches as claimed would hide real deletion
# candidates, so the ambiguous legacy shape falls through to the stale-branch
# logic instead.

# How did this claim end? Git cannot say — an abandoned claim and a dead worker
# leave the identical empty branch. The plan annotation is the only signal, and
# reading it here is the ONE deliberate exception to "no gate reads the
# annotation": this gate decides CLEANUP, not work, so a wrong annotation costs
# at most a missed cleanup — never lost or duplicated work.
# How old is this claim, in whole days? The claim ref's commit date is when the
# worker took the branch.
claim_age_days() { # $1=branch → integer days
  local when now
  when=$(git log -1 --format=%ct "origin/$1" </dev/null 2>/dev/null) || { echo 0; return; }
  [ -n "$when" ] || { echo 0; return; }
  now=$(date -u +%s)
  echo $(( (now - when) / 86400 ))
}

# Branches the plans gave up, one `branch<TAB>plan<TAB>date` row each, from
# `branchGivenUpBy` (the reaper's rule) through `board/plot-given-up.mjs`: once
# per reconcile pass. Absent is not false — no bundle, no node, no plans or a
# failing bundle leave it empty, and every branch keeps its other classification.
GIVEN_UP=$(printf '%s\n' "$plan_json" | node "$script_dir/board/plot-given-up.mjs" "$ACTIVE_DIR" 2>/dev/null) || GIVEN_UP=""
# $1=branch → "kept by <plan file> (deferred <date>)" when the plans gave it up, else nothing
given_up_row() { printf '%s\n' "$GIVEN_UP" | awk -F'\t' -v b="$1" '$1 == b { n = split($2, p, "/"); print "kept by " p[n] " (deferred " $3 ")"; exit }'; }

# Is this branch an ANCESTOR of some open PR's head — work in flight on a
# stack, rather than work nobody picked up? Echoes the PR number of the first
# such PR, or nothing. Asking only "is it the head" (the test above) misses
# every branch below the top of a stack: on this repo's own history seven of
# eight `stale=` entries were branches contained in one open PR, which is
# enough false noise to make a person stop reading the section.
#
# Cost is one merge-base per candidate per open PR — branches x open PRs, both
# small, and only reached by branches that already failed the head test.
contained_in_open_pr() { # $1=branch → PR number, or empty
  local br="$1" n head
  [ -n "$open_pr_heads" ] || return 1
  git show-ref -q --verify "refs/remotes/origin/$br" </dev/null 2>/dev/null || return 1
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    n=${line%% *}
    head=${line#* }
    [ "$head" = "$br" ] && continue   # itself; the head test already ran
    git show-ref -q --verify "refs/remotes/origin/$head" </dev/null 2>/dev/null || continue
    # plot-ancestry: prefilter — this asks whether one branch sits BELOW an open
    # PR's head, never whether either landed. A miss prints one extra `orphan`
    # row for a person to read; it hides nothing.
    if git merge-base --is-ancestor "origin/$br" "origin/$head" </dev/null 2>/dev/null; then
      echo "$n"; return 0
    fi
  done <<< "$open_pr_heads"
  return 1
}

# --- The index, read once ------------------------------------------------
#
# Both index directories are resolved in ONE pass here, before any loop that
# asks about them. Three sites used to walk these directories: the phase/symlink
# lookup below (once per plan, twice — 130,128 forks over 297 plans), section
# 4's `active/` walk, and section 5's dangling-link loop. All three now read
# these arrays and fork nothing.
#
# WHY `ls -l` AND NOT `readlink`: `readlink` answers one link per fork, and a
# fork on a loaded machine costs 38 ms against 0.045 ms for a fork-free loop
# iteration — 840x. Building an index with one fork per link is still 366 forks
# and was measured at 22.7 s, so "build an index" is not the fix; *stop forking*
# is. `ls -l` prints every link beside its target in one process: 0.081-0.529 s
# for all 366 links, against 13.7 s for 366 `readlink` forks.
#
# `find -exec readlink {} +` is likewise one fork and is NOT usable: it prints
# targets without their links, and section 1 must name the link file in its
# `fix:` command.
#
# THE `*.md` GLOB IS A FILTER, NOT A CONVENIENCE. The walk it replaces
# enumerated `"$dir"/*.md`, so a link whose NAME does not end `.md` was
# invisible to it whatever it pointed at. A bare `ls -l "$dir"` applies no such
# filter and would answer *linked* where this answers *not linked*, changing
# `index_drift=` and — where the phase disagrees — emitting a section 1 drift
# row naming a path that is not an index entry. These directories are
# demonstrably not curated: `docs/plans/active/` holds `.omc`, a directory.
#
# FIRST MATCH WINS, because the walk returned the first glob match and stopped.
# Three plans here carry two links each within `delivered/`
# (`a-refused-dispatch-asks-for-a-brief`, `an-idle-agent-is-not-a-stalled-one`,
# `the-board-says-slice`), so a last-wins index prints a different link path in
# section 1's `fix:`. All three are delivered and linked from `delivered/`, so
# they are NOT in drift — a byte-identity diff of the report passes while the
# index is wrong, which is why the rule is stated here rather than trusted to a
# diff. `ls` sorts its arguments exactly as bash's glob does (verified over both
# directories, 368 links, orders identical), so reading in `ls` order and
# keeping the first entry per target reproduces the walk's choice.
#
# A name containing ` -> ` or a newline would defeat this parse. No such name
# exists in this estate; `find -print0` is the answer if one ever does.
#
# NO ASSOCIATIVE ARRAY. `declare -A` is bash 4 and macOS ships bash 3.2, so a
# script using one does not run for an operator on a stock Mac — it fails to
# parse, rather than misbehaving. `test/reconcile/mergequeue.test.ts` gates
# this and its own comment names the trap: CI runs bash 5, so no fixture
# catches it. The index is therefore one newline-delimited string per
# directory, "\n<target>\t<link>" per entry, read with parameter expansion.
#
# FIRST MATCH WINS FOR FREE, and that is why this shape is the right one rather
# than a workaround. `${s#*"$needle"}` strips to the FIRST occurrence, so the
# earliest link recorded for a target is the one returned — the rule an
# associative index had to enforce with an explicit "only if unset" guard is
# structural here, the same way matching `*" -> "*` gives the `[ -L ]` test for
# free. Three plans on this estate carry two links each within `delivered/`.

IDX_ACTIVE=""                 # "\n<target>\t<link>" per link, in ls order
IDX_DELIVERED=""
IDX_ACTIVE_TARGETS=()         # every active/ link's target basename, in ls order
IDX_DANGLING=()               # "link<TAB>raw target" for every link resolving to nothing

# $1 = index directory, $2 = name of the variable to hold its index string.
# It assigns rather than echoing: a command substitution would run the loop in a
# SUBSHELL, and the two array consumers below — section 4's targets and section
# 5's dangling links — would be filled there and lost on return. Process
# substitution keeps the loop in this shell, which is the same reason `while
# read < <(...)` is used instead of a pipe.
read_index() {
  local dir="$1" into="$2" line link target raw out=""
  [ -d "$dir" ] || return 0
  # One fork for the whole directory. `2>/dev/null` covers an empty directory,
  # where the glob stays literal and `ls` reports it missing — no error, no
  # finding, which is the specified behaviour.
  while IFS= read -r line; do
    case "$line" in *" -> "*) ;; *) continue ;; esac
    link=${line%% -> *}; link=${link##* }   # trailing field before the arrow
    raw=${line#* -> }                       # exactly what `readlink` prints
    target=${raw##*/}                       # ../2026-01-01-x.md -> 2026-01-01-x.md
    out+="
$target	$link"
    if [ "$dir" = "$ACTIVE_DIR" ]; then
      IDX_ACTIVE_TARGETS+=("$target")
    fi
    # `[ -e ]` is a builtin — the dangling test costs no fork either. The RAW
    # target is kept, not the basename: section 5 prints what `readlink` printed.
    [ -e "$link" ] || IDX_DANGLING+=("$link	$raw")
  done < <(ls -l "$dir"/*.md 2>/dev/null)
  # `eval` on a name this script controls — bash 3.2 has no `declare -n`, and
  # the two call sites below pass literals.
  eval "$into=\$out"
}

read_index "$ACTIVE_DIR"    IDX_ACTIVE
read_index "$DELIVERED_DIR" IDX_DELIVERED

# The lookup is written INLINE at its one call site rather than wrapped in a
# function here. A function returning a value in bash must echo it, and the
# caller must then use `$(...)` — which is a fork, once per plan, which is the
# whole defect this replaces. The three lines it would have saved are not worth
# reintroducing 297 processes.

n_drift=0; n_mnd=0; n_stale=0; n_att=0; n_conc=0; n_claims=0; n_unrel=0
n_unsliced=0; n_prose=0; n_unplanned_members=0; n_sprint_unset=0; n_sprint_mismatch=0
n_stale_tally=0; n_idx=0; n_double=0
n_rounds_drift=0; n_sprint_idx=0; n_sprint_ship=0; n_stated=0; n_unclaimed=0; n_merged_refs=0
n_review_bypass=0
n_no_changeset=0

# ---------------------------------------------------------------------------
# 1. Phase <-> symlink drift  (plot-managed plans only)
# 5. Needs attention          (collected here in the same pass)
# 7. Index drift, convenience level (also collected here)
# ---------------------------------------------------------------------------

drift_out=""
attention_out=""
index_out=""

while IFS="$US" read -r f st raw_phase alt alt_raw _branches _prs _ptype _psprint; do
  [ -n "$f" ] || continue
  base=${f##*/}   # not `basename` — that is one fork per plan, 297 per sweep

  # Answered from the index read once above. No fork per plan, where this pair
  # used to walk both directories and fork `readlink`+`sed` per link passed.
  # Answered from the index read once above. INLINE, never `$(index_link ...)`:
  # a command substitution is a fork, and one per plan is the 53.3 s shape the
  # plan's Notes record as indistinguishable from the fast one by reading the
  # diff. `${s#*"$needle"}` takes the FIRST match, which is the rule the walk
  # this replaces followed by returning early.
  _needle="
$base	"
  in_active=""; in_delivered=""
  case "$IDX_ACTIVE" in *"$_needle"*)
    _rest=${IDX_ACTIVE#*"$_needle"}; in_active=${_rest%%
*} ;;
  esac
  case "$IDX_DELIVERED" in *"$_needle"*)
    _rest=${IDX_DELIVERED#*"$_needle"}; in_delivered=${_rest%%
*} ;;
  esac

  # --- A file with no phase field is NOT A PLAN, and says so at convenience
  # level rather than counting as attention.
  #
  # THIS RESOLVES A DISAGREEMENT BETWEEN TWO CONSUMERS OF ONE DIRECTORY.
  # plot-fleet-scan.sh (#254) decided the rule: a `.md` file in $PLAN_DIR whose
  # `phase` parses as NONE never claimed to be a plan, so the pulse does not
  # enumerate it — measured in plot's own repo, two such files are a worker
  # report and an open-questions note. This script used to call the SAME file a
  # plan needing attention. Two scripts, one file, opposite verdicts is exactly
  # the shape of the invisible-plan incident this plan exists to close, so the
  # split is settled here rather than left for a reader to discover.
  #
  # Settled in #254's direction — not a plan — because the alternative puts the
  # format contract in two places. plot-plan-meta.sh is the contract (Manifesto
  # Principle 3); "is this a plan" is its answer, and a maintenance sweep that
  # answered differently would be a second implementation free to drift from
  # the first. UNKNOWN stays attention for the same reason it stays a plan
  # there: a declared-but-unrecognised phase IS a plan with a bad field.
  #
  # It is not silently dropped, because the visibility the old line bought was
  # real: a phase-less file in the plan directory is still worth a human
  # glance, and the index-drift section is where a glance-level finding belongs
  # now. What
  # changes is the claim — "nobody classified this" instead of "this plan is
  # broken" — and that it no longer inflates the `attention` count that gates
  # /plot-deliver and the /plot hygiene line.
  if [ "$st" = NONE ]; then
    index_out+="  $base — no phase field → not a plan (decision log / note?)\n"
    n_idx=$((n_idx + 1))
    continue   # non-plans are not subject to drift or index rules
  fi
  if [ "$st" = UNKNOWN ]; then
    attention_out+="  $base — unrecognized phase: '$raw_phase'\n"
    n_att=$((n_att + 1))
  fi
  if [ -n "$alt_raw" ] && [ "$alt" != NONE ] && [ "$alt" != "$st" ]; then
    attention_out+="  $base — status: '$raw_phase' disagrees with phase: '$alt_raw' (phase is machine-read)\n"
    n_att=$((n_att + 1))
  fi
  # --- An unlinked plan is index drift, not an orphan.
  #
  # This line said "(orphaned)" and counted as attention until #254, and it was
  # right when it was written: the fleet scan enumerated $ACTIVE_DIR, so a plan
  # with no symlink was genuinely unreachable — invisible to every unscoped
  # pulse, absent from the board, undispatchable. Orphaned was the accurate
  # word for that.
  #
  # #254 made the pulse enumerate $PLAN_DIR and group by declared phase. The
  # same plan is now fully visible everywhere that decides anything; only
  # `ls $ACTIVE_DIR/` misses it. The report did not become wrong — it EXPIRED.
  #
  # So the severity drops to convenience: the symlinks still serve human
  # browsing and stable slug-named paths, a missing one is worth mentioning,
  # and the fix command is still printed for anyone who wants the browsing path
  # back. What it must not do is count as `attention`, because that count gates
  # the /plot-deliver delivery-landed check and the /plot hygiene line — and a
  # cosmetic gap holding up a delivery is a false stop.
  #
  # A DANGLING SYMLINK KEEPS ITS SEVERITY and is reported below, separately: a
  # link pointing at nothing is a broken pointer, which no amount of deriving
  # makes harmless.
  if [ -z "$in_active" ] && [ -z "$in_delivered" ]; then
    index_out+="  $base — phase '$raw_phase', no symlink in $ACTIVE_DIR/ or $DELIVERED_DIR/ (browsing only)\n"
    n_idx=$((n_idx + 1))
    # Terminal phases (delivered/released AND superseded/rejected) belong in the
    # delivered/ terminal index — not active/. Suggesting active/ for a
    # Superseded plan is the exact wrong-default a downstream operator had to
    # override (issue #33); route it correctly here.
    case "$st" in
      delivered|released|superseded|rejected) _idx="$DELIVERED_DIR" ;;
      *)                                       _idx="$ACTIVE_DIR" ;;
    esac
    printf -v _cmd '    optional: ln -s ../%s %s/%s' "$base" "$_idx" \
      "$(echo "$base" | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}-//')"
    index_out+="$_cmd\n"
    continue
  fi

  # --- Drift: phase says one thing, symlink location says another ---
  # emit_drift <note> [fix-src] [fix-dst-dir]: one line, an optional fix line,
  # one n_drift count. Folds what each arm below used to repeat on its own.
  # With fix-dst-dir omitted, the fix removes fix-src and re-links nothing —
  # the both-links case below, where the correct link already exists.
  emit_drift() {
    drift_out+="  $base — $1\n"
    [ -n "${2-}" ] && drift_out+="    fix: git rm $2${3:+ && ln -s ../$base $3/${2##*/}} && git add -A\n"
    n_drift=$((n_drift + 1))
  }
  if [ -n "$in_active" ] && [ -n "$in_delivered" ]; then
    # --- Both links present: the phase names which one is stale (issue #2284).
    # Each arm below requires exactly one link, so a plan with both matches
    # none of them — this case must stay exclusive with them, hence `elif`.
    case "$st" in
      delivered|released|superseded|rejected)
        emit_drift "phase '$raw_phase' but linked in both $ACTIVE_DIR/ and $DELIVERED_DIR/" "$in_active" ;;
      draft|approved)
        emit_drift "phase '$raw_phase' but linked in both $ACTIVE_DIR/ and $DELIVERED_DIR/" "$in_delivered" ;;
      # A phase this case doesn't name (e.g. design) has no unambiguous link to
      # drop — report-only, like the dangling-link finding above.
      *) emit_drift "phase '$raw_phase' but linked in both $ACTIVE_DIR/ and $DELIVERED_DIR/ (no unambiguous fix — $raw_phase names neither index)" ;;
    esac
  elif [ -n "$in_active" ] && [ -z "$in_delivered" ]; then
    case "$st" in
      delivered|released) emit_drift "phase '$raw_phase' but symlink still in $ACTIVE_DIR/ (half-delivery failure mode)" "$in_active" "$DELIVERED_DIR" ;;
      # Terminal, non-delivery phases: the symlink belongs in delivered/ too.
      # Previously uncaught — a Superseded/Rejected plan lingering in active/
      # kept showing up as an "active" plan it no longer is.
      superseded|rejected) emit_drift "phase '$raw_phase' (terminal) but symlink still in $ACTIVE_DIR/" "$in_active" "$DELIVERED_DIR" ;;
    esac
  elif [ -n "$in_delivered" ] && [ -z "$in_active" ]; then
    case "$st" in
      draft|approved) emit_drift "phase '$raw_phase' but symlink in $DELIVERED_DIR/" "$in_delivered" "$ACTIVE_DIR" ;;
    esac
  fi
done <<< "$plan_rows"

# --- Dangling index symlinks → attention (the severity the unlinked plan lost)
#
# A link in $ACTIVE_DIR/ or $DELIVERED_DIR/ whose target does not resolve. This
# was reported NOWHERE before: the loop above walks PLANS and asks "does a link
# point at me", so a link pointing at a file that no longer exists matched no
# plan and was silently skipped — the check ran in the one direction that
# cannot see it.
#
# It has to be reported now, and at attention level, because this is the fact
# the demotion above must not swallow. A missing link is a browsing gap; a link
# pointing at nothing is a BROKEN POINTER — `cat $ACTIVE_DIR/foo.md` fails, a
# bookmarked path 404s, and the plan it named may have been renamed, moved, or
# deleted. Deriving the phase grouping does not make that harmless: nothing
# derives away a pointer to a file that is not there.
#
# No fix command is printed, deliberately. Two remedies exist — repoint the
# link at the plan's new name, or remove a link whose plan is gone — and the
# script cannot tell which without knowing why the target vanished. That is
# judgment, and Principle 3 puts judgment on the other side of the line.
# Read from the index built once above — this loop used to walk both
# directories again and fork `readlink` for each dangling link it found.
# IDX_DANGLING already holds every link that did not resolve, in the same
# directory-then-`ls` order this loop produced, with its target beside it.
for _d in ${IDX_DANGLING+"${IDX_DANGLING[@]}"}; do
  _l=${_d%%	*}; _t=${_d#*	}
  attention_out+="  $_l — symlink target missing: $_t (dangling index link)\n"
  attention_out+="    inspect: readlink $_l — then repoint it at the renamed plan, or git rm it\n"
  n_att=$((n_att + 1))
done

echo "== 1. Phase<->symlink drift =="
print_or "$drift_out" "  (none — all plot-managed plans consistent)"
echo

# ---------------------------------------------------------------------------
# 2. Merged-but-not-delivered
# ---------------------------------------------------------------------------

echo "== 2. Merged-but-not-delivered (candidate /plot-deliver) =="

# Which merged PR has this branch as its head? Echoes the PR number, or nothing.
# This is the signal that survives a DELETED branch: in single-PR mode the plan
# and its implementation ride one idea branch, which is deleted at merge — so
# `git branch -r --merged` can never match it, and the plan hangs unreported.
# Deliberately NOT keyed on the plan's own `prs` field: `kanban-board-v1` sat
# undelivered for five weeks carrying no PR annotation at all (`→ #40` was
# back-filled at delivery). The missing annotation and the missing delivery
# share a cause, so an annotation-dependent check is blind to exactly the plans
# it exists to catch.
merged_pr_for_branch() { # $1=branch → PR number, or empty
  [ -n "$merged_pr_heads" ] || return 0
  printf '%s\n' "$merged_pr_heads" | awk -v b="$1" '$2 == b { print $1; exit }'
}

# DID THIS BRANCH'S WORK LAND? The one question sections 2 and 3 ask, and the
# one place that answers it.
#
# THE HOST FIRST. `merged_pr_heads` is this scan's merged-PR list, already
# fetched in ONE bundled call above, so reading it costs nothing per branch —
# and it is the only source that is right about a squash merge. Measured
# 2026-09-04 on this estate: ten merged branches still carrying a ref, and
# ancestry disagreeing with the host on TEN OF TEN of them. That is not an
# occasional miss. `plot-pr-merged.sh` already states the rule the reaper and
# the ref sweep follow — read the merge, never the state, never ancestry — and
# this is the same rule applied where the scan kept deriving its own answer.
#
# ANCESTRY SECOND, AND ONLY AS A SECOND CHANCE TOWARD "LANDED". Two populations
# need it and neither has a merged PR to read: a branch pushed straight to main
# with no PR at all, and every branch in a repo whose host cannot be reached.
# It can only ever ADD a merged verdict, never withdraw one, so a squash merge
# that ancestry misreads is decided by the host above it and never reaches here.
#
# WHAT A WRONG ANSWER COSTS, in each direction:
#   * a false `merged` names a live branch a deletion candidate (section 3) —
#     which is why neither source may guess and both must be positive evidence;
#   * a false `not merged` hides a finished plan from /plot-deliver (section 2)
#     and leaves a landed ref unreported, which is the failure measured above.
#
# Section 2 keeps its own OR over the two signals rather than calling this: it
# needs the PR NUMBER to print, so it reads `merged_pr_for_branch` directly and
# would ask the same list twice.
branch_merged() { # $1=branch → 0 when its work landed
  [ -n "$(merged_pr_for_branch "$1")" ] && return 0
  printf '%s\n' "$ancestor_of_main" | grep -qx "$1"
}

# A PLAN'S CONTENT GOES STALE THE SAME WAY A PHASE GATE'S DOES. `plot-deliver.sh`
# pushes the `Delivered:` record through `plot-push-main.sh` and never
# fast-forwards the local checkout, so the working tree's copy of a just-
# delivered plan still reads Approved for every scan run until something else
# moves `$MAIN`. `plan_rows` above is read from exactly that stale copy — it has
# to be, because sections 1/4/5/7/8/9/etc. need the working tree's view of
# PLANS IN PROGRESS, which `origin/$MAIN` has never seen at all. Section 2 is
# the one section asking "did delivery already land", so it alone re-reads the
# single field it needs — phase — from the shared ref, the same fix
# `plot-dispatch.sh`'s phase gate applies to its own single-plan read (see the
# comment above `deref_on_ref` there): `git show`, no working-tree fallback,
# because a fallback would reintroduce exactly the staleness this exists to
# stop reading.
#
# ABSENCE IS NOT FALSE. `git show` failing (no origin remote, the path never
# existed at that ref, a rename) means "cannot read the ref's answer", and the
# working tree's phase stands — never manufacturing the opposite false
# positive by treating "cannot confirm Approved" as "confirmed Delivered".
# $1=path (working-tree-relative) → normalized phase, or empty if unreadable
STATE_KEY=$(cfg "State branch" "")
rec_ref() { [ -n "$STATE_KEY" ] && node "$script_dir/board/plot-record-ref.mjs" "$STATE_KEY" "$MAIN" "$1" 2>/dev/null || printf 'origin/%s' "$MAIN"; }
phase_at_main_ref() { plot_tmpfile blob mnd-ref && git show "$(rec_ref "$1"):$1" >"$blob" 2>/dev/null && "$script_dir/plot-plan-meta.sh" "$blob" --prefixes "$PREFIX_RE" 2>/dev/null | jq -r '.phase' 2>/dev/null; }

mnd_out=""
while IFS="$US" read -r f st _raw _alt _alt_raw branches prs _ptype _psprint; do
  [ -n "$f" ] && [ "$st" = approved ] || continue; case "$(phase_at_main_ref "$f")" in "" | approved) ;; *) continue ;; esac
  base=$(basename "$f")
  merged_any=0
  merged_pr_hits=""
  for b in $branches; do
    # Signal A — the ref still exists and is merged into main. Unchanged: this
    # is how fan-out plans are caught, whose per-branch PRs merge separately.
    if printf '%s\n' "$ancestor_of_main" | grep -qx "$b"; then merged_any=1; fi
    # Signal B — a merged PR had this branch as its head. Catches the branch
    # whose ref is gone. OR-ed with A, never replacing it.
    hit=$(merged_pr_for_branch "$b")
    if [ -n "$hit" ]; then
      merged_any=1
      merged_pr_hits="${merged_pr_hits:+$merged_pr_hits, }#$hit ($b)"
    fi
  done
  if [ "$merged_any" = 1 ]; then
    slug=$(echo "$base" | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}-//')
    mnd_out+="  $base — impl branch merged to $MAIN, plan still Approved (PRs: ${prs:-none-linked})\n"
    if [ -n "$merged_pr_hits" ]; then
      mnd_out+="    merged PR head: $merged_pr_hits\n"
    fi
    mnd_out+="    consider: /plot-deliver ${slug%.md}\n"
    n_mnd=$((n_mnd + 1))
  fi
done <<< "$plan_rows"
print_or "$mnd_out" "  (none)"
# Degradation and truncation are STATED, never silent — a check that quietly
# skipped is indistinguishable from a check that found nothing, and "silence
# reads as health" is the exact defect this section was fixed for.
if [ "$pr_reliable" != 1 ]; then
  echo "  note: merged-PR heads not consulted (pr_source=$PR_SOURCE) — plans whose"
  echo "        branch was deleted at merge cannot be detected in this mode."
elif [ "$MERGED_PR_TRUNCATED" = 1 ]; then
  echo "  note: merged-PR list hit its limit of ${MERGED_PR_TRUNCATED_COUNT:-$MERGED_PR_LIMIT} — older merged PRs were"
  echo "        not examined; a long-hanging plan may still be missed here."
fi
echo

# ---------------------------------------------------------------------------
# 3. Stale branches
#
# When PR state is ABSENT or FAILED, the predicate "no open PR" cannot be
# evaluated — printing rows would be printing confident claims from unverified
# input. The section is suppressed: no rows, but the reason and branch count
# are stated so the reader knows what was NOT checked.
#
# When PR state is OFF (--no-pr/--offline), the caller asked for git merge-state
# only and knows what it costs — rows are printed with a warning, as before.
#
# stale= reports 0 when the section was not evaluated, because a consumer
# counting stale=12 from an unevaluated section is being handed a number nobody
# measured.
# ---------------------------------------------------------------------------

echo "== 3. Stale branches =="
stale_out=""
claims_out=""
contained_out=""; kept_out=""

# Count how many branches are ahead of main — the number we would have reported
# if PR state were available. Only counted when suppressing; otherwise derived
# from the findings themselves.
n_ahead_of_main=0

# Suppression decision: absent or failed mean the open-PR list is unknown, so
# the orphan/stale classification cannot run. Off (--no-pr) and degraded
# (unknown host) print rows with a warning, preserving the old behaviour for
# readers who know what they asked for.
section3_suppressed=0
case "$PR_SOURCE" in absent|failed) section3_suppressed=1 ;; esac

while IFS= read -r b; do
  [ -n "$b" ] || continue
  case "$b" in
    "$MAIN"|release/*) continue ;;   # protected set (main + release/*)
  esac

  # If suppressed, still count branches ahead of main for the advisory message.
  if [ "$section3_suppressed" = 1 ]; then
    is_merged=0
    if branch_merged "$b"; then is_merged=1; fi
    if [ "$is_merged" = 0 ]; then
      n_ahead_of_main=$((n_ahead_of_main + 1))
    fi
    continue
  fi

  has_open_pr=0
  if [ "$pr_reliable" = 1 ] && printf '%s\n' "$open_prs" | grep -qx "$b"; then has_open_pr=1; fi
  is_merged=0
  if branch_merged "$b"; then is_merged=1; fi

  if [ "$has_open_pr" = 1 ]; then
    continue   # live work — never a stale candidate
  fi
  # An empty claim is neither merged work nor an orphan: someone took this
  # branch and may still be on it. Classify it before those two verdicts, or it
  # falls into "ahead of main → orphan", which is doubly wrong — it is not
  # ahead, and "orphan" hides that a worker may be alive there.
  if is_empty_claim "$b"; then
    if [ -n "$(given_up_row "$b")" ]; then
      claims_out+="  origin/$b — abandoned claim (plan says deferred/moved) → deletion candidate\n"
      claims_out+="    fix: git push origin --delete $b\n"
    else
      age_d=$(claim_age_days "$b")
      if [ "$CLAIM_STALE_H" -gt 0 ] && [ $((age_d * 24)) -ge "$CLAIM_STALE_H" ]; then
        # Stale is EVIDENCE, not permission: still no deletion command, because
        # a slow worker and a dead one look identical and one of them is doing
        # real work. The age lets a human decide; the tool must not.
        claims_out+="  origin/$b — still claimed, no commits, ${age_d}d old → stale, needs judgment\n"
        claims_out+="    inspect: plot-dispatch.sh --status   # is its worker alive?\n"
      else
        claims_out+="  origin/$b — still claimed, no commits → needs judgment (worker thinking, or dead)\n"
        claims_out+="    inspect: git log -1 --format='claimed %cr' origin/$b\n"
      fi
    fi
    n_claims=$((n_claims + 1)); continue
  fi
  if [ "$is_merged" = 1 ]; then
    # "merged" HERE MEANS THE HOST SAID SO, or — where it had no PR to read —
    # that the tip is contained in `$MAIN`. See `branch_merged`. The wording
    # stays "merged into $MAIN" because that is what a reader needs to act on;
    # what changed is which source is asked first.
    stale_out+="  origin/$b — merged into $MAIN, no open PR → deletion candidate\n"
    stale_out+="    fix: git push origin --delete $b\n"
  else
    # Ahead of main and not a PR head — but is it BELOW one? A branch contained
    # in an open PR is work in flight on a stack, and calling it an orphan is
    # the section's loudest false answer. Only asked here, in the unmerged arm:
    # a merged branch is an ancestor of main and therefore of every open PR
    # head branched from it, so asking earlier would swallow the whole
    # deletion-candidate class.
    #
    # ORDERING — this comes AFTER the claim check above, and the obvious reason
    # is the wrong one. An empty claim is an ancestor of nothing: its claim
    # commit puts it one commit AHEAD of the branch point, so the ancestry runs
    # the other way. The real case is that once a worker builds on its claim,
    # the claim commit becomes part of the working branch — typically the head
    # of the PR it opens. Such a claim IS legitimately contained in an open PR,
    # and must still be reported as a claim, because that is the more specific
    # fact. Claim first, containment second.
    if contained_pr=$(contained_in_open_pr "$b"); then
      contained_out+="  origin/$b — contained in open PR #$contained_pr → not orphaned\n"
      continue   # not stale: it does not count toward stale=
    fi
    # Merged list was cut (ewz-kus-portal #2282: PR #3623 sat past the newest
    # 50-row Bitbucket page) — ask about THIS branch before calling it an
    # orphan. A merged line reclassifies it; an empty or failed ask does not.
    # GitHub honours `--limit`, so its truncation is its own ceiling, not a
    # page it cannot widen — Bitbucket only.
    #
    # `pr-merge-dest`, NOT `pr-merged`: same one-call query (`pr-merge-dest`'s
    # own header states it runs `pr-merged`'s query), but it also names the PR
    # NUMBER — which this ask already bought and section 20 would otherwise
    # pay a second call to re-learn. An empty line (no PR merged) and exit 3
    # (the query failing, including Bitbucket's unprovable-full-page case)
    # both leave `dest` empty, so both fall through to "orphan" exactly as
    # `not-merged` and `unknown` did before this call's output changed shape.
    if [ "$MERGED_PR_TRUNCATED" = 1 ] && [ "$MERGED_HOST_ENV" = bitbucket ] \
       && pr_num=$(PLOT_HOST="$MERGED_HOST_ENV" bash "$MERGED_HOST_SCRIPT" pr-merge-dest "$b" $MERGED_REPO_ARGS </dev/null 2>/dev/null | awk -F'\t' 'NF { print $1; exit }') \
       && [ -n "$pr_num" ]; then
      stale_out+="  origin/$b — merged into $MAIN, no open PR → deletion candidate\n"; stale_out+="    fix: git push origin --delete $b\n"
      # FOLD THE ANSWER IN, so section 20 reads it rather than re-asking: this
      # ask already bought the PR number, and `merged_pr_for_branch` reads
      # `merged_pr_heads` lines shaped exactly `<pr_number> <branch>`.
      merged_pr_heads=$(printf '%s\n%s %s\n' "$merged_pr_heads" "$pr_num" "$b" | grep .); n_stale=$((n_stale + 1)); continue
    fi
    gu=$(given_up_row "$b"); [ -z "$gu" ] || { kept_out+="  origin/$b — $gu → not stale\n"; continue; }
    stale_out+="  origin/$b — ahead of $MAIN, no open PR → orphan (needs judgment)\n"
    stale_out+="    inspect: git log --oneline origin/$MAIN..origin/$b\n"
  fi
  n_stale=$((n_stale + 1))
done <<< "$all_branches"

# Output depends on whether the section was suppressed.
if [ "$section3_suppressed" = 1 ]; then
  # Section not evaluated — no rows, but say why and report the count.
  echo "  (not evaluated — PR state unknown: $PR_ERROR)"
  echo "  $n_ahead_of_main branches are ahead of $MAIN; whether any is stale cannot be decided"
  echo "  without the open-PR list. Re-run once the git host answers."
  # stale= stays 0 — nobody measured it.
else
  print_or "$stale_out" "  (none)"
  if [ -n "$claims_out" ]; then
    echo
    echo "  -- claims (empty branches taken by a worker) --"
    printf '%b' "$claims_out"
  fi
  # Printed rather than silent: the section stays honest about what it examined
  # and rejected. A scan that quietly drops findings is what this plan was
  # written to fix — "silence reads as health".
  printf '%b' "${contained_out:+\n  -- contained in an open PR (work in flight, not stale) --\n$contained_out}${kept_out:+\n  -- kept by a deferred or moved slice (a plan keeps this ref; not stale) --\n$kept_out}"
fi
echo

# ---------------------------------------------------------------------------
# 4. Concurrent-delivery check (active plans' impl branches vs main)
# ---------------------------------------------------------------------------

echo "== 4. Concurrent-delivery check (active plans) =="
cd_out=""
# Reads the index built once above — this loop used to walk `active/` again,
# forking `readlink` and `sed` per link (85 links, 170 forks). Every link is
# visited, not the first per target: two links to one plan are two rows here,
# as they were.
for _i in ${IDX_ACTIVE_TARGETS+"${!IDX_ACTIVE_TARGETS[@]}"}; do
  target=${IDX_ACTIVE_TARGETS[$_i]}
  df="$PLAN_DIR/$target"
  [ -f "$df" ] || continue
  branches=$(plan_branches "$df")
  for b in $branches; do
    git rev-parse --verify --quiet "origin/$b" >/dev/null 2>&1 || continue
    counts=$(git rev-list --left-right --count "origin/$MAIN...origin/$b" 2>/dev/null)
    behind=$(printf '%s' "$counts" | awk '{print $1}')
    ahead=$(printf '%s' "$counts" | awk '{print $2}')
    cd_out+="  $b — ${ahead:-?} ahead / ${behind:-?} behind origin/$MAIN\n"
    n_conc=$((n_conc + 1))
  done
done
print_or "$cd_out" "  (no active plans with resolvable impl branches)"
echo

# ---------------------------------------------------------------------------
# 5. Needs attention
# ---------------------------------------------------------------------------

echo "== 5. Needs attention (malformed / non-conforming / broken pointers) =="
print_or "$attention_out" "  (none)"
echo

# ---------------------------------------------------------------------------
# 24c. Unread branch items — BLOCKING, unlike 24/24a/24b below the marker.
#
# A list item in a `## Slices`/`## Branches`/`## Waves` section that is not a
# branch claim (`branch_claim_re`) and yet names a branch-prefixed token, read
# from the parser field `unread_branch_items` out of the one parse the sweep
# already makes. A foreign-repository branch cited in prose instead of
# claimed — ewz-kus-portal plan 3853 names one branch across six such items —
# makes `plot-deliver.sh --dry-run` report a plan verified when six of its
# seven branches were never read at all.
#
# ABOVE THE MARKER AND NOT BELOW IT, unlike every other `unread_*` sibling:
# those report an annotation the parser could not place while the branch
# claim itself still reads, so the slice is accounted for even while the
# detail is lost. Here there IS no claim — the branch exists only as this
# item — so a plan with no OTHER way to read the branch would silently pass
# delivery with that branch unverified. Reporting it below the marker would
# be the shape #3853 and #3819 both measured.
#
# The parser drops an item carrying `<!-- deferred: … -->` or
# `<!-- moved -->`, and an item whose every branch token a claim reads under
# the key (repository, branch); the fallback line names all of these.
echo "== 24c. Unread branch items (a list item names a branch no claim reads — BLOCKS delivery) =="
report_unread_pairs unread_branch_items '.branch, .line, .branch' \
  "  %s — branch '%s' is named by a list item no claim reads: %s\n    rewrite: either a claim line (- \`%s\` — <repo>: ... -> owner/repo#N) or <!-- deferred: <reason> --> or <!-- moved -->\n    delivery refuses until this line changes\n" \
  "(none — every list item naming a branch is a claim, a deferral, a move, or names only branches a claim in its repository reads)"
n_unread_branch_items=$REPORT_UNREAD_PAIRS_N
echo

# ---------------------------------------------------------------------------
# THE BLOCKING/NON-BLOCKING BOUNDARY, NAMED RATHER THAN COUNTED.
#
# Everything above this line is a finding that stops a delivery; everything
# below it is a shape for somebody to fix. /plot-deliver's delivery-landed gate
# reads to this marker and greps what came before it.
#
# IT REPLACES A LINE NUMBER. The gate was `sed -n '/^== 7./q;p'`, whose MEANING
# was *stop before the first non-blocking section* and whose EXPRESSION was the
# number 7. The two agreed by maintenance: this scan has been renumbered twice,
# and each time somebody had to notice that a section inserted below 7 would
# silently shrink the delivery gate. Three comment blocks in this file and two
# tests existed to make sure they did.
#
# A MARKER LINE RATHER THAN A FOOTER KEY OR A LIST OF TITLES, and the choice is
# about what an added section costs. The footer counts findings, and the gate
# needs to know WHICH PLAN — a count cannot answer that. A list of section
# titles in /plot-deliver puts the boundary in the file that does not own it:
# every new blocking section would need a second edit, and a renamed heading
# would shrink the gate with nothing failing. This line sits where the boundary
# IS, in the one file that decides section order, so adding a section is a
# question of which side of it the section goes — which is the decision the
# author is already making.
#
# MOVING IT IS THE WHOLE EDIT. A new blocking section goes above this line, a
# new advisory one below, and no number anywhere needs to change.
#
# THE SET IS 1-5, AND IT SHRANK BY MOVING A SECTION ACROSS THIS LINE — the first
# time the design above was exercised rather than argued. `6. Delivered but
# already released` sat above it until 2026-09-18. That section asks WHICH
# RELEASE CONTAINS A PLAN, and its unanswerable case is `cannot resolve`, which
# on a host returning no merge commit is every delivered plan there is: measured
# on the reporting repository, 45 findings, `unreleased_delivered=82`, and a
# delivery gate that could never clear. Because the question it asks is not *did
# this delivery land*, the repair was its side of this line — and /plot-deliver's
# `sed` was not touched, nor was any section number.
echo "== blocking sections end =="
echo

# ---------------------------------------------------------------------------
# 7. Uncut slices
#
# A wave holds exactly one branch (MANIFESTO.md): a `### ` heading carrying MORE
# THAN ONE branch line is a shape /plot-reslice can repair. This section reports
# every such heading — its plan file, its heading, and its branch count — and
# repairs nothing. That is Manifesto Principle 3's split: this collects,
# /plot-reslice and a person conclude.
#
# IT DOES NOT GATE, and that is load-bearing, not a preference. /plot-deliver's
# delivery-landed gate and the /plot hygiene line both read `attention=` from
# the footer; adding a cosmetic-by-nature finding to that count would make every
# delivery in this repo stop on an uncut slice that blocks nothing. An
# uncut slice is a SHAPE TO FIX, not a branch that cannot move — so it carries
# its own footer counter (`unsliced_waves=`) exactly as index drift carries
# `index_drift=`, and stays out of `attention`.
#
# PLACEMENT: it is actionable (someone runs /plot-reslice) where index drift is
# pure convenience, so it sits BEFORE index drift. What puts it outside the
# delivery gate is the `== blocking sections end ==` marker above, not its
# number — this section has been 7 since index drift moved to 9 and then 10,
# and the gate did not have to be told about either move.
#
# The COUNT is branch LINES under the heading, taken from plot-plan-meta.sh's
# `waves[]` — never a second parser. A backticked branch name in a plan's prose
# is not a branch line (`a-plan-branch-can-be-a-parser-artifact`), and the
# parser already draws that distinction; re-deriving it here would reproduce the
# exact defect. A file with no `Phase:` is not a plan (phase == NONE) and is
# skipped, the same rule section 1 applies. A `complete`/`released` wave is
# history and still counts: hiding it would be lying about the estate, and
# /plot-reslice declines the waves it should — that is a constraint on the
# REPAIR, not on the REPORT.
#
# A CHAIN (each branch waiting for the one before it) is a SEQUENCE, not an
# uncut heading — `isChainedHeading` (`@plot-pm/domain/rules/slice-chain`),
# asked per heading through `board/plot-slice-chain.mjs` rather than
# duplicated in jq (docs/shell-and-domain.md: once per reconcile pass).
echo "== 7. Uncut slices (a slice holds one branch — candidate /plot-reslice) =="
unsliced_out=""
if [ -n "$plan_json" ] && [ -f "$script_dir/board/plot-slice-chain.mjs" ] && command -v node >/dev/null 2>&1; then
    # One `node` start for the whole reconcile run, not one per wave
    # (docs/shell-and-domain.md: once per reconcile pass): a second,
    # pure-jq pass (no spawn) re-reads the same filter for file/heading/
    # count and `paste` zips it to node's verdicts, in order, field by
    # field. US (0x1f), not tab: an empty heading plus IFS-whitespace
    # tabs would collapse and shift fields (plan_rows above). Phase-less
    # files (phase == "NONE") are dropped: no Phase:, no plan.
    _uc_sel='select(.phase != "NONE") | .file as $f | .waves[]? | select((.branches | length) > 1)'
    while IFS="$US" read -r f wname wcount verdict; do
      [ -n "$f" ] || continue
      [ "$verdict" = "chained" ] && continue
      base=$(basename "$f"); slug=$(echo "$base" | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}-//')
      # An unnamed wave (branches before any `### `) has no heading to
      # name; say so rather than print an empty token. /plot-reslice is the
      # repair, and it needs a human to name the slices and argue their
      # order — so the verb is `reslice:`, not `fix:`: a person
      # must decide, exactly as the index-drift section's is `optional:`.
      unsliced_out+="  $base — wave '${wname:-(unnamed wave)}' carries $wcount branch lines (a wave holds one)\n    reslice: /plot-reslice ${slug%.md}\n"
      n_unsliced=$((n_unsliced + 1))
    done < <(paste -d "$US" \
      <(printf '%s\n' "$plan_json" | jq -r "$_uc_sel"'| [$f, .name, (.branches | length | tostring)] | join("'"$US"'")') \
      <(printf '%s\n' "$plan_json" | jq -c "$_uc_sel"'| {branches}' \
          | node "$script_dir/board/plot-slice-chain.mjs"))
elif [ -n "$plan_json" ]; then echo "  (not evaluated — board/plot-slice-chain.mjs or node is missing)"
fi
print_or "$unsliced_out" "  (none — every slice holds a single branch)"
echo

# ---------------------------------------------------------------------------
# 8. Prose wave names
#
# A wave name is a label — Shaped, Gated, Folded, Offered first. A sentence-
# length heading (the offender in the estate is 53 characters) is a plan-
# authoring mistake the board can only render badly: the name cell is sized for
# a word, so a sentence paints over the cells beside it. This section reports
# every such name — its plan file and the name — so the PLAN gets fixed, rather
# than the board being asked to make prose fit a label's cell.
#
# IT REPORTS; IT DOES NOT REFUSE, and it DOES NOT GATE. The name is already in
# the estate: a parser that rejected it would make an existing plan unreadable
# rather than untidy, so plot-plan-meta.sh keeps returning the wave and this
# only surfaces the length. And like the unsliced-wave section above, it stays
# OUT of the `attention` count: /plot-deliver's delivery-landed gate and the
# /plot hygiene line read `attention=` from the footer, and a cosmetic finding
# there would fail every delivery in this repo. So it carries its own footer
# counter (`prose_wave_names=`), exactly as uncut slices and index drift do.
#
# PLACEMENT: it is actionable (someone renames the heading) like the unsliced
# section, so it sits with it — below the `== blocking sections end ==` marker
# and before index drift. Nothing had to be told its number when index drift
# moved past it.
#
# The THRESHOLD is the parser's judgement, applied ONCE in plot-plan-meta.sh
# (LONG_WAVE_NAME_MAX): this reads the `long_wave_names` field it emits and never
# re-measures. The parser counts the SAME wave names it reports in waves[], so a
# backticked name in a plan's prose is not a wave name — the distinction
# `a-citation-is-not-a-claim` exists for. A file with no `Phase:` is not a plan
# (phase == NONE) and is skipped, the same rule sections 1 and 7 apply.
echo "== 8. Prose slice names (a slice name is a label, not a sentence) =="
prose_out=""
if [ -n "$plan_json" ]; then
  # One jq pass over the already-captured parser output, one record per
  # over-long wave name: file, name. Fields joined with the ASCII unit separator
  # (US, 0x1f) and read with IFS="$US" — NOT a tab: a wave name can contain
  # runs of spaces, and tab is IFS whitespace, so `read` would mangle them. Same
  # reason plan_rows and the unsliced section use US. Phase-less files
  # (phase == "NONE") are dropped, matching "a file with no Phase: is not a plan".
  while IFS="$US" read -r f wname; do
    [ -n "$f" ] || continue
    base=$(basename "$f")
    slug=$(echo "$base" | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}-//')
    prose_out+="  $base — wave name '$wname' reads as prose, not a label (rename it)\n"
    # The repair is a human editing the plan: a wave heading shortened to a label.
    # Not a `fix:` command a shell can run — naming is judgement — so the verb is
    # `rename:`, exactly as the uncut-slices section's is `reslice:` and index drift's is `optional:`.
    prose_out+="    rename: shorten the wave heading in prose ${slug%.md} (full name kept on hover)\n"
    n_prose=$((n_prose + 1))
  done < <(printf '%s\n' "$plan_json" \
    | jq -r 'select(.phase != "NONE") | .file as $f
             | .long_wave_names[]? | [$f, .] | join("")')
fi
print_or "$prose_out" "  (none — every slice name is a label)"
echo

# ---------------------------------------------------------------------------
# 9, 10, 11. Sprint membership — THREE findings, three counters
#
# One pass over the sprint files answers three different questions, and each
# gets its own section, heading and footer key. They shared one counter
# (`sprint_drift=`) until 2026-09-11, when the number read 57 and nothing had
# ever consumed it — so a reader who wanted to act had to re-derive the split
# from 57 lines. The same argument three prior sections already made against
# folding INTO this counter (`sprint_index_drift=`, `sprint_shipped=`: one
# number answering two questions) applied to the counter itself.
#
#   9. `unplanned_members=` — a sprint member whose slug names no plan.
#                             REPORTED, AND NOT DRIFT. See below.
#  10. `sprint_unset=`      — a plan listed by a sprint with no `Sprint:` field.
#                             Real, and mechanically fixable by a person.
#  11. `sprint_mismatch=`   — a plan whose `Sprint:` names a DIFFERENT sprint.
#                             Real, and needs a person: it is a disagreement
#                             about what shipped where.
#
# SECTION 9 IS NOT A DEFECT COUNT, which is why it is named for its shape
# rather than for drift. A slice that merges as a PR with no plan file is a
# normal, frequent shape here: of the 18 measured on 2026-09-11, eight belonged
# to a sprint whose own note said "Nothing here has a plan yet" — deliberately,
# and it closed that way — and eight more had every one of them SHIPPED. So
# this component RISES AS WORK SUCCEEDS. A counter whose largest share grows
# when the estate is healthy is not a health signal, and merging it with the
# two real defects buried them.
#
# WHY THE OTHER TWO MATTER: The plan's `Sprint:` field is a back-reference, not
# the source of truth; membership comes from the sprint file's `- [ ] [slug]`
# list. A filter joining on `plan.Sprint` would show 5 of 19 plans and silently
# hide the rest — including the sprint's largest Must Haves. These sections
# report the disagreement so it can be fixed, while the filter always works.
#
# THE SPRINT FILE IS THE TRUTH. When a plan's `Sprint:` disagrees, the plan's
# field is what needs editing, not the sprint file's membership. The one
# exception — a sprint member naming no plan — is the sprint file's fault, and
# that is section 9.
#
# NOTHING HERE IS BACKFILLED AUTOMATICALLY. The `Sprint:` field is a claim about
# intent, written by `plot-sprint-member.mjs add`; the `backfill:` line is
# copy-paste text a person runs.
#
# NONE OF THE THREE GATES, and that is deliberate: /plot-deliver's
# delivery-landed gate and the /plot hygiene line both read `attention=` from
# the footer. A cosmetic finding there would fail every delivery. So each
# carries its own footer counter, exactly as uncut slices and prose names do,
# and all three sit below the `== blocking sections end ==` marker.
unplanned_members_out=""
sprint_unset_out=""
sprint_mismatch_out=""
SPRINT_DIR=$(cfg "Sprint directory" "docs/sprints/"); SPRINT_DIR="${SPRINT_DIR%/}"

# Build newline-delimited maps of "slug<TAB>sprint" and "slug<TAB>phase" from
# plan_rows. Uses plan_rows which has: file|phase|...|type|sprint (phase is
# field 2, sprint is field 9). The slug is derived from the file basename, same
# as elsewhere. The phase map is what the stale-sprint-tally section reads to answer "is this
# sprint item's plan delivered/released" — the PHASE, never the directory.
plan_sprint_map=""
plan_phase_map=""
while IFS="$US" read -r f _st _raw _alt _alt_raw _branches _prs _ptype psprint; do
  [ -n "$f" ] || continue
  base=$(basename "$f" .md)
  # `2026-08-23-the-foo` → `the-foo`
  pslug=$(printf '%s' "$base" | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}-//')
  plan_sprint_map="$plan_sprint_map$pslug"$'\t'"$psprint"$'\n'
  plan_phase_map="$plan_phase_map$pslug"$'\t'"$_st"$'\n'
done <<< "$plan_rows"

# Looks a slug up in a slug<TAB>value map. $1 = map, $2 = slug; prints the
# value (may be empty) and returns 0 if the slug names a known plan, 1
# otherwise — an item whose slug resolves to no plan is not a finding of the
# sections that ask (bare prose lines carry no phase to read). A here-string,
# not a pipe: a reader that exits on the first match fails a writer under
# pipefail once the map outgrows the pipe buffer (64 KB; 417 plans filled
# 18 KB), and reads a known slug as unknown.
lookup_in_map() { awk -F'\t' -v s="$2" '$1 == s { printf "%s", $2; f = 1; exit } END { exit !f }' <<< "$1"; }
lookup_plan_phase() { lookup_in_map "$plan_phase_map" "$1"; }
lookup_plan_sprint() { lookup_in_map "$plan_sprint_map" "$1"; }

# Parse each sprint file and check its members. Walk ALL sprint files (not just
# active/) because a closed sprint's membership is still subject to drift.
if [ -d "$SPRINT_DIR" ]; then
  for sf in "$SPRINT_DIR"/[0-9]*.md; do
    [ -f "$sf" ] || continue
    # Extract sprint slug from filename: `2026-W35-the-board-tells-the-truth` → `the-board-tells-the-truth`
    sf_base=$(basename "$sf" .md)
    sprint_slug=$(printf '%s' "$sf_base" | sed -E 's/^[0-9]{4}-W?[0-9]{2}(-[0-9]{2})?-//')
    # Track which slugs we've seen in THIS sprint file — a plan sliced across
    # waves lists its slug once per wave, but we only report drift once.
    seen_in_sprint=""
    # Parse member lines: `- [ ] [slug]` or `- [x] [slug]` — same regex as board.ts
    while IFS= read -r line; do
      # Match `- [ ] [slug]` or `- [x] [slug]` lines, extract the slug
      if [[ "$line" =~ ^-\ \[\ \|x\]\ \[([^\]]+)\] ]]; then
        member_slug="${BASH_REMATCH[1]}"
      elif [[ "$line" =~ ^-\ \[(\ |x)\]\ \[([^\]]+)\] ]]; then
        member_slug="${BASH_REMATCH[2]}"
      else
        continue
      fi
      # Dedupe: a plan with multiple waves appears multiple times in the file,
      # but we only report drift once per slug per sprint.
      case $'\n'"$seen_in_sprint" in
        *$'\n'"$member_slug"$'\n'*) continue ;;
      esac
      seen_in_sprint="$seen_in_sprint$member_slug"$'\n'

      # Does this slug name a plan we know about? Section 9 — not drift.
      if ! plan_field=$(lookup_plan_sprint "$member_slug"); then
        unplanned_members_out+="  $sf_base → [$member_slug] — sprint member names no plan\n"
        unplanned_members_out+="    inspect: is the slug a typo, or has the plan been renamed/deleted?\n"
        n_unplanned_members=$((n_unplanned_members + 1))
        continue
      fi

      # Does the plan's Sprint: field match this sprint's slug?
      if [ -z "$plan_field" ]; then
        # Section 10 — real, and mechanically fixable.
        sprint_unset_out+="  $member_slug — listed by sprint '$sprint_slug' but plan has no Sprint: field\n"
        sprint_unset_out+="    backfill: add \`Sprint: $sprint_slug\` to the plan's ## Status section\n"
        n_sprint_unset=$((n_sprint_unset + 1))
      elif [ "$plan_field" != "$sprint_slug" ]; then
        # Section 11 — real, and needs a person. BOTH names are printed: a
        # reader cannot act knowing only one of them.
        sprint_mismatch_out+="  $member_slug — listed by sprint '$sprint_slug' but plan Sprint: says '$plan_field'\n"
        sprint_mismatch_out+="    fix: update the plan's Sprint: field to '$sprint_slug', or remove it from the sprint file\n"
        n_sprint_mismatch=$((n_sprint_mismatch + 1))
      fi
    done < "$sf"
  done
fi

# The three headings. Section 9 is deliberately NOT worded as drift: it reports
# a shape that a healthy estate produces, and a reader acts on the wording.
echo "== 9. Unplanned sprint members (reported, not drift — a slice may ship as a PR with no plan) =="
print_or "$unplanned_members_out" "  (none — every sprint member names a plan)"
echo

echo "== 10. Sprint field unset (plan listed by a sprint carries no Sprint: field) =="
print_or "$sprint_unset_out" "  (none — every listed plan names its sprint)"
echo

echo "== 11. Sprint mismatch (plan's Sprint: names a different sprint) =="
print_or "$sprint_mismatch_out" "  (none — every listed plan agrees with its sprint)"
echo

# ---------------------------------------------------------------------------
# 10. Index drift (convenience level)
#
# A SEPARATE SECTION rather than a softer line inside section 5, because
# section 5's count is load-bearing: /plot-deliver's delivery-landed gate and
# the /plot hygiene line both read `attention=` from the footer, and a section
# that mixed "worth a glance" with "needs a decision" would leave every reader
# of that number to re-derive the split from the body — which is what reading a
# machine-countable footer is meant to avoid.
#
# Nothing here blocks anything. The findings are cosmetic by construction: the
# derived phase grouping (#254) already sees these plans, so the only thing
# missing is the browsing convenience, and the printed command is `optional:`
# for that reason — section 1's are `fix:`.
echo "== 12. Index drift (convenience — nothing depends on these) =="
print_or "$index_out" "  (none — the convenience indexes match the plans)"
echo

# ---------------------------------------------------------------------------
# 13. Stale sprint tally
#
# Sprint items left unchecked whose plan is delivered or released — in CLOSED
# sprints as well as active ones. A closed sprint's tally is never recomputed
# by anything; `/plot-sprint close` (wave 1, #457) fixes every sprint closed
# from now on, but nothing fixes the ones already closed before that fix
# shipped. Those are the population this section exists for.
#
# ADVISORY, exactly like the sprint-membership sections. It names the file, the item and the plan's
# phase, prints the fix, and GATES NOTHING. A closed sprint with a stale tick
# is wrong, not broken, and rewriting history automatically is worse than
# reporting it. The footer carries its own counter (`stale_tally=`), and it
# stays out of `attention=`.
#
# An item with no resolvable plan is SKIPPED SILENTLY. Two shapes reach this:
# a bare prose line with no `[slug]` at all — "A release window: dispatch
# refuses…" — which the member regex never matches, and a `[slug]` that names
# no plan file, for which lookup_plan_phase returns non-zero. Both carry no
# phase to read, so the question this section asks (is the plan delivered?) has
# no answer. Naming them would say "this item is stale" when all we know is
# "this item has no plan" — and the slug-names-no-plan case is already section
# 9's finding (sprint drift → sprint member names no plan).
#
# THE PHASE, NOT THE DIRECTORY. The brief is explicit: `plot-plan-meta.sh`
# answers the phase. A delivered plan whose symlink move failed — the case
# `/plot-deliver` deliberately made survivable — must still report as done.
echo "== 13. Stale sprint tally (unchecked items whose plan is delivered/released) =="
stale_tally_out=""

# Walk ALL sprint files (not just active/) because a CLOSED sprint is exactly
# the population whose tally nothing else will ever recompute.
if [ -d "$SPRINT_DIR" ]; then
  for sf in "$SPRINT_DIR"/[0-9]*.md; do
    [ -f "$sf" ] || continue
    sf_base=$(basename "$sf" .md)
    # Track which slugs we've seen in THIS sprint file — a plan sliced across
    # waves lists its slug once per wave, but we only report staleness once.
    seen_stale_in_sprint=""
    # Parse member lines: `- [ ] [slug]` or `- [x] [slug]` — same regex as
    # board.ts and the sprint-membership sections. Only UNCHECKED items matter here.
    while IFS= read -r line; do
      # Only an unchecked item is a candidate; a checked one or any other line is skipped.
      [[ "$line" =~ ^-\ \[\ \]\ \[([^\]]+)\] ]] || continue
      local_slug="${BASH_REMATCH[1]}"
      # Dedupe: a plan with multiple waves appears multiple times.
      case $'\n'"$seen_stale_in_sprint" in
        *$'\n'"$local_slug"$'\n'*) continue ;;
      esac
      seen_stale_in_sprint="$seen_stale_in_sprint$local_slug"$'\n'

      # Does this slug name a plan we know about? An unresolvable item is not
      # this section's finding — skip silently (see comment above).
      plan_phase=$(lookup_plan_phase "$local_slug") || continue
      # Is the plan delivered or released? Only those are stale.
      case "$plan_phase" in
        delivered|released)
          stale_tally_out+="  $sf_base → [$local_slug] — unchecked but plan is $plan_phase\n"
          stale_tally_out+="    fix: tick the item\n"
          n_stale_tally=$((n_stale_tally + 1))
          ;;
      esac
    done < "$sf"
  done
fi

print_or "$stale_tally_out" "  (none — every unchecked item's plan is still open)"
echo

# ---------------------------------------------------------------------------
# 14. Double-claimed branches
#
# A branch listed by MORE THAN ONE plan. Reports every such branch, naming both
# plans and the wave each lists it under, and repairs nothing — Manifesto
# Principle 3's split: this collects, a person concludes.
#
# WHY THIS EXISTS: the board found this defect and the sweep whose whole purpose
# is estate faults did not. Two rows wore an orange `claimed twice` mark on
# 2026-08-23 while all eleven sections here reported clean, so the board was the
# only thing in the system that could see it.
#
# WAVE 1 IS WHAT MAKES THIS MEANINGFUL. Before the matcher was anchored (#490),
# plot-plan-meta.sh read any backticked branch name anywhere under `## Branches`
# as a claim, so a plan CITING another plan's branch to declare a dependency
# read as a second claimant. Roughly two in three backticked branch names in
# `docs/plans/` are citations rather than claims, so this section built first
# would have been a list of false positives. Anchored, a double claim can only
# come from two plans genuinely LISTING one branch — a real conflict needing a
# human, and exactly what belongs here.
#
# IT DOES NOT GATE, and that is load-bearing, not a preference. /plot-deliver's
# delivery-landed gate and the /plot hygiene line both read `attention=` from
# the footer. A double claim is a SHAPE TO FIX — both plans' waves can still
# move, and the branch itself is fine — so putting it in `attention` would stop
# every delivery in this repo over bookkeeping. It carries its own footer
# counter (`double_claims=`), exactly as uncut slices, prose names, sprint
# drift and index drift do.
#
# PLACEMENT: below the `== blocking sections end ==` marker, which is what puts
# it outside /plot-deliver's gate. Its own number is free to change: no consumer
# reads one.
#
# THE CLAIM SET IS THE PARSER'S, never a second one. Branch and wave both come
# from plot-plan-meta.sh's `waves[]` — the same source sections 7 and 8 read.
# Re-deriving "which branches does this plan claim" with a grep here would
# reproduce the very defect wave 1 removed, one layer up. A file with no
# `Phase:` is not a plan (phase == NONE) and is skipped, the same rule sections
# 1, 7 and 8 apply: a decision log naming a branch is not a claimant.
#
# ONE FINDING PER BRANCH, not one per claimant: the finding IS the collision, so
# a branch claimed by three plans is one line naming three, not three lines.
#
# TWO SHAPES NEED NO DECISION, so neither prints (#1343). A listing whose
# `deferred_reason` starts with "moved to" is a handover, not a claim, so it is
# dropped before grouping — late, it would still have raised the count past 1.
# A bare `deferred` or a `deferred: waits on …` reason still holds the branch
# and stays a claim. And a group where every claimant plan's phase is terminal
# (delivered/released/superseded/rejected) is history nobody can act on; one
# live claimant among terminal ones still prints.
echo "== 14. Double-claimed branches (one branch, two plans — a person decides) =="
double_out=""
if [ -n "$plan_json" ]; then
  # One jq pass over the already-captured parser output. Emits one record per
  # branch claimed more than once: branch, the claimants as `slug (wave)` joined
  # by `, `, and how many. jq does the grouping so the shell loop stays a
  # renderer — the same division of labour sections 7 and 8 use.
  #
  # `--slurp` IS LOAD-BEARING, and it is what makes this section different from
  # every other one here. The parser emits ONE JSON OBJECT PER PLAN, and jq
  # without `-s` evaluates the whole program once per object. Sections 7 and 8
  # ask a question about a SINGLE plan (does this wave hold two branches, is
  # this name too long), so per-object evaluation is exactly right for them.
  # This section asks a question ACROSS plans — is this branch claimed twice —
  # which cannot be answered from one object at a time. Unslurped, `group_by`
  # groups each plan against itself, every group has length 1, and the section
  # reports `(none)` on an estate that has a collision. That failure is INVISIBLE
  # in the report, because a clean estate prints the same line; it was caught
  # here only by counting the collisions independently first.
  #
  # Fields are joined with the ASCII unit separator (US, 0x1f) and read with
  # IFS="$US" — NOT a tab: a wave name can contain runs of spaces, and tab is
  # IFS whitespace, so `read` would mangle them. Same reason plan_rows and
  # sections 7 and 8 use US.
  #
  # An unnamed wave (branches before any `### `) has no heading to name, so it
  # renders as `(unnamed wave)` rather than an empty parenthesis — section 7
  # makes the same substitution for the same reason.
  #
  # DEDUPED BY PLAN, not by claim line: a plan that lists one branch twice (in
  # two waves, or twice in one) is ONE claimant, not two. Without this a single
  # plan's own duplicate would read as a conflict between two plans, which is a
  # different fault with a different repair — and it is not this section's.
  while IFS="$US" read -r br claimants n_claimants; do
    [ -n "$br" ] || continue
    double_out+="  $br — claimed by $n_claimants plans: $claimants\n"
    # The repair is a human editing one of the plans: deciding which plan owns
    # the branch and how the other expresses its dependency. Not a `fix:` a
    # shell can run — ownership is judgement — so the verb is `resolve:`,
    # exactly as section 7's is `reslice:` and section 8's is `rename:`.
    double_out+="    resolve: decide which plan owns \`$br\`; the other should cite it in prose, not list it\n"
    n_double=$((n_double + 1))
  done < <(printf '%s\n' "$plan_json" \
    | jq -s -r --arg US "$US" '
        [ .[] | select(.phase != "NONE") as $p | $p.waves[]? as $w | $w.branches[]?
          | select(((.deferred_reason // "") | startswith("moved to")) | not)
          | { branch: .branch, phase: $p.phase,
              slug: ($p.file | sub("^.*/"; "") | sub("\\.md$"; "") | sub("^[0-9]{4}-[0-9]{2}-[0-9]{2}-"; "")),
              wave: (if ($w.name // "") == "" then "(unnamed wave)" else $w.name end) } ]
        | group_by(.branch)[] | unique_by(.slug) as $per_plan
        | select(($per_plan | length) > 1)
        | select(($per_plan | map(.phase) | any(. as $ph | ["delivered","released","superseded","rejected"] | index($ph) | not)))
        | [ ($per_plan[0].branch), ($per_plan | map(.slug + " (" + .wave + ")") | join(", ")), ($per_plan | length | tostring) ]
        | join($US)')
fi
print_or "$double_out" "  (none — every branch is claimed by exactly one plan)"
echo

# ---------------------------------------------------------------------------
# 13. Stale interrogation rounds
#
# A Draft or Design plan whose recorded round predates its own last amendment. The
# finding is the DISAGREEMENT between what the plan says it was questioned
# through and what its text has become since — the case the board's badge gets
# wrong, because the badge shows the number and the reader cannot see that the
# questioning predates the current text.
#
# A MISSING ROUND IS NOT A DEFECT. A plan with no `Rounds:` field produces no
# finding: a plan nobody has questioned is honestly unquestioned, and
# `PlanCard.tsx` renders no badge for it — silence, not a zero. Only a plan
# that HAS a recorded round can disagree with itself. The test is the KEY'S
# PRESENCE (`has("rounds")`), never its truthiness: `- **Rounds:** 0` is a
# recorded value — a plan explicitly saying it was never questioned — and a
# shell test treating `0` as empty would silence exactly that plan.
#
# THE PARSER IS THE SOURCE, never a second grep. plot-plan-meta.sh reads
# `Rounds:` from three places in a fixed order (## Status, YAML front matter,
# the CHALLENGE-THE-PLAN-METADATA block), and `plan_json` above already holds
# its answer. Re-deriving the number here would reproduce the defect wave 1 of
# the reslice work removed, one layer up, and would disagree with the board
# whenever a plan uses front matter or the block.
#
# IT DOES NOT COUNT ROUNDS FROM GIT. Bookkeeping commits, PR annotations and
# phase flips all touch a plan, so a commit count over-counts; an interrogation
# whose findings land in one commit under-counts. A round is a judgement about
# what happened, not a diff count. This compares a recorded round against an
# edit date and reports only that the two disagree.
#
# THE TWO DATES, AND WHY THESE TWO — the plan left this open, so it is decided
# here:
#   - the amendment:    `git log -1 --format=%ct -- <plan>`, the same call
#                       claim_age_days uses. The plan file's last commit.
#   - the round record: `git log -1 --format=%ct -G'[Rr]ounds?[:*"]' -- <plan>`,
#                       the last commit that CHANGED a rounds line.
# `-G` and not `-S`. `-S` counts occurrences of the string, so a value edited
# from `Rounds: 1` to `Rounds: 2` leaves the count at one and `-S` reports the
# commit that first introduced the field — measured 2026-09-01 in a three-commit
# fixture, `-S` named c1 where `-G` named c2. The pattern spans all three
# sources the parser reads, including the block's `"round":` key.
#
# THE FINDING IS WEAKER THAN THE FACT, and it names its inputs so a reader can
# judge it: the recorded round, the commit the round was last written in, and
# the commit that amended the plan after it. A hint that names its inputs can
# be argued with; a bare verdict cannot. Two shapes are silent rather than
# guessed: a plan whose rounds line has no commit of its own (uncommitted, or a
# repo the file was added to whole), and one whose amendment is that same
# commit.
#
# DRAFT AND DESIGN PLANS ONLY. An Approved plan has already passed the review the
# questioning feeds; a Draft or Design plan is the one whose card a reader judges by the
# badge. A file with no `Phase:` is not a plan (phase == NONE) and never
# reaches this test, the same rule sections 1, 7, 8 and 12 apply.
#
# CONVENIENCE, NEVER A GATE. A stale round is a hint about a badge; it must not
# stop a delivery. It carries its own footer counter (`rounds_drift=`) and
# stays OUT of `attention=`, exactly as uncut slices, prose slice names,
# sprint drift, stale tallies, index drift and double claims each do. And it
# sits below the `== blocking sections end ==` marker, which is what keeps it
# out of /plot-deliver's gate — its number is not what does that.
# 14a. A REUSED BRANCH NAME. `plot-ask.mjs branch-reuse` names each slice of a
# Draft, Design or Approved plan whose merged branch name a slice of another
# plan also names. That slice holds as `branch-name-reused` until a person
# renames it. This section prints the bundle's answer and holds no condition;
# offline it asks nothing, because a name with no index row asks the host.
echo "== 14a. Reused branch names (a live slice holds as branch-name-reused — a person renames it) =="
if [ "$PR_SOURCE" = off ]; then
  echo "  (not evaluated — pr_source=off, and a name with no merged index row asks the host)"
else
  reuse_out=$(node "$script_dir/board/plot-ask.mjs" branch-reuse 2>/dev/null) || reuse_out="${reuse_out:-unaskable plot-ask.mjs failed}"
  printf '%s\n' "$reuse_out" | awk -F'\t' '
    NF == 5 { n++; print "  " $2 " — " $3 " holds as branch-name-reused; " $4 " also names it, merged PR " $5
              print "    fix: rename the branch in the slice of " $3; next }
    NF > 0  { print "  (not evaluated — " $0 ")"; bad = 1 }
    END     { if (!n && !bad) print "  (none — no live slice reuses a merged branch name)" }'
fi
echo

echo "== 15. Stale interrogation rounds (a Draft or Design plan amended since its last round) =="
rounds_out=""
if [ -n "$plan_json" ]; then
  # One jq pass, one record per Draft or Design plan that RECORDS a round. `has("rounds")`
  # is the presence test the section turns on — see the note above on `0`.
  while IFS="$US" read -r f rounds; do
    [ -n "$f" ] || continue
    [ -f "$f" ] || continue
    round_ct=$(git log -1 --format=%ct -G'[Rr]ounds?[:*"]' -- "$f" </dev/null 2>/dev/null)
    [ -n "$round_ct" ] || continue     # no commit recorded the round → nothing to compare
    edit_ct=$(git log -1 --format=%ct -- "$f" </dev/null 2>/dev/null)
    [ -n "$edit_ct" ] || continue
    [ "$edit_ct" -gt "$round_ct" ] || continue
    round_sha=$(git log -1 --format=%h -G'[Rr]ounds?[:*"]' -- "$f" </dev/null 2>/dev/null)
    edit_sha=$(git log -1 --format=%h -- "$f" </dev/null 2>/dev/null)
    base=$(basename "$f")
    rounds_out+="  $base — records round $rounds (last written in $round_sha), amended since in $edit_sha\n"
    # The repair is a person re-reading the plan and deciding whether the
    # amendment needs questioning — so the verb is `consider:`, not `fix:`. A
    # shell cannot judge whether a typo correction invalidates a round.
    rounds_out+="    consider: re-question the plan, or leave it — the round is stale, not wrong\n"
    n_rounds_drift=$((n_rounds_drift + 1))
  done < <(printf '%s\n' "$plan_json" \
    | jq -r --arg US "$US" '
        select(.phase == "draft" or .phase == "design") | select(has("rounds"))
        | [.file, (.rounds | tostring)] | join($US)')
fi
print_or "$rounds_out" "  (none — no Draft or Design plan has been amended since the round it records)"
echo

# ---------------------------------------------------------------------------
# 14. Sprint phase vs index
#
# A sprint whose `Phase:` disagrees with `docs/sprints/active/`. TWO RECORDS OF
# ONE FACT — *is this sprint running* — and nothing read the pair until now.
#
# MEASURED, IN BOTH DIRECTIONS, TWICE IN FOUR DAYS. On 2026-09-06 the index
# held exactly one symlink, `the-domain-owns-the-lifecycle`, whose file read
# `Phase: Planned`. Earlier, `2026-W35-the-board-tells-the-truth-in-every-
# section` carried `Phase: Active` and was not in the index at all. Neither was
# caught by anything; a person reading the directory found both.
#
# NOT AN EXTENSION OF `sprint_mismatch`. That counter counts PLANS whose `Sprint:`
# field disagrees with the sprint file. This is a fact about the SPRINT FILE,
# which nothing else here reads. One number answering two questions is a number
# a reader has to re-derive the split from, which is what a machine-countable
# footer exists to avoid — so this carries its own key, `sprint_index_drift=`.
#
# THE PHASE IS READ, NEVER DERIVED. A sprint is a commitment: it ends when
# somebody says it ended, not when its last plan merges or its release ships.
# Deriving `Active` from open items would make this section disagree with the
# only record of that decision, which is the file.
#
# CONVENIENCE, NEVER A GATE — index drift's precedent, and a sprint's index is
# the same shape as a plan's. It stays OUT of `attention=` and sits below the
# `== blocking sections end ==` marker, which is what keeps it out of
# /plot-deliver's gate. A sprint indexed wrongly is wrong, not broken: every
# consumer that DECIDES anything reads the phase from the file.
#
# BOTH DIRECTIONS ARE ONE FINDING with two repairs, so the line names which it
# is. An Active sprint missing its link is a browsing gap; a linked sprint that
# is Planned or Closed makes the index claim something the file denies.
#
# A sprint file with no `Phase:` line is SKIPPED. It is not a sprint this
# section can ask about — the same rule sections 1, 7, 8, 12 and 13 apply to a
# plan with no phase.
echo "== 16. Sprint phase vs index (convenience — nothing depends on these) =="
sprint_idx_out=""
if [ -d "$SPRINT_DIR" ]; then
  for sf in "$SPRINT_DIR"/[0-9]*.md; do
    [ -f "$sf" ] || continue
    sf_base=$(basename "$sf")
    # `- **State:** Active` — the sprint template's own shape. Reads `Phase:`
    # too: the field was renamed 2026-09-07 and the dual read is permanent.
    # First match only: the word appears again in prose further down several
    # files here.
    sphase=$(grep -m1 -E '^[[:space:]]*-[[:space:]]*\*\*(State|Phase):\*\*' "$sf" 2>/dev/null \
      | sed -E 's/.*\*\*(State|Phase):\*\*[[:space:]]*//; s/[[:space:]]*$//')
    [ -n "$sphase" ] || continue    # no state → not a sprint this can ask about

    # Is this file the target of a link in the index? Resolved by READING each
    # link, never by matching filenames: the link is named for the slug and the
    # file for the week, so `the-domain-owns-the-lifecycle.md` points at
    # `2026-W37-the-domain-owns-the-lifecycle.md` and no name comparison sees it.
    indexed=false
    if [ -d "$SPRINT_DIR/active" ]; then
      for sl in "$SPRINT_DIR"/active/*.md; do
        [ -e "$sl" ] || continue
        tgt=$(cd "$SPRINT_DIR/active" && readlink "$(basename "$sl")" 2>/dev/null) || tgt=""
        [ -n "$tgt" ] || continue
        [ "$(basename "$tgt")" = "$sf_base" ] && { indexed=true; break; }
      done
    fi

    case "$sphase:$indexed" in
      Active:false)
        sprint_idx_out+="  $sf_base — Phase: Active, but no link in $SPRINT_DIR/active/\n"
        sprint_idx_out+="    optional: ln -s ../$sf_base $SPRINT_DIR/active/\n"
        n_sprint_idx=$((n_sprint_idx + 1))
        ;;
      Active:true) ;;   # agreed
      *:true)
        sprint_idx_out+="  $sf_base — Phase: $sphase, but still linked in $SPRINT_DIR/active/\n"
        sprint_idx_out+="    optional: remove the link, or set the phase back to Active — the file is the record\n"
        n_sprint_idx=$((n_sprint_idx + 1))
        ;;
    esac
  done
fi
print_or "$sprint_idx_out" "  (none — every sprint's phase matches the index)"
echo

# ---------------------------------------------------------------------------
# 15. Sprint outlived its release
#
# A sprint that is not Closed whose declared `Release:` has been tagged. The
# train has left; the sprint file has not caught up.
#
# MEASURED: `2026-W36-a-half-landed-workflow-says-so` targets 2.13.0, which
# shipped as `v2.13.0`. The file reads `Phase: Planning` and has not moved since
# 2026-08-29, and none of its eight items ever became a plan. That is a sprint
# the estate should be able to say something about without a person opening the
# file — and nothing said it.
#
# IT REPORTS, AND CLOSING IS THE TEAM'S WORD. A sprint ends when somebody says
# it ended — the same rule the sprint-phase-vs-index section states about its phase — so this names the
# fact and stops. It offers no `/plot-sprint close`, because a shipped release
# is evidence that the sprint's window passed and not evidence that its work is
# done: the measured sprint's eight items are all still open, and a section that
# suggested closing would be suggesting the team abandon them.
#
# THE FACTS ARE NOT RE-DERIVED. `plot-sprint-release.sh` already reads a
# sprint's `Release:` and its items, and its own contract is that it decides
# nothing. This calls it once per sprint file and applies one comparison. A
# second reader of sprint releases would be the drift this repo keeps measuring
# — and it would read the `Release:` line differently the first time one of them
# was taught something the other was not.
#
# THE VERSION IS EXTRACTED, NOT ASSUMED TO BE THE WHOLE FIELD. Measured on this
# estate: `2026-W36-the-domain-is-one-implementation` declares
# `Release: 2.13.0 — **released 2026-09-05**, ...` — a version followed by
# prose. The facts script reports the field verbatim, which is right for a
# collector; the FIRST `N.N.N` in it is the target, and the rest is a note to a
# human.
#
# THE TAG IS MATCHED THE WAY SECTION 6 MATCHES ONE, `v` prefix and all: sprints
# declare `2.13.0` and the estate tags `v2.13.0`. Both spellings are tried, so a
# project that tags without the prefix is not silently reported as unshipped.
#
# NOT `sprint_mismatch=`, which counts PLANS whose `Sprint:` field disagrees with
# the sprint file, and not `sprint_index_drift=`, which counts sprints whose
# phase disagrees with the index. This is a third question — has this sprint's
# train left? — and it carries `sprint_shipped=`. One number answering several
# questions is one a reader must re-derive the split from, which is what section
# 14 argued and this follows.
#
# REPORTS AND NEVER GATES. It sits below the `== blocking sections end ==`
# marker and stays OUT of `attention=`: a sprint whose release shipped is a
# bookkeeping fact, and a delivery stopped by it would be stopped by somebody
# else's paperwork.
#
# A sprint with no `Release:`, or one whose release has not shipped, is silent.
# So is a Closed one — that is the state this section is about reaching, not a
# finding.
echo "== 17. Sprint outlived its release (the train shipped — a person closes it) =="
sprint_ship_out=""
if [ -d "$SPRINT_DIR" ]; then
  for sf in "$SPRINT_DIR"/[0-9]*.md; do
    [ -f "$sf" ] || continue
    sf_base=$(basename "$sf")
    # THE SLUG THE FACTS SCRIPT ANSWERS TO — its own derivation, so the two
    # agree by construction rather than by two regexes staying in step.
    sf_slug=$(printf '%s' "${sf_base%.md}" | sed -E 's/^[0-9]{4}-W?[0-9]{2}(-[0-9]{2})?-//')
    facts=$(bash "$script_dir/plot-sprint-release.sh" "$sf_slug" 2>/dev/null) || continue
    [ -n "$facts" ] || continue

    sphase=$(printf '%s' "$facts" | jq -r '.phase // ""' 2>/dev/null) || continue
    srelease=$(printf '%s' "$facts" | jq -r '.release // ""' 2>/dev/null) || continue
    # NOT CLOSED is the population, and it is written as a negation on purpose.
    # The measured sprint reads `Planning` where the template says `Planned`, so
    # a list of open phases would have missed the one case this section exists
    # for. A phase nobody has coined yet is reported too, which is the right
    # direction for an advisory line.
    [ -n "$sphase" ] || continue
    [ "$sphase" = "Closed" ] && continue
    [ -n "$srelease" ] || continue

    # The first N.N.N in the field; the rest is a note to a human.
    sver=$(printf '%s' "$srelease" | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)
    [ -n "$sver" ] || continue

    # Both spellings, so a project that tags without `v` is not read as unshipped.
    stag=""
    for cand in "v$sver" "$sver"; do
      if git rev-parse -q --verify "refs/tags/$cand" >/dev/null 2>&1; then stag="$cand"; break; fi
    done
    [ -n "$stag" ] || continue

    sprint_ship_out+="  $sf_base — Phase: $sphase, but its release $sver shipped as $stag\n"
    sprint_ship_out+="    a person closes it: the tag says the train left, not that the work is done\n"
    n_sprint_ship=$((n_sprint_ship + 1))
  done
fi
print_or "$sprint_ship_out" "  (none — no open sprint's release has shipped)"
echo

# ---------------------------------------------------------------------------
# 16. Stated waits with no annotation
#
# A LIVE slice whose body claims a wait its branch line does not carry. The
# gap is between two records of one fact — what the plan SAYS a slice waits
# for, and what the machine can READ — and only the second reaches the fleet.
#
# MEASURED 2026-09-06. `a-desk-is-adopted-and-swept` said in bold: *"**IT WAITS
# FOR** `a-desk-is-finished-with-once` (#705)."* Its heading carried no
# `waits:`, so `bug/the-reaper-reads-prunable` read as eligible, reached the
# supervisor's queue as `no-brief`, and **a person recognising the prose was
# the only thing that stopped it dispatching.**
#
# IT MATCHES THE CLAIM, NOT THE REFERENCE — the first drafted rule was measured
# and discarded. *A slice body linking a plan file or naming a PR number
# without `waits:`* fires on **391 of 477 slices**: plans cite each other as
# context constantly, and a link is not a claim. A finding that fires on four
# slices in five is one a reader learns to skip.
#
# ONE PHRASE, AND IT IS THE ESTATE'S OWN. `waits for` / `waits on`. The two
# near misses were measured and rejected: `depends on` (16 hits) reads as design
# rationale more often than ordering, and `after the …` / `after #…` (13) is
# temporal prose. Neither is a dependency claim in this estate's usage, and
# adding them buys 29 findings that are not the defect.
#
# THE SUBJECT MUST BE THE SLICE, and that is what separates a claim from a
# description. `waits for` alone hits 12 slices; every genuine one names the
# thing waiting — *this slice waits on*, *IT WAITS FOR* — while every false
# positive describes something else doing the waiting: a `--stop` that "waits
# for each worker to exit", a wave row that "links what it waits on", a loop
# that "waits on its child". Anchoring on the subject takes 12 to 2, and those
# 2 are exactly the two the plan's own author read as genuine by hand. The
# sentence is what the reader judges, so the anchor must be in it.
#
# A CODE SPAN QUOTES THE PHRASE, IT DOES NOT MAKE THE CLAIM. Backticked spans
# are stripped before matching — the same rule `plot-plan-meta.sh` applies to
# keep a syntax example from becoming a declaration. Without it, this plan's
# own slice reports itself: its body tabulates `` `waits for` / `waits on` ``
# as the phrases it measured.
#
# DRAFT AND APPROVED ONLY. A Released or Delivered plan's wait was resolved by
# shipping, and reporting it is noise about finished work. That single filter
# is what takes the whole-estate count to **zero on today's estate** — which is
# the state this section was written to hold, not an aspiration. A file with no
# `Phase:` is not a plan and never reaches this test, the same rule sections 1,
# 7, 8, 12 and 13 apply.
#
# IT REPORTS AND CORRECTS NOTHING. A plan may legitimately say a slice waits
# while its author decides the sentence is context. The finding names the slice
# and quotes the sentence so a person can add the annotation or dismiss it —
# the posture every advisory section here already has.
#
# CONVENIENCE, NEVER A GATE. An unannotated wait is a legibility gap, not a
# broken pointer, and an advisory finding that can stop a delivery is a gate
# nobody agreed to. It carries its own footer counter (`stated_waits=`), stays
# OUT of `attention=`, and sits below the `== blocking sections end ==` marker,
# which is what keeps it out of /plot-deliver's gate.
echo "== 18. Stated waits with no annotation (convenience — nothing depends on these) =="
stated_out=""
if [ -n "$plan_json" ]; then
  # The LIVE plan files, from the parser rather than a second phase grep.
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    [ -f "$f" ] || continue
    hits=$(awk -v PREFIXES="$PREFIX_RE" '
      # A fenced block is illustration, never contract — the standing rule this
      # scan and plot-plan-meta.sh both already apply.
      /^[ \t]*(```|~~~)/ { in_fence = !in_fence; next }
      in_fence { next }
      # ONE slices section, first spelling wins — plot-plan-meta.sh:736.
      /^## / {
        emit()
        if ($0 ~ /^## Branches/ || $0 ~ /^## Waves/ || $0 ~ /^## Slices/) {
          section = seen ? "" : "slices"; seen = 1
        } else section = ""
        next
      }
      section != "slices" { next }
      # The heading dialect: the branch and the annotation ride the `### `.
      /^### / {
        emit()
        if (match($0, "Branch:[ \t]*(" PREFIXES ")/[^ \t,)]+")) {
          cur = substr($0, RSTART, RLENGTH); sub(/^Branch:[ \t]*/, "", cur)
          annotated = ($0 ~ "<!--[ \t]*waits:[ \t]*(" PREFIXES ")/") ? 1 : 0
        } else cur = ""
        next
      }
      {
        # The list dialect: branch, annotation and body are ONE line, so the
        # slice opens and closes on it.
        if (match($0, "^[ \t]*[-*][ \t]+`(" PREFIXES ")/[^`]+`")) {
          emit()
          cur = substr($0, RSTART, RLENGTH); sub(/^[^`]*`/, "", cur); sub(/`$/, "", cur)
          annotated = ($0 ~ "<!--[ \t]*waits:[ \t]*(" PREFIXES ")/") ? 1 : 0
          claim($0); emit(); next
        }
        if (cur != "") claim($0)
      }
      # The first claiming sentence in the body is the one quoted: a reader
      # needs the sentence that names the wait, not every line mentioning one.
      function claim(l,   s) {
        if (found != "") return
        s = tolower(l)
        gsub(/`[^`]*`/, " ", s)   # a code span quotes the phrase; it never claims
        if (s ~ /(this slice|this branch|this wave|(^|[.!?][ \t]+|\*\*)it)[^.!?]*waits (for|on)/) found = l
      }
      function emit(   q) {
        if (cur != "" && found != "" && !annotated) {
          q = found
          gsub(/^[ \t>*]+/, "", q); gsub(/[ \t]+$/, "", q)
          if (length(q) > 120) q = substr(q, 1, 117) "..."
          printf "%s\t%s\n", cur, q
        }
        cur = ""; found = ""; annotated = 0
      }
      END { emit() }
    ' "$f")
    [ -n "$hits" ] || continue
    base=$(basename "$f")
    while IFS="$(printf '\t')" read -r sbranch sentence; do
      [ -n "$sbranch" ] || continue
      stated_out+="  $base — slice \`$sbranch\` claims a wait its line does not carry:\n"
      stated_out+="      \"$sentence\"\n"
      # The repair is a person deciding whether the sentence IS a dependency,
      # so the verb is `consider:`. A shell cannot read the author's intent —
      # and the annotation names a branch this scan has no way to guess.
      stated_out+="    consider: add \`<!-- waits: <branch> -->\` to the slice's line, or reword the sentence — it is prose today\n"
      n_stated=$((n_stated + 1))
    done <<< "$hits"
  done < <(printf '%s\n' "$plan_json" \
    | jq -r 'select(.phase == "draft" or .phase == "approved") | .file')
fi
print_or "$stated_out" "  (none — every live slice claiming a wait carries the annotation)"
echo

# ---------------------------------------------------------------------------
# 17. Unclaimed work
#
# A remote branch carrying FILE CHANGES that no plan names and no open PR
# carries. The gap is that the estate has no record such a branch exists: it is
# not a slice that stalled, it is work outside the plan estate entirely.
#
# MEASURED 2026-09-07 over every remote ref. Of 25 non-`main` branches, twelve
# were unmerged with no PR — and the board saw three of them. Its `abandoned`
# row fires on *has this branch commits?*, which a claim commit answers, and
# the three it showed were the three holding nothing. The five carrying real
# changes were not among them.
#
# THE READING IS FILE CHANGES, NOT COMMITS, and that is the whole difference.
# Seven of the twelve carry only a claim commit and a `PLOT-BLOCKED` marker;
# those are already reapable and section 3 already reports them as claims.
# Reporting them here is noise on top of a finding that already exists. So the
# reading is `git diff --name-only $MAIN...branch` with `PLOT-BLOCKED*`
# excluded, and a branch with zero changed files after that exclusion is not
# unclaimed work.
#
# IT NEVER CLAIMS THE BRANCH IS UNFINISHED, and the correction that settled
# this is worth stating. The plan's first audit read `bug/a-hung-cleanup-says-
# which-half` as unrecovered: it searched main for the branch's own tokens
# (`_stage`, `PLOT_LOOP_TRACE`), found neither, and concluded the work was
# lost. It had landed — as a fix plus a comment quoting the branch's own stage
# marker by its letter, with the instrument deleted. A DIAGNOSTIC BRANCH IS
# EXACTLY WHERE A TOKEN SEARCH FAILS: its success condition is its own
# deletion. All twelve turned out to be landed or superseded, so a finding
# worded as *lost work* would have been wrong twelve times.
#
# What this reports is therefore only what it can measure — no plan names this
# branch, no PR carries it — and *is it owed?* stays the reader's. That is the
# same posture every advisory section here has, and here it is load-bearing
# rather than polite.
#
# IT NAMES WHAT A PERSON CAN DO, and there are exactly three answers: open a
# PR, write the plan that claims it, or delete the ref. A finding that says
# only *this exists* leaves the reader where the board already left them.
#
# THE CLAIM SET IS THE PARSER'S, never a second grep — the rule the double-claims section
# states and for its reason: two in three backticked branch names in a plan are
# citations rather than claims, so a grep would read a dependency mentioned in
# prose as a claim and silence a genuine finding. EVERY phase counts as a
# claimant, unlike sections 13 and 16: a Delivered plan naming a branch has
# recorded that the work exists, which is the only question asked here.
#
# NOT MERGED, AND THE HOST DECIDES — `branch_merged` asks `plot-pr-merged.sh`'s
# question first and falls back to ancestry. Squash-merge leaves a merged branch
# ahead of main forever, so ancestry alone would report ten branches here whose
# work is on main (measured 2026-09-04, ten of ten disagreed).
#
# CONTAINMENT IS ASKED, not just the PR head. A branch below the top of a stack
# is work in flight; calling it unclaimed is section 3's loudest false answer
# and it would be this section's too.
#
# SUPPRESSED WHEN PR STATE IS UNKNOWN, exactly as section 3 is. "No open PR
# carries it" cannot be evaluated without the open-PR list, and a row printed
# from unverified input is a confident claim nobody measured. The count stays 0
# and the reason is stated.
#
# REPORTS AND NEVER GATES. Unclaimed work is a legibility gap, not a broken
# pointer, and an advisory finding that can stop a delivery is a gate nobody
# agreed to. It carries its own footer counter (`unclaimed_work=`), stays OUT
# of `attention=`, and sits below the `== blocking sections end ==` marker,
# which is what keeps it out of /plot-deliver's gate.
echo "== 19. Unclaimed work (a branch with changes no plan names — a person decides) =="
unclaimed_out=""
if [ "$section3_suppressed" = 1 ]; then
  # The same refusal section 3 makes, for the same reason: without the open-PR
  # list the predicate cannot be evaluated, and `unclaimed_work=0` from an
  # unevaluated section is a number nobody measured.
  echo "  (not evaluated — PR state unknown: $PR_ERROR)"
  echo "  Whether a branch is carried by an open PR cannot be decided without the"
  echo "  open-PR list. Re-run once the git host answers."
else
  # Every branch any plan lists, from the parser's `waves[]` — one jq pass over
  # the output already captured. Phase-less files are skipped (a decision log
  # naming a branch is not a claimant), every other phase counts.
  claimed_branches=""
  if [ -n "$plan_json" ]; then
    claimed_branches=$(printf '%s\n' "$plan_json" \
      | jq -r 'select(.phase != "NONE") | .waves[]?.branches[]?.branch' 2>/dev/null | sort -u)
  fi

  while IFS= read -r b; do
    [ -n "$b" ] || continue
    case "$b" in
      "$MAIN"|release/*) continue ;;   # protected set, as section 3 has it
    esac

    # A plan names it → the estate has its record. Nothing to report.
    if [ -n "$claimed_branches" ] && printf '%s\n' "$claimed_branches" | grep -qx "$b"; then
      continue
    fi
    # An open PR carries it — as its head, or below it on a stack.
    if [ "$pr_reliable" = 1 ] && printf '%s\n' "$open_prs" | grep -qx "$b"; then continue; fi
    if contained_in_open_pr "$b" >/dev/null; then continue; fi
    # Landed. The host answers first; ancestry is the fallback.
    if branch_merged "$b"; then continue; fi

    # THE READING. `PLOT-BLOCKED*` is a worker's question to a person, not
    # work — a branch holding only one is section 3's claim, already reported.
    n_files=$(git diff --name-only "origin/$MAIN...origin/$b" </dev/null 2>/dev/null \
      | grep -cv '^PLOT-BLOCKED' || true)
    [ "${n_files:-0}" -gt 0 ] 2>/dev/null || continue

    last_commit=$(git log -1 --format=%cs "origin/$b" </dev/null 2>/dev/null)
    unclaimed_out+="  origin/$b — $n_files changed file(s), last commit ${last_commit:-unknown}; no plan names it, no open PR carries it\n"
    unclaimed_out+="    inspect: git diff --stat origin/$MAIN...origin/$b\n"
    # THE THREE ANSWERS, and the verb is `decide:` because a shell cannot pick
    # between them: whether the work is owed is a reading of the diff against
    # main, and the twelve measured here were all landed or superseded.
    unclaimed_out+="    decide: open a PR for it, write the plan that claims it, or delete the ref (git push origin --delete $b)\n"
    n_unclaimed=$((n_unclaimed + 1))
  done <<< "$all_branches"

  print_or "$unclaimed_out" "  (none — every branch with changes is named by a plan or carried by a PR)"
fi
echo

# ---------------------------------------------------------------------------
# 18. Merged refs
#
# A remote branch whose PR MERGED and whose ref still exists. The work is
# finished; the ref is litter, and until now nothing named it.
#
# MEASURED 2026-09-07. After the unclaimed-work section reported `unclaimed_work=8` and all
# eight were resolved, the estate still held 15 remote branches. NINE had
# merged PRs — `feature/the-scan-reads-a-fleet-reading` (#600, 56 files),
# `feature/the-shell-stops-parsing-plans` (#577), `feature/the-board-reads-the-
# quiet-kinds` (#683), and six more. They were found because somebody listed
# every remote branch by hand, not because anything reported them.
#
# SECTION 17 SKIPS THEM EXPLICITLY. Its predicate is *no plan names it AND no
# open PR carries it*, and its last guard is `if branch_merged "$b"; then
# continue; fi` — a merged ref fails the test on purpose, because unclaimed
# WORK is unfinished work and a merged branch is finished. So this is a second
# question rather than a widening of that one: *no PR ever* and *PR merged, ref
# still here* have different actions, and one counter answering both is one a
# reader must re-derive the split from.
#
# `plot-release-refs.sh` IS THE RIGHT TOOL AND IT IS PLAN-SCOPED, deliberately:
# a sweep over every merged ref on the estate would satisfy "a delivered plan's
# merged branches lose their refs" and destroy unlanded work belonging to plans
# nobody delivered. That argument holds and this section does not touch it —
# but it means a merged branch whose plan was never delivered, or which no plan
# names at all, is reached by nothing. Nine accumulated.
#
# THE SCAN IS THE RIGHT PLACE BECAUSE IT REPORTS AND NEVER DELETES. The
# blast-radius argument that keeps the ref sweep plan-scoped does not apply to
# a finding: naming a ref costs nothing and un-naming it is free.
#
# IT ASKS THE HOST, THROUGH THE ONE ANSWER, and never ancestry. This reads
# `merged_pr_for_branch` — the scan's bundled merged-PR list, which is
# `plot-pr-merged.sh`'s rule applied to a list already fetched: read the merge,
# never the state, never ancestry. Squash-merge leaves a merged branch ahead of
# main forever, and `git merge-base` disagreed with the host on TEN OF TEN
# branches measured here on 2026-09-04. `branch_merged` is deliberately NOT
# used: its ancestry fallback would name a branch whose work reached main by
# some other route as a merged PR, and this finding prints the PR number.
#
# AN UNREACHABLE HOST REPORTS NOTHING, NOT EVERYTHING. Without the merged list
# the predicate cannot be evaluated at all, and the failure mode that matters
# is the opposite of section 3's: a silence that reported every ref would turn
# an outage into a list of deletion candidates. So `pr_reliable` gates the
# section, the count stays 0, and the reason is stated.
#
# IT NAMES WHETHER A PLAN CLAIMS IT, because that decides who acts:
#   * a DELIVERED or RELEASED plan claims it → `plot-release-refs.sh <slug>`
#     is the tool, plan-scoped and already licensed for exactly this ref;
#   * a LIVE plan claims it → the plan has not been delivered yet, so the
#     delivery is the next step and the ref sweep follows from it;
#   * NO plan names it → the case that has no owner, and the finding's real
#     subject. Nothing is plan-scoped enough to reach it, so a person decides.
#
# THE CLAIM SET IS THE PARSER'S, never a second grep — the rule sections 12 and
# 17 state, for the same reason: two in three backticked branch names in a plan
# are citations rather than claims.
#
# REPORTS AND NEVER GATES. A leftover ref is a tidiness gap, not a broken
# pointer. It carries its own footer counter (`merged_refs=`), stays OUT of
# `attention=`, and sits below the `== blocking sections end ==` marker, which
# is what keeps it out of /plot-deliver's gate.
echo "== 20. Merged refs (a branch whose PR merged, ref still here — a person decides) =="
merged_ref_out=""
if [ "$pr_reliable" != 1 ]; then
  # Silence is not permission and it is not a finding either. Without the
  # merged-PR list every ref reads as unmerged, so the section would print
  # nothing; saying so is the difference between a check that found nothing and
  # a check that never ran.
  echo "  (not evaluated — merged-PR list unavailable: pr_source=$PR_SOURCE${PR_ERROR:+ — $PR_ERROR})"
  echo "  Whether a branch's PR merged is the host's answer, never ancestry's."
  echo "  Re-run once the git host answers."
else
  # branch, plan file and phase — one $US-separated line per claimed branch.
  # Phase-less files are skipped for the unclaimed-work section's reason: a decision log naming
  # a branch is not a claimant.
  claim_rows=""
  if [ -n "$plan_json" ]; then
    claim_rows=$(printf '%s\n' "$plan_json" \
      | jq -r 'select(.phase != "NONE")
               | . as $p | .waves[]?.branches[]?.branch
               | [., $p.file, $p.phase] | join("\u001f")' 2>/dev/null)
  fi

  while IFS= read -r b; do
    [ -n "$b" ] || continue
    case "$b" in
      "$MAIN"|release/*) continue ;;   # protected set, as sections 3 and 17 have it
    esac

    pr_num=$(merged_pr_for_branch "$b")
    [ -n "$pr_num" ] || continue

    claim_row=""
    [ -n "$claim_rows" ] && claim_row=$(printf '%s\n' "$claim_rows" \
      | awk -F"$US" -v b="$b" '$1 == b { print; exit }')

    if [ -z "$claim_row" ]; then
      merged_ref_out+="  origin/$b — PR #$pr_num merged, ref still here; no plan names it\n"
      merged_ref_out+="    inspect: git diff --stat origin/$MAIN...origin/$b\n"
      # THE ONE CASE WITH NO OWNER. `plot-release-refs.sh` is plan-scoped and
      # there is no plan, so a person deletes the ref or writes the plan that
      # would have claimed it.
      merged_ref_out+="    decide: delete the ref (git push origin --delete $b), or write the plan that claims it\n"
    else
      claim_file=$(printf '%s' "$claim_row" | awk -F"$US" '{ print $2 }')
      claim_phase=$(printf '%s' "$claim_row" | awk -F"$US" '{ print $3 }')
      claim_base=$(basename "$claim_file")
      claim_slug=$(echo "$claim_base" | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}-//')
      claim_slug=${claim_slug%.md}
      merged_ref_out+="  origin/$b — PR #$pr_num merged, ref still here; claimed by $claim_base ($claim_phase)\n"
      case "$claim_phase" in
        delivered|released)
          merged_ref_out+="    fix: skills/plot/scripts/plot-release-refs.sh $claim_slug --yes\n" ;;
        *)
          # The plan is still live, so its own delivery is the next step and the
          # ref sweep follows from it. Naming the sweep here would propose
          # deleting a ref whose plan has not finished with it.
          merged_ref_out+="    consider: /plot-deliver $claim_slug — the ref sweep runs after the delivery\n" ;;
      esac
    fi
    n_merged_refs=$((n_merged_refs + 1))
  done <<< "$all_branches"

  print_or "$merged_ref_out" "  (none — no remote ref outlives its merged PR)"
  if [ "$MERGED_PR_TRUNCATED" = 1 ]; then
    echo "  note: merged-PR list hit its limit of ${MERGED_PR_TRUNCATED_COUNT:-$MERGED_PR_LIMIT} — older merged PRs were"
    echo "        not examined; a ref whose PR merged long ago may still be missed here."
  fi
fi
echo

# ---------------------------------------------------------------------------
# 20a. Review bypass
#
# A PR merged after `Review required since` with no passing `plot/review` and
# no `review-bypass:` comment. Evidence for a person to read, never a gate.
#
# THE RULE IS THE DOMAIN'S. `board/plot-review-bypass.mjs` lists the merged PRs
# and reads each one's `plot/review` status and comments through the Host port,
# then asks `reviewBypasses`. This section holds no condition: it prints the
# bundle's answer and counts its `  PR #` lines. A PR whose read failed is named
# by the bundle as unread and is never counted as clean; with no
# `Review required since` key the bundle says so and reports nothing.
echo "== 20a. Review bypass (a merge with no passing plot/review and no bypass note — a person decides) =="
review_bypass_bundle="$script_dir/board/plot-review-bypass.mjs"
if [ -f "$review_bypass_bundle" ] && command -v node >/dev/null 2>&1; then
  review_bypass_out=$(node "$review_bypass_bundle" --since "$(bash "$script_dir/plot-config.sh" get 'Review required since' '')" --limit "$MERGED_PR_LIMIT")
  printf '%s\n' "$review_bypass_out"
  n_review_bypass=$(printf '%s\n' "$review_bypass_out" | grep -c '^  PR #')
else
  echo "  (not evaluated — board/plot-review-bypass.mjs or node is missing)"
fi
echo

echo "== 21. Desks (a worktree the fleet left behind — a person decides) =="
# THE READINGS ARE TAKEN HERE AND THE VERDICT IS THE RULE'S. This section
# collects what is measurable about every worktree and asks
# `board/plot-reconcile.mjs`, which asks `reconcile()`, which asks `reap()`.
# It holds no condition of its own — the five refusals live in `reapable.ts`
# and a second copy in shell is the drift `plot-reap.sh:384` already cost this
# estate once.
#
# IT ASKS ABOUT DESKS AND NOTHING ELSE. The other eighteen sections still
# print their own findings; wiring them through the controller is the reconcile
# action's own work, and doing it here would rewrite eighteen sections in a
# slice about worktrees.
#
# A rule that cannot be asked REPORTS AND DOES NOT GUESS, the discipline
# `plot-reap.sh` states for the same import: no `node`, no bundle, a bundle
# that throws all leave the section saying it could not evaluate. Silence would
# read as *no desks have drifted*, which is the one direction a drift report
# must never be lenient in.
n_desks=0
desk_rule="$script_dir/board/plot-reconcile.mjs"
if ! command -v node >/dev/null 2>&1; then
  echo "  (not evaluated — node not found; the desk verdict is a domain rule)"
elif [ ! -r "$desk_rule" ]; then
  echo "  (not evaluated — $desk_rule is missing; run 'pnpm build:board')"
# Where the desks live: the desk root of the MAIN checkout, asked of `deskRoot`
# through `plot-desk-root.sh`, for the reason `plot-reap.sh` records: `git
# rev-parse --show-toplevel` answers *this* worktree, so a scan run from inside
# a desk would resolve `.worktrees` beneath that desk and place none of them.
elif ! desk_root=$(. "$script_dir/plot-desk-root.sh" && plot_desk_root "$(plot_repo_root)"); then
  echo "  (not evaluated — the desk root rule could not be asked; see above)"
else

  # One tab-separated row per worktree, which `plot-reconcile.mjs --desk-rows`
  # turns into the request (`deskRowFrom`) rather than a hand-built JSON
  # string: a path may hold a quote or a backslash, and a hand-built string
  # breaks the parser on exactly the tree somebody needs to read about.
  desk_rows=""
  while IFS=$'\037' read -r dwt dbr dprunable; do
    [ -n "$dwt" ] || continue
    dshort=${dbr#refs/heads/}

    # Recognition — the SAME two readings `plot-reap.sh` takes, and no third.
    d_dispatch=false
    if [ -f "$dwt/.plot-worker.pid" ]; then
      d_dispatch=true
    else
      case "$dwt" in *"/plot-wt-"*) d_dispatch=true ;; esac
    fi
    d_unclassified=false
    if [ "$d_dispatch" = false ] && [ -n "$desk_root" ]; then
      case "$dwt" in "$desk_root"/*) d_unclassified=true ;; esac
    fi
    # Neither: a hand-made checkout, outside the population and silent.
    if [ "$d_dispatch" = false ] && [ "$d_unclassified" = false ]; then continue; fi

    # A live worker's pid, or empty. Read, never judged.
    d_pid=""
    if [ -f "$dwt/.plot-worker.pid" ]; then
      dp=$(cat "$dwt/.plot-worker.pid" 2>/dev/null)
      if [ -n "$dp" ] && ps -p "$dp" >/dev/null 2>&1; then d_pid="$dp"; fi
    fi
    d_marker=false
    ls "$dwt"/PLOT-BLOCKED* >/dev/null 2>&1 && d_marker=true
    d_clean=true
    # The paths the reaper counts, through the reaper's own helper: a desk
    # `plot-reap.sh` removes must not read here as `uncommitted-changes`.
    [ -n "$(desk_dirt "$dwt" | head -1)" ] && d_clean=false
    d_main=false
    [ "$dshort" = "$MAIN" ] && d_main=true
    d_detached=false
    [ -z "$dshort" ] && d_detached=true

    # THE TWO READINGS THIS SLICE ADDS. `deskLifecycle` asks about a desk this
    # section had never measured before: whether its claim ref survives, and
    # whether it holds anything besides a marker.
    #
    # claimRef — does `origin/<branch>` still exist. A detached desk names no
    # branch and so has none to check; reading it as present rather than
    # absent is what keeps a free agent's desk out of `orphaned`, which is
    # exactly right since it never held a branch to lose the ref of.
    d_claimref=true
    if [ -n "$dshort" ]; then
      git show-ref -q --verify "refs/remotes/origin/$dshort" </dev/null 2>/dev/null \
        || d_claimref=false
    fi

    # fileChangingCommits — slice 1's `realCommits`, counted against the LOCAL
    # `HEAD` rather than `origin/$dshort`: the measured case (`free-50562867`)
    # is exactly a desk whose remote ref is already gone, so a reading keyed
    # on the ref would answer nothing for the tree this slice exists to catch.
    d_filechanging=$(real_commits "$dwt" "origin/$MAIN..HEAD")

    # markerRecordsWork — does the desk hold anything besides its marker: a
    # dirty path that is not the `PLOT-BLOCKED*` file itself, or a
    # file-changing commit. `desk_dirt` does not exclude the marker (only
    # `PLOT-CORRECTION.md`), so a bare `?? PLOT-BLOCKED.md` line is filtered
    # here rather than read as "the desk is dirty".
    d_markerrecordswork=false
    if [ "$d_filechanging" != 0 ] || [ -n "$(desk_dirt "$dwt" | grep -v 'PLOT-BLOCKED' | head -1)" ]; then
      d_markerrecordswork=true
    fi

    # Did the host merge ANY PR for this branch? The estate's one answer,
    # from the merged-PR list this scan already bundled — never `state`, never
    # ancestry. Unreachable answers *not merged*, so silence is never
    # permission and no desk is reaped on an outage.
    d_merged=false
    if [ "$pr_reliable" = 1 ] && [ -n "$dshort" ] && [ -n "$(merged_pr_for_branch "$dshort")" ]; then
      d_merged=true
    elif [ "$d_detached" = true ] \
         && [ "$(git -C "$dwt" rev-list --count "origin/$MAIN..HEAD" 2>/dev/null || echo 1)" = "0" ]; then
      # A DETACHED DESK HAS NOTHING TO LAND. `plot-dispatch.sh --start` cuts a
      # free agent's desk detached at `origin/<main>`, so it never held a
      # branch and can never carry a PR — reading it as `no-merged-pr` would
      # keep every one of them forever. This mirrors `plot-reap.sh`'s reading
      # exactly, because the two must not disagree about one estate.
      #
      # IT DOES NOT ASK THE HOST, so `pr_reliable` does not gate it: the
      # question is answered entirely from git, and an outage cannot change
      # whether a detached desk holds commits.
      #
      # A detached desk CARRYING commits stays `false` and is kept.
      d_merged=true
    fi

    desk_rows+=$(printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
      "$dwt" "$dshort" "$d_dispatch" "$d_unclassified" "$d_pid" \
      "$d_marker" "$d_clean" "$d_main" "$d_detached" "$d_merged" \
      "$d_claimref" "$d_markerrecordswork" "$d_filechanging")
    desk_rows+=$'\n'
  done < <(git worktree list --porcelain \
            | awk -v OFS="\037" '/^worktree /{ if (p != "") print p, br, pr; p=$2; br=""; pr="no"; next }
                   /^branch /  { br=$2; next }
                   /^prunable/ { pr="yes"; next }
                   END         { if (p != "") print p, br, pr }')

  desk_answer=$(printf '%s' "$desk_rows" | node "$desk_rule" --desk-rows "$MAIN" 2>/dev/null) || desk_answer=""

  if [ -z "$desk_answer" ]; then
    echo "  (not evaluated — the desk rule could not be asked)"
  else
    desk_out=$(printf '%s' "$desk_answer" | jq -r '
      (.detail.findings // [])
      | map(select(.kind == "worktree" or .kind == "unclassified-tree"))
      | .[]
      | "  \(.subject) — \(.evidence)" +
        (if .repair == "" then "\n    (only a person can resolve this one)"
         else "\n    fix: \(.repair)" end)' 2>/dev/null)
    n_desks=$(printf '%s' "$desk_answer" | jq -r '
      [(.detail.findings // [])[] | select(.kind == "worktree" or .kind == "unclassified-tree")]
      | length' 2>/dev/null) || n_desks=0
    [ -n "$n_desks" ] || n_desks=0
    [ -n "$desk_out" ] && printf '%s\n' "$desk_out" || echo "  (none — every desk is accounted for)"
  fi
fi
echo
echo "== 22. Merged without a changeset (a merge that shipped code and no release note) =="
# THE FAILURE IS MEASURED: two merges in one session nearly shipped with no
# release note. `check-changeset-packages.sh` cannot catch this — it validates
# changesets that EXIST (real package, description over 20 characters, no
# leading `bumps:` comment), so a branch carrying none passes it trivially.
# The gap is silent in the direction nobody investigates: a missing note is
# invisible until somebody reads the published changelog and finds a feature
# absent, by which time the tag is cut and cannot be moved.
#
# IT ASKS THE MERGE COMMIT, NEVER THE BRANCH REF. The first draft read
# `<base>...<head>`, which needs the branch to still exist — and
# `plot-release-refs.sh` deletes merged refs by design. Measured 2026-09-11:
# THREE remote branches survive on this repository against hundreds of merges,
# so a branch-keyed check answers *no changeset* for almost everything, for the
# wrong reason. A merge commit's two parents hold the whole answer.
#
# AND IT NEEDS NO HOST CALL AT ALL. `MERGED_PR_LIMIT` does not bound this
# section and `pr_reliable` does not gate it — section 18 guards on
# `pr_reliable` because it asks the host what merged, and copying that guard
# here would make the section silent during an outage for no reason. The PR
# NUMBER is a nicety lifted from the merge subject; when it is absent the merge
# SHA is named and the finding is reported anyway.
#
# DIFF FROM THE MERGE BASE, NOT FROM `^1`. `^1` is main AT MERGE TIME, so
# `$m^1 $m^2` diffs the two TIPS and attributes every commit main gained while
# the branch was open to the branch itself. Measured on this estate over the
# last 40 merges: the `^1 ^2` form reports NINE findings against TWO from the
# merge base, and #854 reads as touching `packages/domain/src/entities/budget.ts`
# — which main did, not the branch. Both questions are asked from the base.
#
# FOUR EXCLUSIONS, each measured over the last 40 merges rather than assumed.
# Unnarrowed this fires on 25 of 40 — 63%, which is `sprint_drift=57`'s failure
# reproduced: a counter so loud nobody reads it.
#   * the merge touched no `packages/*/src/` or `skills/` (25 -> 8) — a docs,
#     test or fixture merge describes nothing a release note would carry;
#   * the merged branch is `idea/*` (8 -> 2) — a plan PR ships no code and
#     carries no changeset by construction;
#   * the merged branch is `changeset-release/*` (2 -> 0) — the release PR
#     CONSUMES changesets; demanding one of it inverts the workflow;
#   * the merge is not on the default branch's FIRST-PARENT spine — this drops
#     `Merge remote-tracking branch 'origin/main' into <branch>`, a rebase-style
#     merge INTO a feature branch rather than a merge of work into main. Those
#     are not deliveries. Across a 150-merge window four of the nine raw
#     findings are exactly that shape.
#
# THE FIRST-PARENT SPINE IS THE READING, AND ANCESTRY WOULD NOT WORK. The plan
# words this exclusion as *"a merge whose first parent is not on the default
# branch's history"*, and measured 2026-09-11 that predicate can never fire:
# once a rebase-style merge is itself merged into main, its whole history —
# feature-branch first parent included — becomes main's history, so
# `merge-base --is-ancestor "$m^1" origin/main` is true for all nine. The spine
# `git rev-list --first-parent` is the sequence of deliveries; a merge of main
# INTO a branch sits off it. Same intent, a reading that holds.
#
# TWO EXCLUSIONS NO LONGER FIRE, AND THEY STAY. The merge base alone drops every
# `idea/*` residual, so those two `case` arms cost one line each and document
# intent — an adopting repository with different merge habits may still need
# them. Correctness rests on the merge base, never on the name lists.
#
# REPORTS AND NEVER REFUSES. A merge with no changeset is legitimate and common
# — a docs fix, a test-only change, a revert, a build-artifact rebuild. A gate
# refusing them fires constantly on honest work, which is the shape people turn
# off. Same call `a-merged-pr-carried-work` made, for the same reason: what is
# missing is the DECISION, not the outcome. It carries `no_changeset=`, stays
# OUT of `attention=`, and sits below the `== blocking sections end ==` marker.
n_no_changeset=0
# THE WINDOW IS STATED RATHER THAN IMPLIED. What bounds this section is how far
# back it walks `git log --merges` — a local choice with no rate limit behind
# it, unlike `MERGED_PR_LIMIT`. Saying the number is the difference between a
# report that is complete and one that looks complete.
CHANGESET_MERGE_WINDOW=${PLOT_CHANGESET_MERGE_WINDOW:-40}
# THE DEFAULT IS PLOT'S OWN LAYOUT, so an adopting repository with a different
# layout (ewz-kus-portal: `backend/…/src/main/java`, `frontend/`) names its own
# paths via `## Plot Config` instead of reading `code=0` on every merge forever.
# `get-raw`: the value is a regex, and `get` strips `(...)` as prose.
nc_code_re=$("$script_dir/plot-config.sh" get-raw "Shipped code paths" '^(packages/[^/]+/src/|skills/)')
nc_out=""
nc_ref="origin/$MAIN"
git rev-parse -q --verify "$nc_ref" >/dev/null 2>&1 || nc_ref="$MAIN"
if ! git rev-parse -q --verify "$nc_ref" >/dev/null 2>&1; then
  # A SECTION THAT CANNOT EVALUATE SAYS SO. Section 18's `(not evaluated — …)`
  # is the pattern: silence reads as *nothing drifted*, which is the one
  # direction a drift report must never be lenient in.
  echo "  (not evaluated — neither origin/$MAIN nor $MAIN is readable)"
elif ! git cat-file -e "$nc_ref:.changeset" 2>/dev/null; then
  # A REPOSITORY WITH NO .changeset/ AT ALL CAN CARRY NO CHANGESET, EVER. The
  # per-merge loop below would find `cs=0` on every iteration and print
  # "every merge … carried a changeset" — the one false-silent reading this
  # section exists to refuse. Checked against the HISTORY at $nc_ref, not the
  # working tree, same as the ref check above: a sparse checkout or an
  # uncommitted local .changeset/ must not change this answer.
  echo "  (not evaluated — this repository keeps no changesets)"
elif nc_re_err=$(grep -E -e "$nc_code_re" 2>&1 </dev/null >/dev/null); [ $? -gt 1 ]; then
  # AN INVALID PATTERN MATCHES NOTHING, so every merge would read `code=0` and
  # the walk would print the same false "(none — …)" line as the guard above.
  echo "  (not evaluated — the 'Shipped code paths' pattern is invalid: ${nc_re_err:-grep refused it})"
else
  # The delivery spine, read once. Membership of `$m^1` in it is the fourth
  # exclusion, and a single `grep -qx` per merge beats a `rev-list` per merge.
  nc_spine=$(git rev-list --first-parent "$nc_ref" 2>/dev/null)
  nc_squashed=0
  nc_seen=0
  while IFS= read -r m; do
    [ -n "$m" ] || continue
    nc_seen=$((nc_seen + 1))
    # A SQUASH HAS ONE PARENT, so there is no merged side to diff. This
    # repository uses merge commits (verified 2026-09-11); an adopting
    # repository that squashes needs a different handle, and the section says
    # so below rather than reporting every squashed merge as missing a
    # changeset.
    git rev-parse -q --verify "$m^2" >/dev/null 2>&1 || { nc_squashed=$((nc_squashed + 1)); continue; }

    # Exclusion four, before any diff: a merge of main INTO a branch is not a
    # delivery. Cheapest test and it drops the largest false population.
    p1=$(git rev-parse -q --verify "$m^1" 2>/dev/null) || continue
    printf '%s\n' "$nc_spine" | grep -qx "$p1" || continue

    # The merged branch name, from the merge subject. `%s` carries it for both
    # the host's `Merge pull request #N from <owner>/<branch>` and git's own
    # `Merge remote-tracking branch 'origin/<branch>'`.
    subj=$(git log -1 --format='%s' "$m" 2>/dev/null)
    nc_branch=""
    case "$subj" in
      "Merge pull request #"*" from "*)
        nc_branch=${subj#*" from "}
        nc_branch=${nc_branch#*/} ;;     # strip the owner prefix
      "Merge branch "*)
        nc_branch=${subj#"Merge branch "}
        nc_branch=${nc_branch%%"'"*}
        nc_branch=${nc_branch#"'"} ;;
      "Merge remote-tracking branch "*)
        nc_branch=${subj#"Merge remote-tracking branch "}
        nc_branch=${nc_branch%%"'"*}
        nc_branch=${nc_branch#"'"}
        nc_branch=${nc_branch#origin/} ;;
      "Merged in "*" (pull request #"*)
        # Bitbucket Cloud's own form — `rules/merge-subject.ts`'s
        # `bitbucket: ['Merged in <branch> (pull request #<number>)']`, pinned
        # against it by `merge-subject-bitbucket.corpus.test.ts`, which reads
        # this arm out of this file, rather than imported from it
        # (`docs/shell-and-domain.md`: a per-operator-command script duplicates
        # a domain rule, declared, rather than calling the bundle).
        nc_branch=${subj#"Merged in "}
        nc_branch=${nc_branch%" (pull request #"*} ;;
    esac

    # Exclusions two and three. Both are measured non-firing once the merge base
    # is in use; they stay because they cost one arm each and state the intent.
    case "$nc_branch" in
      idea/*|changeset-release/*) continue ;;
    esac

    base=$(git merge-base "$m^1" "$m^2" 2>/dev/null) || continue

    # `--diff-filter=A` is what makes this *a changeset ADDED on the merged
    # side* rather than *the word .changeset appearing anywhere in the diff*.
    # Without it a release PR — which DELETES changesets — reads as carrying
    # one, and the section reports every implementation merge forever.
    cs=$(git diff --name-only --diff-filter=A "$base" "$m^2" 2>/dev/null \
          | grep -c '^\.changeset/.*\.md$')
    [ "${cs:-0}" -eq 0 ] || continue

    # Exclusion one: shipped code. A docs, test or fixture merge describes
    # nothing a release note would carry.
    code=$(git diff --name-only "$base" "$m^2" 2>/dev/null | grep -cE -e "$nc_code_re")
    [ "${code:-0}" -gt 0 ] || continue

    short=$(git rev-parse --short "$m" 2>/dev/null)
    # The PR number is a NICETY, not the handle. When the subject carries none,
    # the merge SHA is named and the finding is reported all the same.
    nc_pr=""
    case "$subj" in
      "Merge pull request #"*)
        nc_pr=${subj#"Merge pull request #"}
        nc_pr=${nc_pr%%" "*} ;;
      *"(pull request #"*")")
        nc_pr=${subj#*"(pull request #"}
        nc_pr=${nc_pr%")"} ;;
    esac
    nc_label="merge $short"
    [ -n "$nc_pr" ] && nc_label="PR #$nc_pr (merge $short)"
    [ -n "$nc_branch" ] || nc_branch="(branch not named in the merge subject)"

    nc_out+="  $nc_label — $nc_branch merged ${code} shipped-code file(s), added no changeset\n"
    nc_out+="    inspect: git diff --name-only $base $short^2\n"
    # NAMES THE DECISION, NOT A REPAIR. The changeset belongs to the merge that
    # is already in; what a person decides is whether this change owes a release
    # note at all, and a revert, a rebuild or a test-only fix legitimately owes
    # none.
    nc_out+="    decide: add a changeset on main for it, or record that this change ships no release note\n"
    n_no_changeset=$((n_no_changeset + 1))
  done < <(git log --merges -n "$CHANGESET_MERGE_WINDOW" --format='%H' "$nc_ref" 2>/dev/null)

  print_or "$nc_out" "  (none — every merge that shipped code in this window carried a changeset)"
  echo "  window: the last $nc_seen merge commit(s) on $nc_ref (raise with PLOT_CHANGESET_MERGE_WINDOW)."
  if [ "$nc_squashed" -gt 0 ]; then
    echo "  note: $nc_squashed of them are single-parent (squash) merges — a squash has no merged"
    echo "        side to diff, so this section cannot answer for them."
  fi
fi
echo

echo "== 23. A finished plan's issue is still open (a person decides) =="
# THE ONLY DETECTOR WAS A PERSON LOOKING. Measured 2026-09-24:
# `a-gate-matches-an-invocation` reached `Released` in 2.19.0 naming
# `Issue: #935`, and #935 was still open five days later — found by a sprint
# sweep cross-checking every open ticket against the plan estate, not by
# anything in Plot. Both sides of that comparison were already readable here:
# the phase and `issues[]` come from the parse this sweep already holds, and
# each distinct key names one `issue-view` call.
#
# ONE CALL PER DISTINCT KEY, NEVER A WINDOW, NEVER PER PLAN. `issue-view
# <key>` answers any issue regardless of state and fails only when the key
# does not exist. Cost is constant in the count of DISTINCT keys finished
# plans name, not in how many issues the tracker holds and not in how many
# plans name the same key, so a plan that finished long ago is checked
# exactly as cheaply as one that finished yesterday.
#
# A WINDOWED LIST CANNOT TELL ABSENT FROM CLOSED. `issue-list` is bounded —
# `gh issue list` defaults to 30 without `--limit` — so an issue outside the
# window reads as closed for a reason that has nothing to do with its state.
# Measured 2026-10-21 (ewz-kus-portal, issue #2283): an open issue past row
# 200 was absent from a 200-row window and read as closed. Asking per key
# removes the window instead of stating it.
#
# THREE OUTCOMES STAY APART, exactly as `issue-view` documents them: exit 0 is
# an answer, exit 4 is *this host has no tracker to ask* (printed once, not
# per key), and any other non-zero is that ONE key's lookup FAILING — reported
# as unchecked for that key alone, never silently dropped and never read as
# closed.
#
# `issues[]` HOLDS NUMBERS, AND JIRA ANSWERS KEYS. `plot-plan-meta.sh` parses
# `Issue: #N`, so on a Jira tracker no returned key can ever match a parsed
# number and every plan would read as clean. That is a silent false negative,
# so the section refuses to evaluate rather than confirming an estate it cannot
# compare. Extending the parser is a different change.
#
# WHO LISTS THE ISSUES IS THE ENTRY'S ANSWER, NOT THIS SECTION'S. The scheme
# was read here — `awk '{print tolower($1)}'` over `cfg "Tracker"` — which was a
# second copy of a rule `board/plot-issue-source.mjs` holds, and the copies had
# drifted: a repository declaring `Tracker: linear` had its plans compared
# against the GIT HOST's open issues, a list from the wrong service. So the
# entry is asked FIRST, and an unaskable tracker costs no process at all.
#
# THE BACKEND COMES FROM `plot-host.sh backend`. `issue-list` resolves its own
# backend from the `Git host` key, and the entry's rule that `github-issues`
# lists issues only on GitHub must judge the host THE CALL WOULD REACH. The
# origin-URL `case` above answers a different question — which remote's PRs this
# scan compares — so passing it would let the entry permit `github-issues`
# while the call went to Bitbucket.
#
# THE VALUE GOES OVER WHOLE, not first-token: `Tracker: jira https://…` carries
# a base URL, and the entry does its own splitting. READ THE EXIT CODE, never
# stdout's emptiness — `nobody` exits 0 with a reason, and an unaskable rule is
# the opposite answer. Neither may fall through to the host, which is what
# `an-outage-is-not-an-answer` names.
#
# IT HONOURS `--offline`/`--no-pr` and names what that costs. The scan promises
# no git-host network call under them and section 6 keeps the same promise by
# reading `PR_SOURCE`; the note counts the plans that went unchecked, because
# "some plans" is a sentence a reader cannot act on and "21 plans" is one they
# can.
#
# IT REPORTS AND NEVER GATES. A tracker is a COPY of Plot's state — the plan is
# the record — so an open ticket must never stop `/plot-deliver`. It carries
# `open_issues=`, stays OUT of `attention=`, and sits below the
# `== blocking sections end ==` marker with every advisory section since 7.
#
# AND IT NAMES A DECISION, NOT A REPAIR. Plot closes an issue in one place:
# `/plot-release`, through `Tracker.planStateWrite`, when it releases the plan
# — and only a DELIVERED plan's release can still move the issue, UNLESS the
# tracker is Jira with no `Tracker released status` declared, where even that
# release writes nothing the tracker reads as closed. A RELEASED plan is
# already past the release step, so telling it to "release the plan" names a
# repair that cannot repair anything; the hint instead names why the issue
# outlived its plan: no `Tracker released status` is configured (a release
# writes nothing the tracker reads as closed), or the issue sits in a tracker
# status Plot does not own. This section closes nothing either way — a person
# still decides.
n_open_issues=0; n_issue_unread=0
n_unread=0
# The finished plans that name an issue, read from the parse already in memory
# (`plan_json`, one `plot-plan-meta.sh` run for the whole sweep). NOT a body
# scan for `#NNN`: `issues[]` is a dedicated field precisely because a body
# cannot tell a signal from a citation, and plans here cite issues constantly.
oi_claims=""; oi_keyless=""
# KEY RESOLUTION: if any `issues[]` entry is Jira-shaped, every entry is kept
# (not just the first); otherwise a Jira-shaped `ticket:` stands in. The regex
# is ANCHORED (`^...$`), stricter than `sprint-release.ts`'s unanchored
# `JIRA_KEY` (`.test()`/`.exec()` match anywhere) — not the same pattern.
if [ -n "$plan_json" ]; then
  oi_tagged=$(printf '%s\n' "$plan_json" | jq -r --arg re '^[A-Z][A-Z0-9]*-[0-9]+$' '
    select(.phase == "delivered" or .phase == "released") | (.issues // []) as $issues | (.ticket // "") as $ticket
    | (if ($issues | map(select(tostring | test($re))) | length) > 0 then $issues elif ($ticket | test($re)) then $issues + [$ticket] else $issues end) as $r
    | if ($r | length) > 0 then "C\t\(.file)\t\(.phase)\t\($r | map(tostring) | join(","))" else "K\t\(.file | split("/") | last | sub("\\.md$"; "") | sub("^[0-9]{4}-[0-9]{2}-[0-9]{2}-"; ""))" end' 2>/dev/null)
  oi_claims=$(printf '%s\n' "$oi_tagged" | sed -n 's/^C\t//p'); oi_keyless=$(printf '%s\n' "$oi_tagged" | sed -n 's/^K\t//p' | paste -sd, - | sed 's/,/, /g')
fi
oi_plans=$(printf '%s' "$oi_claims" | grep -c . 2>/dev/null) || oi_plans=0

# WHO TO ASK, decided by the entry and nowhere else. Both readings are taken
# before the branch: the `Tracker` value VERBATIM (the entry splits it; a
# first-token form here loses the `jira https://…` URL case) and the backend
# word the `issue-list` call would reach.
#
# The question is asked only where there is something to ask about, so a repo
# with nothing finished and an offline run both cost no node start — the two
# arms below stay first for that reason as well as their own.
oi_ask=""; oi_scheme=""; oi_reason=""
oi_entry="$script_dir/board/plot-issue-source.mjs"
ask_issue_source() {
  local declared backend out rc
  declared=$(cfg "Tracker" "" 2>/dev/null)
  backend=$(bash "$script_dir/plot-host.sh" backend 2>/dev/null </dev/null)
  # UNASKABLE UNTIL A STEP ANSWERS: each step sets the reason it would fail
  # with, and a step that fails returns with `oi_ask=unaskable` and that reason.
  oi_ask=unaskable
  oi_reason="board/plot-issue-source.mjs could not be run"
  [ -f "$oi_entry" ] && command -v node >/dev/null 2>&1 || return 0
  out=$(printf '%s' "$declared" | node "$oi_entry" "$backend" 2>/dev/null); rc=$?
  oi_reason="board/plot-issue-source.mjs exited $rc"
  [ "$rc" -eq 0 ] || return 0
  # EXIT CODE FIRST, THEN THE WORD. A word outside the three means the entry
  # answered something this section cannot act on, which is the same answer as
  # a failure: no arm matches, and `oi_ask` stays unaskable with this reason.
  oi_reason="board/plot-issue-source.mjs answered '${out}', which is not one of tracker/git-host/nobody"
  case "${out%%	*}" in
    tracker)   oi_ask=tracker; oi_scheme=$(printf '%s' "$out" | cut -f2) ;;
    git-host)  oi_ask=git-host ;;
    nobody)    oi_ask=nobody; oi_reason=$(printf '%s' "$out" | cut -f2-) ;;
  esac
}

# The two cheap arms are tested first, and the entry is asked only past them:
# an estate with nothing finished and an offline run both ask nobody anything.
if [ "$oi_plans" -gt 0 ] && [ "$PR_SOURCE" != off ]; then ask_issue_source; fi

if [ "$oi_plans" -eq 0 ]; then
  echo "  (none — no delivered or released plan names an issue)"
elif [ "$PR_SOURCE" = off ]; then
  # THE OFFLINE PROMISE IS THE SCAN'S OWN, printed in its header. Section 6
  # keeps it the same way and names the same cost: what is given up is a
  # correct answer, not a broken one.
  echo "  (not evaluated — pr_source=off, and asking the tracker is a host call)"
  echo "  note: $oi_plans finished plan(s) naming an issue went unchecked —"
  echo "        a plan's issue cannot be checked without asking the tracker."
  echo "        Re-run without --offline/--no-pr."
elif [ "$oi_ask" = nobody ]; then
  # THE RULE ANSWERED, and the answer is that nobody lists this tracker's
  # issues. Reporting `(none)` would claim a clean estate the section never
  # measured; the git host is NOT asked in its place, which is the whole point.
  echo "  (not evaluated — $oi_reason)"
  echo "  note: $oi_plans finished plan(s) naming an issue went unchecked."
elif [ "$oi_ask" = unaskable ]; then
  # A QUESTION THAT FAILED IS NOT AN EMPTY ESTATE, and it is never a
  # fall-through to the host: a list bought because the rule could not be asked
  # is a list measured against the wrong service.
  echo "  (not evaluated — the tracker source could not be decided: $oi_reason)"
  echo "  note: $oi_plans finished plan(s) naming an issue went unchecked."
else
  # `Tracker released status` IS READ ONCE, the same shape `plot-issue-status.sh:38`
  # already reads it in — a release that declares no status word cannot be
  # judged against one, so the reader is told the configuration gap rather
  # than a status that does not exist.
  oi_released_status=$(cfg "Tracker released status" "" 2>/dev/null)
  oi_host_failed=0; oi_out=""
  # ONCE PER DISTINCT KEY, NOT PER PLAN·KEY PAIR: `oi_view_cache` holds one
  # `key<TAB>tag<TAB>payload` line per key already asked (tag open/closed/err),
  # so a key two plans name — directly, or via the `ticket:` fallback — reads
  # the cache on its second encounter. NO ASSOCIATIVE ARRAY (bash 3.2, no
  # `declare -A`), per section 1's index reader.
  oi_view_cache=""
  # THE CLAIMS ARE READ ON FD 3, and the reason is a measured defect rather
  # than style: a nested `while read` inside a loop fed by `<<<` drains the
  # OUTER loop's stdin. Measured while writing this section — the first plan
  # never iterated, the second saw only its first issue, and the third read
  # the previous plan's numbers, so a fixture with three findings reported
  # none. A dedicated descriptor is what keeps the two readers apart.
  while IFS=$'\t' read -r oi_file oi_phase oi_keys <&3; do
    [ -n "$oi_file" ] || continue
    oi_base=$(basename "$oi_file"); oi_hits=""; oi_IFS_saved="$IFS"
    # PER KEY, NOT PER PLAN. A plan naming `935, 940` where only `940` is open
    # must report `940` alone — a whole-plan match would name a closed issue
    # as the finding and send a person to the wrong ticket.
    IFS=','
    for oi_key in $oi_keys; do
      IFS="$oi_IFS_saved"; [ -n "$oi_key" ] || continue
      oi_line=$(awk -F'\t' -v k="$oi_key" '$1 == k {print; exit}' <<< "$oi_view_cache")
      if [ -z "$oi_line" ]; then
        plot_tmpfile oi_view_err_file reconcile-issue-err || oi_view_err_file=""
        oi_view=$(bash "$script_dir/plot-host.sh" issue-view "$oi_key" </dev/null 2>"${oi_view_err_file:-/dev/null}"); oi_view_rc=$?
        oi_view_err=$(head -1 "${oi_view_err_file:-/dev/null}" 2>/dev/null); /bin/rm -f "$oi_view_err_file" 2>/dev/null
        if [ "$oi_view_rc" -eq 4 ]; then
          oi_line="$oi_key	hostdead	${oi_view_err:-tracker unavailable}"
        elif [ "$oi_view_rc" -eq 0 ]; then
          oi_line="$oi_key	$(printf '%s' "$oi_view" | jq -r '.state // "open"' 2>/dev/null)	"
        else
          oi_line="$oi_key	err	${oi_view_err:-plot-host.sh exited $oi_view_rc}"
        fi
        oi_view_cache+="$oi_line
"
      fi
      IFS=$'\t' read -r _ oi_tag oi_err <<< "$oi_line"
      if [ "$oi_tag" = hostdead ]; then
        # EXIT 4 IS A CONFIGURATION, NOT A FAULT: this host has no tracker to
        # ask, and it will answer the same for every remaining key — said once.
        [ "$oi_host_failed" -eq 0 ] && { echo "  (not evaluated — this host cannot be asked for issues: $oi_err)"; echo "  note: $oi_plans finished plan(s) naming an issue went unchecked."; }
        oi_host_failed=1; break 2
      elif [ "$oi_tag" = err ]; then
        # ONE KEY'S LOOKUP FAILING is that key's own failure, not evidence of
        # anything — reported unchecked for this key alone, never dropped and
        # never read as closed. A DE-DUPLICATED key still takes this branch on
        # every plan that names it: the cache remembers the failure, not a
        # silence that would read as "checked, and clean".
        oi_out+="  $oi_base — $oi_phase, $oi_key not checked: $oi_err\n"
        n_issue_unread=$((n_issue_unread + 1)); continue
      fi
      [ "$oi_tag" = closed ] && continue || oi_hits+="${oi_hits:+,}$oi_key"
    done
    IFS="$oi_IFS_saved"; [ -n "$oi_hits" ] || continue
    # A NUMBER PRINTS AS `#N` AND A JIRA KEY AS ITSELF: `#PROJ-101` finds
    # nothing in a Jira search.
    oi_first=$(printf '%s' "$oi_hits" | cut -d, -f1); oi_list=$(printf '%s' "$oi_hits" | tr ',' '\n' | sed 's/^[0-9]/#&/' | paste -sd, - | sed 's/,/, /g')

    oi_out+="  $oi_base — $oi_phase, still open: $oi_list\n    inspect: plot-host.sh issue-view $oi_first\n"
    # THE HINT NAMES WHY, NOT A REPAIR THAT CANNOT REPAIR ANYTHING: only a
    # DELIVERED plan's release can still move the issue — unless Jira declares
    # no `Tracker released status`, in which case even that release writes
    # nothing the tracker reads as closed. The inline `again` is the one word that
    # differs between a Released and a Delivered no-status hint.
    if [ "$oi_phase" = released ] && [ -n "$oi_released_status" ]; then
      oi_out+="    decide: the issue waits in a tracker status Plot does not own — it has not reached the declared '$oi_released_status' status — close it by hand, or record why it stays open\n"
    elif [ "$oi_phase" != released ] && { [ "$oi_scheme" != jira ] || [ -n "$oi_released_status" ]; }; then
      oi_out+="    decide: release the plan to close it through the tracker, close it by hand, or record why it stays open\n"
    else
      oi_out+="    decide: no 'Tracker released status' is configured, so releasing this plan$([ "$oi_phase" = released ] && printf ' again') would not move the issue — close it by hand, or record why it stays open\n"
    fi; n_open_issues=$((n_open_issues + 1))
  done 3<<< "$oi_claims"

  if [ "$oi_host_failed" -eq 0 ]; then
    print_or "$oi_out" "  (none — every issue a finished plan names is closed)"
    [ "$oi_scheme" != jira ] || [ -z "$oi_keyless" ] || echo "  not checked: $(printf '%s' "$oi_keyless" | awk -F', ' '{print NF}') finished plan(s) name no Jira key — $oi_keyless"
  fi
fi
echo

# ---------------------------------------------------------------------------
# 24. Unread slice headings
#
# A heading that names a branch the parser did not take. The wave it opens
# stays in waves[] with no branch, and every consumer reads branches[], so the
# slice is never dispatched and never gates a delivery. An empty wave alone is
# not the finding: 10 plans carry narrative headings with no `Branch:`, and
# those are prose. The discriminator is the parser's — `unread_branch_headings`
# lists only headings that carry `Branch:` — and this reads that field from the
# one parser run the sweep already made, so the section costs no second parse.
#
# TWO CAUSES, TWO REPAIRS, told apart by the value. A value that reads as a
# configured branch was lost to the first-heading latch: the section's first
# `### ` carries no `(Branch:`, which routes every later heading to the list
# consumer (#1042). Any other value is one the parser cannot read, and the
# repair is to write it as `Branch: <prefix>/<name>`.
#
# REPORTS AND NEVER GATES. Below `== blocking sections end ==`, out of
# `attention=`, with its own counter. A file with no `Phase:` is skipped, the
# rule sections 7 and 8 apply.
echo "== 24. Unread slice headings (a heading names a branch the parser did not read) =="
unread_out=""
if [ -n "$plan_json" ]; then
  while IFS="$US" read -r f heading; do
    [ -n "$f" ] || continue
    base=$(basename "$f")
    unread_out+="  $base — heading '$heading' names a branch the parser did not read\n"
    uh_note="rewrite: the value as Branch: <prefix>/<name>, with a configured prefix ($PREFIX_RE)"
    printf '%s' "$heading" | grep -Eq "Branch:[[:space:]]*\`?($PREFIX_RE)/[^[:space:],)\`]+" && uh_note="repair: #1042 — the section's first ### heading carries no (Branch:, so this one routes to the list reader; move a branched heading first"
    unread_out+="    $uh_note\n"
    n_unread=$((n_unread + 1))
  done < <(printf '%s\n' "$plan_json" \
    | jq -r 'select(.phase != "NONE") | .file as $f
             | .unread_branch_headings[]? | [$f, .] | join("\u001f")')
fi
print_or "$unread_out" "  (none — every heading that names a branch was read)"
echo

# ---------------------------------------------------------------------------
# 24a/24b. Unread waits, unread heading items.
#
# Both read a `plot-plan-meta.sh` field filled for a value on a branch-claim
# line the parser could not place: 24a a `<!-- waits: … -->` value that fails
# the branch-prefix shape (typo, or a syntax example on the branch's own
# line); 24b a heading-shape list item naming a branch no heading in that wave
# carries (a same-branch item is read for its PR and annotations and never
# reaches this field). Both stay silent for the prose case — a marker or
# claim-like text outside a branch-claim line is not this field's concern.
#
# REPORTS AND NEVER GATE. Below `== blocking sections end ==`, out of
# `attention=`, each with its own counter: the value the parser could not read
# never reaches the scan's verdict either, so the slice holds no annotation at
# all until a person fixes it — a legibility gap, not a broken pointer.
echo "== 24a. Unread waits (a waits: marker on a branch line the parser could not read) =="
report_unread_pairs unread_waits '.branch, .value' \
  "  %s — branch '%s' names a waits: value the parser could not read: '%s'\n    rewrite: the value as a branch name, with a configured prefix (%s)\n" \
  "(none — every waits: marker on a branch line was read)" "$PREFIX_RE"
n_unread_waits=$REPORT_UNREAD_PAIRS_N
echo

echo "== 24b. Unread heading items (a list item under a heading names a branch no heading claims) =="
# TWO CAUSES, TWO REPAIRS, told apart by `waves[].branches` — the roster the
# heading handler already attributed per wave — rather than a third field on
# `unread_heading_items[]`, which `branch-heading.test.ts` asserts whole and
# this slice does not own. Zero entries: the wave's heading never read a
# `Branch:`. One or more: it already claims a different branch than this item.
# The third jq key computes the repair note from the first wave of that name.
report_unread_pairs unread_heading_items '.wave, .branch, (.wave as $w | .branch as $b | ([$p.waves[]? | select(.name == $w)] | .[0].branches // [] | length > 0) as $has
  | if $has then "give \u0027\($b)\u0027 its own (Branch: \($b)) heading — this wave\u0027s heading already claims a different branch" else
  "give this wave a (Branch: \($b)) heading — it carries none yet" end)' \
  "  %s — wave '%s' holds a list item naming '%s', a branch no heading in that wave claims\n    rewrite: move the item under its own heading, or %s\n" \
  "(none — every heading-shape list item was attributed)"
n_unread_heading_items=$REPORT_UNREAD_PAIRS_N
echo

# ---------------------------------------------------------------------------
# 25. Temp paths and ledger locks a killed process left behind.
#
# THREE COUNTS, EACH ITS OWN FOOTER KEY. `temp_sweepable=` is what
# `plot-reap.sh --sweep-temp` would remove — asked of the reaper in its dry-run
# form, so the scan and the sweep cannot disagree about the rule. On a machine
# with no supervisor running `--sweep-temp`, this is the only place the backlog
# shows.
#
# `legacy_tmp_caches=` counts the fleet-scan host-state caches that releases
# before `plot-tmp.sh` left as template-less `tmp.*` directories — one per scan,
# about 955 files each. A `tmp.*` directory counts only when it holds one of the
# four files the scan wrote there. IT PRINTS NO REMOVAL COMMAND: `tmp.*` is
# every template-less `mktemp` on the machine, and removing them is a person's
# decision. Only `$TMPDIR` is read, which on a stock macOS is the per-user
# directory those `mktemp` calls wrote to.
#
# `broken_locks=` is the line count of the budget ledger's stale-lock record,
# `budget-lock-broken.tsv`. An absent file is zero lines, not unaskable.
#
# REPORTS AND NEVER GATES. Below `== blocking sections end ==`, out of
# `attention=`.
echo "== 25. Temp paths and ledger locks a killed process left behind (a person decides) =="
n_temp_sweepable=0; n_legacy_tmp=0; n_broken_locks=0
temp_summary=$(bash "$script_dir/plot-reap.sh" --sweep-temp --dry-run 2>/dev/null | grep '^temp-summary:' | tail -1)
case "$temp_summary" in
  *" swept="*) n_temp_sweepable=$(printf '%s' "$temp_summary" | sed -E 's/.* swept=([0-9]+).*/\1/') ;;
esac
legacy_root="${TMPDIR:-/tmp}"
if [ -d "$legacy_root" ]; then
  while IFS= read -r legacy_dir; do
    [ -n "$legacy_dir" ] || continue
    if [ -e "$legacy_dir/.list-arrived" ] || [ -e "$legacy_dir/.list-complete" ] \
       || [ -e "$legacy_dir/pr-list.json" ] || [ -e "$legacy_dir/pr-list-open.json" ]; then
      n_legacy_tmp=$((n_legacy_tmp + 1))
    fi
  done < <(find "$legacy_root" -mindepth 1 -maxdepth 1 -type d -user "$(id -un)" -name 'tmp.*' 2>/dev/null)
fi
broken_file="${PLOT_BUDGET_HOME:-${HOME:-}/.plot/state}/budget-lock-broken.tsv"
[ -f "$broken_file" ] && n_broken_locks=$(wc -l < "$broken_file" | tr -d ' ')
if [ "$n_temp_sweepable" -gt 0 ]; then
  echo "  $n_temp_sweepable temp entr(ies) past the sweep's age bound — see: plot-reap.sh --sweep-temp"
  echo "    remove: plot-reap.sh --sweep-temp --yes"
fi
if [ "$n_legacy_tmp" -gt 0 ]; then
  echo "  $n_legacy_tmp fleet-scan cache(s) from an earlier release, left as tmp.* directories"
  echo "    decide: a person removes these by exact path; no sweep matches tmp.*"
fi
[ "$n_broken_locks" -gt 0 ] && echo "  $n_broken_locks stale budget-ledger lock(s) broken — see: $broken_file"
if [ "$n_temp_sweepable" -eq 0 ] && [ "$n_legacy_tmp" -eq 0 ] && [ "$n_broken_locks" -eq 0 ]; then
  echo "  (none — nothing past the sweep's bound, no legacy cache, no broken lock)"
fi
echo

# ---------------------------------------------------------------------------
# 6. Delivered plans whose work is already inside a release tag.
#
# IT ASKS WHICH RELEASE CONTAINS THIS, NOT WHETHER THE DELIVERY LANDED, and that
# is why it sits BELOW `== blocking sections end ==`. It sat above the marker
# until 2026-09-18, inside the set /plot-deliver's step 7b greps, and on a
# repository whose host answers no merge commit it reported EVERY delivered plan
# through the `cannot resolve` arm below — measured on the reporting repository,
# 45 findings and `unreleased_delivered=82`, so no delivery could ever clear the
# gate. A plan already inside a release tag is a plan whose delivery landed by
# construction: stopping the NEXT delivery on it stops work for a reason that has
# nothing to do with whether that work landed.
#
# ITS NUMBER STAYED 6 WHILE ITS PLACE CHANGED, and that is the marker's whole
# point rather than an oversight. Section numbers here are labels — the boundary
# is the marker line, and no consumer reads a number (the comment block above it
# says so, and `/plot-deliver`'s gate proves it by surviving this move untouched).
# Renumbering the sixteen sections it now sits after was measured: it broke 49
# tests, 46 of them asserting a literal `== N.` that had not changed meaning,
# against 3 that assert what this move genuinely changes.
#
# The fourth phase went unreached for sixteen releases because nothing compared
# these two facts: /plot-release ships a version, and the plans describing that
# version stay at Delivered. Neither side is wrong on its own, so neither side
# complained.
#
# The question is "which release tag contains this plan's merge commit", and
# git answers it exactly. It is deliberately NOT a date comparison: the
# delivery date records when a plan was BOOKED, not when its code merged (one
# plan here sat five months between the two), and two tags in this repo share a
# date, so day resolution cannot separate them even in principle.
#
# THE SECTION HONOURS `--offline`/`--no-pr`, and what it gives up is a CORRECT
# answer rather than a broken one. Run offline, this section used to report
# exactly what it reports online — it asked `pr-state` per delivered plan and
# the flag said no git-host network call. The promise is the scan's own, printed
# in the header three hundred lines above, so the section reads `PR_SOURCE` and
# skips. What that costs is stated rather than implied: on a repository with 82
# delivered plans the offline run had been spending ~11 minutes on a network the
# operator asked it to leave alone, and the answer at the end of it was one a
# reader could have had for free.
echo "== 6. Delivered but already released (candidate /plot-release) =="
unrel_out=""
# Counted separately from the findings. `unreleased_delivered=` must stay a
# count of PLANS THIS SECTION REPORTED, so a reader can tell a measured zero
# apart from a section that never ran — the same distinction section 2's note
# and section 3's suppression each draw.
n_unrel_unchecked=0
while IFS="$US" read -r f st _raw _alt _alt_raw _branches prs ptype _psprint; do
  [ -n "$f" ] || continue
  [ "$st" = delivered ] || continue
  # docs/infra plans end at Delivered: /plot-deliver already tells their authors
  # "live on main — no release needed". Reporting them here would contradict a
  # message Plot itself sends, on every sweep, forever.
  case "$ptype" in docs|infra) continue ;; esac

  base=$(basename "$f")
  if [ -z "$prs" ]; then
    # "Cannot tell" and "nothing wrong" must not look the same — that
    # indistinguishability is the whole finding this section exists for.
    unrel_out+="  $base — delivered, but no PR annotation → cannot resolve a version\n    inspect: add → #N to its Branches section, then re-run\n"
    n_unrel=$((n_unrel + 1))
    continue
  fi

  # THE FLAG GUARDS THE HOST CALL, NOT THE ITERATION. It is read here — after
  # the docs/infra exemption and after the arm above — because those two answer
  # from the plan file and cost nothing. An earlier draft skipped at the top of
  # the loop and silently dropped the `no PR annotation` finding offline, which
  # is the same "silence reads as health" defect in the other direction: a free
  # finding suppressed by a flag that exists to avoid a network.
  #
  # The count is therefore the plans that WOULD have been asked about, and no
  # wider. Counting every delivered plan would name docs/infra ones the online
  # run never asks about either, reporting a gap the flag did not open.
  if [ "$PR_SOURCE" = off ]; then
    n_unrel_unchecked=$((n_unrel_unchecked + 1))
    continue
  fi

  # ONE CALL OWNS THE WHOLE DECISION — which local PR to ask about, whether
  # the plan is all-foreign, and which tag (if any) contains it — the same
  # `releasePr`/`releaseTag` domain rules `--release` reads, read the same way.
  # No `last_pr="${prs##*,}"`, no direct `cat-file -e`/`git tag --contains`
  # shortcut, no `resolve` fallback here: the bundle already takes the direct
  # path with no extra host call where the merge commit is in this clone, and
  # falls to the chain walk itself otherwise. The PR LIST stays shell-only
  # for the `no PR annotation` arm above; everything past it comes from the
  # plan file the bundle reads itself, through the one parser that owns the
  # plan format.
  release=$(node "$script_dir/board/plot-release-chain.mjs" release "$f" "$MAIN" "$PR_SOURCE" "$((1 - do_fetch))")
  IFS=$'\t' read -r release_verb release_detail <<<"$release"
  case "$release_verb" in
    unreleased) continue ;;  # genuinely not released yet — nothing to report
    none)
      # NOT THE SAME ANSWER AS `unreleased`, and the `-z "$prs"` guard above
      # cannot have caught it: `plot-plan-meta.sh` puts deferred PRs IN `prs`
      # (`deferred_prs` is a subset of it), so a plan whose only annotation
      # sits on a deferred branch arrives here with `prs` non-empty. A
      # non-deferred branch whose claim lines name no PR reaches it too, even
      # where another branch names one. `/plot-release` refuses both outright
      # — "the version cannot be resolved from a merge commit that does not
      # exist" — so reporting nothing here hides a plan that cannot be
      # released, which is this section's own stated defect.
      unrel_out+="  $base — delivered, but no → #N annotation on a slice that was not deferred → cannot resolve a version\n    inspect: add → #N to a non-deferred branch in its Branches section, then re-run\n"
      n_unrel=$((n_unrel + 1))
      ;;
    shipped)
      slug=$(echo "$base" | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}-//')
      unrel_out+="  $base — shipped in $release_detail, plan still Delivered\n    consider: /plot-release (records Phase: Released, ${slug%.md})\n"
      n_unrel=$((n_unrel + 1))
      ;;
    all-foreign)
      unrel_out+="  $base — shipped in other repositories: $release_detail\n    consider: /plot-release\n"
      n_unrel=$((n_unrel + 1))
      ;;
    *)
      unrel_out+="  $base — ${release_detail:-delivered, cannot tell (plot-release-chain.mjs gave no answer)}\n"
      n_unrel=$((n_unrel + 1))
      ;;
  esac
done <<< "$plan_rows"
# THE docs/infra ARM ASKS THE RULE, NOT THE MERGE COMMIT. The loop above skips
# `docs` and `infra` plans, and `releaseFinish` books every type, so a docs plan
# that a changeset of the newest release names stayed Delivered with no finding
# (measured on 2.36.0: 8 of 9 sprint plans reported). `plot-release-unbooked.mjs`
# asks `releaseUnbooked` over the newest tag's scope, prints only owed plans of
# Type `docs` or `infra` that read Delivered (the loop owns every other type),
# and prints `(not evaluated — …)` where a read failed. It reads local git only,
# so it runs under `--offline`/`--no-pr` too.
unbooked=$(node "$script_dir/board/plot-release-unbooked.mjs" "$MAIN" 2>/dev/null) || unbooked="  (not evaluated — board/plot-release-unbooked.mjs could not be run)"
n_unrel=$((n_unrel + $(grep -c '^    consider:' <<<"$unbooked")))
[ -n "$unbooked" ] && unrel_out+="$unbooked\n"
print_or "$unrel_out" "  (none)"
# SILENCE WOULD BE THE WORSE BUG. An empty section reads as "nothing to report",
# and this section exists precisely because "cannot tell" and "nothing wrong"
# must not look the same — its own `no PR annotation` arm above says so. The
# note names the number, because "some plans" is a sentence a reader cannot act
# on and "3 delivered plans" is one they can.
if [ "$PR_SOURCE" = off ] && [ "$n_unrel_unchecked" -gt 0 ]; then
  printf '  note: release state not resolved for %s delivered plan(s) (pr_source=off) —\n        a delivered plan cannot be checked against a released version\n        without asking the host. Re-run without --offline/--no-pr.\n' "$n_unrel_unchecked"
fi
node "$script_dir/board/plot-released-labels.mjs" --section "$do_pr"

# 26. A removed State branch key: records on plot/state that no reader sees.
[ -n "$STATE_KEY" ] || node "$script_dir/board/plot-record-ref.mjs" --removed-key "" "$MAIN" 2>/dev/null

echo "Sweep complete. This report is advisory — nothing was changed."
echo "summary: drift=$n_drift merged_not_delivered=$n_mnd stale=$n_stale claims=$n_claims attention=$n_att concurrent=$n_conc unreleased_delivered=$n_unrel uncut_slices=$n_unsliced prose_slice_names=$n_prose unplanned_members=$n_unplanned_members sprint_unset=$n_sprint_unset sprint_mismatch=$n_sprint_mismatch stale_tally=$n_stale_tally index_drift=$n_idx double_claims=$n_double rounds_drift=$n_rounds_drift sprint_index_drift=$n_sprint_idx sprint_shipped=$n_sprint_ship stated_waits=$n_stated unclaimed_work=$n_unclaimed merged_refs=$n_merged_refs review_bypass=$n_review_bypass desks=$n_desks no_changeset=$n_no_changeset open_issues=$n_open_issues issue_unread=$n_issue_unread unread_headings=$n_unread unread_waits=$n_unread_waits unread_heading_items=$n_unread_heading_items unread_branch_items=$n_unread_branch_items temp_sweepable=$n_temp_sweepable legacy_tmp_caches=$n_legacy_tmp broken_locks=$n_broken_locks pr_source=$PR_SOURCE main=$MAIN"
exit 0
