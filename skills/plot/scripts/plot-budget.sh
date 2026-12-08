#!/usr/bin/env bash
# Plot helper: the budget record's SHELL half — what this computer has spent,
# per (connector, account, bucket).
#
# SOURCED, NOT RUN, by `plot-host.sh`. `. "$here/plot-budget.sh"` defines
# `budget_path`, `budget_append` and `budget_rate`; the file does nothing else
# on load. Same shape and same reason as `plot-pr-merged.sh` and
# `plot-worker-state.sh`: the caller parses its own `$@`, so a file that ran an
# argument parser at load time could not be sourced.
#
# IT APPENDS, READS TWO GENERATIONS UNDER A COUNTER, AND ROTATES BY RENAME. The
# record is three files: `budget.tsv` (current generation), `budget.tsv.1`
# (previous) and `budget.gen`, a generation counter. A rotation renames the
# current file over the previous one; it never rewrites either.
#
# ROTATION BY RENAME, NOT BY WRITE-ASIDE, AND THE DIFFERENCE IS MEASURED. The
# port's `truncate()` read the live lines, wrote them aside and renamed the copy
# over the record: over a 46 MB ledger with four appenders writing 600 lines,
# **59 of the 600 appends were lost** in one 660 ms window. A line appended
# between the read and the rename is not in the kept set, and an appender whose
# `O_APPEND` descriptor opened the old inode writes into the unlinked file. A
# rename loses nothing, because an append that races it lands in one of the two
# files and the reader reads both: 11 of 11 trials, 600 of 600 visible. So
# `truncate()` is gone from the port and from the adapter.
#
# THE APPENDER NEVER WAITS. An appender that finds the lock held by a live owner
# appends and moves on — `O_APPEND` atomicity below `PIPE_BUF` is what makes the
# record lock-free, and an appender that blocked on a rotation would put a lock
# on plot's hot path to save a rename nobody is waiting for.
#
# WHY A SECOND IMPLEMENTATION OF A FORMAT THE DOMAIN ALREADY ENCODES. The
# spenders are eleven shell scripts, a board and a person at a terminal, and
# only the board is TypeScript. A shell that had to start `node` to record one
# call would add ~40 ms and a runtime dependency to every host call plot makes —
# on the hot path, to write one line. So the format is written twice and pinned
# by a test that decodes shell output with `decodeEntry`: the drift risk is
# real, and a contract test is the answer to it rather than a slower appender.
#
# THE FORMAT IS `packages/domain/src/entities/budget.ts`'s AND NOT THIS FILE'S.
# Twelve tab-separated fields behind a `b2` marker:
#
#   b2 <connector> <account> <bucket> <at-ms> <spent> <limit> <remaining> <reset-ms> <basis> <caller> <op>
#
# `caller` is `$PLOT_CALLER`, or else the file name of the script that started
# `plot-host.sh`; `op` is the host operation. A reader also accepts the ten-field
# `b1` line, which has neither.
#
# `-` is the absent marker, and ABSENT IS NOT ZERO: a `remaining` of 0 means
# the bucket is spent and every call is refused, while `-` means the connector
# did not say. Writing null as 0 would make silence read as exhaustion.
#
# APPEND-ONLY AND LOCK-FREE, AND THE LINE CAP IS WHY. Concurrent `O_APPEND` is
# atomic only below `PIPE_BUF`, which `getconf PIPE_BUF /` reports as **512**
# on this fleet's macOS machines — not the 4096 a reader assuming Linux would
# take. So every line is measured before it is written and an over-long one is
# REFUSED rather than shortened: a torn line loses the concurrent writer's line
# too, so dropping one spend is cheaper than corrupting another's.
#
# THE BUCKET IS THE CONNECTOR'S OWN WORD, AND ONE CONNECTOR HAS SEVERAL. GitHub
# meters `core` and `graphql` as independent 5000-request pools, named by
# `X-RateLimit-Resource` on the response of a call that was going to happen
# anyway. Measured 2026-09-01 on one account at one moment: `core` 4990 of 5000,
# `graphql` **0** of 5000. A record keyed to one undifferentiated pool describes
# neither — it reports room while every `gh pr` call is refused, and refuses
# calls that would have gone to the pool with 4990 left. Nothing here validates
# the name: a connector nobody has written an adapter for names a third thing.
#
# THE RECORD IS THE COMPUTER'S, NOT THE CHECKOUT'S. Measured 2026-09-01: two
# GitHub checkouts on this computer share the account `jwloka`, so a
# per-checkout `.plot/state/` would let each read a full 5000 while the other
# spent it — the over-spend the record exists to prevent, reproduced by storing
# it in the wrong place. `$PLOT_BUDGET_HOME` is the ONE override, and it is the
# same variable `budget-file.ts` reads.

# The record's directory, then its file. Nothing here reads a repository root, a
# git directory or a working directory — that absence is the fix.
budget_path() {
  local home="${PLOT_BUDGET_HOME:-}"
  if [ -z "$home" ]; then
    [ -n "${HOME:-}" ] || return 1
    home="$HOME/.plot/state"
  fi
  printf '%s\n' "$home/budget.tsv"
}

# The most bytes one appended line may occupy, newline included. Mirrors
# `MAX_LINE_BYTES` in `packages/domain/src/entities/budget.ts`, and a test pins
# the two together.
BUDGET_MAX_LINE_BYTES=512

# Strips what the format cannot carry from a key part. A tab would add a field
# and a newline would add a line, so both are replaced rather than escaped: the
# only inputs are a connector, an account and a bucket name, none of which any
# connector spells with whitespace.
budget_clean() {
  printf '%s' "$1" | tr '\t\r\n' '___'
}

# A number, or the absent marker for anything that is not one. A non-numeric
# reading is ABSENT rather than zero, for the reason above.
budget_num() {
  case "$1" in
    ''|'-') printf '%s' '-' ;;
    *) if [[ "$1" =~ ^-?[0-9]+$ ]]; then printf '%s' "$1"; else printf '%s' '-'; fi ;;
  esac
}

