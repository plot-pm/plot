#!/usr/bin/env bash
# Plot helper: board adoption probe — can the board run here, and what is
# already configured?
# Usage: plot-board-probe.sh
# Output: one JSON object, for /plot-board-setup to PROPOSE from rather than
#         interviewing the user about facts already visible.
#
# STRICTLY READ-ONLY. This runs in a stranger's repo before anything has been
# agreed to, so it must not create, modify, or delete anything — not even a
# directory, and never a server it forgets to stop. Starting the board is the
# SKILL's job (step 4), where the user has consented.
#
# It DECIDES NOTHING. Every field is a fact; which artifact to recommend,
# whether Jenkins keys are warranted, and what an empty board means are all
# judgments left to the skill (Manifesto Principle 3).
#
# Fields:
#   node            `node --version` output, or "" when node is absent
#   node_floor      the major the repository pins in `.nvmrc`, or null when it
#                   pins none. THE FLOOR IS A READING, NOT A VERDICT: whether
#                   the node found meets it is `proposeNode`'s decision, in
#                   `packages/domain/src/rules/stack.ts`, reached through
#                   `board/plot-propose-stack.mjs`.
#
#                   It replaced `node_ok`, which hardcoded 20 seven lines below
#                   the header sentence beneath this list, had NO reader on the
#                   whole estate, and disagreed with `plot-fleetctl.sh`, which
#                   reads `.nvmrc` and refuses a mismatched major. One answer
#                   where there were three.
#   node_shipped_floor  the lowest Node the shipped scripts run on, `22.18.0`,
#                   read from `plot_node_min` in `plot-tmp.sh`, the one copy
#                   `plot_node_floor` enforces. A reading like `node_floor`;
#                   `proposeNode` judges the node found against both.
#   git             `git --version` output. fleetd and the board server
#                   refuse a git older than 2.42 at start; this field reports
#                   the version and compares nothing.
#   bash            always true if this ran, but reported for completeness
#   git_root        `git rev-parse --show-toplevel`
#   cwd_is_root     true when CWD *is* the repo root. The board requires
#                   equality, not containment: board.ts compares realpaths and
#                   silently drops branch-staged plans when they differ.
#   artifact        absolute path to a runnable board-server.mjs, or ""
#   artifact_source plugin | npm | checkout | none
#
#                   A declared `Board artifact` is asked FIRST and answers
#                   `checkout`; with no key the order is plugin, npm, checkout,
#                   exactly as before. The key exists because a repository that
#                   BUILDS the artifact must run the one it built — otherwise
#                   `pnpm build:board` writes a file the board never reads, and
#                   the symptom looks like the fix not working.
#
#                   A relative value resolves against the MAIN CHECKOUT (the
#                   parent of `--git-common-dir`), never `--show-toplevel`,
#                   so a dispatch desk resolves the same file as the checkout
#                   rather than its own copy. A declared-but-missing file
#                   answers `none` and does NOT fall back to the plugin.
#   artifact_registry  how the plugin route answered: `own-install` (the
#                   board beside this script), `installed` (the install that
#                   `installed_plugins.json` names), `unread` (no registry, or
#                   unparseable), `no-install` (no Plot install applies here),
#                   `install-missing-artifact` (it applies but lacks the file),
#                   `not-asked` (a `Board artifact` is declared) or `unaskable`
#                   (no `node`). `unread`, `no-install` and the missing artifact
#                   mean the plugin route answered from the search, so a copy
#                   other than the installed one is never chosen silently.
#   artifact_install the applicable install's `installPath`, or ""
#   artifact_version the applicable install's `version` from the registry, or ""
#   has_plot_config true when a hub doc carries a `## Plot Config`
#   plan_dir        the configured plan directory (default docs/plans/)
#   plan_files      count of *.md under plan_dir (0 when it does not exist)
#   git_host        the configured `Git host` key, or ""
#   gh|bb|jen       {"installed":bool,"auth":"ok|failed|unknown"}
#                   jen additionally carries "instance", "job" and
#                   "job_source" (instance|override|none).
#
#                   `job` IS A DIFFERENT QUESTION FROM `auth`. Auth says the
#                   SERVER answers; `job` says whether the value names the
#                   multibranch CONTAINER a branch's builds live in. A slug
#                   alone reaches Jenkins and finds no branch jobs — #913,
#                   where adoption reported healthy and the board showed no
#                   build state for any PR. It is a string test on the config
#                   value and makes no network call.
#   ci_signals      {"jenkinsfile":bool,"gh_workflows":bool}
#
#                   `jenkinsfile` is a SEARCH to depth 5, not a test of the
#                   repository root: a repository keeping its pipelines in a
#                   directory read as having no CI at all. `gh_workflows` stays
#                   a single fixed path, which is the one GitHub requires. The
#                   bound, its off-by-one and the measured cost are at the
#                   reading itself, beside the `find`.
#
# `auth` IS A THREE-STATE ENUM, NEVER A BOOLEAN. "unknown" is what an
# unrecognised output produces, and it must read as *cannot verify*, never as
# *authenticated*. This is the failure direction plot-host.sh adopted after the
# 2026-08-17 GitHub 503 afternoon, when every branch read as having no PR:
# being wrong in the reassuring direction is the worst way to be wrong,
# because nobody investigates a green light.
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

j() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }

git rev-parse --git-dir >/dev/null 2>&1 || {
  echo '{"error":"not a git repository"}'; exit 1;
}

# --- runtime ------------------------------------------------------------
# The version found, and the floor the repository states. Both raw: parsing the
# one and comparing it against the other are the rule's, not this file's. The
# version is read where the launchers read it, `plot-tmp.sh`; its verdict
# against the shipped scripts' floor is not this probe's answer, and the floor
# itself is reported as `node_shipped_floor`.
. "$here/plot-tmp.sh"
plot_node_floor plot-board-probe 2>/dev/null

# `.nvmrc` is the one place a repository pins its major. `plot-fleetctl.sh`
# reads the same file for the same reason — the two `engines` blocks say
# `>=26`, which is a floor rather than a pin — and `null` is what a repository
# pinning nothing reports, never a number invented here.
#
# READ FROM `git_root`, the repo root the repo-shape section below uses: the
# file sits at the top of the checkout, not in whatever directory the probe
# was started from.
git_root=$(git rev-parse --show-toplevel 2>/dev/null || echo "")
node_floor=null
if [ -n "$git_root" ] && [ -f "$git_root/.nvmrc" ]; then
  _pin=$(tr -d ' \tv\n\r' < "$git_root/.nvmrc" 2>/dev/null)
  _pin=${_pin%%.*}
  # A digits-only major, or nothing. `lts/iron` is a valid `.nvmrc` and names
  # no number this can compare — reporting `null` there says the floor could
  # not be read, which the rule answers *cannot verify* for rather than
  # inventing a major from an alias table that would go stale.
  case "$_pin" in
    ''|*[!0-9]*) ;;
    *) node_floor=$_pin ;;
  esac
fi

# --- repo shape ---------------------------------------------------------
cwd_is_root=false
if [ -n "$git_root" ]; then
  # realpath both sides: the board compares resolved paths, so a symlinked
  # checkout must not read as a mismatch here when the board accepts it.
  a=$(cd "$git_root" 2>/dev/null && pwd -P)
  b=$(pwd -P)
  [ "$a" = "$b" ] && cwd_is_root=true
fi

# --- plot config --------------------------------------------------------
has_config=false
for f in "$git_root/CLAUDE.md" "$git_root/AGENTS.md"; do
  [ -f "$f" ] && grep -qi "^##[[:space:]]*plot config" "$f" 2>/dev/null && {
    has_config=true; break;
  }
done

plan_dir=$(bash "$here/plot-config.sh" get "Plan directory" "docs/plans/" 2>/dev/null || echo "docs/plans/")
git_host=$(bash "$here/plot-config.sh" get "Git host" "" 2>/dev/null || echo "")

