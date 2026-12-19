#!/usr/bin/env bash
# check.sh — runs TLC on the specs of this folder, one job per row of cfg.tsv, and compares each result with what
# the row must show. The kinds of row:
#   reached  every named "never" invariant must be VIOLATED: the model gets to the case (else a pass means nothing)
#   caught   a seeded rule; every named property must be VIOLATED, each in a run of its own
#   holds    the named properties must hold in a seeded config (it backs one sentence of the README)
#   pass     the target: no violation of any safety property of the module (spec Spec) or of its liveness
#            property (spec FairSpec)
# The rule for a target's list: a property goes in only with a row that violates it (TypeOK is exempt).
# Writes TLC's output for each row to runs/<name>.txt and the generated config to cfg/<name>.cfg; TLC's own state
# files go to a temp dir. Needs Java and tools/tla2tools.jar (see tools/PIN.md).
# Run: bash docs/domain/model/check.sh [name-prefix]      (a prefix runs only the rows whose name starts with it)
#      TLC_WORKERS=4 bash docs/domain/model/check.sh      (default 2: other work shares the machine)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
only="${1:-}"
workers="${TLC_WORKERS:-2}"
jar="$here/tools/tla2tools.jar"
if [ ! -f "$jar" ]; then echo "tools/tla2tools.jar is missing: fetch it as tools/PIN.md says"; exit 2; fi
want_sha="$(grep -o '[0-9a-f]\{64\}' "$here/tools/PIN.md" | head -1)"
have_sha="$(shasum -a 256 "$jar" | cut -d' ' -f1)"
if [ "$want_sha" != "$have_sha" ]; then echo "tools/tla2tools.jar does not match tools/PIN.md"; exit 2; fi
meta="$(mktemp -d "${TMPDIR:-/tmp}/plot-model-check.XXXXXX")"
trap 'rm -rf "$meta"' EXIT
mkdir -p "$here/runs" "$here/cfg"
cd "$here"

# Per module: the bounds, the target's values, its safety properties, its liveness properties, and which property
# names are temporal formulas (a PROPERTY line in a TLC config; every other name is an INVARIANT).
defaults() { # defaults MODULE WHAT
	case "$1:$2" in
	Booking:bounds) printf '%s\n' 'Runners = {r1, r2}' 'Slices = {s1, s2}' 'Start = {"draft"}' 'MaxEdits = 1' 'MaxAttempts = 2' ;;
	Booking:target) printf '%s\n' 'DeliverCheck = "booking"' 'DesignWrite = "redecide"' 'ApproveWrite = "redecide"' 'UnknownReads = "refuse"' 'PushRule = "plain"' 'LockSpans = TRUE' 'OneAtATime = FALSE' ;;
	Booking:safety) printf 'INVARIANT %s\n' TypeOK DeliveredMeansMerged; printf 'PROPERTY %s\n' LegalMoves NoLostEdit ;;
	Booking:temporal) printf '%s\n' LegalMoves NoLostEdit ;;
	HandMerge:bounds) printf '%s\n' 'Runs = {m1, m2}' 'MaxHead = 3' ;;
	HandMerge:target) printf '%s\n' 'Pin = "atomic"' 'HoldRead = "once"' 'ReviewBound = TRUE' ;;
	HandMerge:safety) printf 'INVARIANT %s\n' TypeOK MergedTheNamedHead MergedHeadPassed HoldOnRecordStops ;;
	HandMerge:temporal) : ;;
	Claim:bounds) printf '%s\n' 'Starters = {a, b}' 'MaxMain = 2' ;;
	Claim:target) printf '%s\n' 'ClaimRule = "claim"' 'LooksFirst = TRUE' 'Nonce = TRUE' ;;
	Claim:safety) printf 'INVARIANT %s\n' TypeOK OneOwner OwnedIsNotFree ;;
	Claim:temporal) : ;;
	CrashRerun:bounds) printf '%s\n' 'After = {tracker, state}' 'MaxCrashes = 2' ;;
	CrashRerun:target) printf '%s\n' 'RerunRule = "continues"' ;;
	CrashRerun:safety) printf 'INVARIANT %s\n' TypeOK FinishedMeansWhole ;;
	CrashRerun:live) printf 'PROPERTY %s\n' RerunMakesWhole ;;
	CrashRerun:temporal) printf '%s\n' RerunMakesWhole ;;
	*) echo "no defaults for $1:$2" >&2; return 1 ;;
	esac
}
override() { # override TEXT "Key = v;Key = v" -> TEXT with those keys replaced
	local text="$1" ovs ov key
	if [ "$2" = "-" ]; then printf '%s\n' "$text"; return; fi
	IFS=';' read -ra ovs <<<"$2"
	for ov in "${ovs[@]}"; do
		key="${ov%% =*}"
		text="$(grep -v "^$key = " <<<"$text" || true)"$'\n'"$ov"
	done
	printf '%s\n' "$text"
}
line_for() { # line_for MODULE PROPERTY -> its config line
	if defaults "$1" temporal | grep -q -x "$2"; then printf 'PROPERTY %s\n' "$2"; else printf 'INVARIANT %s\n' "$2"; fi
}
tlc() { # tlc CFG METADIR MODULE
	# the sed keeps this machine and this run out of the stored output: no directories, pid, core and heap counts,
	# and no dates, run times and seeds (they would change a stored file on every run)
	{ java -XX:+UseParallelGC -cp "$jar" tlc2.TLC -config "$1" -metadir "$2" -deadlock -workers "$workers" "$3.tla" 2>&1 || true; } |
		sed -E 's#^(Parsing file ).*/#\1#; s# on [0-9]+ cores with .*$##; s# and seed -?[0-9]+##; s#^(Starting\.\.\.) \(.*\)$#\1#; s#^Finished in .*$#Finished.#; s# at \([0-9: -]+\)##; s#\([0-9]{4}-[0-9]{2}-[0-9]{2} [0-9:]+\)##; s# at [0-9]{4}-[0-9]{2}-[0-9]{2} [0-9:]+##; s# with fp [0-9]+##; s#(based on the actual fingerprints:) .*$#\1 not stored#; /^Progress\(/d'
}
is_violation='(Invariant [A-Za-z]+ is violated|Action property [A-Za-z]+ is violated|Temporal properties were violated)'