# Now, in epoch milliseconds.
#
# `EPOCHREALTIME` FIRST, BECAUSE IT COSTS NO PROCESS. It is a bash 5 builtin
# holding `seconds.microseconds`, so the milliseconds are a substring — and this
# runs beside every host call, where a `fork`+`exec` per line is a cost the
# record should not impose.
#
# THE FALLBACK IS SECONDS, AND IT IS NOT MERELY DEFENSIVE. macOS ships bash 3.2
# at `/bin/bash`, where `EPOCHREALTIME` does not exist; `date +%s%3N` is GNU-only
# and prints a literal `3N` on the BSD `date` beside it, which would write a
# timestamp no reader can decode. So seconds are read portably and multiplied.
#
# SECOND RESOLUTION COSTS A SPAN, NOT A COUNT. Several lines inside one second
# share a timestamp, so a window holding only those reports `spanMs: 0` and
# `perHour: null` — an absent rate, which is the honest answer to *how fast* when
# the record cannot yet say. The spend COUNT is exact either way, and a window
# wide enough to divide a cadence by spans minutes rather than milliseconds.
budget_now_ms() {
  if [ -n "${EPOCHREALTIME:-}" ]; then
    # `1788341828.708210` → `1788341828708`. The locale decides the separator,
    # so both are matched rather than assuming a dot.
    local whole frac
    whole="${EPOCHREALTIME%%[.,]*}"
    frac="${EPOCHREALTIME#*[.,]}"
    if [ "$frac" != "$EPOCHREALTIME" ]; then
      frac="${frac}000"
      printf '%s%s\n' "$whole" "${frac:0:3}"
      return
    fi
  fi
  printf '%s000\n' "$(date +%s)"
}

# ── Rotation ─────────────────────────────────────────────────────────────────
#
# THE GENERATION IS 24 HOURS AND EVERY WINDOW IS AT MOST ONE HOUR. The
# generation length is 24 times `BUDGET_FALLBACK_WINDOW_MS`, the upper bound of
# every spend window, so a line inside a live window is never in the generation a
# rotation discards. A contract test asserts that this exceeds the domain's
# `FALLBACK_WINDOW_MS`, so a longer window added later fails loudly rather than
# dropping live lines.
BUDGET_GENERATION_MS=86400000

# How long a lock may stand before it is stale. A rotation is two renames, so a
# lock older than this describes an owner that died rather than one still working.
BUDGET_LOCK_STALE_MS=10000

# The previous generation, the counter, and the lock, all beside the record.
budget_prev_path() { printf '%s\n' "$(budget_path).1"; }
budget_gen_path() { local p; p="$(budget_path)" || return 1; printf '%s\n' "${p%/*}/budget.gen"; }
budget_lock_path() { local p; p="$(budget_path)" || return 1; printf '%s\n' "${p%/*}/budget.lock"; }
budget_break_path() { local p; p="$(budget_path)" || return 1; printf '%s\n' "${p%/*}/budget-lock-broken.tsv"; }

# The generation counter. A MISSING COUNTER READS AS 0, so the first release
# reads an unrotated ledger correctly — absence is the state of every machine
# that has not rotated yet, and reporting it as broken would make a working
# record look faulty. Anything that is not a number reads as 0 for the same
# reason: a torn counter must not stop a read.
budget_gen_read() {
  local path value
  path="$(budget_gen_path)" || { printf '0\n'; return 0; }
  { IFS= read -r value; } 2>/dev/null <"$path" || value=''
  case "$value" in
    ''|*[!0-9]*) printf '0\n' ;;
    *) printf '%s\n' "$value" ;;
  esac
}

# Publishes a counter value. WRITTEN ASIDE AND RENAMED, so a reader never sees a
# partial number: a redirect creates the name before the content, and a reader
# that opened it between the two would read an empty counter as 0 and believe no
# rotation was in progress.
budget_gen_write() {
  local value="${1:-0}" path scratch
  path="$(budget_gen_path)" || return 1
  mkdir -p "${path%/*}" 2>/dev/null || return 1
  # bash 3.2 has no `BASHPID`, and under `set -u` the bare name ends the shell:
  # `$RANDOM` stands in, and it differs between subshells.
  scratch="$path.$$.${BASHPID:-$RANDOM}.tmp"
  printf '%s\n' "$value" >"$scratch" 2>/dev/null || return 1
  mv -f "$scratch" "$path" 2>/dev/null || { rm -f "$scratch" 2>/dev/null; return 1; }
  return 0
}

# The first line's timestamp of a generation, or nothing where it cannot be read.
#
# THE BRACES MATTER. `{ read …; } 2>/dev/null < "$file"` catches the redirection
# error; a trailing `2>/dev/null` on the `read` alone does not, and the moment
# after a rename is exactly when that redirection fails.
budget_first_at() {
  local file="${1:-}" line at
  { IFS= read -r line; } 2>/dev/null <"$file" || return 1
  at="$(printf '%s' "$line" | LC_ALL=C awk -F'\t' '{print $5}')"
  case "$at" in
    ''|*[!0-9]*) return 1 ;;
  esac
  printf '%s\n' "$at"
}

# Is the current generation older than one generation length?
#
#   budget_rotation_due <now-ms>
#
# Exit 0 where a rotation is due. A record with no first line, no readable
# timestamp or no file at all is NOT due: absence is not age.
budget_rotation_due() {
  local now="${1:-}" path at
  path="$(budget_path)" || return 1
  at="$(budget_first_at "$path")" || return 1
  [ -n "$now" ] || now="$(budget_now_ms)"
  [ "$(( now - at ))" -ge "$BUDGET_GENERATION_MS" ]
}

# This process's owner line: pid and the moment it took the lock.
budget_owner_line() { printf '%s\t%s\n' "$$" "${1:-0}"; }

# The owner line inside a lock directory, or nothing.
budget_lock_owner() {
  local dir="${1:-}" line
  { IFS= read -r line; } 2>/dev/null <"$dir/owner" || return 1
  printf '%s\n' "$line"
}

# Is this lock held by a live owner?
#   0 = held     1 = stale (dead pid, or older than the bound)
#
# A PID THE TABLE CANNOT BE ASKED ABOUT KEEPS ITS LOCK, `budget_slot_held`'s
# rule: breaking a lock on the strength of not knowing would rotate under a live
# rotator, and the loss that causes is the one rotation exists to avoid.
budget_lock_held() {
  local dir="${1:-}" now="${2:-}" line pid at
  line="$(budget_lock_owner "$dir")" || return 1
  pid="${line%%$'\t'*}"; at="${line##*$'\t'}"
  case "$pid" in ''|*[!0-9]*) return 1 ;; esac
  kill -0 "$pid" 2>/dev/null || return 1
  case "$at" in ''|*[!0-9]*) return 0 ;; esac
  [ -n "$now" ] || now="$(budget_now_ms)"
  [ "$(( now - at ))" -lt "$BUDGET_LOCK_STALE_MS" ]
}

