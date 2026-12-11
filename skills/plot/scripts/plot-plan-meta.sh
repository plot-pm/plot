#!/usr/bin/env bash
# Plot helper: parse plan files into structured JSON.
# Usage: plot-plan-meta.sh <plan-file>... [--prefixes 'idea|feature|bug|docs|infra']
# Output: one compact JSON object per input file, one per line (JSON lines).
#         Exit 0 always; parse problems are reported in the JSON, never as a
#         crash. Missing files yield an error object (emitted first).
# Designed for small-model consumption: structured output, no interpretation.
#
# This is the ONE place that knows what a plan file looks like. Anything that
# needs plan metadata (phase, type, branches, PR numbers) must call this
# script instead of grepping plan files itself — the parser is the format
# contract. The contract is specified by example in test/reconcile/fixtures/
# (one fixture per supported shape) and enforced by test/reconcile/.
#
# Accepts many files in one invocation and parses them in a single awk pass —
# cheap enough to run over a 100-plan repo on every /plot. (The first version
# spawned a subprocess chain per file; at ~80ms/file that priced the parser
# out of ambient use.)
#
# Two plan formats are recognized:
#
#   canonical    the plan template's `## Status` body section:
#                    - **State:** Approved
#                    - **Type:** feature
#                (bullet, bold, and plain `State: ...` variants all accepted)
#
#                `State:` is the field Plot writes. `Phase:` is the name it
#                carried until 2026-09-07 and is read as the alternate, the
#                same way front matter reads `status:` over `phase:` below.
#                THE DUAL READ IS PERMANENT, NOT SCAFFOLDING: a plan file may
#                have been written a year ago or copied from another project,
#                and a Plot that refused to read `Phase:` would be worse at its
#                own job than the one that confused two words.
#
#   frontmatter  YAML front matter at the top of the file:
#                    ---
#                    status: Approved
#                    phase: Approved
#                    type: feature
#                    ---
#                `status:` is the primary field; `phase:` is reported as the
#                alternate so callers can flag disagreement between the two.
#
# Front matter wins when both are present (it is the machine-facing surface).
# A file with neither is reported as format "none" (pre-plot / legacy plan).
#
# The IMPLEMENTATION section (which branches, in which waves, with which PRs)
# has THREE spellings, and this parser reads all of them:
#
#   ## Branches  (old)   the branch rides the list line, meta mixed with prose:
#                            ### Removed
#                            - `bug/foo` — loses its half → #300
#
#   ## Waves     (new)   the `### ` heading carries the meta, the line is prose:
#                            ### Removed (Branch: bug/foo, PR: #300)
#                            - loses its half
#
#   ## Slices            the design-spec word for the same shape as `## Waves`,
#                        read by the same handler. A Slice holds one branch and
#                        belongs to one plan; a Wave is the fleet cohort that
#                        spans plans. The section here was always the former, so
#                        `## Slices` is the accurate name and `## Waves` is the
#                        one 132 delivered plans already carry. No plan is
#                        rewritten: both are read, forever if need be.
#
# Both emit the SAME branches/prs/waves arrays. The new shape is the format Plot
# writes and documents; the old one is kept readable because a format change owes
# its estate a migration that moves files one at a time, and a plan moved one
# commit before the parser learns the shape must not read as silently empty —
# the failure that makes a plan disappear from the fleet scan and pass the
# delivery gate. In the new shape the branch comes from the HEADING, so a
# backticked name in a description cannot be mistaken for a branch — the defect
# the old shape invited (a second path-shaped token on a line read as a phantom
# branch) is structurally impossible.
#
# The old shape is now closed against the same defect from the other side: a
# claim must be a LIST ITEM that starts with the backticked name, so a branch
# cited in prose, a blockquote or an HTML comment under `## Branches` is read as
# the citation it is. See the anchor at `branch_claim_re` below.
#
# Phase values are normalized by scanning whitespace-separated tokens for the
# first known phase word — so decorated real-world values like
# "Delivered (2026-06-29) — split done" normalize to "delivered". A non-empty
# value with no known token normalizes to "UNKNOWN"; an absent field to "NONE".
#
# JSON fields:
#   file           the path given
#   format         canonical | frontmatter | none
#   phase_raw      primary phase value as written ("" if absent)
#   phase          normalized: draft|design|approved|delivered|released|
#                  rejected|superseded|UNKNOWN|NONE
#                  `design` is a phase of its own, not a synonym for anything:
#                  a plan in Design cannot yet be handed to development because
#                  it needs a spec, a spike or a tracer bullet first. That is a
#                  different statement from "approved and nobody has started",
#                  which is a queue. (`ready-for-review`/`in-review` DO
#                  normalize onto `approved` — those are synonyms; this is not.)
#   phase_alt_raw  secondary value when the file carries two (front matter
#                  status: AND phase:, or a `## Status` body carrying both
#                  State: AND Phase:), else ""
#   phase_alt      normalized phase_alt_raw (NONE when absent)
#   type           normalized plan type (feature|bug|docs|infra or "")
#   title          plan title: front matter `title:` wins, else the first H1
#                  (`# ...`) line, else "" (board-facing display field)
#   sprint         sprint slug the plan belongs to (`## Status` `Sprint:` or
#                  front matter `sprint:`); "" if absent or an HTML-comment
#                  placeholder
#   story          story slug the plan belongs to (`## Status` `Story:` or
#                  front matter `story:`), reduced from Markdown link form
#                  via reduce_story_link(); "" if absent or a placeholder
#   assignee       github handle from front matter `assignee:`, else the
#                  `## Approval` `Assignee:` line, else the `## Status`
#                  `Assignee:` line; "" if absent or a placeholder
#   branches       branch names, sorted and unique, read from EITHER spelling:
#                  the old `## Branches` section (a LIST ITEM whose first token
#                  is the backtick-quoted name, matching the known prefixes) OR
#                  the new `## Waves` / `## Slices` section (`Branch:` in a
#                  `### ` heading — see below). A backticked branch name
#                  anywhere else under
#                  `## Branches` — mid-sentence, in a blockquote, in a comment,
#                  on a wrapped continuation line — is a CITATION and claims
#                  nothing: plans name each other branches to declare
#                  dependencies, and doing so must not claim them. Both
#                  spellings emit the same array; a plan carries one or the
#                  other, and the parser reads both so a migration that moves
#                  files one at a time never makes a plan silently empty.
#                  NOTE: per-branch annotations (`<!-- deferred: ... -->`,
#                  `<!-- claimed: ... -->`) bind to the LINE carrying the
#                  backticked branch name. An annotation on a wrapped
#                  continuation line is not seen — keep it on the branch line.
#                  `<!-- deferred -->` (bare, no colon) sets the flag with no
#                  reason; `waves[].branches[].deferred_reason` carries the
#                  sentence after the colon, "" where none was written.
#                  `<!-- waits: bug/other -->` names branches this branch waits
#                  on, reported as `waves[].branches[].waits_on`, A LIST, in the
#                  line's order, duplicates removed — several `<!-- waits: … -->`
#                  comments on one line, or one `<!-- waits: x, y -->`, give the
#                  same list. The key is ABSENT where no annotation was written
#                  — never `[]` — and each value is a branch name in this repo,
#                  not a plan slug and not a cross-repo reference. The parser
#                  reports what the file says: a prerequisite no plan declares
#                  still parses, and the scan is what turns that into a verdict.
#                  `waits:` and `deferred:` are independent — a branch may carry
#                  both. A `waits:` value the parser cannot read as a branch, on
#                  a line that names one, is reported in `unread_waits[]`
#                  instead — never dropped silently.
#                  `<!-- builds: normalizeVersion, a shared helper -->` names
#                  what this slice BUILDS, reported as
#                  `waves[].branches[].builds`. OPTIONAL, like `Sprint:` and
#                  `Story:` — a docs plan, a rejection or a measurement builds
#                  nothing nameable, and nothing warns about its absence. The
#                  key is ABSENT where none was written, never "". The value
#                  runs to the closing marker rather than stopping at the first
#                  space the way `waits:` does: a prerequisite is a branch NAME
#                  and a deliverable is a name plus enough words to search for.
#                  An annotation rather than a `Builds:` field line precisely
#                  BECAUSE annotations already work in both slice dialects from
#                  one block of code — a field line would need two spellings,
#                  and the template writes the list dialect.
#                  `<!-- agent: reviewer -->` names which KIND of agent this
#                  slice needs, reported as `waves[].branches[].agent` and read
#                  by plot-dispatch.sh where `--agent` is absent. OPTIONAL, and
#                  the key is ABSENT where none was written, never "" — dispatch
#                  reads presence, so a blank would send it looking for a charter
#                  called "". The value runs to the closing marker, as `builds:`
#                  does. It CANNOT validate its value the way `waits:` does: a
#                  charter name is a bare word with no structure to check, so a
#                  template documents the marker inside an outer comment block,
#                  where this pattern cannot see it.
#                  `→ commit abc1234` / `→ commit abc1234, def5678` /
#                  `→ owner/repo@abc1234` name the COMMITS that completed the
#                  slice, reported as `waves[].branches[].commits` in line order.
#                  The commit spelling of `→ #N` / `→ owner/repo#N`, for a slice
#                  pushed straight to the default branch with no PR. A commit is
#                  7 or more lowercase hex digits; a cross-repository one keeps
#                  its `owner/repo@` prefix because a consumer must tell it from
#                  one of this repository. ABSENT where none is named, never [];
#                  both slice dialects read it from the branch-carrying line.
#                  It adds nothing to `prs`: a commit is not a PR.
#   prs            PR numbers, sorted and unique, read from EITHER spelling:
#                  `→ #NNN` / `→ owner/repo#NNN` links in the `## Branches`
#                  section, OR `PR: #NNN` in a `## Waves` `### ` heading. The
#                  repo part is matched but not retained: callers ask which PRs
#                  are a plan's evidence, and plot-host.sh resolves where each
#                  one lives. An absent PR contributes nothing — not "", not 0 —
#                  the same rule `Issue:` follows. An arrow inside an HTML
#                  comment or a code span is quoted and adds nothing (unquoted).
#   deferred_prs   PR numbers read from a branch line or slice heading that
#                  carries a `deferred:`/`moved:` annotation, in document order.
#                  Every one is also in `prs`. The release record reads the last
#                  PR of `prs` that is not here. [] when no deferred line names one.
#   malformed_prs  near-miss annotations, verbatim — currently `→#NNN` with no
#                  space. Reported rather than dropped: "no annotation" is a
#                  claim the sweep acts on, so a typo that reads as absence
#                  sends a human to add an annotation already present. [] when
#                  the plan has none.
#   changelog      the plan's `## Changelog` entries, one string per bullet, in
#                  document order; [] when the plan has no changelog or an
#                  unfilled one. This is the one field that says WHAT A PLAN
#                  CHANGES, which title and story do not.
#                  ENTRIES, not lines: a bullet wrapped across several lines is
#                  one entry with the continuation lines joined by a single
#                  space (9 of the 34 changelogs in the origin repo wrap, so
#                  line-per-line would have shredded a quarter of them). An
#                  INDENTED bullet folds into the entry above it the same way:
#                  a sub-point is not a release note of its own.
#                  Non-bullet prose in the section is NOT an entry — 8 plans
#                  close their changelog with a "Board impact:" paragraph, which
#                  is a note to a reviewer rather than a release note. Comment
#                  interiors stay non-content, as everywhere else in this parser,
#                  so the template's guidance block contributes nothing.
#   long_wave_names wave names too long to be labels — a report, not a refusal.
#                  A wave name is a label (`Shaped`, `Gated`, `Offered first`);
#                  a sentence-length heading is a plan-authoring mistake the
#                  board can only render badly. Names past a threshold judgement
#                  (LONG_WAVE_NAME_MAX, set from the estate's longest legitimate
#                  name) are listed here in document order, so the reconcile
#                  sweep can surface them for a fix. Reads the SAME wave names
#                  waves[] carries — never a second scan of the file — so both
#                  the ## Branches and ## Waves spellings are covered. [] when
#                  every wave name is a label; ALWAYS present, so a consumer
#                  never reads undefined. The plan still parses in full: waves[]
#                  is unchanged and no name is shortened or dropped.
#   unread_branch_headings
#                  slice headings that carry `Branch:` and whose wave holds no
#                  branch, verbatim, in document order — a report, not a
#                  refusal. The wave stays in waves[] with branches []; this
#                  separates a slice the parser could not read from a narrative
#                  heading, which carries no `Branch:`. Covers both slice
#                  consumers, so a heading lost to the first-heading latch
#                  (#1042) is named too. ALWAYS present; [] when none.
#   unread_waits   `{ branch, value }` pairs, in document order, for a `waits:`
#                  marker on a line that names a branch whose value the parser
#                  could not read as one — a report, not a refusal. The marker
#                  is dropped from `waits_on` rather than silently discarding
#                  it: a plan documenting the annotation as prose on a line with
#                  no branch stays silent, since reporting that would fire on
#                  every such plan. A marker inside a code span is quoted, not
#                  written, and is read nowhere. ALWAYS present; [] when none.
#   unread_heading_items
#                  `{ wave, branch }` pairs, in document order, for a heading-
#                  shape list item claiming a branch no heading in that wave
#                  carries — a report, not a refusal. A claim on its OWN
#                  heading's branch is read instead (see the heading handler).
#                  `wave` is the wave NAME, not an index. ALWAYS present; []
#                  when every such item was attributed.
#   unread_branch_items
#                  `{ wave, branch, line }` triples, in document order, for a
#                  list item in a slice section that is NOT a claim
#                  (branch_claim_re) and yet holds a token matching a
#                  configured branch prefix, inside or outside a code span —
#                  a report, not a refusal. Catches a foreign-repository
#                  branch named in prose rather than claimed, which the claim
#                  grammar never reads at all (unlike unread_heading_items,
#                  whose items are already claims the heading cannot
#                  attribute). A token loses its trailing punctuation and
#                  markup first; `idea/` tokens, names holding `*`, and file
#                  paths (a `.` after the prefix) are not read as a branch.
#                  `branch` is the first token on the item that no claim reads
#                  under the key (repository, branch), and an item whose every
#                  token is claimed is dropped; claims are read from the whole
#                  plan, deferred claims included. An item carrying
#                  `<!-- deferred: ... -->` or `<!-- moved -->` is excluded:
#                  a person already accepted it. `wave` is the
#                  wave NAME, "" when the item precedes any heading. ALWAYS
#                  present; [] when none.
#   issues         tracker issue numbers this plan answers, from the `## Status`
#                  `Issue:` line or front matter `issue:` (sorted, unique).
#                  A DEDICATED field, never a scan of the body for `#NNN`: a
#                  body scan cannot tell a signal from a citation, which is the
#                  same reason `prs` reads only `→ #NNN`. Accepts a list
#                  (`Issue: #226, #228`) because one plan can answer several.
#   review_raw     the plan's review-channel answer as written (`## Status`
#                  `Review:` or front matter `review:`); "" if absent
#   review         normalized: pr|in-session|ballot|UNKNOWN|NONE
#   impl_raw       the plan's implementation-home answer as written
#                  (`## Status` `Impl:` or front matter `impl:`); "" if absent
#   impl           normalized: own-branches|same-branch|other-repo|none|
#                  UNKNOWN|NONE ("nowhere" is accepted for none; free-text
#                  like "here, own branches" normalizes by token)
#   released_raw   the release transition record as written (`## Status`
#                  `Released:` or front matter `released:` — date and version).
#                  Empty until /plot-release records it; the tag stays the git
#                  truth and this merely reflects it.
#   design_raw     the design transition record as written (`## Status`
#                  `Design:` or front matter `design:` — who/when/channel, e.g.
#                  "2026-10-12, alice, cli"); "" if absent. Reported for any plan that
#                  carries the line, whatever its phase: a plan that WENT
#                  THROUGH design keeps the record after moving on, exactly as
#                  `approved_raw` outlives the Approved phase.
#   spike_approved_raw  the `Spike approved:` record as written (`## Status`);
#                  "" if absent. Read by the spike rules, never decided here.
#   tracer         true when `## Status` says `Tracer: yes`; the key is ABSENT
#                  otherwise, because no line is no reading
#   waves[].branches[].spike  true when the branch line carries a bare
#                  `<!-- spike -->`; ABSENT otherwise
#   approved_raw   the approval transition record as written (`## Status`
#                  `Approved:` or front matter `approved:` — who/when/channel,
#                  e.g. "2026-07-30, alice, in-session"); "" if absent
#   delivered_raw  the delivery transition record as written (`## Status`
#                  `Delivered:` or front matter `delivered:` — a date, often
#                  bare); "" if absent. NOT the same statement as
#                  `phase: delivered`: a plan can carry the phase with the
#                  record left empty (a bookkeeping fault plot-reconcile-scan
#                  reports), and a consumer that needs a DATE must read this
#                  rather than infer one from the phase.
#   verified_raw   the `Verified:` record of `## Status`, outside fences; "" if
#                  absent or a placeholder. The board passes it to verificationOf.
#   started_raw    implementation-start records, one raw string per
#                  `Started:` line in `## Status` (repeatable; front matter
#                  `started:` contributes one entry); [] if absent.
#                  Exception to "front matter wins": started is ADDITIVE —
#                  canonical entries and the front-matter entry merge
#                  (canonical first, front matter appended)
#   rounds         how many rounds of /plot:challenge-the-plan the plan has been
#                  through, read from `## Status` `Rounds:` first, YAML front
#                  matter `rounds:` second, and the `CHALLENGE-THE-PLAN-METADATA`
#                  block last. The field wins a disagreement (the file states
#                  what the reader sees), and the block remains readable so the
#                  40 plans carrying only a block go on reporting correctly.
#                  **OMITTED ENTIRELY when no source carries a readable round**
#                  — absent is not zero. A plan nobody has interrogated and a
#                  plan interrogated to no effect want opposite reactions from a
#                  reader, so the field is missing rather than 0, the same rule
#                  `claimed`/`eligible` follow on the board side. A malformed or
#                  truncated block is reported the same way: the round is simply
#                  absent, and every other field still parses.
#
# title/sprint/story/assignee are the board-facing surface (`@plot-pm/board`
# consumes this script instead of parsing plans itself). Front matter wins over
# the canonical body for every field, matching the `status:`/`phase:` rule.

