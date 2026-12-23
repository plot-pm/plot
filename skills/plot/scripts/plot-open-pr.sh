#!/usr/bin/env bash
# The mechanical half of opening a slice's pull request: take the readings, ask
# the domain what to open, then open exactly that.
#
#   plot-open-pr.sh [<branch>] [--draft] [--dry-run] [--base <branch>] [--reason <text>]
#
# A BRANCH NO PLAN NAMES opens only under the `infra/` entry of `Branch
# prefixes` and only with `--reason`: a configuration change has no plan, and
# the reason becomes its title and body. `openSlicePr` decides it.
#
# THE ACTION THAT HAD NO CONTROLLER. Measured 2026-09-08 against the nine
# endpoints the board exposes: four lifecycle actions were performed by hand
# that afternoon and each had a controller nobody called — and the fifth,
# opening a PR, had none to skip. Three were opened with `gh pr create`. The
# sprint before, fifteen branches carried finished work nobody could see,
# because no PR was raised at all.
#
# THE DOMAIN DECIDES, THIS PERFORMS. `openSlicePr` names four refusals and this
# script states none of its own about the slice: it measures, asks, and calls
# `plot-host.sh pr-create` with the title and body it was handed.
#
# THE TITLE COMES FROM THE PLAN, NOT FROM `git log -1`. A slice's identity is
# the plan title and the wave heading the plan names it under, and the title is
# `<plan title>: <wave heading>`; its last commit subject is whatever
# the agent happened to finish with, and on this estate that is routinely
# `plot: build the board artifact`. Measured 2026-09-09 while this branch was
# being written: a PR opened for it by hand took the title
# `the rule that decides a slice's PR` from the last commit — a sentence about
# one file, on a branch whose slice is about the action.
#
# IT NAMES A BRANCH CARRYING NO WORK AND OPENS IT ANYWAY. `a-merged-pr-carried-work`
# measured 60 merged PRs: seven carried nothing and only two were the defect,
# the other five being lifecycle PRs and claim PRs whose slice finished under a
# different PR. So the notice is a question in the body and never a refusal.
#
# ONE HOST CALL AND NO OTHERS. `pr-create` is `plot-host.sh`'s, which is the ONE
# place that talks to the host CLI — `scripts/check-host-cli-callers.sh` is the
# gate, and this script never names `gh` or `bb`.
set -uo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$script_dir/plot-tmp.sh"
bundle="$script_dir/board/plot-slice-pr.mjs"
lookup="$script_dir/board/plot-plan-for-branch.mjs"

usage() {
  echo "usage: plot-open-pr.sh [<branch>] [--draft] [--dry-run] [--base <branch>] [--reason <text>]" >&2
}

# EVERY BUNDLE IS TRACKED IN GIT, so this refusal fires on a broken installation
# and never on a normal run — which is where naming the build command is right.
for need in "$bundle" "$lookup"; do
  [ -f "$need" ] \
    || { echo "plot-open-pr: cannot find $need — run 'pnpm build:board'." >&2; exit 1; }
done

branch=""
base=""
reason=""
draft=0
dry_run=0
while [ $# -gt 0 ]; do
  case "$1" in
    --draft) draft=1; shift ;;
    --dry-run) dry_run=1; shift ;;
    --base) base="${2:-}"; shift 2 ;;
    --reason) reason="${2:-}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    -*) usage; exit 2 ;;
    *) branch="$1"; shift ;;
  esac
done

git rev-parse --git-dir >/dev/null 2>&1 \
  || { echo "plot-open-pr: not a git repository" >&2; exit 1; }

[ -n "$branch" ] || branch=$(git branch --show-current 2>/dev/null || true)
[ -n "$branch" ] \
  || { echo "plot-open-pr: no branch given and HEAD is detached — name the branch" >&2; exit 1; }

repo_root="$(git rev-parse --show-toplevel)"

