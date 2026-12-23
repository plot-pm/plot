#!/usr/bin/env bash
# THE GATE THAT COUNTS NAMES, WHERE THE SPAWN RATCHET COUNTS SYSCALLS.
#
# `ci.yml`'s *One place reaches a process* walks a count of `spawn`/`execFile`
# sites down toward zero, and *One place reaches a script* refuses a `plot-*.sh`
# handed straight to one. Both watch the CALL. This watches the DEPENDENCY, and
# the difference is not academic:
#
#   registry.ts:318   const WORKER_STATE_SCRIPT = 'plot-worker-state.sh';
#   registry.ts:855   scriptsShell(...).sourced(WORKER_STATE_SCRIPT, program, worktrees)
#
# The syscall names `sh`. The dependency is a Plot script. One spawn line can
# carry any number of scripts, so the syscall count can FALL while the number of
# boundary crossings rises — and it did. Measured 2026-09-07: 19 spawn sites
# against `allowed=28`, a ratchet reading healthy, over seven files each naming
# a script the board has no business knowing.
#
# WHAT A NAME COSTS is that the controller holds the knowledge. A port exists so
# a caller can ask a question without knowing what answers it; a controller that
# spells `plot-fleet-scan.sh` has learned the answer's filename, and the next
# reader learns it from the controller. Two of the nine sites below duplicate an
# adapter that already exists — `refs-git.ts:135` reaches `plot-fleet-scan.sh`
# and `processes-shell.ts:79` reaches `plot-worker-state.sh`, both behind ports
# the board could call instead.
#
# THE FILE THIS GATE WAS WRITTEN FROM. `supervisor-reading.ts` shells to
# `plot-fleetctl.sh` from the board server. It was written on 2026-09-07, hours
# after its own plan quoted *"scripts can only be called from an adapter
# implementation"*, by an author who had just read the rule. The rule was known,
# recent and quoted, and the violation shipped anyway — which is the argument
# for a gate rather than for more care.
#
# A RATCHET, NOT A REFUSAL. Nine sites cannot move in one branch: seven of them
# are lifecycle commands no port answers yet, and inventing seven ports to clear
# a gate is the gate driving the design. `ALLOWED` may only fall, and lowering
# it costs a visible line in a diff — which is the decision, made where a
# reviewer sees it.
#
# ---------------------------------------------------------------------------
# WHAT IT MATCHES, AND WHY THAT SHAPE
# ---------------------------------------------------------------------------
#
# A string that is EXACTLY a script name, quote to quote: `'plot-deliver.sh'`.
# Not a name inside a sentence.
#
# THAT SINGLE RULE SEPARATES A DEPENDENCY FROM PROSE, and it has to, because in
# TypeScript both are string literals. Measured on this tree, four sites name a
# script inside advice a person reads:
#
#   workflows/supervise.ts:203   "...restart it with `plot-dispatch.sh --restart`..."
#   rules/supervisor-reading.ts:208  "The board could not ask `plot-fleetctl.sh --status`..."
#
# Those are the same case `check-host-cli-callers.sh` excludes when
# `plot-reconcile-scan.sh` prints `inspect: gh pr view` — a suggestion to an
# operator, not a dependency this code has. A gate flagging them would push the
# explanations out and leave the constants it exists to catch. So the boundary
# is the quote: a whole literal is something the code intends to USE, and a name
# inside a sentence is something it intends to SAY.
#
# COMMENTS ARE STRIPPED FIRST, on the precedent of *The domain names no vendor*.
# 44 KB of this tree's `plot-*.sh` mentions are TSDoc, nearly all of them
# arguments FOR the boundary — `contract/schema.ts` explains eleven times why
# `plot-plan-meta.sh` is the one parser. Matching those would delete the
# explanations to satisfy the gate.
#
# `adapters/` IS EXCLUDED, and that exclusion IS the layer boundary made
# mechanical rather than a hole. An adapter's whole job is to name the script it
# wraps. What the gate asserts is that every module doing so lives in one place.

set -uo pipefail