set -uo pipefail

prefixes='idea|feature|bug|docs|infra'
tracker_override=''      # set by --tracker; overrides the config read below
tracker_override_set=0
files=()
missing=()
while [ $# -gt 0 ]; do
  case "$1" in
    --prefixes) prefixes="${2:?--prefixes needs a value}"; shift 2 ;;
    # --tracker names the tracker directly, bypassing plot-config.sh. It exists
    # for the contract tests (which parse fixtures outside any repo whose Plot
    # Config could name a tracker) and for a caller that has already resolved
    # the value once. An empty value means "GitHub", the same as no config.
    --tracker) tracker_override="${2-}"; tracker_override_set=1; shift 2 ;;
    -*) echo "plot-plan-meta: unknown flag: $1" >&2; shift ;;
    *)
      if [ -f "$1" ]; then files+=("$1"); else missing+=("$1"); fi
      shift ;;
  esac
done

if [ ${#files[@]} -eq 0 ] && [ ${#missing[@]} -eq 0 ]; then
  echo "Usage: plot-plan-meta.sh <plan-file>... [--prefixes '<alternation>']" >&2
  exit 1
fi

for f in ${missing[@]+"${missing[@]}"}; do
  printf '{"file":"%s","format":"none","error":"file not found","phase_raw":"","phase":"NONE","phase_alt_raw":"","phase_alt":"NONE","type":"","title":"","sprint":"","story":"","assignee":"","branches":[],"prs":[],"deferred_prs":[],"issues":[],"ticket":"","malformed_prs":[],"changelog":[],"long_wave_names":[],"unread_branch_headings":[],"unread_waits":[],"unread_heading_items":[],"unread_branch_items":[],"review_raw":"","review":"NONE","impl_raw":"","impl":"NONE","design_raw":"","spike_approved_raw":"","approved_raw":"","released_raw":"","delivered_raw":"","verified_raw":"","started_raw":[]}\n' \
    "$(printf '%s' "$f" | sed 's/\\/\\\\/g; s/"/\\"/g')"
done

[ ${#files[@]} -gt 0 ] || exit 0

# Read the tracker config to determine whether tracker-key issue references
# (`PROJ-123`) are parsed in addition to GitHub's `#N`.
#
# THIS IS THE FIRST CONFIGURATION DEPENDENCY THIS SCRIPT HAS — keep it narrow:
# read ONE key, an unreadable or missing config means GitHub (today's
# behaviour), and NEVER fail a parse for want of configuration. plot-config.sh
# exits 0 for all cases and prints an empty string when the key is absent, so a
# repo with no `## Plot Config` at all still parses exactly as it does today.
if [ "$tracker_override_set" -eq 1 ]; then
  tracker="$tracker_override"
else
  script_dir="$(dirname "${BASH_SOURCE[0]}")"
  tracker=$("$script_dir/plot-config.sh" get Tracker 2>/dev/null || true)
fi
# The value may carry a URL after the scheme (`jira https://…`), so match the
# FIRST token, lowercased. Only a tracker whose keys are `LETTERS-digits` —
# jira, linear — enables the key form; github, github-issues, plot, and absent
# all keep `#N`-only, unchanged. An unrecognized token stays GitHub too: a
# guess here would let `WONT-FIX` masquerade as an issue reference and hide a
# real ticket, which the plan interrogation explicitly rejected.
tracker_scheme=$(printf '%s' "$tracker" | tr '[:upper:]' '[:lower:]' | awk '{print $1}')
case "$tracker_scheme" in
  jira|linear) parse_key_issues=1 ;;
  *) parse_key_issues=0 ;;
esac

awk -v PREFIXES="$prefixes" -v PARSE_KEY_ISSUES="$parse_key_issues" '
function jesc(s) {
  gsub(/\\/, "\\\\", s); gsub(/"/, "\\\"", s); gsub(/\t/, "\\t", s)
  return s
}
function trim(s) { sub(/^[ \t]+/, "", s); sub(/[ \t]+$/, "", s); return s }
# Inserts v into arr[1..n], kept sorted and free of duplicates, and returns the
# new count. A numeric v compares numerically and a string v as a string, so
# the caller decides the order by the type it passes. Portable: no gawk asort.
function sorted_insert(arr, n, v,   j) {
  for (j = 1; j <= n; j++) if (arr[j] == v) return n
  for (j = n; j >= 1 && arr[j] > v; j--) arr[j+1] = arr[j]
  arr[j+1] = v
  return n + 1
}
# Renders `n` `{"k1":"...","k2":"...",["k3":"..."]}` objects, reading
# arr1[i]/arr2[i][/arr3[i]] for i=1..n. k3 "" omits the third field — the two-key
# shape unread_waits and unread_heading_items emit; unread_branch_items passes
# k3 for its third, "line".
function emit_pairs(n, k1, arr1, k2, arr2, k3, arr3,   i, out) {
  for (i = 1; i <= n; i++)
    out = out (i > 1 ? "," : "") "{\"" k1 "\":\"" jesc(arr1[i]) "\",\"" k2 "\":\"" jesc(arr2[i]) "\"" \
      (k3 != "" ? ",\"" k3 "\":\"" jesc(arr3[i]) "\"" : "") "}"
  return out
}
# Every `<!-- waits: … -->` marker on a line, each value split on commas, in
# the line order with duplicates removed, written into outArr/outN (outN is
# outArr[0] — awk scalars are pass-by-value, so a count returned through a
# parameter needs an array slot instead). A value that does not look like a
# branch name is appended to the global pending_unread_value[] instead of
# outArr, with its count in pending_unread_n; the caller (the branch match
# below, which alone knows the branch this line names) drains it into
# unread_waits_branch[]/unread_waits_value[].
#
# BWK awk (macOS) and POSIX awk elsewhere have no `match(s, re, arr)` and no
# `gensub` — both gawk-only. So this loops with plain `match()` plus `substr()`
# over the remainder of the line, the same technique the rest of this parser
# already uses for `prs` and `issues`.
#
# A MARKER INSIDE A CODE SPAN IS QUOTED, NOT WRITTEN: Markdown renders it as
# text, so it annotates nothing. Spans are removed before the search. Measured
# on `main`: `2026-09-01-a-slice-can-wait-on-another-plan.md` quotes
# `<!-- waits: <branch> -->` on its own branch line, and without this strip it
# reported as an unread wait.
function parse_waits(s, outArr,   raw, parts, np, i, seen, n_out) {
  n_out = 0
  delete pending_unread_value; pending_unread_n = 0
  gsub(/`[^`]*`/, "", s)
  while (match(s, /<!--[ \t]*waits:[ \t]*/)) {
    s = substr(s, RSTART + RLENGTH)
    raw = substr(s, 1, index(s "-->", "-->") - 1)
    np = split(trim(raw), parts, /[ \t]*,[ \t]*/)
    for (i = 1; i <= np; i++) {
      if (parts[i] == "") continue
      if (parts[i] !~ "^(" PREFIXES ")/[^ \t,]+$") pending_unread_value[++pending_unread_n] = parts[i]
      else if (!(parts[i] in seen)) outArr[++n_out] = parts[i]
      seen[parts[i]] = 1
    }
  }
  return outArr[0] = n_out
}
# The value of the LAST `<!-- key: value -->` marker on a line, trimmed, the
# text up to its closing `-->`. `key` is a regex alternation (`deferred|moved`).
# Both slice dialects read `claimed:`, `deferred:`, `builds:` and `agent:`
# through this one reader. Each caller keeps its own presence test.
function marker_value(s, key) {
  sub("^.*<!--[ \t]*(" key "):[ \t]*", "", s)
  sub(/[ \t]*-->.*$/, "", s)
  return trim(s)
}
# Value after the first colon, stripped of bold markers / quotes / space.
function val_after_colon(s) {
  sub(/^[^:]*:/, "", s); sub(/^\**[ \t]*/, "", s)
  sub(/^"/, "", s); sub(/"$/, "", s)
  return trim(s)
}
# Template placeholders like "<!-- optional -->" mean "field absent".
function strip_placeholder(s) { return (s ~ /^<!--/) ? "" : s }
# A Markdown link `[text](target)` reduces to `text`, with backticks around
# the text removed. A malformed link ("[text](" with no close, "[]()") is not
# a link, so it keeps the raw value unreduced — an empty `story` means "no
# story", and a malformed link is not that.
function reduce_story_link(s,   t) { if (s !~ /^\[[^]]+\]\([^)]+\)$/) return s; t = s; sub(/^\[/, "", t); sub(/\]\([^)]*\)$/, "", t); gsub(/`/, "", t); return t }
# Blank out backtick-delimited inline code, so a marker PRINTED as a literal is
# not read as syntax. Markdown renders `<!--` between backticks as the four
# characters; this parser used to read it as a comment-open, and because such a
# line carries no closing marker it swallowed the rest of the file — one
# backticked marker in a summary line cost a plan its phase, type and branches.
#
# Only the comment rules consult this. The line itself is untouched everywhere
# else, because branch names live in backticks too and stripping them for real
# would empty every `## Branches` entry.
#
# Runs of backticks are matched longest-first so a ``code`` span closes against
# its own delimiter. An UNPAIRED backtick leaves its tail as-is: that is prose
# with a stray tick, and prose is exactly where a real comment may open.
# NOTE: the closing-run index is named `shut` because `close` is an awk builtin
# and cannot be a parameter name — it fails as a syntax error on the function
# signature, pointing nowhere near the cause.
function mask_code(s,   out, n, tick, shut) {
  out = ""
  while ((n = index(s, "`")) > 0) {
    out = out substr(s, 1, n - 1)
    s = substr(s, n)
    tick = ""
    while (substr(s, 1, 1) == "`") { tick = tick "`"; s = substr(s, 2) }
    if ((shut = index(s, tick)) == 0) return out tick s
    s = substr(s, shut + length(tick))
  }
  return out s
}
# The text a PR arrow is read from: every terminated `<!-- … -->` on the line
# becomes a space, then mask_code() drops its code spans. An arrow quoted in a
# comment or a span names no PR. Comments go first, so a backtick inside one
# opens no span. The pattern is the shortest comment: its body holds no `-->`,
# which the longest match of awk needs spelt out. The domain rule `unquoted`
# (rules/cross-repo-reference.ts) holds the same rule, and
# corpus/branch-claims.corpus.test.ts holds the pair.
function unquoted(s) { gsub(/<!--([^-]|-[^-]|--+[^->])*--+>/, " ", s); return mask_code(s) }
# First known phase token wins; NONE if empty; UNKNOWN otherwise.
function norm_phase(raw,   lower, toks, n, i, t) {
  if (raw == "") return "NONE"
  lower = tolower(raw)
  n = split(lower, toks, /[ \t]+/)
  for (i = 1; i <= n; i++) {
    t = toks[i]
    gsub(/^[^a-z]+/, "", t); gsub(/[^a-z-]+$/, "", t)
    if (t ~ /^(draft|design|approved|delivered|released|rejected|superseded)$/) return t
    if (t == "ready-for-review" || t == "in-review") return "approved"
  }
  return "UNKNOWN"
}
function norm_type(raw,   lower, toks, n, i, t) {
  if (raw == "") return ""
  lower = tolower(raw)
  n = split(lower, toks, /[ \t]+/)
  for (i = 1; i <= n; i++) {
    t = toks[i]
    gsub(/^[^a-z]+/, "", t); gsub(/[^a-z]+$/, "", t)
    if (t ~ /^(feature|bug|docs|infra)$/) return t
  }
  return ""
}
# Canonicalize a ceremony answer: lowercase, punctuation/space runs → "-",
# so "here, own branches" → "here-own-branches" and token checks are uniform.
function canon_answer(raw,   s) {
  s = tolower(raw)
  gsub(/[^a-z0-9]+/, "-", s)
  sub(/^-+/, "", s); sub(/-+$/, "", s)
  return s
}
function norm_review(raw,   s) {
  if (raw == "") return "NONE"
  s = "-" canon_answer(raw) "-"
  if (s ~ /-in-session-/) return "in-session"
  if (s ~ /-ballot-/) return "ballot"
  if (s ~ /-pr-/) return "pr"
  return "UNKNOWN"
}
function norm_impl(raw,   s) {
  if (raw == "") return "NONE"
  s = "-" canon_answer(raw) "-"
  if (s ~ /-own-branches-/) return "own-branches"
  if (s ~ /-same-branch-/) return "same-branch"
  if (s ~ /-other-repo-/) return "other-repo"
  if (s ~ /-none-/ || s ~ /-nowhere-/) return "none"
  return "UNKNOWN"
}
function reset_state() {
  fm_status = ""; fm_phase = ""; fm_type = ""
  fm_title = ""; fm_sprint = ""; fm_story = ""; fm_assignee = ""
  fm_review = ""; fm_impl = ""; fm_approved = ""; fm_started = ""; fm_released = ""
  fm_delivered = ""; fm_design = ""
  canon_spike_approved = ""; canon_tracer = ""
  fm_rounds = ""; canon_state = ""; canon_phase = ""; canon_type = ""
  canon_sprint = ""; canon_story = ""; canon_assignee = ""; status_assignee = ""
  canon_review = ""; canon_impl = ""; canon_approved = ""; canon_released = ""
  canon_delivered = ""; canon_design = ""; canon_verified = ""
  canon_rounds = ""
  h1_title = ""
  # "" means the plan carries no readable round — NOT zero. Emitted by omitting
  # the field, so a consumer cannot mistake "never interrogated" for "asked
  # nothing".
  block_rounds = ""
  in_fm = 0; section = ""; in_comment = 0; in_challenge = 0; in_fence = 0; slices_seen = 0; slice_shape = ""
  delete branches; n_branches = 0
  delete prs; n_prs = 0; delete dprs; n_dprs = 0
  delete malformed_prs; n_malformed_prs = 0
  fm_issue = ""; canon_issue = ""; fm_ticket = ""
  delete issues; n_issues = 0
  delete wave_names; delete wave_of; delete wave_count
  delete deferred_of; delete deferred_why; delete claimed_of; delete ordered_b; delete spike_of; n_waves = 0
  delete branch_heading; delete waits_of; delete waits_set; delete waits_n
  delete unread_waits_branch; delete unread_waits_value; n_unread_waits = 0
  delete unread_heading_item_wave; delete unread_heading_item_branch; n_unread_heading_items = 0
  delete unread_branch_item_wave; delete unread_branch_item_branch; delete unread_branch_item_line; n_unread_branch_items = 0
  delete claim_key; delete claim_repo
  heading_branch = ""; heading_branch_n = 0
  delete builds_of; delete agent_of; delete commits_of; delete started; n_started = 0
  fm_changelog = ""
  delete changelog; n_changelog = 0; changelog_seen = 0; cl_open = 0
}
function emit_record(   fmt, praw, palt_raw, traw, title, sprint, story, assignee, review, impl, design, approved, delivered, issue, issue2, i, j, k, v, is_dup, out, sorted_b, sorted_p, sorted_i, nb, np, ni, num_issues, str_issues, n_num_i, n_str_i, issue_is_str, ubi, ur, nt, utoks, t) {
  # THE PHASE IS READ FROM THE FIELD PLOT WRITES. A canonical `State:`/`Phase:`
  # outranks front matter, because every lifecycle script writes the canonical
  # body and none writes front matter: `plot-approve.sh` holds zero front-matter
  # references, and the five in `plot-deliver.sh` all REFUSE the case rather
  # than write it. A plan carrying both therefore reported a value no transition
  # had ever touched - measured 2026-09-17, an approval wrote `State: Approved`,
  # the parser answered `draft`, and the scan dispatched nothing.
  #
  # `phase_alt` carries the loser, so the disagreement stays readable - that is
  # the field the delivery gate in `plot-deliver.sh` reads.
  #
  # THE PRECEDENCE MOVES FOR THE FIELDS PLOT OWNS, NOT FOR EVERY FIELD. The
  # board-facing fields below, `design_raw` among them, keep front-matter-wins:
  # no lifecycle script writes any of them, so neither record is more current.
  if (canon_state != "" || canon_phase != "") {
    # `State:` is primary and `Phase:` the alternate, exactly as front matter
    # reads `status:` over `phase:`. A file carrying both reports the
    # disagreement rather than hiding it, and front matter joins that alternate
    # when the canonical body answered first.
    fmt = "canonical"
    praw = (canon_state != "") ? canon_state : canon_phase
    palt_raw = (canon_state != "" && canon_phase != "") ? canon_phase : ""
    if (palt_raw == "") palt_raw = (fm_status != "") ? fm_status : fm_phase
    traw = canon_type
  } else if (fm_status != "" || fm_phase != "") {
    fmt = "frontmatter"
    praw = (fm_status != "") ? fm_status : fm_phase
    palt_raw = (fm_status != "" && fm_phase != "") ? fm_phase : ""
    traw = fm_type
  } else {
    fmt = "none"; praw = ""; palt_raw = ""; traw = ""
  }
  # Board-facing fields: front matter wins over the canonical body; H1 is the
  # title fallback. Placeholders ("<!-- ... -->") count as absent.
  title    = strip_placeholder((fm_title    != "") ? fm_title    : h1_title)
  sprint   = strip_placeholder((fm_sprint   != "") ? fm_sprint   : canon_sprint)
  story    = strip_placeholder((fm_story    != "") ? fm_story    : canon_story)
  assignee = strip_placeholder((fm_assignee != "") ? fm_assignee : canon_assignee)
  # `## Status` is the section both templates offer; `## Approval` is older and
  # outranks it, so a plan writing both keeps the answer it parsed to before.
  if (fm_assignee == "" && assignee == "") assignee = status_assignee
  review   = strip_placeholder((fm_review   != "") ? fm_review   : canon_review)
  impl     = strip_placeholder((fm_impl     != "") ? fm_impl     : canon_impl)
  design   = strip_placeholder((fm_design   != "") ? fm_design   : canon_design)
  approved = strip_placeholder((fm_approved != "") ? fm_approved : canon_approved)
  released = strip_placeholder((fm_released != "") ? fm_released : canon_released)
  delivered = strip_placeholder((fm_delivered != "") ? fm_delivered : canon_delivered)
  if (fm_started != "" && strip_placeholder(fm_started) != "") started[++n_started] = fm_started
  # `Issue:` names the tracker signals this plan answers, and it is a DEDICATED
  # field rather than a scan of the body for `#NNN`. A body scan cannot tell a
  # signal from a citation: plans in this repo mention PR numbers constantly,
  # and one of them cites `#226`, `#227`, `#228` as history in its Motivation
  # while naming `PR #232` two sections later. That is the same ambiguity `prs`
  # already answered by reading only `-> #NNN` — one field, one meaning.
  #
  # A LIST, because one plan can answer several signals; the plan that
  # introduced this field subsumes three.
  issue = strip_placeholder((fm_issue != "") ? fm_issue : canon_issue)
  # GitHub-style `#N` is parsed everywhere, regardless of tracker.
  while (match(issue, /#[0-9]+/)) {
    issues[++n_issues] = substr(issue, RSTART + 1, RLENGTH - 1)
    issue = substr(issue, RSTART + RLENGTH)
  }
  # Jira-style `PROJ-123` is parsed ONLY when Tracker: names a non-GitHub
  # tracker (jira, linear). PARSE_KEY_ISSUES is set by the shell before the awk
  # invocation, based on plot-config.sh reading the Tracker key. Missing config
  # defaults to 0 (GitHub behaviour), so this never fires in a repo with no
  # config — the test in this branch proves that (Done-when item 6).
  #
  # THE PATTERN is `[A-Z]+-[0-9]+` anchored to word boundaries by iterating
  # through the string. A greedy match of the whole field would capture only
  # one; the loop mirrors the `#N` extraction above.
  if (PARSE_KEY_ISSUES == 1) {
    issue2 = strip_placeholder((fm_issue != "") ? fm_issue : canon_issue)
    while (match(issue2, /[A-Z][A-Z0-9]*-[0-9]+/)) {
      issues[++n_issues] = substr(issue2, RSTART, RLENGTH)
      issue2 = substr(issue2, RSTART + RLENGTH)
    }
  }
  nb = 0; for (i = 1; i <= n_branches; i++) nb = sorted_insert(sorted_b, nb, branches[i])
  np = 0; for (i = 1; i <= n_prs; i++) np = sorted_insert(sorted_p, np, prs[i] + 0)
  # Issues: sort numeric (GitHub) issues first, then string (Jira) keys.
  # Separate into two arrays, sort each, then concatenate.
  n_num_i = 0; n_str_i = 0
  for (i = 1; i <= n_issues; i++) {
    v = issues[i]
    if (v ~ /^[0-9]+$/) n_num_i = sorted_insert(num_issues, n_num_i, v + 0)
    else n_str_i = sorted_insert(str_issues, n_str_i, v "")
  }
  # Concatenate: numeric first, then string (matches the field ordering the
  # board expects — GitHub issues before Jira keys when both are present).
  ni = 0
  for (i = 1; i <= n_num_i; i++) sorted_i[++ni] = num_issues[i]
  for (i = 1; i <= n_str_i; i++) sorted_i[++ni] = str_issues[i]
  delete issue_is_str
  for (i = 1; i <= n_str_i; i++) issue_is_str[str_issues[i]] = 1
  out = "{\"file\":\"" jesc(cur_file) "\",\"format\":\"" fmt "\""
  out = out ",\"phase_raw\":\"" jesc(praw) "\",\"phase\":\"" norm_phase(praw) "\""
  out = out ",\"phase_alt_raw\":\"" jesc(palt_raw) "\",\"phase_alt\":\"" norm_phase(palt_raw) "\""
  out = out ",\"type\":\"" norm_type(traw) "\""
  out = out ",\"title\":\"" jesc(title) "\",\"sprint\":\"" jesc(sprint) "\""
  out = out ",\"story\":\"" jesc(story) "\",\"assignee\":\"" jesc(assignee) "\""
  out = out ",\"branches\":["
  for (i = 1; i <= nb; i++) out = out (i > 1 ? "," : "") "\"" jesc(sorted_b[i]) "\""
  out = out "],\"prs\":["
  for (i = 1; i <= np; i++) out = out (i > 1 ? "," : "") sorted_p[i]
  out = out "],\"deferred_prs\":["; for (i = 1; i <= n_dprs; i++) out = out (i > 1 ? "," : "") (dprs[i] + 0); out = out "],\"issues\":["
  for (i = 1; i <= ni; i++) {
    # Numeric issues output as JSON numbers; string issues (Jira keys) as quoted.
    if (sorted_i[i] in issue_is_str)
      out = out (i > 1 ? "," : "") "\"" jesc(sorted_i[i]) "\""
    else
      out = out (i > 1 ? "," : "") sorted_i[i]
  }
  # `ticket:` is a frontmatter-only field: there is no canonical `## Status`
  # body counterpart, unlike `Issue:`. It exists for a Must-have whose plan
  # names its tracker key only in frontmatter, not on an `Issue:` line.
  out = out "],\"ticket\":\"" jesc(strip_placeholder(fm_ticket)) "\",\"malformed_prs\":["
  for (i = 1; i <= n_malformed_prs; i++) out = out (i > 1 ? "," : "") "\"" jesc(malformed_prs[i]) "\""
  out = out "]"
  # Document order, never sorted: a changelog is a narrative sequence, and the
  # first entry is the headline. Front matter wins, as it does for every other
  # field, and contributes exactly one entry.
  if (fm_changelog != "" && strip_placeholder(fm_changelog) != "") {
    delete changelog; n_changelog = 1; changelog[1] = strip_placeholder(fm_changelog)
  }
  out = out ",\"changelog\":["
  for (i = 1; i <= n_changelog; i++) out = out (i > 1 ? "," : "") "\"" jesc(changelog[i]) "\""
  out = out "]"
  # waves[]: branches grouped by `### ` subheading, in document order. A plan
  # with no subheadings yields one wave with an empty name.
  out = out ",\"waves\":["
  for (w = 1; w <= n_waves; w++) {
    out = out (w > 1 ? "," : "") "{\"name\":\"" jesc(wave_names[w]) "\",\"branches\":["
    first = 1
    for (i = 1; i <= n_branches; i++) {
      if (wave_of[i] != w) continue
      out = out (first ? "" : ",") "{\"branch\":\"" jesc(ordered_b[i]) "\",\"deferred\":" deferred_of[i] \
            ",\"deferred_reason\":\"" jesc(deferred_why[i]) "\"" \
            ",\"claimed\":\"" jesc(claimed_of[i]) "\""
      # ABSENT, NOT false, where the branch line carries no `<!-- spike -->`.
      if (spike_of[i] == 1) out = out ",\"spike\":true"
      # ABSENT, NOT EMPTY ARRAY, where no prerequisite was declared. The key
      # appears only on a branch whose line carries a `waits:` annotation, so a
      # consumer reading `waits_on` gets a list of one or more names or no key
      # at all — never `[]`, which would read as a declared wait on nothing.
      # waits_of is flattened as waits_of[i,k] (k = 1..waits_n[i]) since this
      # awk has no nested arrays; store_waits() fills it per branch, in
      # document order, duplicates removed.
      if (waits_set[i] == 1) {
        out = out ",\"waits_on\":["
        for (k = 1; k <= waits_n[i]; k++) out = out (k > 1 ? "," : "") "\"" jesc(waits_of[i, k]) "\""
        out = out "]"
      }
      # ABSENT, NOT EMPTY, for the same reason `waits_on` is: a slice that
      # names no deliverable emits no key, so a consumer reads a name or
      # nothing. An empty string would read as a deliverable called "".
      if (builds_of[i] != "") out = out ",\"builds\":\"" jesc(builds_of[i]) "\""
      # ABSENT, NOT EMPTY, the rule the three annotations above already keep.
      # Dispatch reads the PRESENCE of this key to decide whether the plan names
      # a kind at all, so an `"agent":""` would read as a charter called "" and
      # send it looking for `.plot/charters/.json`.
      # NOTE: no apostrophe may appear in this awk region — the whole program is
      # one single-quoted shell string, and one closes it mid-comment.
      if (agent_of[i] != "") out = out ",\"agent\":\"" jesc(agent_of[i]) "\""
      # ABSENT, NOT EMPTY, as the annotations above: the commits the slice line
      # names as its completion, `abc1234` or `owner/repo@abc1234`, in line order.
      # Hex and owner/repo characters need no escaping.
      if (commits_of[i] != "") { cm = commits_of[i]; gsub(/,/, "\",\"", cm); out = out ",\"commits\":[\"" cm "\"]" }
      out = out "}"
      first = 0
    }
    out = out "]}"
  }
  out = out "]"
  # long_wave_names[]: wave names past LONG_WAVE_NAME_MAX, in document order. A
  # wave name is a label (`Shaped`, `Gated`, `Offered first`); a sentence-length
  # heading is a plan-authoring mistake the board can only render badly. This
  # REPORTS the offenders — a top-level field, never a change to waves[], so the
  # plan still parses and every existing consumer of waves[] is untouched. The
  # threshold is a JUDGEMENT baked into one constant (see LONG_WAVE_NAME_MAX):
  # the longest legitimate name in the estate is `Offered first` at 13, the
  # offender that motivated this is 53. Measured over the whole array so BOTH
  # spellings (## Branches and ## Waves) are covered from one place. length()
  # here is the awk byte length, which can exceed the character count for a name
  # with a multi-byte dash — harmless: the threshold clears every real name by
  # tens of bytes either way, so the verdict never turns on the last byte.
  out = out ",\"long_wave_names\":["
  lwn = 0
  for (w = 1; w <= n_waves; w++) {
    if (length(wave_names[w]) > LONG_WAVE_NAME_MAX) {
      out = out (lwn > 0 ? "," : "") "\"" jesc(wave_names[w]) "\""
      lwn++
    }
  }
  out = out "]"
  # unread_branch_headings[]: a slice heading that carries `Branch:` and whose
  # wave holds no branch, heading text verbatim, in document order. The wave
  # itself stays in waves[] with branches []; this names WHY it is empty, since
  # an empty wave with no `Branch:` is narrative and one with it is a slice the
  # parser could not read. ALWAYS present, [] when every such heading was read.
  out = out ",\"unread_branch_headings\":["
  ubh = 0
  for (w = 1; w <= n_waves; w++) {
    if ((w in branch_heading) && wave_count[w] == 0) {
      out = out (ubh > 0 ? "," : "") "\"" jesc(branch_heading[w]) "\""
      ubh++
    }
  }
  out = out "]"
  # unread_waits[]: a `waits:` marker on a branch line whose value the parser
  # could not read as a branch, `{ branch, value }` in document order — a
  # report, not a refusal. Filled by store_waits() as each branch is matched;
  # a `waits:` syntax example on a PROSE line (no branch claim) never reaches
  # store_waits(), so it stays silent, as today.
  out = out ",\"unread_waits\":[" emit_pairs(n_unread_waits, "branch", unread_waits_branch, "value", unread_waits_value) "]"
  out = out ",\"unread_heading_items\":[" emit_pairs(n_unread_heading_items, "wave", unread_heading_item_wave, "branch", unread_heading_item_branch) "]"
  # unread_branch_items[]: each item reports its first token no claim in the
  # repository the item names reads (item_repo, note_claim); an item whose
  # every token is claimed there is dropped. Judged here, after every claim of
  # the plan is read, because a claim may follow the item it clears.
  ubi = 0
  for (i = 1; i <= n_unread_branch_items; i++) {
    ur = item_repo(unread_branch_item_line[i])
    nt = split(unread_branch_item_branch[i], utoks, " ")
    t = 1
    while (t <= nt && ((ur SUBSEP utoks[t]) in claim_key)) t++
    if (t > nt) continue
    unread_branch_item_wave[++ubi] = unread_branch_item_wave[i]; unread_branch_item_branch[ubi] = utoks[t]; unread_branch_item_line[ubi] = unread_branch_item_line[i]
  }
  n_unread_branch_items = ubi
  out = out ",\"unread_branch_items\":[" emit_pairs(n_unread_branch_items, "wave", unread_branch_item_wave, "branch", unread_branch_item_branch, "line", unread_branch_item_line) "]"
  out = out ",\"review_raw\":\"" jesc(review) "\",\"review\":\"" norm_review(review) "\""
  out = out ",\"impl_raw\":\"" jesc(impl) "\",\"impl\":\"" norm_impl(impl) "\""
  out = out ",\"design_raw\":\"" jesc(design) "\""
  out = out ",\"spike_approved_raw\":\"" jesc(canon_spike_approved) "\""
  # ABSENT unless `## Status` says `Tracer: yes`: no line is no reading.
  if (tolower(canon_tracer) ~ /^(yes|true)/) out = out ",\"tracer\":true"
  out = out ",\"approved_raw\":\"" jesc(approved) "\""
  out = out ",\"released_raw\":\"" jesc(released) "\""
  out = out ",\"delivered_raw\":\"" jesc(delivered) "\",\"verified_raw\":\"" jesc(canon_verified) "\""
  out = out ",\"started_raw\":["
  for (i = 1; i <= n_started; i++) out = out (i > 1 ? "," : "") "\"" jesc(started[i]) "\""
  out = out "]"
  # Rounds: preference order: ## Status, front matter, CHALLENGE block fallback.
  # A placeholder ("<!-- optional -->") counts as absent, like Sprint/Story.
  # OMITTED, not zeroed, when no source carries a readable round.
  rounds = ""
  _r = strip_placeholder(canon_rounds)
  if (_r == "") _r = strip_placeholder(fm_rounds)
  if (_r == "") _r = block_rounds
  if (_r != "" && _r ~ /^[0-9]+$/) rounds = _r + 0
  if (rounds != "") out = out ",\"rounds\":" rounds
  out = out "}"
  print out
}
# Records the current `### ` heading when it carries `Branch:`. Called by BOTH
# slice consumers, because the list consumer also opens a wave per heading: a
# section whose FIRST heading is narrative routes every later heading there, and
# a `(Branch: …)` heading below it then yields nothing (#1042).
function note_branch_heading(   h) {
  if (index($0, "Branch:") == 0) return
  h = trim(substr($0, 4))
  sub(/[ \t]*<!--.*$/, "", h)
  branch_heading[n_waves] = h
}
# Copies the line-local waits list parse_waits() just filled (line_waits[],
# line_waits[0] = count) into the flattened per-branch storage, and drains
# pending_unread_value[] — the values parse_waits() could not read as a branch
# — into unread_waits_branch[]/unread_waits_value[], now that the branch this
# line claims (n = n_branches, b = the branch) is known. Called from both
# slice dialects at the moment each claims a branch, so a `waits:` syntax
# example on a line with NO branch claim never drains the queue and stays
# silent — the same rule the old single-value reading followed.
#
# OVERLAY (a heading-shape list item naming the branch of its heading) keeps what
# the heading stored and adds the values of this line it lacks: the union, so a
# prerequisite on either line holds the slice. The unread values drain either way.
function store_waits(n, b, overlay,   k, j, dup) {
  if (!overlay) waits_n[n] = 0
  for (k = 1; k <= line_waits[0]; k++) {
    dup = 0; for (j = 1; j <= waits_n[n]; j++) if (waits_of[n, j] == line_waits[k]) dup = 1
    if (!dup) waits_of[n, ++waits_n[n]] = line_waits[k]
  }
  waits_set[n] = (waits_n[n] > 0) ? 1 : 0
  for (k = 1; k <= pending_unread_n; k++) {
    unread_waits_branch[++n_unread_waits] = b
    unread_waits_value[n_unread_waits] = pending_unread_value[k]
  }
  delete pending_unread_value; pending_unread_n = 0
}
# Reads every annotation that binds to the line carrying a branch name, into
# claim_note, defer_note, line_waits[], builds_note and agent_note. Called by BOTH
# slice dialects before their branch match, which clobbers RSTART/RLENGTH.
function read_notes() {
  # Claim reflection, written by the worker after its ref push succeeds. This is
  # a reflection, not the claim: git refs remain authoritative. Computed before
  # the branch loop below — match() clobbers RSTART/RLENGTH, which that loop
  # needs to advance.
  claim_note = (index($0, "claimed:") > 0) ? marker_value($0, "claimed") : ""
  # THE REASON FOR THE DEFERRAL, and not merely the fact of one.
  #
  # `<!-- deferred: verified already implemented 2026-08-17 — startRepair() at
  # fleet.ts:806 -->` was tested for presence and the sentence after the colon
  # was dropped on the floor. So the board could say `deferred` beside `no
  # commits` and never say that the first is the REASON for the second — a
  # reader with no access to the plan file saw a branch nobody started and no
  # statement that nobody should.
  #
  # Extracted the same way and in the same place as the claim note, for the same
  # reason: `match()` in the branch loop below clobbers RSTART/RLENGTH, so
  # anything read from the whole line must be read before it runs.
  #
  # Newlines are already impossible here — awk hands this rule one line, and the
  # documented contract is that an annotation binds to the line carrying the
  # branch name. A deferral whose text is wrapped onto a continuation line is
  # not seen, exactly as `deferred` itself was not.
  # `moved:` IS THE SAME ANSWER AS `deferred:`, and CLAUDE.md has said so since
  # the reconcile scan was written: *"`deferred:`/`moved:` in the plan means
  # reapable"*. `plot-reconcile-scan.sh:504` matches both in one arm; this
  # parser matched only the first, so a slice given up with the other word read
  # as still outstanding — to the board, the delivery gate and the fleet alike.
  # Measured 2026-09-04 on `feature/the-reaper-sweeps-every-kind`: annotated
  # `moved:` into the slice that superseded it, still `deferred:false` here.
  #
  # The two words differ in what they tell a READER — given up, versus taken
  # somewhere else — and the reason is kept verbatim, so the distinction is not
  # lost by being read alike.
  defer_note = (index($0, "deferred:") > 0 || index($0, "moved:") > 0) ? marker_value($0, "deferred|moved") : ""
  # THE PREREQUISITES THIS BRANCH NAMES: `<!-- waits: bug/other-branch -->`.
  #
  # A LIST, not one name. Several `<!-- waits: … -->` comments on a line, or one
  # `<!-- waits: x, y -->`, give the same list in document order, duplicates
  # removed — see parse_waits(). The old greedy `sub()` took only the LAST
  # annotation when a line carried two, which silently dropped every other
  # prerequisite a slice had cleared for merge eligibility by itself (#1153).
  #
  # Each value is a BRANCH NAME, so it stops at the first whitespace or comma
  # rather than running to the closing marker the way a deferral reason does: a
  # reason is a sentence, a branch name is a token, and trailing prose inside
  # the comment would silently become part of a name that then matches nothing.
  #
  # `deferred:` is a judgement and `waits:` is a checkable fact, so the two are
  # separate annotations and both may sit on one line. Read here, beside the
  # other two, for the same reason: `match()` in the branch loop below clobbers
  # RSTART/RLENGTH, so anything read from the whole line must be read first.
  #
  # Presence is separate from the value, because ABSENT and
  # EMPTY are different answers — a branch declaring no prerequisite emits no
  # `waits_on` key at all, never `[]`.
  #
  # A value that does not look like a branch is NOT dropped — parse_waits()
  # queues it in pending_unread_value[], and once the branch this line claims is
  # known (below), it is copied into unread_waits_branch[]/unread_waits_value[].
  # A line with no branch claim never drains the queue, so a `waits:` syntax
  # example in prose — not on a branch line — stays silent, as today.
  delete line_waits
  parse_waits($0, line_waits)
  # WHAT THIS SLICE BUILDS: `<!-- builds: normalizeVersion, a shared helper -->`.
  #
  # AN ANNOTATION, NOT A FIELD LINE, and that is what makes it work in BOTH
  # slice dialects with no dialect-specific code. Annotations bind to the line
  # carrying the branch name — the list item in one spelling, the `### `
  # heading in the other — and both dialects already read `deferred:`,
  # `claimed:` and `waits:` with the identical block. A `Builds:` field line
  # would have had two spellings to parse, and the template writes the LIST
  # dialect, so the heading-only version would be absent from every plan
  # created from it.
  #
  # IT BELONGS TO THE SLICE, NEVER TO THE PLAN. A plan builds several things
  # and each slice builds one; a plan-level list is searched as a whole and
  # reported against the wrong slice.
  #
  # The value runs to the closing marker, the way `deferred:` does and unlike
  # `waits:`. A prerequisite is a branch NAME and stops at whitespace; a
  # deliverable is a name plus enough words to search for — `normalizeVersion,
  # a shared helper` — and cutting it at the first space would leave the half
  # that identifies it.
  #
  # Presence is the value being non-empty, exactly as
  # `waits:` does: a slice declaring nothing emits no key, so a consumer reads
  # a deliverable or nothing and never a blank string that looks like one.
  builds_note = ($0 ~ /<!--[ \t]*builds:[ \t]*/) ? marker_value($0, "builds") : ""
  # WHICH KIND OF AGENT THIS SLICE NEEDS: `<!-- agent: reviewer -->`.
  #
  # `--agent <name>` was the only selector and only an operator could type it.
  # `plot-registryd` hands a queued slice to a free agent with no `--agent`
  # anywhere in the path, so an unattended fleet ran every slice as the same
  # undifferentiated worker. The declaration has to live in the PLAN to reach a
  # dispatch nobody is watching.
  #
  # PER-BRANCH, NEVER A `## Status` FIELD. Every Status field is plan-level, so
  # one there could declare a single kind for a plan with several slices — and a
  # reviewer slice beside an implementer slice is the population this is for.
  #
  # The value runs to the closing marker, the way `builds:` does and unlike
  # `waits:`. A charter name is a bare word today, so both rules agree; this one
  # is chosen because it does not silently truncate if a name grows a space.
  #
  # IT CANNOT VALIDATE ITS VALUE, and that is the difference from `waits:` above.
  # A prerequisite has branch-prefix structure, which is what keeps a SYNTAX
  # EXAMPLE in prose from reading as a declaration; a charter name is a bare word
  # with no structure to check. What protects the templates instead is NESTING:
  # their documentation sits inside an outer `<!-- ... -->` block, so the inner
  # `agent:` carries no `<!--` of its own and this pattern never matches it —
  # the same accident of shape that already keeps `builds:` out of the parse of
  # a template. Documenting it as a bare `<!-- agent: reviewer -->` line would
  # hand a kind to every plan created from that template. A test pins it.
  #
  # Presence is the value being non-empty, as all three
  # annotations before it do: a slice naming no kind emits no key, so dispatch
  # reads a name or nothing and never a blank string that looks like one.
  agent_note = ($0 ~ /<!--[ \t]*agent:[ \t]*/) ? marker_value($0, "agent") : ""
}
# The commits a slice line names as its completion: `→ commit abc1234`,
# `→ commit abc1234, def5678` and `→ owner/repo@abc1234`, the commit spellings of
# `→ #N` and `→ owner/repo#N`. Returns them comma-joined, a cross-repo one keeping
# its `owner/repo@` prefix because a reader must tell it apart. A commit is 7 or
# more lowercase hex digits, so prose after the arrow is never read as one.
function commit_list(s,   out, m, h) {
  h = "[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]+"
  while (match(s, "→ (commit " h "(, ?" h ")*|[A-Za-z0-9._-]+/[A-Za-z0-9._-]+@" h ")")) {
    m = substr(s, RSTART, RLENGTH); s = substr(s, RSTART + RLENGTH)
    sub(/^→ (commit )?/, "", m); gsub(/, ?/, ",", m); out = out (out == "" ? "" : ",") m
  }
  return out
}
# Stores the annotations read_notes() found, and the commits the line names,
# against branch n (named b).
#
# OVERLAY decides whether a field this line does NOT carry erases what is
# already stored. False (the old list shape, and a heading line itself): this
# is the first and only line that can claim n, so every field is written
# outright -- unconditionally false reads as "false", not "unknown". True (a
# heading-shape list item naming the branch its heading already claimed): the
# heading line claimed n first via read_notes() on itself, so only a field
# THIS line carries may overwrite -- a deferral reason written on the heading
# must survive a list item that carries none of its own.
function keep_branch(n, b, overlay,   is_deferred, c, parts, j, m) {
  is_deferred = ($0 ~ /<!--[ \t]*(deferred|moved)[ \t]*(:|-->)/)
  # THE FLAG accepts the bare form as well as the annotated one: `deferred:`
  # and the bare `<!-- deferred -->` both set it true. The reason travels with
  # the flag, empty for a non-deferred branch and equally empty for a bare
  # marker with no reason recorded — a different statement from a reason of
  # "". In OVERLAY mode a bare list-item marker must not blank a reason the
  # heading already wrote: the flag is set whenever this line claims
  # deferred, but the reason is overwritten only when this line carries one.
  if (!overlay || is_deferred) deferred_of[n] = is_deferred ? "true" : "false"
  if (!overlay || (is_deferred ? defer_note != "" : 0)) deferred_why[n] = is_deferred ? defer_note : ""
  if (!overlay || $0 ~ /<!--[ \t]*spike[ \t]*-->/) spike_of[n] = ($0 ~ /<!--[ \t]*spike[ \t]*-->/) ? 1 : 0
  # Claim reflection, written by the worker after its ref push succeeds. This
  # is a reflection, not the claim: git refs remain authoritative.
  if (!overlay || claim_note != "") claimed_of[n] = claim_note
  # The prerequisites travel with the branch, flattened as waits_of[n,1..k]
  # since this awk has no nested arrays. Presence is tracked separately so a
  # branch that declares none emits no key.
  store_waits(n, b, overlay)
  if (!overlay || builds_note != "") builds_of[n] = builds_note
  # The kind travels with the branch, presence tracked separately so a slice
  # declaring none emits no key.
  if (!overlay || agent_note != "") agent_of[n] = agent_note
  ordered_b[n] = b
  # Commits merge like waits: a list item adds its own to those of the heading,
  # minus any ref both lines already name, in first-seen order.
  c = commit_list(unquoted($0))
  if (overlay && commits_of[n] != "") { m = split(c, parts, ","); for (j = 1; j <= m; j++) if (parts[j] != "" && index("," commits_of[n] ",", "," parts[j] ",") == 0) commits_of[n] = commits_of[n] "," parts[j] } else commits_of[n] = c
}
# `→ #N` and `→ owner/repo#N` are both annotations: /plot-deliver instructs
# implementers to write the second for `Impl: other repo` plans, and a parser
# that dropped it reported `prs: []` for a plan whose only PR was written
# exactly as documented. The repo part is matched but not retained — callers
# ask which PRs are the evidence, and plot-host.sh resolves where each lives.
# A near-miss is REPORTED, never silently dropped. `→#44` (no space) is the
# obvious hand-typo, and treating it as absence makes the sweep advise adding
# an annotation the plan already carries. Accepting it would widen the
# contract on a guess; reporting it leaves the judgement with a person.
#
# DEFER (optional) files every PR on this line as deferred: a heading-shape list
# item passes the deferral of its branch, which the heading line may carry alone.
function extract_prs(raw, defer,   line, p) {
  line = unquoted(raw)
  while (match(line, /→ ([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)?#[0-9]+/)) {
    p = substr(line, RSTART, RLENGTH); sub(/^.*#/, "", p)
    prs[++n_prs] = p; if (defer || raw ~ /<!--[ \t]*(deferred|moved)[ \t]*(:|-->)/) dprs[++n_dprs] = p
    line = substr(line, RSTART + RLENGTH)
  }
  line = unquoted(raw)
  while (match(line, /→#[0-9]+/)) { malformed_prs[++n_malformed_prs] = substr(line, RSTART, RLENGTH); line = substr(line, RSTART + RLENGTH) }
}
# The branch-prefixed tokens on a NON-CLAIM list item, read for
# unread_branch_items, space-separated in line order, "" when none. Scans $0
# AS WRITTEN — backticks included — since the 3819 line
# (`` - Umsetzung: `bug/…` ``) names its branch inside a code span, unlike
# mask_code() callers, which strip spans before reading. A boundary character
# ahead of the prefix keeps "feature/x" from matching inside a longer word
# such as "mifeature/x"; none of the real prefixes end a word that would
# otherwise collide.
#
# Each token loses its trailing run of `.` `!` `?` `;` `]` `}` `>`, the
# straight quotes, and `“` `”` `»` `’` `›` first, so `bug/foo.`, `"bug/foo"` and `«bug/ch»`
# read as the branch. A trailing `*` run strips too, but only where the
# boundary character ahead of the prefix is `*` (`**bug/foo**`); a bold glob
# `**bug/fix***` therefore reads `bug/fix`.
#
# Three kinds of stripped token read as something OTHER than a branch, and are
# skipped rather than reported: `idea/` names a plan, not a branch a slice
# can claim; a name holding `*` is a glob a plan writes to mean "every
# branch"; and a `.` anywhere after the prefix means a file path
# (`docs/plans/x.md`), since no branch name in this estate ever carries one.
# A markdown link `[bug/foo](https://x)` reads `bug/foo](https`.
function unread_branch_token(s,   re, tok, rest, out) {
  re = "(^|[^A-Za-z0-9_/-])(" PREFIXES ")/[^ \t,)`:]+"
  while (match(s, re)) {
    tok = substr(s, RSTART, RLENGTH)
    sub("([.!?;\047\042\\]}>" (substr(tok, 1, 1) == "*" ? "*" : "") "]|“|”|»|’|›)+$", "", tok)
    sub("^[^A-Za-z0-9_/-]*", "", tok)
    s = substr(s, RSTART + RLENGTH)
    rest = substr(tok, index(tok, "/") + 1)
    if (tok !~ /^idea\// && rest != "" && index(tok, "*") == 0 && index(rest, ".") == 0) out = out (out == "" ? "" : " ") tok
  }
  return out
}
# Records $0 into unread_branch_items when it is a non-claim list item naming
# a branch token — the one guard and the one recording shape both slice
# dialects share in their non-claim arm. Stores EVERY token; emit_record()
# picks the first one no claim reads, once every claim of the plan is known.
function record_unread_branch_item(   utok) {
  if ($0 !~ /^[ \t]*-[ \t]+/ || $0 ~ /<!--[ \t]*(deferred|moved)[ \t]*(:|-->)/) return
  if ((utok = unread_branch_token($0)) == "") return
  unread_branch_item_wave[++n_unread_branch_items] = (n_waves > 0 ? wave_names[n_waves] : "")
  unread_branch_item_branch[n_unread_branch_items] = utok
  unread_branch_item_line[n_unread_branch_items] = trim($0)
}
# Records claim B of the current line under the key (repository, branch). A
# `→ owner/repo#N` arrow puts the claim in repo; a `→ #N` arrow puts it in "",
# the own repository of the plan. With no arrow, a `— <repo>:` prefix whose
# word is a lowercase repository name (`— billing:`, `— ewz-kus-contracts:`)
# puts the claim in that repository AND in "": the prefix alone does not tell
# a repository from a label (`— diagnostic:`). `— #1355:`, `— Domain:` and a
# backticked `` — `x.sh:89` `` are no repository names, so the claim reads in "".
# Both patterns admit only [A-Za-z0-9._-], so the key escapes `.` as `[.]` and
# item_repo() reads it as a regex that matches the name and nothing else.
function note_claim(b,   r, s) {
  if (match(s = unquoted($0), /→ [A-Za-z0-9._-]+\/[A-Za-z0-9._-]+#/)) r = substr(s, RSTART, RLENGTH - 1)
  else if (s !~ /→ #[0-9]/ && match(s, /— [a-z0-9][a-z0-9._-]*:/)) {
    r = substr(s, RSTART, RLENGTH - 1)
    claim_repo[""] = claim_key["" SUBSEP b] = 1
  }
  sub(/^(→ [^\/]*\/|— )/, "", r)
  gsub(/\./, "[.]", r)
  claim_repo[r] = claim_key[r SUBSEP b] = 1
}
# The repository a non-claim item names: a claim repository it names as a
# whole word; else "\001", a repository no claim names, where it holds an
# `owner/repo` token or a hyphenated word outside its branch tokens; else "".
function item_repo(s,   r) {
  gsub("(^|[^A-Za-z0-9_/-])(" PREFIXES ")/[^ \t,)`:]+", " ", s)
  for (r in claim_repo) if (r != "" && s ~ ("(^|[^A-Za-z0-9_-])" r "($|[^A-Za-z0-9_-])")) return r
  return (s ~ /[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+|[A-Za-z0-9]+(-[A-Za-z0-9]+)+/) ? "\001" : ""
}
# The longest wave name that still reads as a label, not prose. A JUDGEMENT, not
# a measurement: the longest legitimate name in the estate is `Offered first`
# (13), and the offender this exists to catch is a 53-character sentence, so the
# line sits well clear of both. Reported, never enforced — a name past it makes
# `long_wave_names`, and nothing refuses the plan.
# A CLAIM IS A LIST ITEM, and the anchor is what says so.
#
# This matched a backticked branch name ANYWHERE on a line, so a plan that
# merely CITED another plan branch under `## Branches` claimed it. Measured on
# the board 2026-08-23: two branches rendered twice, in two sections, wearing
# `claimed twice` — and /plot-dispatch would have fanned out a branch the plan
# does not own. Both second claims were dependency citations, written exactly as
# a `## Branches` section should write them.
#
# Rewording the citations was the old repair. That is a rule an author must
# remember in the one section where writing branch names is the entire point,
# and it had already been forgotten twice. Gates over rules: anchoring makes the
# parser UNABLE to read a citation as a claim.
#
# Licensed by a MEASUREMENT, not a preference. Swept across docs/plans/ on
# 2026-08-27: 259 lines under `## Branches` carry a backticked branch name and
# all 259 are anchored list items, so the stricter rule drops no real claim. The
# contract test re-runs that sweep differentially rather than pinning a total —
# the estate moves weekly, and an absolute number would fail a correct parser.
BEGIN { branch_claim_re = "^[ \t]*-[ \t]+`(" PREFIXES ")/[^`]+`"; LONG_WAVE_NAME_MAX = 40 }
FNR == 1 {
  if (NR > 1) emit_record()
  reset_state()
  cur_file = FILENAME
  if ($0 ~ /^---[ \t]*$/) { in_fm = 1; next }
}
in_fm {
  if ($0 ~ /^---[ \t]*$/) { in_fm = 0; next }
  lower = tolower($0)
  if (lower ~ /^status:/ && fm_status == "") fm_status = val_after_colon($0)
  else if (lower ~ /^phase:/ && fm_phase == "") fm_phase = val_after_colon($0)
  else if (lower ~ /^type:/ && fm_type == "") fm_type = val_after_colon($0)
  else if (lower ~ /^title:/ && fm_title == "") fm_title = val_after_colon($0)
  else if (lower ~ /^sprint:/ && fm_sprint == "") fm_sprint = val_after_colon($0)
  else if (lower ~ /^story:/ && fm_story == "") fm_story = reduce_story_link(val_after_colon($0))
  else if (lower ~ /^issue:/ && fm_issue == "") fm_issue = val_after_colon($0)
  else if (lower ~ /^ticket:/ && fm_ticket == "") fm_ticket = val_after_colon($0)
  else if (lower ~ /^assignee:/ && fm_assignee == "") fm_assignee = val_after_colon($0)
  else if (lower ~ /^review:/ && fm_review == "") fm_review = val_after_colon($0)
  else if (lower ~ /^impl:/ && fm_impl == "") fm_impl = val_after_colon($0)
  else if (lower ~ /^design:/ && fm_design == "") fm_design = val_after_colon($0)
  else if (lower ~ /^approved:/ && fm_approved == "") fm_approved = val_after_colon($0)
  else if (lower ~ /^released:/ && fm_released == "") fm_released = val_after_colon($0)
  else if (lower ~ /^delivered:/ && fm_delivered == "") fm_delivered = val_after_colon($0)
  else if (lower ~ /^started:/ && fm_started == "") fm_started = val_after_colon($0)
  # A scalar `changelog:` in front matter is one entry. A YAML list is NOT read
  # here: front matter in this repo is a flat key/value surface, and guessing a
  # list grammar the format never promised would invent a contract.
  else if (lower ~ /^changelog:/ && fm_changelog == "") fm_changelog = val_after_colon($0)
  else if (lower ~ /^rounds:/ && fm_rounds == "") fm_rounds = val_after_colon($0)
  next
}
# A fence marker is a line whose first non-space run is ``` or ~~~ (an info
# string like ```markdown may follow). The marker line itself is never content.
/^[ \t]*(```|~~~)/ { in_fence = !in_fence; next }
in_fence { next }
# Interior of multi-line HTML comments is non-content (template guidance
# blocks); single-line "<!-- ... -->" placeholders are unaffected.
#
# ONE exception, and it is deliberately keyed on a sentinel rather than on
# "comments that look like JSON": /plot:challenge-the-plan writes its state into
# the plan as `<!-- CHALLENGE-THE-PLAN-METADATA … END-… -->`, and the round it
# records is the only thing in there this parser reports. Everything else in the
# block (question history, category coverage) stays non-content — the script
# collects, the skill interprets.
in_comment {
  if (in_challenge && block_rounds == "" && $0 ~ /^[ \t]*"round"[ \t]*:[ \t]*[0-9]+/) {
    _r = $0
    sub(/^[ \t]*"round"[ \t]*:[ \t]*/, "", _r)
    sub(/[^0-9].*$/, "", _r)
    if (_r != "") block_rounds = _r + 0
  }
  if ($0 ~ /-->/) { in_comment = 0; in_challenge = 0 }
  next
}
# A comment opens only where the marker is SYNTAX. Inside inline code it is a
# literal being quoted, and the fence rules above have already consumed code
# blocks — so what reaches here is prose, minus its backticked spans.
#
# The cheap test guards the expensive one: /<!--/ on the raw line rejects the
# overwhelming majority, so mask_code runs once per line that actually carries a
# marker rather than twice per line of every plan. The masked verdict is decided
# INSIDE the rule so a line that turns out to be inline code simply falls
# through to the ordinary content rules below, carrying no state with it.
/<!--/ {
  _masked = mask_code($0)
  if (_masked ~ /<!--/ && _masked !~ /-->/) {
    in_comment = 1
    # A truncated block never closes; it simply runs to EOF as a comment, and
    # the round stays whatever was read before the truncation — absent if the
    # "round" line was itself lost. Nothing else in the record is affected.
    in_challenge = ($0 ~ /CHALLENGE-THE-PLAN-METADATA/) ? 1 : 0
    next
  }
}
# A fenced code block is illustration, never contract — the same standing rule
# comment interiors and repeated headings already follow. A plan that documents
# the plan format shows a `## Waves` or `## Branches` block inside a ``` fence,
# and those example headings must contribute no section, no branch and no PR.
#
# Measured need: waves-name-themselves shows its `## Waves` example in a fenced
# block whose `### Removed (Branch: bug/an-agent…)` headings are realistic. With
# no fence tracking the parser read them as real branches of the plan — and the
# same trick already fooled the OLD `## Branches` path (a fenced `## Branches`
# example won its first-heading-wins guard and hid the real section). Toggling on
# a fence fence-marker line closes both.
#
# First H1 is the title fallback (front matter title: still wins in emit).
/^#[ \t]/ && h1_title == "" { h1_title = trim(substr($0, 2)) }
/^## / {
  if ($0 ~ /^## Status/) section = "status"
  # THE HEADING WORD NO LONGER PICKS THE LAYOUT. `## Branches`, `## Waves` and
  # `## Slices` open ONE section, and which shape it holds is decided by the
  # first `### ` heading in it — see `slice_shape` below.
  #
  # THEY USED TO SELECT IT, AND THAT MADE THE RENAME UNSAFE. The two layouts are
  # genuinely different: the old one carries the branch on a LIST ITEM
  # (`- ` + backtick + `feature/x` + backtick + ` -> #72`), the new one carries it in the
  # heading (`### Name (Branch: feature/x, PR: #577)`). With the word choosing
  # the consumer, renaming a heading silently changed which grammar was applied.
  # Measured 2026-09-04 on `2026-08-14-parallel-agent-fleet.md`: renaming its
  # `## Branches` to `## Slices` took it from **6 branches to 0**, with no error
  # anywhere — the file still parsed, and simply held nothing.
  #
  # Deciding by shape makes the heading a NAME again. All three spellings read
  # either layout, so a plan can be renamed without being rewritten, and the 48
  # files still saying `## Branches` are safe to migrate a word at a time.
  #
  # First one wins, as before: a plan documenting the plan format quotes the
  # section in prose, and those later headings are illustration, not contract.
  else if ($0 ~ /^## Branches/ || $0 ~ /^## Waves/ || $0 ~ /^## Slices/) {
    section = slices_seen ? "" : "slices"
    slices_seen = 1
    slice_shape = ""
  }
  else if ($0 ~ /^## Approval/) section = "approval"
  # First `## Changelog` wins, for the same reason `## Branches` does: a plan
  # about the plan format quotes the section in prose, and the later heading is
  # illustration rather than contract.
  else if ($0 ~ /^## Changelog/) { section = changelog_seen ? "" : "changelog"; changelog_seen = 1 }
  else section = ""
  next
}
section == "status" {
  lower = tolower($0)
  if (lower ~ /^[ \t]*[-*]?[ \t]*\**state[:*]/ && canon_state == "") canon_state = val_after_colon($0)
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**phase[:*]/ && canon_phase == "") canon_phase = val_after_colon($0)
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**type[:*]/ && canon_type == "") canon_type = val_after_colon($0)
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**sprint[:*]/ && canon_sprint == "") canon_sprint = val_after_colon($0)
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**story[:*]/ && canon_story == "") canon_story = reduce_story_link(val_after_colon($0))
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**issue[:*]/ && canon_issue == "") canon_issue = val_after_colon($0)
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**review[:*]/ && canon_review == "") canon_review = val_after_colon($0)
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**impl[:*]/ && canon_impl == "") canon_impl = val_after_colon($0)
  # Its own slot, not `canon_assignee`: the `## Approval` line outranks this one
  # in `emit_record`, whichever section comes first.
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**assignee[:*]/ && status_assignee == "") status_assignee = strip_placeholder(val_after_colon($0))
  # EACH TAKES THE FIRST LINE THAT CARRIES A VALUE, NOT THE FIRST LINE.
  #
  # A plan may hold both a record and an unfilled placeholder for the same
  # field, on either side of each other. Seven plans here write the placeholder
  # as a per-line comment —
  #
  #     - **Delivered:** <!-- YYYY-MM-DD -->
  #
  # — beside a real `- **Delivered:** 2026-09-01`. `strip_placeholder` used to
  # run in `emit_record`, AFTER first-wins had already chosen: the placeholder
  # claimed the slot, was emptied a moment later, and the record it beat was
  # gone. Whether a plan parsed correctly then depended on which line came
  # first, and `append_delivered_line` decides that by where a `<!--` happens
  # to stop its scan.
  #
  # A DELIVERED PLAN THAT READS `delivered_raw: ""` IS INVISIBLE TO THE SCAN,
  # which reads its rolling window from that field — the same failure the
  # comment-block fix addressed, reached by a different road. Measured
  # 2026-09-01 on `a-machine-is-an-instance`: parsed correctly, but only
  # because its record sat two lines above its placeholder.
  #
  # `started` never had this bug because it is a list and had to filter at
  # capture to avoid storing empties. These four are scalars, and now do the
  # same: a placeholder no longer counts as a value, so ORDER STOPS MATTERING.
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**design[:*]/ && canon_design == "") canon_design = strip_placeholder(val_after_colon($0))
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**spike approved[:*]/ && canon_spike_approved == "") canon_spike_approved = strip_placeholder(val_after_colon($0))
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**tracer[:*]/ && canon_tracer == "") canon_tracer = strip_placeholder(val_after_colon($0))
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**rounds[:*]/ && canon_rounds == "") canon_rounds = val_after_colon($0)
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**approved[:*]/ && canon_approved == "") canon_approved = strip_placeholder(val_after_colon($0))
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**released[:*]/ && canon_released == "") canon_released = strip_placeholder(val_after_colon($0))
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**delivered[:*]/ && canon_delivered == "") canon_delivered = strip_placeholder(val_after_colon($0))
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**verified[:*]/ && canon_verified == "") canon_verified = strip_placeholder(val_after_colon($0))
  else if (lower ~ /^[ \t]*[-*]?[ \t]*\**started[:*]/) {
    _s = strip_placeholder(val_after_colon($0))
    if (_s != "") started[++n_started] = _s
  }
  next
}
section == "approval" {
  lower = tolower($0)
  if (lower ~ /^[ \t]*[-*]?[ \t]*\**assignee[:*]/ && canon_assignee == "") canon_assignee = val_after_colon($0)
  next
}
# `## Changelog` — the release-note entries. One entry per bullet, wrapped
# continuation lines folded into the entry they belong to.
#
# A bullet opens an entry. An indented non-bullet line continues the open one.
# A blank line or a line at column zero closes it: the flush-left prose that 8
# plans use for a "Board impact:" note is a remark to a reviewer, not a release
# note, so it ends the entry rather than joining it.
section == "changelog" {
  # A line that is nothing but an HTML comment is not content, at any
  # indentation. Multi-line comments are already swallowed upstream; an INDENTED
  # single-liner would otherwise land in the continuation branch below and paste
  # its own markup into the entry above it.
  if ($0 ~ /^[ \t]*<!--.*-->[ \t]*$/) next
  # An INDENTED bullet is a sub-point of the entry above, not a release note of
  # its own, so it continues rather than opens. No changelog in the repo nests
  # today; the rule is here because the alternative silently promotes a
  # sub-point to a headline the moment one does.
  if (cl_open && $0 ~ /^[ \t]+[-*][ \t]/) {
    _n = $0
    sub(/^[ \t]*[-*][ \t]+/, "", _n)
    changelog[n_changelog] = changelog[n_changelog] " " trim(_n)
    next
  }
  if ($0 ~ /^[ \t]*[-*][ \t]/) {
    _e = $0
    sub(/^[ \t]*[-*][ \t]+/, "", _e)
    _e = strip_placeholder(trim(_e))
    if (_e != "") { changelog[++n_changelog] = _e; cl_open = 1 }
    else cl_open = 0   # an unfilled bullet opens nothing to continue
    next
  }
  if (cl_open && $0 ~ /^[ \t]+[^ \t]/) {
    changelog[n_changelog] = changelog[n_changelog] " " trim($0)
    next
  }
  # Blank line, or prose at column zero: whatever entry was open is finished.
  # The flag matters — without it a continuation-shaped line after a break would
  # glue itself onto an entry it never belonged to.
  cl_open = 0
  next
}
# WHICH SHAPE THIS SECTION HOLDS, decided by ANY heading in it that names a
# branch — not by the first heading alone.
#
# `(Branch:` IS THE MARKER, and it is the only reliable one. A heading carrying
# it is the new shape by construction — that parenthetical is where the new
# layout puts the branch. Headings without it are the old shape, whose headings
# are bare names (`### Tracer`) and whose branches ride list items below.
#
# THE FIRST HEADING IS NOT THE DECIDER, and a latch on it loses work. Measured
# 2026-09-28 over 357 plans: 56 sections open with a narrative heading, and in 2
# of them a branched heading sits below it, so the section routed to the list
# consumer and 5 declared slices were read as none. `slice_shape` therefore
# stays `""` until a BRANCHED heading appears, wherever it sits.
#
# A SECTION WITH NO BRANCHED `### ` AT ALL is the old shape, and must be: a plan
# written before subheadings existed is one unnamed wave of list items, which is
# exactly what the old consumer produces — 54 of those 56 plans. `""` routes
# there, so the absent latch and the old answer are one behaviour.
section == "slices" && $0 ~ /^###[ \t]/ && slice_shape == "" {
  if (index($0, "(Branch:") > 0) slice_shape = "heading"
}

