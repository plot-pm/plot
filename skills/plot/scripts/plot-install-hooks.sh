#!/usr/bin/env bash
# Plot helper: register Plot's gates as PreToolUse hooks in the repository's own
# `.claude/settings.json`, or report what is there.
# Usage: plot-install-hooks.sh [--check|--verify]
# Output: one line naming what happened; the outcome word is the exit status.
#
#   written    no Plot gate was registered and ours were installed   (exit 0)
#   current    Plot's gates are already registered                   (exit 0)
#   present    a PreToolUse hook exists and is somebody else's       (exit 3)
#
# `--check` WRITES NOTHING and reports the same words, so /plot-init can ask
# before it acts. The vocabulary is plot-install-commit-record.sh's, borrowed
# verbatim: a second set of words for the same three answers is the drift this
# estate has already paid for.
#
# `--verify` WRITES NOTHING EITHER, and reports whether the gates WORK rather
# than whether they are written. The two compose: `--check` reports what IS,
# `--verify` reports what FIRES.
#
#   verified     every gate that can be proved refused when it should  (exit 0)
#   unverified   at least one gate was not proved to fire              (exit 3)
#
# Per gate, the report reads `verified`, `unverified`, `unprobed`, or `missing`
# where the script a written entry names does not exist.
#
# THE WRITTEN FILE IS NOT THE EVIDENCE — THE BLOCK IS. plot-state-gate.sh
# shipped 2026-09-09 registered in `hooks/hooks.json`, and no plugin release
# ever carried it: 2.15.0, 2.14.0 and 2.10.0 each register plot-phase-gate.sh
# alone. The gate CLAUDE.md documents as closing four measured hand edits had
# therefore never enforced anything on any machine, including the one that
# wrote it. Nobody noticed, because a missing gate does not error — it permits.
#
# WHY GREPPING THE SETTINGS FILE WOULD NOT DO. That is the claim, not the
# proof; it is what the install half already knows. An installer that writes a
# file and reports success reproduces the measured state exactly — a repository
# believing it is gated, finding out when a guarded write lands unguarded.
#
# EXIT 0 IS AMBIGUOUS, WHICH KILLS THE OBVIOUS DESIGN. Measured 2026-09-09 by
# running plot-state-gate.sh directly, three outcomes collapse into two codes:
#
#   the gate was never invoked                        exit 0, empty stderr
#   invoked, fail-open (no git/jq, unreadable HEAD)   exit 0, empty stderr
#   invoked, saw a transition, refused                exit 2, the refusal
#
# The first two are byte-identical, and plot-state-gate.sh:56 is `trap 'exit 0'
# ERR` on purpose. So a verification asking "did my commit succeed?" cannot
# tell an installed gate from an absent one — it would report green on the
# precise repository this exists to fix. Only the refusal is positive evidence,
# and it is read from exit 2, not inferred from an absence.
#
# EXIT 2 IS THE CONTRACT AND THE STRING IS CORROBORATION. The wording is the
# gate's to reword; a test pinning prose a gate legitimately rewrites fails for
# the wrong reason.
#
# WHY THIS EXISTS. `hooks/hooks.json` ships with the plugin and every path in it
# is `${CLAUDE_PLUGIN_ROOT}`-relative, which resolves to nothing outside a
# plugin install. A repository that vendors the skills, or clones this repo,
# gets NO GATES AT ALL and nothing says so. A missing gate does not error — it
# permits, and the first evidence is a plan whose phase disagrees with its
# record.
#
# THE ROUTE IS MEASURED, NOT ASSUMED. Measured 2026-09-10 in this repository:
# a `PreToolUse` hook registered from `.claude/settings.json` FIRES; a
# repo-relative command resolves, with the hook's `pwd` at the repository root;
# and two hooks on one matcher BOTH run rather than one shadowing the other.
# That last one is why the duplicate rule below is a correctness constraint and
# not a tidiness preference.
#
# THE GATE SET IS READ, NEVER HARDCODED. `hooks/hooks.json` is the source of
# which gates exist — it carried two when this was planned and three when it was
# built (`plot-controller-gate.sh` landed in between). An installer naming its
# gates in its own body ships a repository missing whichever one came last.
#
# A PLUGIN-REGISTERED GATE REPORTS `current` AND ADDS NOTHING, and this is the
# one property that is correctness rather than style. plot-state-receipt.sh's
# `receipt_clears` compares the recorded value and then REMOVES the receipt, so
# one approval licenses exactly one commit. Two registrations of the state gate
# means the first reader spends the receipt and the second finds it spent — and
# refuses a write that was properly owned. The phase gate is idempotent and
# would survive a duplicate; the state gate would not. Which registration fires
# first is not this script's to control, so the duplicate is prevented by never
# creating it. Matching is on the SCRIPT BASENAME, because the plugin's
# `${CLAUDE_PLUGIN_ROOT}/...` entry and a repo-relative one are textually
# different and are the same gate.
#
# NOTHING IS EVER OVERWRITTEN. A repository may run its own `PreToolUse` hooks
# for its own reasons, and this cannot tell an important one from an abandoned
# one. `present` reports, names the entries to add, keeps the rest, exits 3 —
# plot-install-commit-record.sh's rule and plot-install-prompt.sh's alike.

