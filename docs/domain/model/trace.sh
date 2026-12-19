#!/usr/bin/env bash
# trace.sh — prints the counterexamples of one stored run in short form: one line per state, with the action that
# led to it and only the variables that changed.
# Run: bash docs/domain/model/trace.sh <row name of cfg.tsv>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
run="$here/runs/${1:?usage: trace.sh <row name>}.txt"
[ -f "$run" ] || { echo "no stored run $run"; exit 2; }
awk '
	function flush(   i, line, name, changed) {
		if (state == "") return
		changed = ""
		for (i = 1; i <= n; i++) {
			line = vars[i]
			name = line; sub(/ =.*/, "", name)
			if (!(name in last) || last[name] != line) changed = changed "\n      " line
			last[name] = line
		}
		printf "  %s %s%s\n", state, action, changed
		state = ""; n = 0
	}
	/^===== / { flush(); split("", last); print ""; print; next }
	/^Error: (Invariant|Action property|Temporal)/ { flush(); split("", last); print; next }
	/^State [0-9]+: / {
		flush()
		state = $2; action = $0
		sub(/^State [0-9]+: </, "", action); sub(/ line .*/, "", action); sub(/>$/, "", action)
		next
	}
	/^\/\\ / { if (state != "") { sub(/^\/\\ /, ""); vars[++n] = $0 }; next }
	/^[0-9]+ states generated/ { flush(); next }
	/^Back to state/ { flush(); print "  " $0; next }
	# a value that TLC wrapped over several lines
	/^ / { if (state != "" && n > 0) { sub(/^ +/, " "); vars[n] = vars[n] $0 }; next }
	END { flush() }
' "$run"
