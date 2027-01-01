#!/usr/bin/env bash
# Plot helper: adoption probe — what is this repo like?
# Usage: plot-detect-repo.sh
# Output: one JSON object describing the repo, for /plot-init to PROPOSE
#         settings from rather than interviewing the user about facts that
#         are already visible.
#
# STRICTLY READ-ONLY. This is the first thing a stranger runs in their own
# repo, so it must not create, modify, or delete anything — not even a
# directory. It also must not fail on a bare repo: an empty answer is a
# finding ("no ticket scheme"), never an error.
#
# Detection is DELIBERATELY CONSERVATIVE. Every field is a proposal a human
# confirms, so a wrong guess costs one correction — but a guess dressed up as
# a fact costs trust. Where the signal is ambiguous the field is left empty
# and /plot-init asks.
#
# Fields:
#   git_host          github | bitbucket | "" (from origin's URL, else `PLOT_HOST` where origin names no host)
#   default_branch    from origin/HEAD, else the current branch, else "" — the
#                     LOCAL reading, unchanged
#   host_default_branch what the host calls its default branch, asked through
#                     `plot-host.sh default-branch`; "" where it was not asked
#                     or could not answer
#   host_default_branch_status ok | unknown — `unknown` where there is no
#                     git_host, no adapter, or the adapter failed. The field
#                     above means nothing unless this reads `ok`. THE TWO ARE
#                     REPORTED AND NEVER COMPARED: `/plot-init` decides what a
#                     disagreement implies
#   dod_candidates    package.json script names that look like quality gates
#   ticket_prefix     the most frequent prefix in the sample, e.g. QUACDS; ""
#                     if none was seen at all
#   ticket_prefix_count how many subjects carried it
#   subjects_read     how many subjects the two counts above were read from
#   branch_ticket_prefix the most frequent prefix in branch names (local and
#                     remote-tracking), e.g. QUACDS; "" if none was seen
#   branch_ticket_prefix_count how many distinct branch names carried it
#   branches_read     how many distinct branch names were read
#   commit_style_counts {"colon":n,"dash":n,"conventional":n} — how many
#                     subjects match each notation
#   existing_systems  planning/doc dirs already present (never judged, only listed)
#   hub_docs          CLAUDE.md and/or AGENTS.md, comma-separated; "" if neither
#   has_plot_config   true when a hub already carries a `## Plot Config`
#   has_settings      true when .claude/settings.json exists
#   jenkins_host      the Jenkins host a tracked doc names, e.g.
#                     jenkins-ci-webbloqs.internal.example.dev; "" when no
#                     doc names one. The SLUG half of `Jenkins instance` —
#                     the job path is not in any file and is asked.
#   german_words      how many German words the hub docs' sample carried; 0
#                     when there was no doc to sample
#
# IT REPORTS COUNTS AND NEVER THE ANSWER THEY IMPLY. `commit_style`,
# `language_hint` and a thresholded `ticket_prefix` were all decisions living
# here — *two matching subjects make a style*, *three German words make a German
# repository* — and no test could reach one. They are `proposeStack`'s now, in
# `packages/domain/src/rules/stack.ts`, reached through
# `board/plot-propose-stack.mjs`. This file measures; the rule judges.
set -uo pipefail

j() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }

# The most frequent QUACDS-style prefix in a newline list of text, and how
# many LINES carried it — one `count prefix` pair on stdout, empty if none.
# Every match on a line counts, each prefix once per line: `UTF-8 … QUACDS-12`
# counts UTF and QUACDS, and a line naming QUACDS twice counts it once. `\b`
# rejects a match starting mid-token, and a prefix longer than 10 characters
# is dropped. No awk here uses an interval: mawk 1.3.4 matches nothing with one.
top_prefix() { grep -noE '\b[A-Z][A-Z0-9]+-[0-9]+' | awk -F'[:-]' 'length($2) <= 10 && !seen[$1 FS $2]++ { n[$2]++ } END { for (p in n) print n[p], p }' | sort -rn | head -1; }