fail=0
rows=0
printf '%-34s %-10s %-8s %-44s %9s %5s  %s\n' config module expect "TLC says" states depth verdict
# cfg.tsv columns: name, module, spec (Spec|FairSpec), kind, the properties ("-" for pass), overrides of the target,
# overrides of the bounds
while IFS=$'\t' read -r name module spec kind expect overrides bounds; do
	case "$name" in '' | \#*) continue ;; esac
	if [ -n "$only" ] && [ "${name#"$only"}" = "$name" ]; then continue; fi
	rows=$((rows + 1))
	consts="$(override "$(defaults "$module" target)" "$overrides")"
	b="$(override "$(defaults "$module" bounds)" "$bounds")"
	head="$(printf 'SPECIFICATION %s\nCONSTANTS\n%s\n%s' "$spec" "$b" "$consts")"
	out="runs/$name.txt"
	: >"$out"
	IFS=',' read -ra wants <<<"$expect"
	if [ "$kind" = pass ]; then
		props="$(defaults "$module" safety)"
		if [ "$spec" = FairSpec ]; then props="$(defaults "$module" live)"; fi
		printf '%s\n%s\n' "$head" "$props" >"cfg/$name.cfg"
		tlc "cfg/$name.cfg" "$meta/$name" "$module" >>"$out"
	else
		# one run per named property, each alone: TLC stops at the first violation it finds
		printf '%s\n\\* one TLC run per line below, each alone:\n' "$head" >"cfg/$name.cfg"
		for w in "${wants[@]}"; do
			line="$(line_for "$module" "$w")"
			printf '\\* %s\n' "$line" >>"cfg/$name.cfg"
			printf '%s\n%s\n' "$head" "$line" >"$meta/one.cfg"
			printf '\n===== %s alone =====\n' "$w" >>"$out"
			tlc "$meta/one.cfg" "$meta/$name-$w" "$module" >>"$out"
		done
	fi
	violated="$(grep -E -o "$is_violation" "$out" | sed -E 's/^(Invariant|Action property) ([A-Za-z]+) is violated$/\2/; s/^Temporal properties were violated$/(temporal)/' | sort -u | paste -sd, - || true)"
	states="$(grep -E -o '[0-9]+ distinct states found' "$out" | tail -1 | cut -d' ' -f1 || true)"
	depth="$(grep -E -o 'depth of the complete state graph search is [0-9]+' "$out" | tail -1 | grep -E -o '[0-9]+$' || true)"
	says="${violated:-no violation}"
	if grep -q 'TLC threw an unexpected exception\|Parsing or semantic analysis failed\|^Error: .*\(config\|Unknown\|not a\|undefined\)' "$out" || ! grep -q 'Model checking completed\|is violated\|were violated' "$out"; then says="TLC ERROR (see $out)"; fi
	n_ok="$(grep -c 'Model checking completed. No error has been found' "$out" || true)"
	n_viol="$(grep -c -E "$is_violation" "$out" || true)"
	verdict=FAIL
	case "$kind" in
	pass) if [ -z "$violated" ] && [ "$n_ok" = 1 ]; then verdict=ok; fi ;;
	holds) if [ -z "$violated" ] && [ "$n_ok" = "${#wants[@]}" ]; then verdict=ok; fi ;;
	caught | reached) if [ "$n_viol" = "${#wants[@]}" ] && [ "$n_ok" = 0 ]; then verdict=ok; fi ;;
	esac
	if [ "${says#TLC ERROR}" != "$says" ]; then verdict=FAIL; fi
	[ "$verdict" = ok ] || fail=1
	printf '%-34s %-10s %-8s %-44s %9s %5s  %s\n' "$name" "$module" "$kind" "$says" "${states:--}" "${depth:--}" "$verdict"
done <cfg.tsv
if [ "$rows" = 0 ]; then echo "no row of cfg.tsv starts with '$only'"; exit 2; fi
exit "$fail"