plan_files=0
if [ -n "$git_root" ] && [ -d "$git_root/$plan_dir" ]; then
  plan_files=$(find "$git_root/$plan_dir" -maxdepth 1 -name '*.md' -type f 2>/dev/null | wc -l | tr -d ' ')
fi

# --- ci signals ---------------------------------------------------------
#
# A JENKINSFILE IS SEARCHED FOR, NOT TESTED AT ONE PATH. This asked only
# `[ -f "$git_root/Jenkinsfile" ]`, so a repository keeping its pipelines in a
# directory read as having NO CI AT ALL — `proposeCi` answers `silent`, setup
# writes no `CI:` key, and the Jenkins instance question is never asked. The
# reporting repository keeps three, all under
# `.build/pipelines/website/<pipeline>/Jenkinsfile`.
#
# FIVE IS MEASURED, NOT COUNTED. `-maxdepth` counts path components from the
# start point, not directories. That file is four directories down, and:
#
#   -maxdepth 3 -> 0 hit(s)
#   -maxdepth 4 -> 0 hit(s)
#   -maxdepth 5 -> 1 hit(s)
#
# An earlier draft reasoned "four directories down, so -maxdepth 4" and found
# nothing. The off-by-one is the defect this fixes, so it is written down.
#
# THE COST, measured on this repository 2026-09-17, three runs each:
#
#   bounded, with exclusions      7-8 ms
#   unbounded, with exclusions    7   ms
#   unbounded, NO exclusions      70-83 ms
#
# SO THE BOUND IS NOT THE PERFORMANCE ARGUMENT — the exclusions are, and they
# are worth ~10x. Here the bound skips 12 directories of 171. It is kept as a
# MEANING bound: it says how far down a path may sit and still be this
# repository's own CI, rather than a dependency's or a sandbox's.
#
# NO NAMING EXCLUSION beyond `node_modules`. Refusing a Jenkinsfile in a "test
# fixture directory" was specified, attempted and WITHDRAWN: `fixtures`, `test`
# and `__fixtures__` are each plausible and each wrong somewhere, and a
# repository genuinely keeping a pipeline under `test/` would be told it has no
# CI. The depth bound limits the rest.
#
# `.git` and the desk root are pruned for the same reason as `node_modules`:
# neither holds this repository's own pipeline, and a worktree holds a checkout
# whose files are already counted once at their real home. The desk root is
# `deskRoot`'s answer for the MAIN checkout, pruned by its full path, so a
# configured value naming a nested or absolute directory is pruned too.
#
# THIS PROBE REPORTS A MISSING `node` RATHER THAN NEEDING ONE, so an unaskable
# rule prunes nothing extra instead of stopping the probe. That computes no
# location: a desk is a checkout of this repository, so a Jenkinsfile found in
# one is also at its real home and the reading does not change.
jenkinsfile=false
if [ -n "$git_root" ]; then
  # shellcheck source=plot-desk-root.sh
  . "$here/plot-desk-root.sh"
  wt_root=$(plot_desk_root "$(plot_repo_root)" 2>/dev/null) || wt_root=''
  found=$(find "$git_root" -maxdepth 5 \
    \( -name node_modules -o -name .git ${wt_root:+-o -path "$wt_root"} \) -prune -o \
    -name Jenkinsfile -type f -print 2>/dev/null | head -n 1)
  [ -n "$found" ] && jenkinsfile=true
fi
# UNTOUCHED, DELIBERATELY. `gh_workflows` tests a DIRECTORY at one fixed path
# that GitHub itself requires; there is no second place it may live, so it
# gains nothing from a search.
gh_workflows=false
[ -n "$git_root" ] && [ -d "$git_root/.github/workflows" ] && gh_workflows=true