# Breaks a stale lock, and takes only the lock it inspected.
#
#   budget_lock_break <now-ms>
#
# RENAME FIRST, COMPARE SECOND. The breaker reads the owner line, renames the
# lock directory to a unique name, then reads the owner line inside the renamed
# directory and compares. Rename is atomic, so at most one process moves a given
# directory:
#
# - **Match**: it broke the stale lock. It records one line in
#   `budget-lock-broken.tsv` and on stderr, removes the renamed directory, and
#   repairs an odd counter.
# - **Mismatch**: it moved a FRESH owner's live lock. It records nothing and does
#   not rotate; the fresh owner's pre-`mv` check of its own owner line then fails,
#   so that rotator stops without renaming.
#
# Round 3 measured the unguarded version: two breakers both rotated, and 20
# live-window lines read as 0. Only the breaker whose line matched writes a
# record, so each break is recorded exactly once.
#
# DELETES ONLY A PATH IT HOLDS BY NAME. The renamed directory is unique to this
# process, and it is removed by that exact name — never a glob.
budget_lock_break() {
  local now="${1:-}" lock before after moved rc=1
  lock="$(budget_lock_path)" || return 1
  [ -d "$lock" ] || return 1
  [ -n "$now" ] || now="$(budget_now_ms)"

  before="$(budget_lock_owner "$lock")" || before=''
  if budget_lock_held "$lock" "$now"; then return 1; fi

  moved="$lock.broken.$$.${RANDOM}${RANDOM}"
  mv "$lock" "$moved" 2>/dev/null || return 1
  after="$(budget_lock_owner "$moved")" || after=''

  if [ "$before" = "$after" ] && [ -n "$before" ]; then
    local pid at age break_file
    pid="${before%%$'\t'*}"; at="${before##*$'\t'}"
    case "$at" in ''|*[!0-9]*) age='-' ;; *) age="$(( now - at ))" ;; esac
    break_file="$(budget_break_path)" || break_file=''
    if [ -n "$break_file" ]; then
      printf 'b1\t%s\t%s\t%s\n' "$now" "$pid" "$age" >>"$break_file" 2>/dev/null || true
    fi
    echo "plot-budget: broke a stale rotation lock (pid=$pid age=${age}ms)" >&2
    rc=0
  fi

  rm -rf "$moved" 2>/dev/null || true

  # AN ODD COUNTER IS REPAIRED ONLY BY THE BREAKER WHOSE LINE MATCHED. A
  # mismatching breaker moved a live lock and knows nothing about the counter;
  # writing it even would clear a rotation still in progress.
  if [ "$rc" -eq 0 ]; then
    local gen
    gen="$(budget_gen_read)"
    if [ $(( gen % 2 )) -eq 1 ]; then budget_gen_write "$(( gen + 1 ))" || true; fi
  fi
  return "$rc"
}

# Checks the lock and breaks it where it is stale. The one entry point for both
# triggers: an appender whose rotation is due finds the lock held, and any
# appender or reader that reads an ODD counter.
#
# THE SECOND TRIGGER IS WHY THIS IS NOT GATED ON A DUE ROTATION. A rotator killed
# after its `mv` and before its even write leaves a YOUNG `budget.tsv`, so no
# rotation is due for 24 h — and without this trigger the lock and the odd
# counter would stand for that long. Round 2 measured the consequence: 50 later
# appends, each due to rotate, never rotated.
budget_lock_recover() {
  local now="${1:-}" lock
  lock="$(budget_lock_path)" || return 1
  [ -d "$lock" ] || return 1
  budget_lock_break "$now"
}

# Rotates the current generation, under the lock.
#
#   budget_rotate <now-ms>
#
# Exit 0 where the rename happened. The sequence is a writer's half of a sequence
# lock: odd counter, rename, even counter.
#
# THE AGE CONDITION AND THE OWNER LINE ARE BOTH RE-READ IMMEDIATELY BEFORE THE
# `mv`. This one check makes a second rotation within a generation impossible,
# whoever holds the lock: the file a rotation leaves behind is new, so the age
# condition is false for it. Round 3 forced a second rotation 0.4 s after the
# first and 3 of 600 lines went in 5 of 5 trials — that is the discard this check
# refuses, and an implementation without it passes the one-rotation race.
#
# THE OWNER LINE GUARDS AGAINST A BREAKER. A breaker that moved this lock by
# mistake leaves no owner line to match, so a rotator whose lock was moved stops
# without renaming rather than rotating beside the process that took it.
budget_rotate() {
  local now="${1:-}" lock path prev gen owner
  path="$(budget_path)" || return 1
  lock="$(budget_lock_path)" || return 1
  prev="$(budget_prev_path)" || return 1
  [ -n "$now" ] || now="$(budget_now_ms)"

  mkdir -p "${path%/*}" 2>/dev/null || return 1
  # THE LOCK IS A `mkdir`, NEVER `flock`, which macOS does not ship. `mkdir`
  # fails where the name is taken, which is the whole of the mutual exclusion.
  mkdir "$lock" 2>/dev/null || return 1

  owner="$(budget_owner_line "$now")"
  printf '%s\n' "$owner" >"$lock/owner" 2>/dev/null || { rm -rf "$lock" 2>/dev/null; return 1; }

  gen="$(budget_gen_read)"
  # THE NEXT ODD NUMBER. A reader that sees it retries, and a reader that sees it
  # with no live owner runs the stale-lock check.
  if [ $(( gen % 2 )) -eq 1 ]; then gen=$(( gen + 1 )); fi
  budget_gen_write "$(( gen + 1 ))" || { rm -rf "$lock" 2>/dev/null; return 1; }

  local rc=1
  if budget_rotation_due "$now" && [ "$(budget_lock_owner "$lock" 2>/dev/null || true)" = "$owner" ]; then
    # O(1) AT ANY SIZE, and it loses no append: a writer that races this lands in
    # one of the two files and the reader reads both.
    if mv -f "$path" "$prev" 2>/dev/null; then rc=0; fi
  fi

  budget_gen_write "$(( gen + 2 ))" || true
  # REMOVED ONLY WHERE THE LINE IS STILL THIS PROCESS'S. A lock a breaker moved
  # belongs to whoever created the directory standing there now.
  if [ "$(budget_lock_owner "$lock" 2>/dev/null || true)" = "$owner" ]; then
    rm -rf "$lock" 2>/dev/null || true
  fi
  return "$rc"
}

