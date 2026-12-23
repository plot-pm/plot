Position: amend

# Failure and cost

## 1. Stated cause against main

The cause matches `a5f0a25bf`. `mergeTick` records only `host-refused` (`packages/fleet/src/shared/auto-merge.ts:316`) and skips only `refused` and `conversationHolds` pairs (`:304-305`). `merge` answers `pr-not-open` for a `null` lookup and for any non-OPEN state (`packages/domain/src/workflows/merge.ts:352-353`), and `mergeTick` records nothing for it. `logMergeAttempt` writes one line per attempt (`auto-merge.ts:110-130`; the plan cites `:108-128`, two lines off).

The measurement is historical, and the plan does not say so. In `.git/.plot/state/run-log.tsv` the 1,079 lines for PR 3276 at `de2854eb` run from 2026-11-08T23:14Z to 2026-11-09T17:38Z, about one per minute for 18.5 h. PR 3845 has 674 lines from 2026-12-02T17:00Z to 2026-12-03T08:05Z. The file holds 1,972 `failed: pr-not-open` lines in all, and the newest is from 2026-12-03T09. Merge lines continue after that (34 to 83 per day from 2026-12-04 to 2026-12-07), and none of them is `pr-not-open`.

The open sweep (`a69425c3a`, 2026-12-07, now on main) changes the cost the plan describes. Every `OPEN_SWEEP_MS` (1 h) it asks `prState` about each stored OPEN row that the open listing dropped, and it writes MERGED or CLOSED. A stale OPEN row of a closed PR therefore lives for at most about one hour. At the observed cadence of about one pass per minute, that is about 60 attempts. The Motivation section should cite the sweep and state this bound in place of "no bound".

## 2. Slices and failing-first tests

The slice fixes what it claims. With the hold, one attempt per (PR, head, updatedAt) replaces about 60 attempts per stale hour. The fleet test "three passes, mergeAt called once" fails today with 3 calls, because nothing records `pr-not-open`, and it passes after the fix. The domain test's cases (same head and time hold, newer time or other head release) match the rule.

The domain test also asserts that an unparseable `updatedAt` keeps the hold. That case is the one that can stall a PR (see 3), and the test makes it binding.

The plan says that `notOpenHolds` applies "the test `personCommentHolds` already applies". That is false on one branch. `personCommentHolds` (`packages/domain/src/rules/person-comment.ts`) answers false for an unparseable or missing time or a missing `headSha`, and `notOpenHolds` must answer true. The plan must name this inversion, so that the implementer does not reuse `personCommentHolds` and a reviewer does not "fix" the difference.

## 3. What the change can stall or hide

The change destroys nothing. A skipped merge is a merge that does not happen, a person can still merge through `plot-ask.mjs merge`, and a restart clears the in-memory map. The risk is a stall: a PR that is OPEN on the host while fleetd skips it for the daemon's life.

Stall case A is a lookup miss read as no PR. `plot-host.sh` reads a 404 as `NONE` (`skills/plot/scripts/plot-host.sh:2580`, `is_lookup_miss`), and the adapter maps `NONE` to `null` (`host-shell.ts:436`), which `merge` refuses as `pr-not-open`. GitHub also answers 404 to a token that has lost access to a private repository. During such a period each pass tries the lowest unheld candidate, so after N passes all N mergeable PRs are held. When access comes back, each PR stays held until a push moves its head or the PR pass writes a newer `updatedAt`. A PR that nobody touches after that stays held until fleetd restarts.

Stall case B is a missing or unparseable `updatedAt`. Under the plan's rule the hold then has no release except a new head or a restart. `rules/pr-index.ts:16` names adapters that "cannot answer the field", so such rows exist. A reopened PR on such a row is held for the daemon's life.

Stall case C is a reopened PR whose row the PR pass has not re-read yet. Today the next merge pass merges it, because `mergeAt` asks the host. After the fix it waits for the PR pass delta. This wait is bounded and acceptable.

Neither A nor B ends by name, and no log line reports them (see 4). Two changes make both recoverable. The simpler one bounds the hold by time, for example `OPEN_SWEEP_MS` after the refusal. The sweep has corrected a truly closed row by then, so a closed PR costs at most one more attempt per hour, and an OPEN PR held by error is retried within an hour. The other change holds only a host answer of MERGED or CLOSED and never a `null` lookup. That needs `MergeResult` to carry the host's state: today it carries only `reason` and `detail` (`merge.ts:630`), so `mergeTick` cannot tell `null` from `CLOSED` without parsing the detail text.

The record survives no restart. The plan states this, and the cost is one attempt per held PR per restart, which is acceptable. No read of the record can fail, because the record is a `Map` in memory. The map has no eviction, and the growth is one small entry per closed PR per daemon life, which is negligible.

## 4. What a person and the fleet see

On the attempt the run log gets one `failed: pr-not-open` line, and its detail names the host's state. That line is true.

On every later pass the skip returns `{step:'none', why:'pr-not-open'}` in `steps` and writes no line. `host-refused` and `human-comment` behave the same way today (`auto-merge.ts:304-305`), and no board or fleet code reads those `why` values outside `auto-merge.ts`. The board computes its own placement from the index row. In stall cases A and B the board therefore shows an OPEN, green, reviewed PR, while fleetd skips it in silence, and the only trace is a `pr-not-open` line hours old. No line is false, but the stall is invisible.

The changelog's sentence "a new head or a newer index row makes it a candidate again" omits the restart and, in case B, is false for a row with no `updatedAt`.

## 5. What the plan must add before the slice lands

Bound the hold by time, for example `OPEN_SWEEP_MS` after the refusal, or hold only a MERGED or CLOSED answer and carry the host's state in `MergeResult`. Add a test: a PR held after a `null` lookup that is OPEN on the next host answer is tried again within the bound.

State the inversion against `personCommentHolds` in the Design section, and keep `notOpenHolds` a separate function.

Restate the Motivation with the current figures: the open sweep on main bounds a stale row to about one hour, about 60 attempts per closed PR at about one pass per minute, and the run log holds no `pr-not-open` line after 2026-12-03T09. The saving is then up to about 59 attempts per stale row per hour. Each attempt that the change removes costs one `pr-state --with-checks` host call (two where `--repo` sends the fallback to the other host), one `ls-remote` for the default-branch tip where a settled reading exists, one default-branch name read, and one run-log line.

Optionally, write one `merge-hold` line the first time a held PR is skipped, deduplicated by the `logged` set that `logMergeHold` already uses. A person who sees an OPEN PR that does not merge then finds the reason by name.