git rev-parse --git-dir >/dev/null 2>&1 || { echo '{"error":"not a git repository"}'; exit 1; }

# --- git host -----------------------------------------------------------
host=""; named=""
url=$(git remote get-url origin 2>/dev/null || true)
# Anchored to the host position: `*bitbucket.*` matched
# git.mybitbucket.internal.example.com, and `*github.com*` matched
# https://evil.com/notgithub.com.evil/x.git. A detector that calls itself
# conservative must not guess from a substring.
#
# Bitbucket Cloud serves Git over SSH from `ssh.bitbucket.org` from
# 2026-11-12 (`bitbucket.org` before), and from `altssh.bitbucket.org` on
# port 443 where port 22 is blocked. Both are listed by exact name. `git remote
# get-url` also reports the new host for a user whose global `insteadOf` rule
# rewrites the old one.
case "$url" in
  git@github.com:*|https://github.com/*|ssh://git@github.com/*)       host=github ;;
  git@bitbucket.org:*|https://bitbucket.org/*|ssh://git@bitbucket.org/*|git@ssh.bitbucket.org:*|ssh://git@ssh.bitbucket.org/*|ssh://git@ssh.bitbucket.org:*/*|ssh://git@altssh.bitbucket.org/*|ssh://git@altssh.bitbucket.org:*/*) host=bitbucket ;;
  file://*) ;;
  *://*|*:*) named=1 ;;
esac
# `PLOT_HOST` fills `git_host` only where origin names no host: a local path, a
# `file://` URL or no origin. A URL that names a host keeps deciding.
[ -n "$host$named" ] || case "${PLOT_HOST:-}" in github|bitbucket) host="$PLOT_HOST" ;; esac

# --- default branch -----------------------------------------------------
# TWO READINGS OF ONE FACT, REPORTED SIDE BY SIDE AND NEVER COMPARED.
#
# `default_branch` is the LOCAL reading and keeps the meaning and the value it
# has always had. `origin/HEAD` is a cache written at clone time: a default
# branch changed afterwards does not update it, and nothing in git notices.
# Reported 2026-09-24 — a clone whose GitHub default had moved to `develop` kept
# `origin/HEAD → main`, `/plot-init` wrote no key, and the board then read plans
# from `origin/main` and showed one untitled group listing `develop` as a branch.
#
# `host_default_branch` is what the HOST calls its default, asked through the
# adapter. Both are kept because the proposal must name both answers; replacing
# the local one with the host's would destroy the evidence for the disagreement
# it exists to report.
#
# IT REPORTS BOTH AND COMPARES NEITHER. There is deliberately no
# `default_branch_stale`, no `agree` and no proposed key: that is the second
# answer the 2026-09-08 split removed from this file, and `/plot-init` is where
# the comparison belongs.
def_branch=$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##')
[ -n "$def_branch" ] || def_branch=$(git branch --show-current 2>/dev/null || true)

# `host_default_branch_status` IS A TWO-STATE ENUM AND THE FIELD BESIDE IT IS
# ONLY MEANINGFUL WHEN IT READS `ok`. An unasked host is `unknown` — never
# `main`, never `""` read as agreement — which is the direction
# `plot-board-probe.sh` already takes with `auth`: *"Report that we cannot tell,
# never that it is fine."* Silence here would read as confirmation, and nobody
# investigates a green light.
#
# THE EXIT CODE DECIDES, NOT THE EMPTINESS OF STDOUT. The adapter prints an
# empty line and exits 0 where neither the host nor the cache can answer, and it
# exits 3 for a `bb` that cannot do `--json`; a reader testing stdout alone reads
# the first as an answer. Both are checked, in that order.
#
# NO HOST MEANS NO QUESTION. Without `git_host` the adapter would guess `github`
# and say so on stderr (`plot-host.sh` "no 'Git host' key and no remote names
# one"), so a repository with no remote would get a GitHub lookup it never asked
# for. `unknown` is the honest answer there.
#
# ONE CALL, ONCE, AT ADOPTION. This runs when a stranger adopts Plot, not on the
# board's hot path — `board.ts:738` avoids this op deliberately and that stays
# true.
host_def_branch=""
host_def_status="unknown"
if [ -n "$host" ]; then
  _host_sh="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/plot-host.sh"
  # A missing adapter fails `bash` and leaves the status `unknown`.
  if _hb=$(bash "$_host_sh" default-branch 2>/dev/null) && [ -n "$_hb" ]; then
    host_def_branch="$_hb"
    host_def_status="ok"
  fi