# --- board artifact -----------------------------------------------------
# Precedence: a declared `Board artifact`, then plugin, then npm, then this
# checkout. The plugin route is the install `installed_plugins.json` names for
# this repository, then a search of the plugin root. The plugin wins over npm because it tracks the installed plot
# version; npm 'latest' has lagged behind it.
# PLOT_PLUGIN_ROOT / PLOT_NPM_BIN exist so tests need not depend on $HOME.
#
# The plugin layout is Claude Code's. Cursor has no such directory, so the
# search simply finds nothing there and precedence falls through to npm —
# no host detection needed, and no branch that could rot.
#
# A DECLARED KEY WINS FIRST, because a repository that BUILDS the artifact must
# run the one it built. Measured 2026-09-29: the same repository answers
# `checkout` with PLOT_PLUGIN_ROOT=/nonexistent and `plugin` with the real
# plugin root — same tree, same file on disk, shadowed purely by resolution
# order. The two copies are byte-identical today, so the defect is LATENT: the
# day the plugin copy lags, `pnpm build:board` writes a file the board never
# reads and the symptom is indistinguishable from the fix not working.
#
# The key is the test rather than a marker on the tree. `packages/board/
# package.json` was measured and rejected: the plugin ships `packages/`, a fork
# carries it for free, and EVERY DISPATCH DESK IS A FULL WORKTREE that
# satisfies it — five trees here carry it and their artifacts already disagree.
# Newest-mtime was rejected too: a stale build after `git pull` wins silently.
artifact=""
artifact_source="none"
artifact_registry="not-asked"

