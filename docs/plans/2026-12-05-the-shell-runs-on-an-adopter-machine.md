# The shell runs on an adopter machine

> `plot-detect-repo.sh` finds ticket prefixes with an awk that every Linux default `awk` runs, counting each prefix once per line, and the bash-3.2 gate reads code past `$#` and `${#…}`.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #2704, #2681
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/the-ticket-probe-runs-on-mawk`
- **Started:** 2026-12-05, Jan Wloka, `bug/the-bash32-gate-reads-past-a-hash`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-07, v2.42.0

## Changelog

- `plot-init`'s repository probe finds a ticket prefix such as `QUACDS-12` on Ubuntu 22.04 and Debian 12, whose default `mawk` has no interval expressions, and counts every prefix on a line once instead of only the first match.
- The bash-3.2 syntax gate checks code after `$#`, `${#…}` and `${x#…}` on the same line, and checks `local -A`, `typeset -A` and `declare -gA`.

<!-- Board impact: none. A helper script's ticket-prefix output and a CI gate change. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05.

- **The probe's awk needs intervals.** `top_prefix` (`skills/plot/scripts/plot-detect-repo.sh:67`) uses `/[A-Z][A-Z0-9]{1,9}-[0-9]+/`. mawk 1.3.4-20200120, the default `awk` of Ubuntu 22.04 and Debian 12, does not support `{1,9}`, so the pattern matches nothing and the probe reports no ticket scheme for a repository that uses Jira. CI runs `ubuntu-latest` (24.04) and macOS awk, which both support intervals, so neither shows it (#2704).
- **The probe keeps only the first match on a line.** awk `match()` returns the leftmost match. For `Fix UTF-8 decoding for QUACDS-12` the probe counts `UTF` and not `QUACDS`; for `xFOO-1 QUACDS-2` it counts nothing, because the first match fails the boundary check. `proposeStack` reads these counts with a two-occurrence threshold (#2704).
- **The bash-3.2 gate cuts code at `#`.** `scripts/check-bash32-syntax.sh:141` strips `(^|[^\\])#.*$`, which cuts at `$#`, `${#arr[@]}`, `${x#pre}` and a quoted `'#'`. `[ $# -gt 0 ] && mapfile -t a < f` passes the gate (#2681).
- **The gate's path filters drop code lines.** `:81` and `:158` filter `/scripts/board/` and `/test/` over the whole `file:line:body` text, so a code line that mentions such a path is dropped (#2681).
- **The gate misses spellings of associative arrays.** `:110` matches `declare -A` only, not `local -A`, `typeset -A`, `declare -gA` (#2681).
- No shipped script holds a real bash-4 construct today; the gate findings are false negatives, and they matter on the macOS bash 3.2 an adopter runs.

## Design

### Approach

- **Probe:** `top_prefix` uses `grep -noE '[A-Z][A-Z0-9]+-[0-9]+'` with a length check of at most 10 prefix characters in the pipeline, removes the number, de-duplicates on `line:prefix`, drops the line number and counts. The `\b` boundary keeps `grep -oE`'s meaning, with `_` as a word character. No interval expression is left in awk.
- **Gate:** a `#` starts a comment only at line start or after whitespace (`(^|[[:space:]])#`). The path filters apply to the file name (`${hit%%:*}`), not the whole hit. The associative-array pattern covers `local`, `typeset` and `declare` with any flag group holding `A`.
- `scripts/check-shell-lines.sh` ratchets shipped shell lines; the probe change removes as many lines from `plot-detect-repo.sh` as it adds.

### Open Questions

None.

## Slices

### Ticket probe

- `bug/the-ticket-probe-runs-on-mawk` — `top_prefix` counts every ticket prefix on a line once, with no awk interval expression <!-- tests: test/reconcile/init.test.mjs cases that fail before the fix: subjects "Fix UTF-8 decoding for QUACDS-12" and "QUACDS-13 more" give QUACDS with count 2; "xFOO-1 QUACDS-2" counts QUACDS; a test that runs top_prefix with an awk stub rejecting {n,m} still finds the prefix --> → #3924

### Bash 3.2 gate

- `bug/the-bash32-gate-reads-past-a-hash` — `check-bash32-syntax.sh` strips comments only at a word start, filters paths on the file name, and matches every associative-array spelling <!-- tests: test/reconcile cases for the gate that fail before the fix: a fixture line "[ $# -gt 0 ] && mapfile -t a < f" is refused; "n=${#a[@]}; declare -A m" is refused; "local -A m" is refused; a fixture line mentioning $ROOT/scripts/board/x with mapfile is refused; the shipped tree still reads clean --> → #3929

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Could, both slices. The probe slice bites the first time someone adopts Plot on Ubuntu 22.04 or Debian 12; the gate slice prevents a bash-4 construct reaching macOS. The two slices touch different files and do not depend on each other.

**Proof:** the mawk claim comes from the review of #2703, which could not run it. The probe slice's test uses an awk stub; a person can confirm on an Ubuntu 22.04 machine with `mawk -W version`.

**Scope:** #2704's LOW findings (the RSTART comment, the `plot-board-setup` paragraph order) and #2681's LOW findings (the marker that satisfies its own guard, grep errors read as clean, `|&` and `@Q` spellings, stale comments, test-file problems) and its `${x^}` MEDIUM sub-point stay on the issues.