fi

# --- which bb answers ---------------------------------------------------
# Read on a Bitbucket repository only, where `plot-host.sh` needs Quatico's
# `bb`. `bb_version_line` is the first line of `command bb --version`, ANSI
# stripped as `bb_strip_ansi` does, and empty where no `bb` answers; a version
# call sends no request. `bb_paths` is every `bb` on PATH in order, and
# `bb_brew_prefix` is `brew --prefix`, empty where no `brew` answers. Which
# `bb` that is, and whether one shadows Homebrew's, is `proposeBbCli`'s answer.
if [ "$host" = bitbucket ]; then
  bb_version_line=$(command bb --version 2>/dev/null | LC_ALL=C sed $'s/\033\\[[0-9;]*[A-Za-z]//g' | head -1)
  bb_paths=$(type -ap bb 2>/dev/null | sed 's/\\/\\\\/g; s/"/\\"/g; s/.*/"&"/' | paste -sd, -)
  bb_brew_prefix=$(brew --prefix 2>/dev/null)
fi

# --- Definition-of-Done candidates --------------------------------------
# Only names that are recognisably quality gates. A repo's own `deploy` or
# `start` script is not a DoD check, and offering it as one teaches the user
# to distrust the whole proposal.
dod="[]"
if [ -f package.json ] && command -v python3 >/dev/null 2>&1; then
  dod=$(python3 - <<'PY' 2>/dev/null || echo '[]'
import json
GATES = ('test', 'lint', 'typecheck', 'check', 'build', 'dist', 'e2e', 'verify', 'validate')
import glob
found = set()
# A workspace root often has no gates of its own — the packages do. Reading
# only the root reports "no quality gates" for a monorepo, which is exactly
# the answer the one question /plot-init insists on must not get wrong.
for f in ['package.json'] + sorted(glob.glob('packages/*/package.json'))[:20]:
    try:
        scripts = json.load(open(f)).get('scripts', {}) or {}
    except Exception:
        continue
    found |= {k for k in scripts if any(k == g or k.startswith(g + ':') for g in GATES)}
print(json.dumps(sorted(found)))
PY
)
fi

# --- ticket scheme ------------------------------------------------------
# The most frequent prefix and how often it occurred, both reported raw.
# Whether one occurrence is a scheme is `proposeTicket`'s decision, and it used
# to be an `awk '$1 >= 2'` here.
subjects=$(git log --format=%s -80 2>/dev/null)
read -r ticket_count ticket <<<"$(printf '%s\n' "$subjects" | top_prefix)"
subjects_read=$(printf '%s\n' "$subjects" | grep -c . || true)

# --- ticket prefix in branch names ---------------------------------------
# THE SAME READING, A DIFFERENT POPULATION. `ticket_prefix` above samples
# commit SUBJECTS; a repository that already declares `Tracker: plot` (or no
# `Tracker` at all) and still runs Jira is more reliably seen in its BRANCH
# names than in its commits, which a Bitbucket squash-merge habit can leave
# ticket-free. A local branch and its `origin/` copy are ONE name: the remote
# part is stripped, `HEAD` dropped, and each name counted once.
branch_names=$(git for-each-ref --format='%(refname)' refs/heads/ refs/remotes/ 2>/dev/null | sed -E 's#^refs/(heads|remotes/[^/]+)/##' | grep -vx HEAD | sort -u)
read -r branch_ticket_count branch_ticket <<<"$(printf '%s\n' "$branch_names" | top_prefix)"