# WHICH PLAN NAMES THIS BRANCH, AND UNDER WHICH HEADING. `board/plot-plan-for-branch.mjs`
# answers both — the plan title and the slice name make the title, and the slug
# and file are the body's first line. A branch belongs to whichever plan lists
# it, and nothing else records that.
#
# THE EXIT CODE CARRIES THE ANSWER, never the text: 0 found, 1 no plan names the
# branch, and any other code a lookup that did not read. That last one refuses
# with the code and the bundle's stderr and opens nothing, `--dry-run` too: a PR
# opened on a failed lookup carries no plan title. Node also exits 1 for a throw
# before the entry runs, which reads as "no plan names it" here. An explicit
# `--base` goes to the bundle, which exits 2 naming `base-mismatch` where the
# plan's `Base:` names another branch, and `base-unreadable` where that branch
# does not read.
#
# THE PLAN DIRECTORY IS ASKED, NOT THE ACTIVE INDEX. Measured 2026-09-09 on this
# very branch: `the-master-agent-uses-the-controllers` is Approved and carries
# no `active/` symlink, so an index-scoped search found no plan and the rule
# refused a branch its plan names in full. `plot-reconcile-scan.sh` settled the
# same point — since the phase grouping became derived, a missing link is a
# browsing gap and gates nothing.
#
# THE CANDIDATES ARE SEARCHED AND ONLY THEY ARE PARSED, inside the bundle:
# measured 2026-09-09, parsing all 253 plans here took 103 s against 0.6 s for
# a text search first. A plan that does not contain the branch name cannot
# name it, so the filter changes only how many files are read.
plan_slug="" plan_file="" slice_name="" plan_title="" plan_base=""
plot_tmpfile err_file open-pr-err || { echo "plot-open-pr: no temp file could be made" >&2; exit 2; }
found=$(node "$lookup" "$branch" ${base:+--base "$base"} 2>"$err_file")
rc=$?
if [ "$rc" = 0 ]; then
  # A tab is IFS whitespace, so an empty `<base>` would collapse into the next
  # field; the fields are split on \x1f instead.
  IFS=$'\x1f' read -r plan_file slice_name plan_base plan_title <<<"${found//$'\t'/$'\x1f'}"
  # The plan's base, the branch fleetd cut the slice from (`planBaseFor`).
  # An explicit `--base` the bundle accepted wins.
  base=${base:-$plan_base}
  plan_slug=$(basename "$plan_file" .md | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}-//')
elif [ "$rc" != 1 ]; then
  echo "plot-open-pr: the plan lookup exited $rc — opening nothing: $(cat "$err_file" 2>/dev/null)" >&2
  exit 1
fi
base=${base:-$(bash "$script_dir/plot-host.sh" default-branch 2>/dev/null)}
base=${base:-main}

# The brief, where the slice has one. Named for the branch's last segment, the
# spelling plot-dispatch.sh writes and the worker prompt reads.
brief_file=".plot/briefs/${branch##*/}.md"
[ -f "$repo_root/$brief_file" ] || brief_file=""

# WHICH PRs HAVE CARRIED THIS BRANCH? Asked of the host through the adapter, in
# ONE call over every state. EVERY matching row is passed on with its state, and
# this script decides nothing: #1093 was exactly this shell keeping the number of
# the first matching row and reading no state, so a branch whose earlier PR was
# closed unmerged read as carried forever.
# A host that cannot be asked answers no rows — the refusal it would raise is not
# one to raise on an outage, and the host itself refuses a duplicate PR.
pr_list='[]'
pr_rows=$(bash "$script_dir/plot-host.sh" pr-list --state all --limit 200 2>/dev/null) || pr_rows=""
if [ -n "$pr_rows" ]; then
  pr_list=$(printf '%s\n' "$pr_rows" | PLOT_BRANCH="$branch" node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const rows=[];for(const l of s.split("\n")){if(!l.trim().startsWith("{"))continue;try{const r=JSON.parse(l);if(r.head===process.env.PLOT_BRANCH)rows.push({number:r.number,state:r.state})}catch{}}process.stdout.write(JSON.stringify(rows))})' 2>/dev/null) || pr_list='[]'
fi

# HOW MANY COMMITS THE BRANCH HOLDS THAT ITS BASE DOES NOT, and whether they
# changed anything but a marker. The base is read from the remote where there is
# one: a stale local `main` reports commits the host would not.
base_ref="origin/$base"
git rev-parse --verify --quiet "$base_ref" >/dev/null 2>&1 || base_ref="$base"

commits=0
carried_work='"unknown"'
if git rev-parse --verify --quiet "$branch" >/dev/null 2>&1 \
  && git rev-parse --verify --quiet "$base_ref" >/dev/null 2>&1; then
  commits=$(git rev-list --count "$base_ref..$branch" 2>/dev/null || echo 0)
  # THE EXCLUSION IS `PLOT-BLOCKED*` AND NOTHING ELSE — the pair
  # `deliverability.ts`'s `isMarker` uses and `plot-reconcile-scan.sh`'s section
  # 17 already excludes. A documentation-only branch carried work: it is a slice
  # that wrote documentation. The claim commit needs no rule here because it is
  # empty and contributes no path.
  #
  # THE READING IS THE BRANCH, NOT A MERGE COMMIT, and that is the difference
  # from delivery's: at open time nothing has merged, so the range is the one
  # the PR would carry. A `git diff` that fails leaves `unknown`, which claims
  # nothing.
  if [ "$commits" -gt 0 ]; then
    if files=$(git diff --name-only "$base_ref...$branch" 2>/dev/null); then
      if printf '%s\n' "$files" | grep -qv '^PLOT-BLOCKED' 2>/dev/null; then
        carried_work=true
      else
        carried_work=false
      fi
    fi
  fi
fi