section == "slices" && slice_shape != "heading" {
  # `### <name>` opens a wave. Branches before any subheading belong to an
  # unnamed wave, so a pre-wave plan parses as exactly one wave.
  if ($0 ~ /^###[ \t]/) {
    wave_names[++n_waves] = trim(substr($0, 4))
    note_branch_heading()
    next
  }
  read_notes()
  # ONE LIST ITEM, AT MOST ONE CLAIM — an `if`, not the `while` this was.
  #
  # The old loop walked the line taking every backticked name on it, which is
  # exactly how a citation became a second claim. Anchoring makes a second match
  # impossible by construction, so the loop is gone rather than left as dead
  # scaffolding that reads like several claims per item are still expected.
  #
  # The match now spans `- ` and the backticks, so the name is cut from the
  # first backtick rather than from RSTART: RSTART lands on the indent.
  if (match($0, branch_claim_re)) {
    claim = substr($0, RSTART, RLENGTH)
    b = substr(claim, index(claim, "`") + 1)
    sub(/`$/, "", b)
    branches[++n_branches] = b
    note_claim(b)
    if (n_waves == 0) { wave_names[++n_waves] = "" }
    wave_of[n_branches] = n_waves; ++wave_count[n_waves]
    keep_branch(n_branches, b, 0)
  } else {
    record_unread_branch_item()
  }
  extract_prs($0)
  next
}
# `## Waves` — the new spelling. The `### ` heading carries the meta (which
# branch, which PR) and the line below is prose. This is the inverse of
# `## Branches`, where the branch rides the list line: here the branch comes
# from the HEADING, so a backticked name in a description cannot be mistaken for
# a branch — the defect the old shape invited is structurally impossible.
#
# The emitted arrays (branches, prs, waves) must be byte-identical to what the
# old shape produces for the same plan. So this shares every accumulation
# variable with the branches handler above; only the EXTRACTION differs.
section == "slices" && slice_shape == "heading" {
  # A `### ` heading carries meta, as before. Below it, ONE line is no longer
  # prose-only: a list item that is a LIST CLAIM (branch_claim_re, the same
  # anchor the old shape uses) and names the branch this heading just claimed
  # is read for its `→ #N` and its annotations — see below. Every other line,
  # including a list item naming a DIFFERENT branch, stays prose.
  if ($0 ~ /^###[ \t]/) {
    # A heading opens a wave whose NAME is the heading text with the
    # `(Branch: …, PR: …)` parenthetical and any trailing annotation stripped, so
    # `### Removed (Branch: bug/foo, PR: #300)` names the wave `Removed` — exactly
    # what the old shape (bare `### Removed`) produced, which is what keeps the two
    # spellings byte-identical.
    wname = trim(substr($0, 4))
    # Drop a trailing HTML comment (claimed/deferred ride the heading line now).
    sub(/[ \t]*<!--.*$/, "", wname)
    # Drop the `(Branch: …)` meta parenthetical. Anchored to `(Branch:` so a
    # parenthetical in a genuine wave name — none exist, but the grammar must not
    # assume it — is not eaten unless it is the meta block.
    sub(/[ \t]*\(Branch:.*$/, "", wname)
    wname = trim(wname)
    wave_names[++n_waves] = wname
    note_branch_heading()

    # Annotations bind to the line carrying the branch name, which is the heading.
    read_notes()

    # The branch this heading just claimed, so a list item below can be
    # matched against it. "" until a branch is read below, so a heading with
    # no readable branch claims nothing for any list item that follows.
    heading_branch = ""; heading_branch_n = 0; heading_pr = ""

    # The branch is the `Branch:` value, matched against the known prefixes exactly
    # as the old shape matched the backticked name. Written unquoted in the heading
    # (`Branch: bug/foo`), so the match is on a bare token, not on backticks. A
    # heading with no readable branch still opened a wave above — so a `## Waves`
    # section is never silently empty, which is the failure this plan refuses: a
    # consumer sees a wave it could not extract a branch from, not an absence.
    #
    # THE VALUE MAY BE BACKTICKED. `(Branch: \`bug/foo\`)` is unambiguous, and a
    # backtick between `Branch:` and the prefix made the anchored match fail, so
    # the heading opened a wave and yielded nothing. The backticks are optional on
    # both sides and stripped from the name. Measured 2026-09-28 over 357 plans:
    # 2 records change, 355 byte-identical.
    if (match($0, "Branch:[ \t]*`?(" PREFIXES ")/[^ \t,)`]+`?")) {
      b = substr($0, RSTART, RLENGTH)
      sub(/^Branch:[ \t]*/, "", b)
      gsub(/`/, "", b)
      branches[++n_branches] = b
      note_claim(b)
      wave_of[n_branches] = n_waves; ++wave_count[n_waves]
      keep_branch(n_branches, b, 0)
      heading_branch = b; heading_branch_n = n_branches
    }

    # The PR is the `PR: #NNN` value in the heading. Absent PR: contributes
    # nothing — not "", not 0 — the same rule `Issue:` follows. Only a heading
    # that carries the field adds to prs.
    if (match($0, /PR:[ \t]*#[0-9]+/)) {
      p = substr($0, RSTART, RLENGTH)
      sub(/^.*#/, "", p)
      prs[++n_prs] = heading_pr = p; if ($0 ~ /<!--[ \t]*(deferred|moved)[ \t]*(:|-->)/) dprs[++n_dprs] = p
    }
    next
  }

  # A LIST CLAIM below the heading — same anchor as the old shape
  # (`branch_claim_re`), so a backticked name in prose stays unread exactly as
  # it always has. Only a line that IS the claim form is even considered.
  if (match($0, branch_claim_re)) {
    claim = substr($0, RSTART, RLENGTH)
    item_branch = substr(claim, index(claim, "`") + 1)
    sub(/`$/, "", item_branch)
    if (heading_branch != "" && item_branch == heading_branch) {
      # Names the branch the heading above already claimed: its `→ #N` and its
      # annotations belong to that branch. read_notes() reads $0 (this line), so
      # a list item marker is read IN ADDITION TO a heading marker, never
      # instead of it — the overlay=1 arm of keep_branch then leaves a field
      # this line does not carry (a deferral reason written on the `### `
      # line, say) exactly as the heading already stored it.
      # Deferral is decided per BRANCH once both lines are read: a deferral on
      # either line files the PR of the heading and the PRs of this line as deferred.
      was_deferred = deferred_of[heading_branch_n]
      note_claim(item_branch)
      read_notes()
      keep_branch(heading_branch_n, heading_branch, 1)
      if (was_deferred != "true" && deferred_of[heading_branch_n] == "true" && heading_pr != "") dprs[++n_dprs] = heading_pr
      extract_prs($0, deferred_of[heading_branch_n] == "true")
    } else {
      # Names a branch no heading in this wave claims (or there is no current
      # heading branch at all) — the parser cannot attribute it, so it is
      # reported rather than silently dropped and never read as a second claim.
      unread_heading_item_wave[++n_unread_heading_items] = wave_names[n_waves]; unread_heading_item_branch[n_unread_heading_items] = item_branch
    }
  } else {
    # Not a claim at all — a non-claim item in a `## Waves` section can still
    # name a branch in prose, exactly as a list item in the old shape can.
    record_unread_branch_item()
  }
  next
}
END { if (NR > 0) emit_record() }
' "${files[@]}"