# --- commit style -------------------------------------------------------
# Reviewer agents check commit subjects, so an adopted agent aligned to the
# wrong notation flags correct commits as violations. THE THREE COUNTS ARE
# REPORTED AND THE WINNER IS NOT: which one wins, and whether any clears the
# bar, is `proposeCommitStyle`'s decision.
subjects=$(git log --format=%s -30 2>/dev/null | grep -v '^Merge ' || true)
n_colon=$(printf '%s\n' "$subjects" | grep -cE '^[A-Zar]{1,2}:[ ]' || true)
n_dash=$(printf '%s\n' "$subjects" | grep -cE '^[A-Zar]{1,2} - ' || true)
n_conv=$(printf '%s\n' "$subjects" | grep -cE '^(feat|fix|chore|docs|refactor|test|style|perf|build|ci)(\([^)]*\))?!?: ' || true)

# --- existing planning systems ------------------------------------------
# Listed, never judged. Adoption is additive: what is here already stays, and
# the human decides what it means.
systems=""
for d in docs/plans docs/stories docs/sprints docs/sessionlogs docs/superpowers \
         .agency .agents .omc .claude/plans; do
  [ -d "$d" ] && systems="${systems:+$systems,}$d"
done

# --- hub docs and existing config ---------------------------------------
hubs=""
has_cfg=false
for f in CLAUDE.md AGENTS.md; do
  [ -f "$f" ] || continue
  hubs="${hubs:+$hubs,}$f"
  grep -q '^## Plot Config' "$f" 2>/dev/null && has_cfg=true
done
has_settings=false
[ -f .claude/settings.json ] && has_settings=true

# --- the Jenkins instance a doc names ------------------------------------
# WHICH Jenkins, read from what the repository already writes down. A
# `Jenkinsfile` says *Jenkins builds this* without saying *which Jenkins*, and
# the connector refuses without the instance — so this looks for the host a doc
# already carries and reports it as a reading, never as a key.
#
# IT REPORTS THE HOST AND NOTHING ELSE. The `Jenkins instance` value is
# `<slug>/<job/path>`, and the container path is a fact about the Jenkins job
# tree that no file in the repository states — reading it would need
# credentials adoption does not have. So the path is asked and this measures
# only the half that can be measured, which is the split adoption already makes
# for Jira's base URL.
#
# BOUNDED BY GIT, never a tree walk, for the reason the Jenkinsfile search is:
# `git ls-files` sees only tracked files, so a hostname inside `node_modules`
# or an unstaged fixture cannot answer for the repository.
#
# THE CORPUS IS FOUR NAMED FILES, not every markdown in the tree, and that is
# a measurement rather than a preference. A README, a hub doc and a Jenkinsfile
# are the repository DESCRIBING ITSELF; every other markdown quotes hostnames
# as evidence. Measured 2026-09-09 on this repository: a corpus of `*.md`
# reported `jenkins.example.com` for Plot itself, read out
# of a plan file that cites the host as another repository's example. Plot runs
# no Jenkins. A proposal built from that reading configures the connector to
# ask a stranger's server, which answers `NOT reachable` — indistinguishable,
# to a reader, from a Jenkins that is down.
#
# BOUNDED BY GIT, never a tree walk, for the reason the Jenkinsfile search is:
# `git ls-files` sees only tracked files, so a hostname inside `node_modules`
# or an unstaged fixture cannot answer for the repository.
# Every occurrence, most frequent first: a doc naming two hosts is reporting
# the one it repeats. `-o` so a line carrying two counts twice.
jenkins_host=$(git ls-files -z -- \
    'README*' 'CLAUDE.md' 'AGENTS.md' 'Jenkinsfile*' 2>/dev/null \
  | xargs -0 grep -hoiE '\b[a-z0-9._-]*jenkins[a-z0-9._-]*\.[a-z0-9-]+\.[a-z]{2,}\b' 2>/dev/null \
  | tr '[:upper:]' '[:lower:]' \
  | sort | uniq -c | sort -rn | head -1 \
  | awk '{print $2}')