# THE PR BODY LINKS THE PLAN BY ITS REPOSITORY PATH. `plan_dir` is made absolute
# above so the glob on :99 resolves from any working directory, and `meta.file`
# inherits that. Harmless in a checkout at the repo root, and the desk's own path
# inside a worktree: PR #908 opened linking
# `/Users/…/.worktrees/free-9e72e356/docs/plans/….md`, dead for every reader on
# the git host. So the prefix is stripped where the value is USED, never where it
# is globbed. A prefix removal and not `realpath --relative-to` — a plan outside
# the repository keeps its absolute path, because a link that cannot be made
# repo-relative is better absolute than wrong.
plan_link="${plan_file#"$repo_root"/}"

# ASK THE DOMAIN. JSON in, JSON out: the answer carries a markdown body, and a
# tab-separated wire would mean re-assembling a shape the rule just composed.
request=$(jq -nc --arg branch "$branch" --arg base "$base" --arg slug "$plan_slug" --arg file "$plan_link" \
  --arg title "$plan_title" --arg slice "$slice_name" --arg brief "$brief_file" --argjson prs "$pr_list" \
  --argjson commits "$commits" --argjson work "$carried_work" --arg draft "$draft" --arg reason "$reason" \
  '{draft: ($draft == "1"), reason: $reason, readings: {branch: $branch, base: $base, planSlug: $slug, planFile: $file, planTitle: $title, sliceName: $slice, briefFile: $brief, prs: $prs, commits: $commits, carriedWork: $work}}')

answer=$(printf '%s' "$request" | node "$bundle" 2>"$err_file")
rc=$?
err=$(cat "$err_file" 2>/dev/null || true)

# Exit 1 is the domain's refusal: the rule that fired, a tab, and its sentence.
# Exit 2 is this script handing the bundle something unreadable, which no
# operator can act on — so it reports as the bug it is.
if [ "$rc" != 0 ]; then
  if [ "$rc" = 1 ]; then
    echo "plot-open-pr: $(printf '%s' "$err" | cut -f2-)" >&2
  else
    echo "plot-open-pr: $err" >&2
  fi
  exit 1
fi

# ONE READING OF THE ANSWER. The node call prints the two notices to the
# operator and the title and body as quoted shell assignments for `eval`.
#
# The marker notice goes to the operator too, not only into the body: a person
# running this reads their terminal, and the branch they just opened a PR for
# may be one they meant to finish first. A CLOSED PR CARRIED THIS BRANCH AND
# CARRIES IT NO LONGER: the body says so for a later reader; the terminal says
# so for the person running this, who is the one who can tell an abandoned
# review from a mistaken close.
eval "$(printf '%s' "$answer" | PLOT_BRANCH="$branch" node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const a=JSON.parse(s),b=process.env.PLOT_BRANCH,q=v=>"\x27"+String(v).replace(/\x27/g,"\x27\\\x27\x27")+"\x27",c=(a.closedPrs||[]).map(n=>"#"+n).join(", ");if(a.notice==="marker-only")process.stderr.write(`plot-open-pr: \x27${b}\x27 carries no implementation outside a PLOT-BLOCKED marker — the PR says so.\n`);if(c)process.stderr.write(`plot-open-pr: \x27${b}\x27 had ${c} closed unmerged — opening a new PR\n`);process.stdout.write(`title=${q(a.title)}\nbody=${q(a.body)}\n`)})')"

if [ "$dry_run" = 1 ]; then
  printf '%s\n' "$answer"
  exit 0
fi

# PERFORM THE OPEN THE DOMAIN DECIDED, through the one place that talks to the
# host CLI. Nothing is composed here: the title and body are what came back.
args=(pr-create --title "$title" --body "$body" --base "$base" --head "$branch")
[ "$draft" = 1 ] && args+=(--draft)
url=$(bash "$script_dir/plot-host.sh" "${args[@]}") || exit
printf '%s\n' "$url"

# THE OPENER RECORDS THE PR IN ITS PLAN, through the same entry
# `plot-record-pr.sh` runs: one disposable worktree cut from the plan's home,
# the caller's checkout where the home is this slice's own work branch, or the
# planning clone where `Plan source` is declared. The number is the URL's
# trailing integer; a URL without one records nothing, and no `pr-list` guesses
# it. A refused record prints its reason and the command to re-run, and still
# exits 0: the PR is the deliverable, and a retry would meet `pr-exists`.
pr=$(printf '%s' "$url" | grep -oE '[0-9]+$')
[ -n "$pr" ] || { echo "plot-open-pr: pr-create printed no PR number — the plan records nothing" >&2; exit 0; }
[ -n "$plan_file" ] || exit 0  # a plan-less infra/ PR has no plan to record it
node "$script_dir/board/plot-record-pr.mjs" "$branch" "$pr" >&2 || echo "plot-open-pr: PR #$pr is open and its plan does not record it — run plot-record-pr.sh $branch $pr once the refusal above is fixed" >&2