# The tree to check. Defaults to this script's repo, which is what CI runs. An
# explicit root exists so the gate can be pointed at a fixture and its own
# refusal proven — a gate nothing tests is a gate that passes because nobody
# looked. See test/reconcile/script-name-gate.test.ts.
cd "${1:-$(dirname "${BASH_SOURCE[0]}")/..}" || exit 2

# The measured count on 2026-09-07: nine sites across seven files. It may only
# fall. A LITERAL ON PURPOSE — deriving it from the estate would make the gate
# agree with whatever it found, which is a check you can answer "yes" to without
# doing the work.
#
# RAISED TO 10 ON 2026-10-02 for `release.ts:37`'s `RELEASE_SCRIPT =
# 'plot-deliver.sh'` — a tenth site, and the same kind as `approve.ts`'s
# `APPROVE_SCRIPT`: no port answers "run this plot lifecycle script" yet, and
# `plot-deliver.sh --release` reuses the same dependency `plot-deliver.sh`
# delivering already named rather than inventing a second constant for one
# script.
#
# LOWERED TO 9 ON 2026-10-03: `bug/the-artifact-repair-is-retired` deleted
# `resolver.ts`'s `REPAIR_SCRIPT = 'plot-resolve-artifact.sh'` along with the
# script it named, so the tree holds nine sites and a declared ten is slack.
#
# RAISED TO 12 ON 2026-10-04 for `rules/ci-suite.ts`'s `DISPATCH_SH`,
# `APPROVE_SH` and `DELIVER_SH` — one constant per script, each used once to
# define it rather than repeated at every table the names are keys of.
# `controllerInvocation` is a different kind of dependency than the other nine:
# it CLASSIFIES a command string handed to it (does this word name one of the
# three?), and never spawns, sources or shells to the script it names. The gate
# cannot see that distinction — its pattern is the literal, not the call — so
# the three sites count here and are named rather than hidden.
#
# RAISED TO 14 ON 2026-10-04 for `entry/deliver.ts`, the first entry that
# PERFORMS a lifecycle write rather than answering a reading on stdin. It
# names `plot-push-main.sh` (the push-and-classify helper, out of scope for
# this slice per its own plan) and `plot-issue-status.sh` (the tracker write,
# likewise out of scope). No port answers either yet; inventing one to clear
# this gate would be the gate driving the design, which the ratchet's own
# header says is the failure this allowance exists to avoid. The entry's own
# action-receipt spend names the ACTION WORD (`'deliver'`/`'release'`), not a
# script filename — `plot-state-receipt.sh`'s own `_action_of` normalises a
# `.sh` name to the same word before touching a path, and this entry has no
# shell left to source that function from, so it writes the normalised word
# directly rather than adding a third `plot-*.sh` literal.
#
# RAISED TO 16 ON 2026-10-18 for `entry/deliver.ts` and `entry/approve.ts`,
# each gaining a `plot-plan-state.sh` site beside its existing
# `plot-issue-status.sh` one. Same tracker connector, a different write —
# `Tracker.planStateWrite` rather than the Jira-style status word — and the
# same "no port answers this yet" the 2026-10-04 raise named for its sibling.
# Inventing one here would be the gate driving the design once more.
#
# RAISED TO 19 ON 2026-10-23 for `entry/deliver.ts`'s release arm, which gains
# its own `plot-issue-status.sh` and `plot-plan-state.sh` sites beside the
# delivered-phase pair the 2026-10-04 and 2026-10-18 raises already named.
# Released plans were never telling their tracker at all (`runRelease`
# hardcoded `tracker=skipped`) — the fix is the same two connector calls the
# delivered arm already makes, run again at `released`. Same tracker
# connector, same "no port answers this yet" the two prior raises gave.
#
# RAISED TO 20 ON 2026-10-24 for `controller-gate.ts`'s `STATE_RECEIPT_SH`,
# the same kind of site the 2026-10-04 raise named for `DISPATCH_SH`/
# `APPROVE_SH`/`DELIVER_SH`: `isUnownedActionReceipt` classifies a command
# string to decide whether its reason argument is message text, and never
# spawns, sources or shells to `plot-state-receipt.sh` itself.
#
# LOWERED TO 19 ON 2026-10-24: `entry/sprint-release-gate.ts`'s `configShell`
# named `plot-config.sh` directly through `runProcess`/`scriptPath`, the gap
# the 2026-10-21 raise recorded because no config port existed yet for an
# entry to call. One now does — `Scripts.config`, already reached by
# `entry/release-gate.ts`'s own `configShell` — so this file's version was
# switched to the same port call and its site dropped out of the count.
#
# RAISED TO 20 ON 2026-10-30 for `fleet/src/shared/auto-progress.ts`, which
# sends an approved plan's merged-slice count through `plot-plan-state.sh
# --slice-progress`. Same tracker connector and the same "no port answers this
# yet" as the 2026-10-18 raise; the pass sits beside `auto-deliver.ts`, which
# names its own scripts the same way.
#
# RAISED TO 21 ON 2026-10-30 for `entry/approve.ts`, which gains its own
# `plot-issue-status.sh` site beside the `plot-plan-state.sh` one: an approved
# plan's issue owes its `Tracker approved status` word, the third caller of
# the wrapper `deliver.ts` already reaches twice. Same tracker connector and
# the same "no port answers this yet" as the 2026-10-04 and 2026-10-23 raises.
#
# RAISED TO 22 ON 2026-10-30 for `rules/role-gate.ts`'s `callsCommitStatus`,
# the same kind of site the 2026-10-04 and 2026-10-24 raises named for
# `DISPATCH_SH`/`APPROVE_SH`/`DELIVER_SH` and `STATE_RECEIPT_SH`: the
# predicate CLASSIFIES a command string a role-deny hook is asked to judge
# (does it call `plot-host.sh commit-status`?) and never spawns, sources or
# shells to the script it names. No port answers "does this command write a
# commit status" yet, and this file has no adapter of its own to put one
# behind — it is a pure domain rule read by `board/plot-gate.mjs`'s
# `role-deny` gate.
#
# LOWERED TO 21 ON 2026-11-09: `fleet/src/shared/registry.ts` reads desk
# liveness through `readWorkerReadings` and no longer names
# `plot-worker-state.sh` (`desk-probes-in-domain`, slice Registry).
#
# LOWERED TO 20 ON 2026-12-17: `remove-the-delivery-tab` deletes the board
# group of `public-plot-narrows-to-planning`, and one board source that named a
# `plot-*.sh` literal outside `adapters/` leaves with it.
#
# LOWERED TO 15 ON 2026-12-18: `remove-the-agent-runtime` removes
# `packages/fleet`, and the five sites in it that named a `plot-*.sh`
# literal outside `adapters/` leave with it.
#
# LOWERED TO 14 ON 2026-12-18: `remove-the-autonomous-rules` deletes the domain
# group of `public-plot-narrows-to-planning`, and `rules/role-gate.ts`, whose
# `callsCommitStatus` named `'plot-host.sh'`, leaves with it.
#
# RAISED TO 24 ON 2026-12-22 for `rules/adoption.ts`'s `AGENT_DENY_SCRIPTS`
# (#4339), which holds the ten `plot-*.sh` deny names as bare file names so
# `denyCallRules` can build the command-position forms from each. The same kind
# as the 2026-10-04 raise: the names CLASSIFY a command for a permission rule
# and the domain never spawns, sources or shells to any of them.
#
# `ROOTS` names every package with TypeScript source.
ALLOWED=24