# Rotates where one is due, and never makes its caller wait.
#
#   budget_rotate_if_due <now-ms>
#
# Called by `budget_append` before it appends and by `budget_rate_read` before it
# reads. Both triggers live here: a due rotation whose lock is held runs the
# stale-lock check, and an odd counter runs it whether or not a rotation is due.
budget_maybe_rotate() {
  local now="${1:-}" lock gen
  [ -n "$now" ] || now="$(budget_now_ms)"
  lock="$(budget_lock_path)" || return 0

  # TRIGGER TWO, AND IT IS FIRST because it covers the case no rotation is due
  # for: a rotator killed after its `mv`.
  gen="$(budget_gen_read)"
  if [ $(( gen % 2 )) -eq 1 ]; then budget_lock_recover "$now" || true; fi

  budget_rotation_due "$now" || return 0

  if [ -d "$lock" ]; then
    # TRIGGER ONE. A live owner keeps its lock and this appender moves on.
    budget_lock_recover "$now" || return 0
  fi
  budget_rotate "$now" || return 0
  return 0
}

# Appends one line: what a call spent, and what the response said.
#
#   budget_append <connector> <account> <bucket> <spent> <limit> <remaining> <reset-seconds> <basis> [op]
#
# `limit`, `remaining` and `reset` may be empty or `-` where the connector did
# not report them; `reset` is epoch SECONDS in, epoch MILLISECONDS on disk,
# matching what `plot-host.sh limit` prints and what `budget.ts` stores.
#
# NEVER FAILS ITS CALLER. Recording is bookkeeping beside a host call that has
# already happened, so a record that cannot be written must not turn a
# successful call into a failed one. Every failure path returns 0 after writing
# nothing; a caller that wants to know asks `budget_rate`.
budget_append() {
  local connector="${1:-}" account="${2:-}" bucket="${3:-}" spent="${4:-1}"
  local limit="${5:-}" remaining="${6:-}" reset="${7:-}" basis="${8:-unknown}"
  local path line reset_ms

  # A basis this record does not know degrades to `unknown`, the same direction
  # `limitOf` degrades in: a word nobody has seen must never arrive as `actual`,
  # which is the one basis a caller is entitled to trust.
  case "$basis" in
    actual|predicted|unknown) ;;
    *) basis=unknown ;;
  esac

  # An `unknown` basis carries a null limit whatever was passed. The two would
  # otherwise be able to disagree, and a number tagged *unknown* is the collapse
  # slice 1 exists to refuse.
  if [ "$basis" = unknown ]; then limit=''; fi

  reset_ms='-'
  if [ -n "$reset" ] && [ "$reset" != '-' ] && [[ "$reset" =~ ^[0-9]+$ ]]; then
    reset_ms="${reset}000"
  fi

  path="$(budget_path)" || return 0
  line="$(printf 'b2\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s' \
    "$(budget_clean "$connector")" \
    "$(budget_clean "$account")" \
    "$(budget_clean "$bucket")" \
    "$(budget_now_ms)" \
    "$(budget_num "$spent")" \
    "$(budget_num "$limit")" \
    "$(budget_num "$remaining")" \
    "$reset_ms" \
    "$basis" \
    "$(budget_clean "${PLOT_CALLER:-$(ps -o args= -p "$PPID" 2>/dev/null | awk '{ n = $1; for (i = 1; i <= NF; i++) if ($i ~ /[.](sh|mjs|js)$/) { n = $i; break } } END { sub(/.*\//, "", n); print (n == "" ? "unknown" : substr(n, 1, 64)) }')}")" "$(budget_clean "${9:-unknown}")")"

  # MEASURED IN BYTES, NOT CHARACTERS, and the newline counts. `LC_ALL=C wc -c`
  # counts what the kernel writes; a UTF-8 account name costs more than its
  # length, and the cap is the kernel's guarantee.
  local bytes
  bytes="$(printf '%s\n' "$line" | LC_ALL=C wc -c | tr -d ' ')"
  if [ "${bytes:-0}" -gt "$BUDGET_MAX_LINE_BYTES" ]; then
    # REFUSED, NOT TRUNCATED, and it says so. Shortening the line would write a
    # spend against a key nobody can read back, and a silent refusal would make
    # a systematically over-long key look like an idle account.
    echo "plot-budget: refusing a ${bytes}-byte line over the ${BUDGET_MAX_LINE_BYTES}-byte cap — this call went unrecorded (connector=$connector bucket=$bucket)" >&2
    return 0
  fi

  mkdir -p "$(dirname "$path")" 2>/dev/null || return 0

  # ROTATES BEFORE IT APPENDS, AND NEVER WAITS TO. `budget_maybe_rotate` returns 0
  # on every path — a lock held by a live owner, a rotation that lost its race, a
  # counter it could not write — so the append below happens either way. An
  # appender that blocked on a rotation would put a lock on plot's hot path.
  budget_maybe_rotate || true

  # ONE `printf`, ONE `>>`. The redirection opens with `O_APPEND` and the single
  # write is what the atomicity guarantee is about; two writes could interleave
  # however short each was.
  #
  # AN APPEND THAT RACES THE RENAME IS NOT LOST. It lands in whichever file the
  # descriptor resolved to, and the reader reads both generations: 11 of 11
  # trials, 600 of 600 lines visible.
  printf '%s\n' "$line" >>"$path" 2>/dev/null || true
  return 0
}

# How many calls this budget spent inside its window, and how fast.
#
#   budget_rate <connector> <account> <bucket> [now-ms]
#
# Prints one JSON object:
#   {"spent":N,"spanMs":N,"perHour":N|null,"lines":N,"unreadable":N,
#    "limit":N|null,"remaining":N|null,"resetAt":N|null,
#    "basis":"actual|predicted|unknown"}
#
# OVER THE CONNECTOR'S WINDOW, NEVER THE WHOLE FILE, and that is the whole
# reason the window exists. Measured 2026-09-01, one board at 5 s and eleven
# scripts at 90 s append ~1,160 lines an hour: a rate divided by an
# ever-growing span approaches zero, which relaxes the cadence forever — the
# opposite of what the record is for.
#
# THE WINDOW IS READ FROM A RESET THAT HAS PASSED, never computed from one still
# in the future. A reset an hour out, minus an hour, lands on `now` and would
# discard every line ever written. Same rule as `windowStart` in
# `packages/domain/src/rules/budget-record.ts`, and a test pins them together.
BUDGET_FALLBACK_WINDOW_MS=3600000