# A DECLARED `Board artifact` IS THE ANSWER, and it is asked first.
#
# It resolves against the MAIN CHECKOUT, never `--show-toplevel`. A dispatch
# desk is a worktree, so `--show-toplevel` there is the DESK, and a relative
# value resolved against it would give every desk its own copy — the exact
# disagreement this key exists to end. `plot_repo_root` answers the main
# checkout from inside a desk and from the checkout itself alike.
# `board/plot-pr-index-lookup.mjs` made the same choice for the same reason.
#
# An absolute value is taken as given, the way `Worktree root` and
# `Agent registry` treat theirs.
#
# A DECLARED-BUT-MISSING FILE DOES NOT FALL BACK. The key says which artifact
# this repository runs; answering `plugin` because that file is absent is the
# quiet wrong answer this whole change removes. It reports `none`, which
# `plot-boardctl.sh` already refuses on — a refusal naming a path the operator
# declared, rather than a board silently running someone else's build.
_declared=$(bash "$here/plot-config.sh" get "Board artifact" "" 2>/dev/null || echo "")
if [ -n "$_declared" ]; then
  case "$_declared" in
    /*) _declared_path="$_declared" ;;
    *)
      # shellcheck source=plot-desk-root.sh
      . "$here/plot-desk-root.sh"
      _declared_path="$(plot_repo_root)/$_declared"
      ;;
  esac
  # Declared is declared: present or absent, the search stops here.
  if [ -f "$_declared_path" ]; then
    artifact="$_declared_path"; artifact_source="checkout"
  fi
fi

plugin_root="${PLOT_PLUGIN_ROOT:-$HOME/.claude/plugins}"

# THE PLUGIN ROUTE ASKS FOR ITS OWN BOARD FIRST: `$here/board/board-server.mjs`
# is the tree this session loaded (#4355, 2026-12-21: `--plugin-dir <checkout>`
# ran the registry's 3.1.0 board). Only then the registry's install for this
# repository (`local`/`project` for the main checkout, else `user`) answers.
#
# This used to search `marketplaces/` first, on the claim that it "IS the
# installed copy and `cache/<version>/` is history". That is wrong for Claude
# Code: `marketplaces/<marketplace>/` is the git checkout of the MARKETPLACE and
# tracks its default branch, while the plugin a session loads is
# `cache/<marketplace>/plot/<version>/`, the entry's `installPath`. Measured
# 2026-12-10 with 2.45.0 installed at user scope: boards ran unreleased code
# from the marketplace checkout, and warned that they ran "older code than" it
# whenever that checkout moved.
#
# THE SEARCH IS THE FALLBACK: the newest copy by mtime outside `marketplaces/`
# (never a lexical sort — `2.10.0` < `2.5.0`, measured 2026-08-18), and the
# `marketplaces/` checkout only where no other copy exists. It answers when there is no
# registry (Cursor, an npm install, a copied plugin), when the registry names no
# install for this repository, and when the named install lacks the artifact.
# `artifact_registry` says which, so a fallback to another version is never
# silent. The rule is `pluginArtifact` (`packages/domain/src/rules/
# plugin-install.ts`); with no `node` the probe cannot ask it, reports
# `unaskable`, and the plugin route answers nothing — a board needs `node`.
#
# THE GUARD IS "was the key declared", NOT "is $artifact empty". A declared key
# whose file is missing leaves $artifact empty, and an emptiness test would
# resume the plugin search from there — reinstating the silent fallback this
# change exists to remove, in the one case where it is most misleading.
if [ -z "$_declared" ]; then
. "$here/plot-desk-root.sh"
bundle="$here/board/plot-plugin-artifact.mjs"
# `-` stands for an empty field: a tab is IFS whitespace, so two in a row would
# collapse and shift the fields that follow.
IFS=$'\t' read -r artifact_registry cand artifact_install artifact_version < <(node "$bundle" "$(plot_repo_root)" "$plugin_root" "$here/board/board-server.mjs" 2>/dev/null)
cand="${cand#-}"; artifact_install="${artifact_install#-}" artifact_version="${artifact_version#-}"
if [ -n "$cand" ] && [ -f "$cand" ]; then
  artifact="$cand"; artifact_source="plugin"
fi

if [ -z "$artifact" ]; then
  npm_bin="${PLOT_NPM_BIN:-}"
  if [ -z "$npm_bin" ] && command -v plot-board >/dev/null 2>&1; then
    npm_bin=$(command -v plot-board)
  fi
  if [ -n "$npm_bin" ] && [ -x "$npm_bin" ]; then
    artifact="$npm_bin"; artifact_source="npm"
  fi
fi

if [ -z "$artifact" ] && [ -n "$git_root" ] &&
   [ -f "$git_root/skills/plot/scripts/board/board-server.mjs" ]; then
  artifact="$git_root/skills/plot/scripts/board/board-server.mjs"
  artifact_source="checkout"
fi
fi  # end: no `Board artifact` declared

# --- CLI auth -----------------------------------------------------------
# THREE STATES, NOT TWO. An unrecognised output is "unknown" — *cannot
# verify* — and never "ok". A blocklist of known-bad phrasings would go stale
# into silence; an allowlist of known-good ones goes stale into noise, and
# noise is the direction that gets investigated.
#
# The regexes below match UNDOCUMENTED CLI output, MEASURED 2026-08-18 against
# gh 2.x, bb, and jen. Upstream may reword any of them without notice; when
# that happens the state degrades to "unknown" (cannot verify) rather than to
# "ok", so drift surfaces as a visible question rather than a false green.
# Re-measure and update the date if you touch these.
#
# The exit code alone decides nothing for jen: measured 2026-08-18,
# `jen -I <slug> auth status` exits 0 and prints "Keycloak: signed in" for a
# slug that does not exist, because the slug expands into a URL pattern
# without being reached. Only the `Jenkins auth:` line carries the answer.

cli_installed() { command -v "$1" >/dev/null 2>&1 && echo true || echo false; }

# $1 = command output, $2 = exit status, $3 = success regex
classify() {
  local out="$1" status="$2" ok_re="$3"
  if printf '%s' "$out" | grep -qiE "$ok_re"; then echo ok
  elif [ "$status" -ne 0 ]; then echo failed
  else echo unknown
  fi
}

gh_installed=$(cli_installed gh); gh_auth="unknown"
if [ "$gh_installed" = true ]; then
  out=$(gh auth status 2>&1); st=$?
  gh_auth=$(classify "$out" "$st" 'logged in to')
fi

bb_installed=$(cli_installed bb); bb_auth="unknown"
if [ "$bb_installed" = true ]; then
  out=$(bb auth status 2>&1); st=$?
  bb_auth=$(classify "$out" "$st" 'logged in as')
fi

jen_installed=$(cli_installed jen); jen_auth="unknown"
jen_instance=$(bash "$here/plot-config.sh" get "Jenkins instance" "" 2>/dev/null || echo "")
[ -n "$jen_instance" ] || jen_instance="${JENKINS_INSTANCE:-}"

# ONE SPLIT, TWO ANSWERS. `_ji` is the instance with any scheme and authority
# removed; the slug is its first segment and the job path is the remainder. The
# auth call below and the job reading further down both read THIS computation,
# so the two can never disagree about where one value's slug ends.
#
# IT SITS ABOVE THE `jen_installed` BLOCK, not inside it. The job reading is a
# string test on a config value and must answer on a machine that has the value
# and not the tool — the comment below states that contract and a test covers
# it. Moving the computation earlier keeps its scope; narrowing it into the
# block would make `job` disappear when `jen` is absent.
#
# MEASURED 2026-09-24 (#968): `jen -I` was given the whole
# `<slug>/<job/path>` value, so `ewz/kus-portal/continuous-build-multi` — the
# form `/plot-board-setup` prescribes and #913 requires — reported `failed` for
# an instance that authenticates. `job` parsed correctly from the same string.
_ji="$jen_instance"
case "$_ji" in
  http://*|https://*) _ji="${_ji#*://}" ;;
esac
# THE SLUG IS `plot-host.sh:1228`'s EXPRESSION, over the scheme-stripped value
# rather than the raw one. A fresh `${jen_instance%%/*}` would send `https:`
# for the URL form; here the bare host is the slug, which `plot-host.sh:1127`
# records `jen -I` accepts.
jen_slug="${_ji%%/*}"

if [ "$jen_installed" = true ]; then
  if [ -n "$jen_instance" ]; then
    out=$(jen -I "$jen_slug" auth status 2>&1); st=$?
    # `NOT reachable` must be tested BEFORE `reachable`, since it contains it.
    if printf '%s' "$out" | grep -qiE 'jenkins auth:[[:space:]]*not reachable'; then
      jen_auth="failed"
    else
      # The SUCCESS word is `OK`, measured live 2026-09-17:
      # `Jenkins auth:  OK — jan.wloka@quatico.com`. It was `reachable` here,
      # a string the CLI does not emit, so a reachable Jenkins fell through
      # `classify` to `unknown` — never to `failed`, because `jen` exits 0 on
      # its failure branch too and only this line carries the answer.
      jen_auth=$(classify "$out" "$st" 'jenkins auth:[[:space:]]*ok')
    fi
  else
    # No instance means the only runnable form is the one that verifies
    # nothing. Report that we cannot tell, never that it is fine.
    jen_auth="unknown"
  fi
fi

# DOES THE DECLARED INSTANCE NAME A JOB PATH?
#
# `plot-host.sh:702` states the contract — `<slug>` or `<slug>/<job/path>`,
# where the remainder after the first `/` is the multibranch job's CONTAINER
# path. Without it Plot looks for branch jobs at the Jenkins root and finds
# none: measured in #913 with `pr-list --rich`, a slug-only value returned NO
# ROWS where `<slug>/quaweb/continuous-build` returned 4 PRs, all `checks:
# green` — and adoption reported the first one healthy.
#
# OUTSIDE THE `jen_installed` BLOCK, DELIBERATELY. This is a string test on a
# config value, so it answers whether or not `jen` is on PATH. The block above
# cannot host it without making the reading disappear on a machine that has the
# value and not the tool.
#
# IT MAKES NO NETWORK CALL, AND ASKING JENKINS COULD NOT ANSWER IT. Measured
# live 2026-09-15 against the #913 instance, a slug-only value resolves a
# NON-EMPTY job list — four entries, not zero — so the broken configuration
# answers, and answers `ok`. The distinction lives in the config value and no
# live call can make it.
#
# THE SCHEME AND AUTHORITY ARE STRIPPED BEFORE SPLITTING, because the estate
# accepts a URL form (`plot-host.sh:616`) and the naive `${value#*/}` is wrong
# in both directions — measured across all four forms:
#
#   jenkins.example.com                   → ''                                refuse ✓
#   jenkins.example.com/quaweb/cb         → 'quaweb/cb'                       accept ✓
#   https://jenkins.example.com/          → '/jenkins.example.com/'           ACCEPT ✗
#   https://jenkins.example.com/quaweb/cb → '/jenkins.example.com/quaweb/cb'  host glued on ✗
#
# A URL naming no job is ACCEPTED while being exactly the #913 defect, and one
# naming a job yields a path carrying the host. The bare-hostname case is
# refused correctly BY ACCIDENT — hostnames have no slash.
#
# `plot-host.sh:3197` carries the same latent bug and is DELIBERATELY NOT
# CHANGED here: there it is confined to one op that exits 4, and promoting it
# into a refusal that blocks adoption would widen the blast radius.
#
# IT REPORTS AND NEVER REFUSES — `/plot-board-setup` decides. Scripts collect
# and report; skills interpret and adapt.
jen_job=""
jen_job_source="none"
if [ -n "$jen_instance" ]; then
  # `_ji` IS ALREADY SCHEME-STRIPPED, above the auth block. The strip used to
  # live here; it was hoisted so the auth call could read the same split, and
  # this reads the result rather than repeating it — one splitter in the file.
  _jen_job_raw="${_ji#*/}"
  [ "$_jen_job_raw" = "$_ji" ] && _jen_job_raw=""
  # A trailing slash names no job: `https://host/` splits to an empty remainder
  # and is the #913 defect wearing a URL.
  case "$_jen_job_raw" in
    */) _jen_job_raw="${_jen_job_raw%/}" ;;
  esac
  if [ -n "$_jen_job_raw" ]; then
    jen_job="$_jen_job_raw"
    jen_job_source="instance"
  fi
  # `PLOT_JENKINS_JOB` MAKES A SLUG-ONLY VALUE LEGITIMATE. `plot-host.sh:3197`
  # honours it and so must this, or a caller holding the job path separately is
  # refused for a configuration that works.
  if [ -n "${PLOT_JENKINS_JOB:-}" ]; then
    jen_job="$PLOT_JENKINS_JOB"
    jen_job_source="override"
  fi
fi

cat <<JSON
{
  "node": "$(j "$plot_node_ver")", "git": "$(j "$(git --version 2>/dev/null)")",
  "node_floor": $node_floor, "node_shipped_floor": "$plot_node_min",
  "bash": true,
  "git_root": "$(j "$git_root")",
  "cwd_is_root": $cwd_is_root,
  "artifact": "$(j "$artifact")",
  "artifact_source": "$artifact_source",
  "artifact_registry": "${artifact_registry:-unaskable}", "artifact_install": "$(j "${artifact_install:-}")", "artifact_version": "$(j "${artifact_version:-}")",
  "has_plot_config": $has_config,
  "plan_dir": "$(j "$plan_dir")",
  "plan_files": $plan_files,
  "git_host": "$(j "$git_host")",
  "gh":  {"installed": $gh_installed, "auth": "$gh_auth"},
  "bb":  {"installed": $bb_installed, "auth": "$bb_auth"},
  "jen": {"installed": $jen_installed, "auth": "$jen_auth", "instance": "$(j "$jen_instance")", "job": "$(j "$jen_job")", "job_source": "$jen_job_source"},
  "ci_signals": {"jenkinsfile": $jenkinsfile, "gh_workflows": $gh_workflows}
}
JSON