ROOTS='packages/board/src packages/domain/src'

# A whole string literal, in any of TypeScript's three quotes.
PATTERN="'plot-[a-z0-9-]+\.sh'|\"plot-[a-z0-9-]+\.sh\"|\`plot-[a-z0-9-]+\.sh\`"

# ---------------------------------------------------------------------------
# THE PORT THAT ALREADY ANSWERS EACH SCRIPT
# ---------------------------------------------------------------------------
#
# A gate that says only *you crossed a line* leaves the reader to find the seam.
# Each entry is `script<TAB>the sentence the error prints`.
#
# THREE OF THESE NAME A PORT THAT ANSWERS TODAY, and all three were verified by
# reading the adapter rather than by reasoning about the name. The other six
# say so plainly instead of inventing a port — the migration is
# `the-agent-gets-a-repository`'s work, and a gate that names a seam which does
# not exist sends the reader somewhere they cannot go.
ANSWERS=$(cat <<'MAP'
plot-worker-state.sh	no port answers this yet. It reads the worker state of an agent, and the `processes` port carries no op for it.
plot-fleet-scan.sh	the `refs` port answers this — `pulse()`, implemented at adapters/refs/refs-git.ts:135 over this same script.
plot-fleetctl.sh	no port answers this yet. It reads whether a supervisor is loaded; that is a `machine` question and the port has no op for it.
plot-dispatch.sh	no port answers this yet. Starting an agent is the `performer` port's shape (`startFreeAgent`), and fanning a slice out is the op it lacks.
plot-approve.sh	the `plan-store` port answers its file writes — `writeText(file, content)`, implemented at adapters/plan-store/plan-store-shell.ts; `board/plot-approve.mjs` is the entry that asks it.
plot-deliver.sh	the `plan-store` port answers its file writes — `writeText(file, content)`, implemented at adapters/plan-store/plan-store-shell.ts; `board/plot-deliver.mjs` is the entry that asks it.
plot-reap.sh	the `trees` port answers this — `removeOnly(path)`, implemented at adapters/trees/trees-git.ts with `git worktree remove --force`; `board/plot-reap.mjs` is the entry that asks it.
plot-release-refs.sh	no port answers this yet. Deleting a remote ref is a `refs` write, and `refs` carries none.
plot-config.sh	no port answers this yet. Reading a `## Plot Config` key is answered the same way `adapters/tracker/tracker-resolve.ts`'s `trackerShell` already reads `Tracker`, but no port carries an arbitrary key read.
MAP
)