# AN EMPTY BUCKET MEANS EVERY BUCKET, and that is the account-wide question
# rather than a missing argument. One connector meters several pools
# independently — GitHub's `core` and `graphql` — and a caller asking *how fast
# is this account going?* is asking about all of them: an account spends every
# bucket it has, and a cadence divided by one pool's rate would ignore the
# traffic on the other.
#
# THE VERDICT IS NOT SUMMED, and the aggregate deliberately does not report one.
# `remaining` and `basis` describe the NEWEST live line across the buckets,
# which is a reading about whichever pool was spent last — so a caller deciding
# whether a bucket is spent must name that bucket. `graphql_budget_spent` does,
# and this is why.
# THE ZERO ANSWER, and it is a well-formed reading rather than a failure: a
# machine that has not spent has spent nothing.
BUDGET_ZERO_ANSWER='{"spent":0,"spanMs":0,"perHour":null,"lines":0,"unreadable":0,"limit":null,"remaining":null,"resetAt":null,"basis":"unknown","read":0}'

# READS TWO GENERATIONS UNDER THE COUNTER, like a sequence lock:
#
# 1. Read `budget.gen` as `g1`. An ODD value means a rotation is in progress, or
#    a rotator died — run the stale-lock check, then retry.
# 2. Read `budget.tsv`, then `budget.tsv.1`, THROUGH ONE PIPE.
# 3. Read `budget.gen` as `g2`. A value that differs from `g1` means a rotation
#    landed during the read; discard the answer and retry.
#
# THE ORDER IN STEP 2 IS DELIBERATE: CURRENT FIRST, THEN PREVIOUS. A rotation
# between the two reads makes the reader see the old current file twice — it
# counts that generation twice and never misses it, and the counter check then
# discards the answer. The reverse order skips the whole live generation: round 2
# measured `spent` 0 for it.
#
# NO FILE NAME IS EVER PASSED TO `awk`. BSD awk 20200816 and gawk both exit 2
# before `END` on a missing input file, and the `|| echo` fallback below would
# turn that into spent 0 — the direction that GRANTS headroom. `.1` is missing on
# every machine until its first rotation and `budget.tsv` is missing after each
# rotation until the next append, so both are normal states and each reads as
# empty through `{ cat …; cat …; } 2>/dev/null`.
#
# AFTER THREE RETRIES IT ANSWERS FROM THE LAST READ AND SAYS SO. The answer
# carries `"rotating":true` and can only OVER-count, which makes
# `graphql_budget_spent` more cautious and never less.
BUDGET_READ_RETRIES=3

budget_rate_read() {
  local connector="${1:-}" account="${2:-}" bucket="${3:-}" now="${4:-}"
  local path prev answer g1 g2 attempt=0
  [ -n "$now" ] || now="$(budget_now_ms)"
  path="$(budget_path)" || { echo "$BUDGET_ZERO_ANSWER"; return 0; }
  prev="$(budget_prev_path)"

  while : ; do
    g1="$(budget_gen_read)"
    if [ $(( g1 % 2 )) -eq 1 ]; then
      # A ROTATION IS IN PROGRESS, OR A ROTATOR DIED. The check is the same one
      # an appender runs, and it is what stops an odd counter standing for 24 h.
      budget_lock_recover "$now" || true
      if [ "$attempt" -lt "$BUDGET_READ_RETRIES" ]; then
        attempt=$(( attempt + 1 ))
        continue
      fi
    fi

    answer="$(budget_rate_pass "$connector" "$account" "$bucket" "$now" "$path" "$prev")"

    g2="$(budget_gen_read)"
    if [ "$g2" = "$g1" ] && [ $(( g2 % 2 )) -eq 0 ]; then
      printf '%s\n' "$answer"
      return 0
    fi

    if [ "$attempt" -ge "$BUDGET_READ_RETRIES" ]; then
      # THE LAST READ, MARKED. It can only over-count, because a rotation during
      # the read makes the live generation read twice and never skipped.
      printf '%s,"rotating":true}\n' "${answer%\}}"
      return 0
    fi
    attempt=$(( attempt + 1 ))
  done
}