# --- the CI signals the tree carries ------------------------------------
# WHICH CI systems left evidence, and NOTHING about what that implies. The
# shape is `plot-board-probe.sh`'s `ci_signals` deliberately: two collectors
# reporting the same reading under two shapes is how the two drift, and that
# probe already had this field when this one was specified against it.
#
# IT REPORTS TWO BOOLEANS AND NEVER A SYSTEM. `proposeCi` counts how many
# signals are present — one proposes, two ask, none is silent — so a collector
# emitting `"jenkins"` would be making the judgement the domain owns, and a
# third CI system would then need an edit here AND in the rule. Signals keep
# that to one place, which is the property `rules/stack.ts:495` states.
#
# BOUNDED BY GIT, for the reason the two searches above are: `git ls-files`
# sees only tracked files, so a `Jenkinsfile` fixture inside `node_modules` or
# an unstaged experiment cannot answer for the repository.
#
# THE JENKINSFILE SEARCH IS NOT ROOT-ONLY, and that is a measurement. The
# stack this was written for keeps three of them at
# `.build/pipelines/<project>/<pipeline>/Jenkinsfile` — none of the paths
# reasoned from convention, root included. A root-only probe reads that
# repository as having no CI at all.
jenkinsfile=false
gh_workflows=false
git ls-files -z -- '*Jenkinsfile' '*Jenkinsfile.*' 'Jenkinsfile*' 2>/dev/null \
  | grep -qz . && jenkinsfile=true
# A directory with no workflow file in it is not a signal: `.github/workflows`
# survives in repositories whose workflows were deleted.
git ls-files -z -- '.github/workflows/*.yml' '.github/workflows/*.yaml' 2>/dev/null \
  | grep -qz . && gh_workflows=true

# --- language sample ----------------------------------------------------
# How many German words the hub docs carry, and nothing about what that means.
# `proposeLanguage` decides, and it reads `hub_docs` too: no doc at all is a
# reading nobody took, which is not the same answer as English.
de=0
if [ -n "$hubs" ]; then
  sample=$(cat CLAUDE.md AGENTS.md 2>/dev/null | head -200)
  # -o so every occurrence counts; grep -c counts matching LINES, which
  # scores a whole German paragraph on one line as 1.
  de=$(printf '%s' "$sample" | grep -oiE '\b(und|nicht|werden|muss|sollte|kann|dieser|diese)\b' | wc -l | tr -d ' ')
fi

cat <<JSON
{
  "git_host": "$(j "$host")",
  "default_branch": "$(j "$def_branch")",
  "host_default_branch": "$(j "$host_def_branch")",
  "host_default_branch_status": "$(j "$host_def_status")",
  "dod_candidates": $dod,
  "ticket_prefix": "$(j "$ticket")",
  "ticket_prefix_count": ${ticket_count:-0},
  "subjects_read": ${subjects_read:-0},
  "branch_ticket_prefix": "$(j "$branch_ticket")",
  "branch_ticket_prefix_count": ${branch_ticket_count:-0},
  "branches_read": $(printf '%s\n' "$branch_names" | grep -c . || true),
  "commit_style_counts": {"colon": ${n_colon:-0}, "dash": ${n_dash:-0}, "conventional": ${n_conv:-0}},
  "existing_systems": "$(j "$systems")",
  "hub_docs": "$(j "$hubs")",
  "has_plot_config": $has_cfg,
  "has_settings": $has_settings,
  "jenkins_host": "$(j "$jenkins_host")",
  "ci_signals": {"jenkinsfile": $jenkinsfile, "gh_workflows": $gh_workflows},
  "german_words": ${de:-0},
  "bb_version_line": "$(j "${bb_version_line:-}")",
  "bb_paths": [${bb_paths:-}],
  "bb_brew_prefix": "$(j "${bb_brew_prefix:-}")"
}
JSON