answer_for() {
  local script="$1" line
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    case "$line" in
      "$script	"*) printf '%s' "${line#*	}"; return ;;
    esac
  done <<EOF
$ANSWERS
EOF
  printf '%s' "no port answers this yet — say in the PR which concept owns it."
}

# `-a` FORCES EVERY FILE TO BE READ AS TEXT, AND IT IS NOT A FLAG FOR TIDINESS.
# `entities/finding.ts:112` holds a literal NUL byte — a deliberate key
# separator in `findingKey` — so grep classifies the file as binary and prints
# `Binary file ... matches` INSTEAD OF THE LINE. Measured while writing this
# gate: that one line counted as a tenth site, named no line number, and hid the
# file's actual content, which is a TSDoc mention this gate must not flag. A
# gate that both miscounts and cannot show what it counted is worse than none,
# and any file gaining a NUL would silently become a place to hide a violation.
hits=$(grep -raEn --include='*.ts' "$PATTERN" $ROOTS 2>/dev/null \
       | grep -v '/adapters/' \
       | grep -vE ':[0-9]+:[[:space:]]*(\*|//|/\*)' \
       || true)

count=$(printf '%s' "$hits" | grep -c . || true)

echo "plot-*.sh names outside adapters/: $count (allowed $ALLOWED, target 0)"

if [ "$count" -gt "$ALLOWED" ]; then
  echo "::error::a script is named outside an adapter — $count sites, allowed $ALLOWED."
  echo
  echo "A port exists so a caller can ask a question without knowing what"
  echo "answers it. Naming a \`plot-*.sh\` outside \`adapters/\` puts that"
  echo "knowledge in a controller, where the spawn ratchet cannot see it: one"
  echo "\`spawn\` line carries any number of scripts."
  echo
  echo "The sites, and the port for each:"
  echo
  while IFS= read -r hit; do
    [ -n "$hit" ] || continue
    script=$(printf '%s' "$hit" | grep -oE 'plot-[a-z0-9-]+\.sh' | head -1)
    printf '  %s\n' "$hit"
    printf '      %s\n\n' "$(answer_for "$script")"
  done <<EOF
$hits
EOF
  echo "If this genuinely names a script in ADVICE a person reads rather than a"
  echo "dependency this code has, put the name inside the sentence rather than"
  echo "alone in a literal — that is the distinction this gate draws."
  exit 1
fi

if [ "$count" -lt "$ALLOWED" ]; then
  echo "::notice::the ratchet can tighten — $count sites, allowed still $ALLOWED."
fi

echo "A script is named in an adapter: clean."