# One pass over both generations. The `awk` half of the reader; the counter check
# above decides whether its answer is kept.
budget_rate_pass() {
  local connector="${1:-}" account="${2:-}" bucket="${3:-}" now="${4:-}"
  local path="${5:-}" prev="${6:-}"

  # `|| true` ON EACH `cat`, AND `pipefail` IS WHY. A missing generation is the
  # normal state — `.1` until the first rotation, `budget.tsv` between a rotation
  # and the next append — and under `set -o pipefail`, which `plot-host.sh` sets,
  # a failing `cat` fails the WHOLE pipeline however well `awk` answered. The
  # `|| echo` fallback below then fires beside a perfectly good answer and the
  # caller reads TWO JSON objects: measured, `plot-host.sh spend-rate` printed
  # the same object twice and `JSON.parse` refused it. The redirection silences
  # the message; only this silences the status.
  { cat -- "$path" || true; cat -- "$prev" || true; } 2>/dev/null | LC_ALL=C awk -v want_c="$connector" -v want_a="$account" -v want_b="$bucket" \
      -v now="$now" -v fallback="$BUDGET_FALLBACK_WINDOW_MS" '
    BEGIN { FS = "\t"; unreadable = 0; n = 0; passed = -1; total = 0 }
    {
      # A NULL IS THE NORMAL CASE, not an error. The file is appended to by
      # processes that may be killed mid-write, so a torn tail, a blank line and
      # a line from a newer format are all things a reader meets — and every one
      # is skipped rather than thrown on. A reader that failed on one bad line
      # would report the whole account as unreadable, which reads as headroom.
      # WHAT THE PASS READ, ACROSS BOTH GENERATIONS, counted before any filter:
      # the `read` field is the bound this reader reports, and the bound is about
      # the FILE rather than about one key. It replaced a timing claim, which
      # measured machine load rather than the ledger.
      if ($0 == "") next
      total++
      # A `b1` line has 10 fields and a `b2` line 12; any other shape is unreadable.
      if (index(" 10b1 12b2 ", " " NF $1 " ") == 0) { unreadable++; next }
      if ($2 != want_c || $3 != want_a) next
      if (want_b != "" && $4 != want_b) next
      at = $5 + 0
      if ($5 !~ /^-?[0-9]+$/) { unreadable++; next }
      n++
      c_at[n] = at; c_spent[n] = ($6 ~ /^-?[0-9]+$/) ? $6 + 0 : 0
      c_limit[n] = $7; c_rem[n] = $8; c_reset[n] = $9; c_basis[n] = $10
      # The latest reset that has ALREADY happened is where the live window
      # starts: every line older than it describes a bucket that no longer
      # exists. A reset still in the future says only that the window has not
      # closed, and says nothing about when it opened.
      if ($9 ~ /^[0-9]+$/) { r = $9 + 0; if (r <= now && r > passed) passed = r }
    }
    END {
      from = now - fallback
      if (passed >= 0 && passed > from) from = passed
      spent = 0; oldest = -1; newest = -1
      limit = "null"; remaining = "null"; reset = "null"; basis = "unknown"
      for (i = 1; i <= n; i++) {
        if (c_at[i] < from) continue
        spent += c_spent[i]
        if (oldest < 0 || c_at[i] < oldest) oldest = c_at[i]
        # THE NEWEST LIVE LINE THAT CARRIES A READING, not simply the newest
        # line. Most calls cannot report a limit — `gh pr list` is a GraphQL
        # wrapper that exposes no headers — so they record a spend with an
        # `unknown` basis, and one of those arriving after a measurement would
        # erase it. Measured 2026-09-02 against the live host: `limit`
        # harvested `graphql 4391/5000 actual`, one `pr-state` followed, and the
        # bucket then read `remaining: null` — leaving the routing gate
        # permanently unable to see a spent pool, which is the defect this slice
        # exists to remove.
        #
        # A line the RESET has killed is a different case and is already gone:
        # the window filter above dropped it, because it describes a bucket that
        # no longer exists.
        if (c_basis[i] != "unknown" && (newest < 0 || c_at[i] >= newest)) {
          newest = c_at[i]
          limit = (c_limit[i] ~ /^-?[0-9]+$/) ? c_limit[i] : "null"
          remaining = (c_rem[i] ~ /^-?[0-9]+$/) ? c_rem[i] : "null"
          # THE MOMENT THE BUCKET REFILLS, WHICH THE RECORD HAS ALWAYS STORED
          # AND NEVER REPORTED. Field 9 was read for the window boundary above
          # and dropped; a caller reacting to a refusal needs it, and reading it
          # from a second `rate_limit` call would be both metered and wrong —
          # measured 2026-09-01, that endpoint reported 5000 while the headers
          # read 0.
          #
          # THE RESET STILL IN THE FUTURE IS THE ONE A CALLER WAITS FOR, and it
          # is deliberately not the one `windowStart` uses: that boundary needs
          # a reset that has PASSED, because a future one says only that the
          # window has not closed. The two read the same field for opposite
          # halves of the same fact.
          reset = (c_reset[i] ~ /^[0-9]+$/) ? c_reset[i] : "null"
          basis = c_basis[i]
          if (basis != "actual" && basis != "predicted") basis = "unknown"
          # `unknown` IS NOT HEADROOM. A stored number tagged unknown is not a
          # reading, so it is reported as absent rather than as room.
          if (basis == "unknown") { limit = "null"; remaining = "null"; reset = "null" }
        }
      }
      span = (oldest < 0) ? 0 : now - oldest
      if (span < 0) span = 0
      if (span > 0) {
        rate = sprintf("%.2f", spent * fallback / span)
      } else {
        # NO SPAN, NO RATE. One line, or several written in the same
        # millisecond, divides by zero — and an invented rate would be the
        # cadence input this slice exists to make honest.
        rate = "null"
      }
      printf "{\"spent\":%d,\"spanMs\":%d,\"perHour\":%s,\"lines\":%d,\"unreadable\":%d,\"limit\":%s,\"remaining\":%s,\"resetAt\":%s,\"basis\":\"%s\",\"read\":%d}\n", \
        spent, span, rate, n, unreadable, limit, remaining, reset, basis, total
    }
  ' 2>/dev/null || echo "$BUDGET_ZERO_ANSWER"
}