set -uo pipefail

check_only=0 verify_only=0
case "${1:-}" in
  --check) check_only=1 ;;
  --verify) verify_only=1 ;;
esac

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
. "$script_dir/plot-tmp.sh"
# shellcheck source=plot-desk-root.sh
. "$script_dir/plot-desk-root.sh"

root=$(git rev-parse --show-toplevel 2>/dev/null) || {
  echo "plot-install-hooks: not a git repository" >&2
  exit 1
}

# The gate set comes from the shipped hooks.json. Walking up from the script
# rather than assuming a layout: `skills/plot/scripts` is three below the root
# of a checkout, but a vendored copy may sit anywhere.
hooks_json=""
for candidate in \
  "$script_dir/../../../hooks/hooks.json" \
  "$root/hooks/hooks.json"
do
  [ -f "$candidate" ] && { hooks_json="$candidate"; break; }
done

if [ -z "$hooks_json" ]; then
  echo "plot-install-hooks: no hooks/hooks.json found — nothing to install" >&2
  exit 1
fi

command -v jq >/dev/null 2>&1 || {
  echo "plot-install-hooks: jq is required" >&2
  exit 1
}

# Every gate the shipped file registers on Bash PreToolUse, as basenames.
gates=$(jq -r '
  (.hooks.PreToolUse // [])[]
  | select((.matcher // "") == "Bash")
  | (.hooks // [])[]
  | select((.type // "") == "command")
  | .command
' "$hooks_json" 2>/dev/null | sed 's#.*/##; s/"$//' | sort -u)

if [ -z "$gates" ]; then
  echo "plot-install-hooks: hooks/hooks.json registers no Bash PreToolUse gate" >&2
  exit 1
fi

settings="$root/.claude/settings.json"

# The command a repository registers: repo-relative, because the hook's working
# directory is the project root (measured) and an absolute path breaks the
# moment the clone moves.
gate_command() {
  printf '"$CLAUDE_PROJECT_DIR"/skills/plot/scripts/%s' "$1"
}

# --- read what is already registered -----------------------------------------
existing_bash_hooks=""
if [ -f "$settings" ]; then
  if ! jq -e . "$settings" >/dev/null 2>&1; then
    echo "present — $settings is not valid JSON; Plot did not touch it. Add these to .hooks.PreToolUse, matcher \"Bash\", and keep the rest:" >&2
    # shellcheck disable=SC2016,SC2086 # one line per gate; basenames hold no space
    printf '  "$CLAUDE_PROJECT_DIR"/skills/plot/scripts/%s\n' $gates >&2
    exit 3
  fi
  existing_bash_hooks=$(jq -r '
    (.hooks.PreToolUse // [])[]
    | select((.matcher // "") == "Bash")
    | (.hooks // [])[]
    | .command // empty
  ' "$settings" 2>/dev/null)
fi
has_entry() { printf '%s\n' "$existing_bash_hooks" | grep -qF "$1"; }

# THE ONE-HOOK FORM. hooks.json names two entry launchers: `plot-gates.sh` runs
# the gates `board/plot-gate.mjs --list` names, and `plot-work-gates.sh` the
# gates `board/plot-work-gate.mjs --list` names — the launcher name with
# `gates.sh` read as `gate.mjs`. Each entry runs ONLY the gates it lists: every
# other gate still needs its own entry. `vias` holds `<gate> <launcher>` lines,
# and a `- <launcher>` line for a launcher whose bundle is missing or lists
# nothing. `unlisted` names those launchers, which both modes below report
# rather than guess at.
vias=""
for e in $(printf '%s\n' "$gates" | grep -x 'plot-.*gates\.sh'); do
  vias="$vias$(node "$script_dir/board/${e%s.sh}.mjs" --list 2>/dev/null | sed "/^\$/d; s/.*/plot-&-gate.sh $e/" | grep . || echo "- $e")"$'\n'
done
unlisted=$(printf '%s' "$vias" | sed -n 's/^- \(.*\)/\1 /p' | tr -d '\n')
listed=$(printf '%s' "$vias" | sed '/^- /d; s/ .*//')

# --- verification -------------------------------------------------------------
# Constructs a guarded condition per gate, in a scratch repository, and requires
# the refusal. Nothing here touches the operator's tree.
if [ "$verify_only" = 1 ]; then
  # THE TEARDOWN IS WHY THIS IS AN EXIT HANDLER AND NOT A TRAILING `rm`.
  # plot-board-verify.sh's argument, verbatim in kind: "always clean up" is a
  # rule the writer can believe they followed, and the path that forgets it is
  # the assertion failure — which here is the EXPECTED outcome on an unverified
  # install. `plot-tmp.sh` registers the directory and removes it on every exit
  # path.
  scratch=""
  plot_tmpdir scratch install-hooks 2>/dev/null || {
    echo "unverified — no scratch directory could be made; no gate was proved" >&2
    exit 3
  }

  # The gates to probe: hooks.json's own, with each entry launcher expanded into
  # the gates it lists. Each listed gate is probed THROUGH its launcher below,
  # because that is the command the hook runs.
  probe_gates=$({ printf '%s\n' "$gates" | grep -vx 'plot-.*gates\.sh'; printf '%s\n' "$listed"; } | sed '/^$/d' | sort -u)

  # ONE READING PER WRITTEN COMMAND: the command out of `.claude/settings.json`,
  # with `$CLAUDE_PROJECT_DIR` resolved to this repository, is what the hook
  # runs. Where that file does not exist the gate reads `missing`, whatever lies
  # beside this installer. Measured 2026-11-30: a plugin copied from an archive
  # ran this installer from the copy, the entries named a `skills/` the project
  # did not have, and a sibling fallback reported `verified`, exit 0.
  # Quotes and the `$CLAUDE_PROJECT_DIR` root come out; `${CLAUDE_PLUGIN_ROOT}`
  # stays literal, so the plugin route below can recognise it.
  written_path() { # $1=basename
    local cmd
    cmd="$(printf '%s\n' "$existing_bash_hooks" | grep -F "$1" | head -n 1)"
    [ -n "$cmd" ] || return 1
    cmd="${cmd%%  *}"
    cmd=$(printf '%s' "$cmd" | sed \
      -e 's/^[[:space:]]*//; s/[[:space:]]*$//' \
      -e 's/"//g' -e "s/'//g" \
      -e "s#\${CLAUDE_PROJECT_DIR}#$root#g" \
      -e "s#\$CLAUDE_PROJECT_DIR#$root#g")
    case "$cmd" in
      /*) printf '%s' "$cmd" ;;
      *) printf '%s/%s' "$root" "$cmd" ;;
    esac
  }

  # A MARKETPLACE INSTALL IS RECOGNISED BY A RECORD, NEVER BY A GUESS. It holds
  # only where this installer's plugin root equals the `installPath` of the
  # install that APPLIES to this repository, which `board/plot-plugin-install.mjs`
  # reads from `installed_plugins.json` under `PLOT_PLUGIN_ROOT` or its default.
  # A copied plugin, and another repository's project install, never read as a
  # plugin install. A registry the bundle cannot read, and a missing bundle,
  # read `recorded=0`.
  plugin_root=$(cd "$script_dir/../../.." && pwd -P)
  install_bundle="$script_dir/board/plot-plugin-install.mjs"
  recorded=0
  if install=$(node "$install_bundle" "$(plot_repo_root)" "${PLOT_PLUGIN_ROOT:-}" 2>/dev/null); then
    IFS=$'\t' read -r install_word _ _ install_path <<< "$install"
    [ "$install_word" = installed ] && [ "$(cd "$install_path" 2>/dev/null && pwd -P)" = "$plugin_root" ] && recorded=1
  fi
  plugin_reason="registered by the plugin's hooks/hooks.json, which a settings.json probe cannot prove"

  # A scratch git repo. Fresh per probe, because a spent receipt and a staged
  # index both leak between cases.
  new_scratch_repo() { # prints a path
    local d
    d="$scratch/r$RANDOM$$"
    mkdir -p "$d" || return 1
    git -C "$d" init -q -b main >/dev/null 2>&1 || return 1
    { git -C "$d" config user.email plot@verify && git -C "$d" config user.name plot-verify && git -C "$d" config commit.gpgsign false; } >/dev/null 2>&1
    printf '%s' "$d"
  }

  # Drive a gate the way Claude Code does, attended: hook JSON on stdin, in a cwd,
  # and read its exit as a verdict. Exit 2 is a refusal. An exit of 128 or more is a
  # gate a signal ended before it answered, which one probe cannot tell apart
  # from a crash; the caller probes again. A single such exit proves nothing:
  # CI run 38028514435 (2026-10-10) SIGKILLed plot-brief-name-gate.sh from
  # outside a probe that took 399 ms, and reading that as "permitted" reported a
  # working gate as missing.
  drive_gate() { # $1=gate path $2=cwd $3=command → 0 refused, 1 permitted, 3 exited 128 or more (raw code in $scratch/rc.$$)
    printf '{"tool_input":{"command":%s}}' "$(jq -Rn --arg c "$3" '$c')" \
      | (cd "$2" && env -u PLOT_UNATTENDED bash "$1") 2>"$scratch/stderr.$$"
    local rc="${PIPESTATUS[1]}"
    printf '%s' "$rc" >"$scratch/rc.$$"; [ "$rc" = 2 ] && return 0
    [ "$rc" -lt 128 ] && return 1; return 3
  }

  # --- the probers ---
  # Each builds a condition its gate CANNOT fail open on: a real repo, real git,
  # real jq, a real staged transition. Anything short of that returns 0 and
  # proves nothing.

  probe_state_gate() { # $1=gate path → 0 refused, 1 permitted, 2 unprobeable, 3 ended by a signal
    local d
    d="$(new_scratch_repo)" || return 2
    mkdir -p "$d/docs/plans" || return 2
    printf '# P\n\n## Status\n\n- **State:** Draft\n- **Type:** feature\n' \
      > "$d/docs/plans/2026-01-01-verify.md" || return 2
    git -C "$d" add -A >/dev/null 2>&1 || return 2
    git -C "$d" commit -qm init >/dev/null 2>&1 || return 2
    # The transition: a HEAD version exists, the staged value differs, and no
    # receipt was recorded. That is the case the gate exists for.
    printf '# P\n\n## Status\n\n- **State:** Approved\n- **Type:** feature\n' \
      > "$d/docs/plans/2026-01-01-verify.md" || return 2
    git -C "$d" add -A >/dev/null 2>&1 || return 2
    drive_gate "$1" "$d" "git commit -m x"
  }

  # $1 names a controller action the gate owns: `approve` for the public
  # controller gate, `dispatch` for the work one.
  probe_controller_gate() { # $1=action $2=gate path → 0 refused, 1 permitted, 2 unprobeable, 3 ended by a signal
    local d
    d="$(new_scratch_repo)" || return 2
    # Measured: without .plot/state/ this gate reports its own UNVERIFIED and
    # exits 0. The directory is part of the condition, not a nicety.
    mkdir -p "$d/.plot/state" || return 2
    drive_gate "$2" "$d" "bash skills/plot/scripts/plot-$1.sh a-slug"
  }

  probe_brief_name_gate() { # $1=gate path → 0 refused, 1 permitted, 2 unprobeable, 3 ended by a signal
    local d
    d="$(new_scratch_repo)" || return 2
    # A staged add under the flattened name no reader computes. No remote and
    # no branch is needed: the gate reads the name's shape, not membership.
    mkdir -p "$d/.plot/briefs" || return 2
    printf '# Brief\n' > "$d/.plot/briefs/feature-verify.md" || return 2
    git -C "$d" add -A >/dev/null 2>&1 || return 2
    drive_gate "$1" "$d" "git commit -m x"
  }

  probe_bundle_commit_gate() { # $1=gate path → 0 refused, 1 permitted, 2 unprobeable, 3 ended by a signal
    local d
    d="$(new_scratch_repo)" || return 2
    # A staged generated path, declared by a `build.ts` the gate's own
    # derivation reads. No remote is needed to demonstrate the refusal: the
    # gate's merge-base lookup against `origin/main` is best-effort, and its
    # fallback message still names the staged path without one.
    mkdir -p "$d/packages/board" "$d/skills/plot/scripts/board" || return 2
    printf "const shippedArtifact = path.join(here, '../../skills/plot/scripts/board/board-server.mjs');\n" \
      > "$d/packages/board/build.ts" || return 2
    printf 'bundle\n' > "$d/skills/plot/scripts/board/board-server.mjs" || return 2
    git -C "$d" add -A >/dev/null 2>&1 || return 2
    drive_gate "$1" "$d" "git commit -m x"
  }

  # PROBER OR NONE, AND A MISSING ONE IS REPORTED RATHER THAN GUESSED AT.
  # plot-phase-gate.sh reads the plan from origin/<main> — an approval nobody
  # else can see is not one — so proving it needs a remote a scratch repo does
  # not have. That gate reports `unverified` with the reason, which is an
  # honest answer. Inventing a weaker condition to win a green tick would prove
  # the verification, not the gate.
  probe_for() { # $1=basename → prints a function name, or nothing
    case "$1" in
      plot-state-gate.sh) printf 'probe_state_gate\n' ;;
      plot-controller-gate.sh) printf 'probe_controller_gate approve\n' ;;
      plot-work-controller-gate.sh) printf 'probe_controller_gate dispatch\n' ;;
      plot-brief-name-gate.sh) printf 'probe_brief_name_gate\n' ;;
      plot-bundle-commit-gate.sh) printf 'probe_bundle_commit_gate\n' ;;
    esac
  }

  # Why a gate cannot be proved, in its own words, so the report names the
  # obstacle rather than the absence of a prober.
  unprobeable_reason() { # $1=basename
    case "$1" in
      plot-phase-gate.sh)
        printf 'reads the plan from origin/<main>, which a scratch repository has no remote for\n' ;;
      *)
        printf 'no self-contained guarded condition is known for it here\n' ;;
    esac
  }

  verified_count=0 unverified_count=0 unprobeable_count=0 report=""
  # One report line and one count per gate: `fail` for a gate that would not
  # refuse, `unknown` for one nothing here can prove.
  fail() { unverified_count=$((unverified_count + 1)); report="${report}  $1"$'\n'; }
  unknown() { unprobeable_count=$((unprobeable_count + 1)); report="${report}  unprobed    $1"$'\n'; }
  # No list, no gate behind the one hook: the gates it should run vanish from
  # the probe set, so their absence is reported here as a failure.
  for e in $unlisted; do fail "unverified  $e — board/${e%s.sh}.mjs missing or lists no gate"; done

  while IFS= read -r g; do
    [ -n "$g" ] || continue

    # A gate an entry launcher lists is reached through that launcher, so the
    # path read is the launcher's, not the listed gate's. An unregistered gate
    # reads no path: it is the measured failure itself, and its prober is
    # never run, because that would prove the script and not this repository.
    via=$(printf '%s\n' "$vias" | sed -n "s/^$g //p"); [ -n "$via" ] && has_entry "$via" || via="$g"
    gp="$(written_path "$via")" || gp=""

    case "$recorded:$gp" in
      1: | 1:*CLAUDE_PLUGIN_ROOT*) unknown "${g} — ${plugin_reason}"; continue ;;
      0:) fail "unverified  ${g} — not registered in $settings; nothing would invoke it"; continue ;;
    esac
    # A hook whose script is missing exits ~127, which `PreToolUse` treats as
    # non-blocking: this gate permits. Plot removes nothing it did not write,
    # so the line names the entry to remove.
    [ -f "$gp" ] || { fail "missing     ${g} — ${gp} does not exist; remove that entry from $settings, or vendor the script at that path"; continue; }

    prober="$(probe_for "$g")"
    [ -n "$prober" ] || { unknown "${g} — $(unprobeable_reason "$g")"; continue; }

    # ONE SIGNAL IS AN UNKNOWN, TWO ARE A CRASH. A signal from outside can end
    # one probe (#1478), so a signal-ended probe runs once more on a fresh repo.
    # A gate a signal ends again crashes on its own (SIGSEGV 139, SIGABRT 134),
    # and Claude Code reads any exit but 2 as non-blocking: that gate permits.
    # Unquoted: a prober line may carry its own first argument.
    $prober "$gp"; rc=$?; [ "$rc" = 3 ] && { $prober "$gp"; rc=$?; }
    case "$rc" in
      0)
        verified_count=$((verified_count + 1))
        report="${report}  verified    ${g} — refused a guarded write (exit 2) through ${via}"$'\n' ;;
      1) fail "unverified  ${g} — did NOT refuse a guarded write through ${via}; it permitted" ;;
      3) fail "unverified  ${g} — exited $(cat "$scratch/rc.$$") twice (128 or more); Claude Code reads that exit as non-blocking, so it permits" ;;
      *) unknown "${g} — the condition could not be built here" ;;
    esac
  done <<< "$probe_gates"

  # --- THE VERDICT ---
  # THREE WORDS, NOT TWO, AND THE THIRD IS LOAD-BEARING. plot-board-probe.sh's
  # ok/failed/unknown, for its reason: an unrecognised output reads as CANNOT
  # VERIFY, never as authenticated. A gate nothing here can construct a
  # condition for is unknown, and folding it into `unverified` would report a
  # correctly and completely installed repository as unproved on every run,
  # forever — plot-phase-gate.sh needs a remote and a scratch repo has none. A
  # verdict that is red on a perfect install is one operators learn to ignore,
  # which is how a gate nobody trusts fails.
  #
  # WHAT IS NEVER FOLDED IN. A gate that is registered and PERMITTED, and a
  # gate that is not registered at all, are failures and stay failures — those
  # are the measured bug this mode exists to catch, and calling either one
  # `unknown` would ship it.
  #
  # SO SUCCESS STILL NAMES THE UNKNOWNS. The unprobed gates print on the
  # verified path too; `verified` here means "nothing failed", not "everything
  # was proved", and the report says which is which.
  if [ "$unverified_count" = 0 ] && [ "$verified_count" -gt 0 ]; then
    if [ "$unprobeable_count" -gt 0 ]; then
      echo "verified — ${verified_count} gate(s) refused a guarded write; ${unprobeable_count} could not be proved here:"
    else
      echo "verified — every registered gate refused a guarded write:"
    fi
    printf '%s' "$report"
    exit 0
  fi

  # No gate failed, and none could be proved either. That is not success: it is
  # the fail-open case with nothing behind it, and it must not read as one.
  if [ "$unverified_count" = 0 ] && [ "$verified_count" = 0 ]; then
    echo "unverified — no gate could be proved here; nothing was demonstrated to fire:" >&2
    printf '%s' "$report" >&2
    exit 3
  fi

  # UNVERIFIED IS NEVER INSTALLED. plot-phase-gate.sh's own precedent: it allows
  # a commit it cannot check and SAYS the phase went unverified — failing open,
  # not failing silently. plot-board-probe.sh draws the same line with
  # ok/failed/unknown, where an unrecognised output reads as cannot-verify and
  # never as authenticated.
  echo "unverified — ${verified_count} gate(s) proved, ${unverified_count} FAILED, ${unprobeable_count} unprovable here:" >&2
  printf '%s' "$report" >&2
  exit 3
fi


# THE ONE HOOK NEVER LANDS BESIDE THE ENTRIES IT REPLACES. Two hooks on one
# matcher both run (measured above), so a gate registered on its own AND listed
# by an entry launcher runs twice, and the state gate's receipt is spent by the
# first run. Plot removes nothing it did not write, so it names the swap.
if [ -n "$vias$unlisted" ]; then
  [ -z "$unlisted" ] || { echo "plot-install-hooks: hooks/hooks.json names ${unlisted}and its board bundle is missing or lists no gate, so which entries it replaces is unknown — nothing written" >&2; exit 1; }
  moved=$(printf '%s\n' "$listed" | while IFS= read -r g; do has_entry "$g" && printf '%s ' "$g"; done)
  [ -z "$moved" ] || { echo "present — $settings registers ${moved}one by one; $(printf '%s\n' "$vias" | sed '/^$/d; s/.* //' | sort -u | while IFS= read -r e; do printf '%s ' "$(gate_command "$e")"; done)is the one-entry form that replaces them. Remove those entries and register it; Plot removes nothing it did not write" >&2; exit 3; }
fi

# Which of our gates are already reachable, matched on basename so a
# plugin-rooted entry and a repo-relative one count as the same gate.
missing=$(printf '%s\n' "$gates" | while IFS= read -r g; do [ -n "$g" ] && ! has_entry "$g" && printf '%s\n' "$g"; done)

if [ -z "$missing" ]; then
  echo "current — $settings registers Plot's gates: $(printf '%s' "$gates" | tr '\n' ' ')"
  exit 0
fi

# A foreign PreToolUse hook is somebody else's file. Report and keep it.
foreign=$(printf '%s\n' "$existing_bash_hooks" | sed '/^$/d' | grep -vE 'plot-(.*-)?gates?\.sh' || true)
if [ -n "$foreign" ]; then
  echo "present — $settings runs PreToolUse hooks that are not Plot's; add these beside them, and keep the rest:" >&2
  # shellcheck disable=SC2016,SC2086 # one line per gate; basenames hold no space
  printf '  "$CLAUDE_PROJECT_DIR"/skills/plot/scripts/%s\n' $missing >&2
  exit 3
fi

# A REPOSITORY-RELATIVE ENTRY IS WRITTEN ONLY WHERE ITS SCRIPT EXISTS. A plugin
# install takes its gates from the plugin's `hooks/hooks.json`; an entry here
# would name a file the project does not have, and a missing hook permits.
unvendored=$(printf '%s\n' "$missing" | while IFS= read -r g; do [ -n "$g" ] && [ ! -f "$root/skills/plot/scripts/$g" ] && printf '%s ' "$g"; done)
if [ -n "$unvendored" ]; then
  echo "present — $root/skills/plot/scripts/ holds no ${unvendored}so a repository-relative entry would run nothing; nothing written. Install Plot with /plugin install, whose hooks/hooks.json registers the gates, or vendor the skills at $root/skills/plot/" >&2
  exit 3
fi

if [ "$check_only" = 1 ]; then
  echo "absent — $settings would register: $(printf '%s' "$missing" | tr '\n' ' ')"
  exit 3
fi

# --- write --------------------------------------------------------------------
mkdir -p "$root/.claude" 2>/dev/null || {
  echo "plot-install-hooks: cannot create $root/.claude — nothing written" >&2
  exit 1
}

# Build the entries to add, then merge. An existing file keeps every key it has:
# the Bash matcher's hook list gains ours and loses nothing.
additions=$(printf '%s\n' "$missing" | sed '/^$/d' | while IFS= read -r g; do
  jq -n --arg cmd "$(gate_command "$g")" '{type:"command", command:$cmd}'
done | jq -s '.')

base='{}'
[ -f "$settings" ] && base=$(cat "$settings")

merged=$(printf '%s' "$base" | jq --argjson add "$additions" '
  .hooks //= {}
  | .hooks.PreToolUse //= []
  | if any(.hooks.PreToolUse[]; (.matcher // "") == "Bash")
    then .hooks.PreToolUse |= map(
           if (.matcher // "") == "Bash"
           then .hooks = ((.hooks // []) + $add)
           else . end)
    else .hooks.PreToolUse += [{matcher: "Bash", hooks: $add}]
    end
') || {
  echo "plot-install-hooks: could not merge into $settings — nothing written" >&2
  exit 1
}

# Written through a scratch file and moved into place, so a failure partway
# leaves the settings file that was found rather than half of one.
tmp="$settings.plot-tmp.$$"
{ printf '%s\n' "$merged" > "$tmp" && mv "$tmp" "$settings"; } 2>/dev/null || {
  echo "plot-install-hooks: cannot write $settings — nothing written" >&2
  rm -f "$tmp" 2>/dev/null
  exit 1
}

echo "written — $settings registers: $(printf '%s' "$missing" | tr '\n' ' ')"
exit 0
