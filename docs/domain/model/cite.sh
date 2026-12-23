#!/usr/bin/env bash
# cite.sh — checks that every line of code the specs cite still says what it said.
# cites.tsv has one row per citation: a path, a line number, and a fragment that line must contain. A row that no
# longer matches means the code moved or changed since the specs were written: read the spec that names it
# (column 4) before trusting its "the code" value again.
# Run: bash docs/domain/model/cite.sh
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
fail=0
rows=0
while IFS=$'\t' read -r path line fragment what; do
	case "$path" in '' | \#*) continue ;; esac
	rows=$((rows + 1))
	got="$(sed -n "${line}p" "$root/$path" 2>/dev/null || true)"
	case "$got" in
	*"$fragment"*) ;;
	*)
		fail=1
		printf 'MOVED  %s:%s\n   wanted: %s\n   found:  %s\n   used by %s\n' "$path" "$line" "$fragment" "$got" "$what"
		;;
	esac
done <"$here/cites.tsv"
if [ "$fail" = 0 ]; then echo "all $rows citations match"; fi
exit "$fail"