# THE SAME ANSWER IS SCANNED FOR ONCE PER PROCESS, and that is the whole of this
# memo. Measured on `quatico/quaweb-website` at Plot 2.19.0: `budget.tsv` holds
# 312589 lines across 17.6 MB, one read of it takes **516 ms** against 5 ms over
# fifty lines, and a single `pr-list` calls this three times for the same answer.
# The file is append-only and a process that asks twice is asking about the same
# window, so the second scan buys nothing a caller can observe.
#
# THE MEMO IS A FILE, AND A VARIABLE ALONE COULD NOT HAVE WORKED. Every caller
# in `plot-host.sh` writes `rate="$(budget_rate ...)"`, and a command
# substitution is a SUBSHELL: a variable the function sets inside one dies when
# the substitution closes. Measured on this branch with a counter — three
# substituted calls on one key scanned the ledger 3 times with a variable memo
# in place, against 1 for three direct calls. A variable memo is not slow at the
# call sites that exist, it is ABSENT from them, and every behavioural test
# still passes because the three answers are identical.
#
# `$$`, NOT `BASHPID`, IS THE SCOPE. `$$` is the invoking shell's pid and is
# deliberately NOT updated inside a subshell, so it names the process TREE —
# which is exactly "the life of the process" this memo is bounded by. `BASHPID`
# tracks the fork and would give every substitution its own empty cache, which
# is the variable memo's defect with an extra file write.
#
# THE COST IS PAID BACK ABOUT TWO THOUSAND TIMES. Measured here: a builtin
# `read` of one memo line is 82 us and a write 153 us, against 188 ms for one
# scan of a 40000-line ledger and the 516 ms reported above. The read is a
# builtin with no fork, which is what keeps it in that range.
#
# PER PROCESS IS THE WHOLE BOUND. There is no TTL, no `stat` of the record and
# no invalidation hook, because a `plot-host.sh` invocation is short-lived and a
# memo that tried to notice the file moving would re-`stat` on every call — the
# cost this exists to remove, re-introduced in a smaller form. `budget_append`
# writes between two reads and the second read is deliberately served the first
# one's answer.
#
# THE KEY IS THE TRIPLE, NEVER ONE FIELD OF IT. An EMPTY bucket means *every
# bucket* and is a different question from any named one — `budget_rate_read`
# says so in its own words above, and the two live in one process: measured with
# a probe, one `pr-list` asks `(github,jwloka,'')` for the concurrency bound and
# `(github,jwloka,graphql)` for the transport choice. A memo keyed on less than
# the triple answers the first with the second's reading.
#
# AN EXPLICIT `now` BYPASSES THE MEMO ENTIRELY, and a reader will ask why. It is
# a FOURTH question rather than a fourth key: a caller naming a moment is asking
# what the record looked like THEN, and every window boundary above is computed
# from it. Keying on it would make every lookup a miss, because the callers that
# omit it get `budget_now_ms()` and differ by milliseconds — a memo that is dead
# code and still passes every behavioural test. Serving a memo across different
# `now` values would answer a named moment with another one's window. Only the
# callers that omit it — every one in `plot-host.sh` — are memoised.
#
# NOT-YET-COMPUTED AND COMPUTED-TO-EMPTY ARE TWO STATES, and the FILE'S
# EXISTENCE is what separates them. The zero object is a well-formed answer for
# a missing record and for a `budget_path` that failed, so it is CACHED like any
# other — a memo that treated it as no-answer-worth-keeping would restore the
# scan on exactly the machines with nothing to scan. The entry is never empty:
# `budget_rate_read` prints a JSON object on every path, so a zero-byte entry
# means a torn write and is re-read rather than served.
#
# PUBLISHED BY `mv`, NEVER BY `>`, for `budget_slot_acquire`'s reason one
# paragraph down: a redirect creates the NAME before the CONTENT, so a sibling
# subshell can open the file and read half an answer. The rename is atomic
# within a directory, so the name and the answer arrive together.
budget_rate() {
  local connector="${1:-}" account="${2:-}" bucket="${3:-}" now="${4:-}"

  # A caller that named a moment is asking a different question. Straight
  # through, neither read nor written.
  if [ -n "$now" ]; then
    budget_rate_read "$connector" "$account" "$bucket" "$now"
    return $?
  fi

  local key slot
  key="${connector}|${account}|${bucket}"
  # Every character a variable name may not hold becomes `_`. Two distinct
  # triples could collide only by differing in punctuation alone, which no
  # connector, account or bucket name does.
  slot="_budget_rate_memo_$(printf '%s' "$key" | LC_ALL=C tr -c '[:alnum:]_' '_')"

  # TIER ONE, FREE: the same shell asking twice. SET, NOT NON-EMPTY — the zero
  # object is a real answer and an empty one is a state this memo never stores.
  if eval "[ -n \"\${${slot}+set}\" ]"; then
    eval "printf '%s\\n' \"\${${slot}}\""
    return 0
  fi

  # TIER TWO, 82 us: a subshell asking what its parent already asked. This is
  # the tier that fires at every call site `plot-host.sh` actually has.
  local dir file answer
  dir="$(budget_memo_dir)" || dir=''
  if [ -n "$dir" ]; then
    file="$dir/$slot"
    # `-s`, NOT `-f`. A zero-byte entry is a torn write, never an answer.
    if [ -s "$file" ]; then
      IFS= read -r answer < "$file" 2>/dev/null || answer=''
      if [ -n "$answer" ]; then
        eval "${slot}=\$answer"
        printf '%s\n' "$answer"
        return 0
      fi
    fi
  fi

  local rc
  # THE EXIT CODE IS THE READ'S, never this wrapper's. `budget_rate_read`
  # returns 0 on every path today and its callers test the CONTENT, so a memo
  # that invented an exit status would be the one place the two disagree.
  answer="$(budget_rate_read "$connector" "$account" "$bucket")"; rc=$?
  if [ "$rc" -ne 0 ]; then
    # A read that failed is not an answer, so nothing is remembered: the next
    # caller asks again rather than inheriting a failure for the process life.
    printf '%s\n' "$answer"
    return "$rc"
  fi
  eval "${slot}=\$answer"
  # NEVER FAILS ITS CALLER, `budget_append`'s rule for the same reason: the memo
  # is an optimisation beside an answer that is already correct, so a cache that
  # cannot be written must not turn a good reading into a failed one.
  if [ -n "$dir" ] && mkdir -p "$dir" 2>/dev/null; then
    local scratch="$file.${BASHPID:-$RANDOM}.tmp"
    if printf '%s\n' "$answer" >"$scratch" 2>/dev/null; then
      mv -f "$scratch" "$file" 2>/dev/null || rm -f "$scratch" 2>/dev/null || true
    fi
  fi
  printf '%s\n' "$answer"
  return 0
}

# Where THIS PROCESS's memoised rates live, and it is deliberately not beside
# the record. `$PLOT_BUDGET_HOME/memo/<pid>` — same override as the record and
# the slots, so a test pointing `PLOT_BUDGET_HOME` at a sandbox gets a sandboxed
# cache too, and a `$PLOT_BUDGET_HOME` that cannot be resolved means no cache
# rather than a cache in the wrong place.
#
# `$$` IS THE DIRECTORY NAME because it is the one identifier that is stable
# across a command substitution — see `budget_rate` above, where that property
# is the whole reason this file exists. A pid is reused by the kernel after the
# process ends, so an entry could in principle be inherited by a later,
# unrelated process holding the same pid. That is bounded by `budget_memo_clear`
# below, which the adapter calls on exit, and it is why the cache holds a
# DERIVED reading rather than anything a caller could act on irreversibly: the
# worst case is one stale rate, which is the same staleness the memo grants
# within a process by design.
budget_memo_dir() {
  local home="${PLOT_BUDGET_HOME:-}"
  if [ -z "$home" ]; then
    [ -n "${HOME:-}" ] || return 1
    home="$HOME/.plot/state"
  fi
  printf '%s\n' "$home/memo/$$"
}

# Removes this process's memo directory. Called on exit by the adapter, so a
# long-lived machine does not accumulate one directory per `plot-host.sh` call.
#
# NEVER FAILS ITS CALLER. It runs in a trap beside work that has already
# happened, and a cache that cannot be cleared must not change an exit status.
budget_memo_clear() {
  local dir
  dir="$(budget_memo_dir)" || return 0
  case "$dir" in
    */memo/[0-9]*) rm -rf "$dir" 2>/dev/null || true ;;
  esac
  return 0
}

# ── The concurrency bound ────────────────────────────────────────────────────
#
# HOW MANY CALLS THIS ACCOUNT HAS OPEN AT ONCE, bounded across PROCESSES. The
# 2026-08-27 incident was eight WORKERS, each running this script once, so the
# count cannot live in a shell variable and cannot live in the board: a
# semaphore inside one process bounds nothing that incident measured.
#
# THE RECORD CANNOT HOLD IT. `budget.tsv` is append-only with a 512-byte line
# cap — the two properties that make it lock-free — and an in-flight count needs
# a DELETE on release. A process killed between claim and release would leave a
# line nothing removes, and the account would read as permanently full: the cap
# degrading into a deadlock, which is worse than the 403 it prevents. So the
# claims sit BESIDE the record, one file per slot, where releasing is an unlink.
#
# ONE DIRECTORY PER ACCOUNT, and it is the SAME one `slots-file.ts` uses —
# `$PLOT_BUDGET_HOME/slots/<account>/<index>`. The board and the workers compete
# for one cap or they do not compete at all.
#
# THE CLAIM IS PUBLISHED BY `ln`, NEVER BY `>`. A redirect creates the NAME
# before the CONTENT, so a second process can open the empty file, read no claim
# in it, and reclaim a slot the first is about to write into — measured in
# `slots-file.test.ts`, six processes taking five slots from a bound of three.
# `ln` publishes a file that is already complete and fails where the name is
# taken, so the name and the claim arrive together.

# Where one account's claims live. Same override as the record, deliberately:
# two halves of one budget must not resolve to two places.
budget_slots_dir() {
  local home="${PLOT_BUDGET_HOME:-}" account="${1:-}"
  if [ -z "$home" ]; then
    [ -n "${HOME:-}" ] || return 1
    home="$HOME/.plot/state"
  fi
  # The account is a string the record does not validate, so it can hold a
  # slash or a dot segment and a path built from it unchecked is a traversal.
  # Same substitution `slots-file.ts` makes, and for the same reason.
  account="$(printf '%s' "$account" | LC_ALL=C tr -c 'A-Za-z0-9._-' '_' | LC_ALL=C sed 's/\.\{2,\}/_/g')"
  [ -n "$account" ] || account='_'
  printf '%s\n' "$home/slots/$account"
}

# How long a claim may stand before it is reclaimable on age alone. Ten minutes,
# the same figure `CLAIM_STALE_MS` states and for the same reason: liveness is
# the measurement and this only catches what liveness cannot decide.
BUDGET_CLAIM_STALE_MS=600000

# Is this claim still held? Prints nothing; the exit code is the answer.
#   0 = held by a live process     1 = reclaimable
#
# A PID THE TABLE CANNOT BE ASKED ABOUT KEEPS ITS SLOT. Nothing silently reads
# unreachable as permission — reclaiming on a failed reading would raise the
# number of simultaneous callers on the strength of not knowing.
budget_slot_held() {
  local file="${1:-}" now="${2:-}" pid at
  [ -f "$file" ] || return 1
  pid="$(LC_ALL=C awk -F'\t' 'NR==1 {print $1}' "$file" 2>/dev/null)"
  at="$(LC_ALL=C awk -F'\t' 'NR==1 {print $3}' "$file" 2>/dev/null)"
  # A torn or empty claim names no process holding the slot.
  case "$pid" in ''|*[!0-9]*) return 1 ;; esac
  kill -0 "$pid" 2>/dev/null || return 1
  case "$at" in ''|*[!0-9]*) return 0 ;; esac
  [ -n "$now" ] || now="$(budget_now_ms)"
  [ "$(( now - at ))" -lt "$BUDGET_CLAIM_STALE_MS" ]
}

# Takes one slot, or reports the account busy.
#   budget_slot_acquire <account> <bound>
# Prints the slot index and exits 0 where one was taken; exits 1 where every
# slot is held by a live process; exits 2 where the claims could not be managed.
#
# BUSY AND UNREADABLE ARE DIFFERENT EXITS, and a caller must not read either as
# the other — the rule the whole plan states for `unknown`.
budget_slot_acquire() {
  local account="${1:-}" bound="${2:-}" dir scratch now index path rc=1
  case "$bound" in ''|*[!0-9]*) return 2 ;; esac
  [ "$bound" -ge 1 ] || bound=1
  dir="$(budget_slots_dir "$account")" || return 2
  mkdir -p "$dir" 2>/dev/null || return 2
  now="$(budget_now_ms)"
  scratch="$dir/.$$.$now.tmp"
  # WRITTEN WHOLE, THEN LINKED. See the note above `budget_slots_dir`.
  printf '%s\t-\t%s\n' "$$" "$now" >"$scratch" 2>/dev/null || return 2
  index=0
  while [ "$index" -lt "$bound" ]; do
    path="$dir/$index"
    if ln "$scratch" "$path" 2>/dev/null; then
      printf '%s\n' "$index"; rc=0; break
    fi
    if ! budget_slot_held "$path" "$now"; then
      rm -f "$path" 2>/dev/null
      if ln "$scratch" "$path" 2>/dev/null; then
        printf '%s\n' "$index"; rc=0; break
      fi
    fi
    index=$(( index + 1 ))
  done
  # THE SCRATCH FILE ALWAYS GOES, taken or not. A successful `ln` leaves two
  # names for one inode and the slot keeps the one that matters.
  rm -f "$scratch" 2>/dev/null
  return "$rc"
}

# Gives a slot back. Removes only THIS process's own claim: a slot reclaimed as
# stale while its owner still ran belongs to somebody else now, and unlinking it
# on the way out would let the cap be exceeded by one.
budget_slot_release() {
  local account="${1:-}" index="${2:-}" dir path pid
  case "$index" in ''|*[!0-9]*) return 0 ;; esac
  dir="$(budget_slots_dir "$account")" || return 0
  path="$dir/$index"
  [ -f "$path" ] || return 0
  pid="$(LC_ALL=C awk -F'\t' 'NR==1 {print $1}' "$path" 2>/dev/null)"
  [ "$pid" = "$$" ] || return 0
  rm -f "$path" 2>/dev/null
  return 0
}
