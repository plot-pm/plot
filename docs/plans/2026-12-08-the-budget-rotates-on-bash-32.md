# The budget rotates on bash 3.2

> The budget ledger rotates on macOS `/bin/bash` 3.2, which has no `BASHPID`: both scratch names use `${BASHPID:-$RANDOM}`, and `check-bash32-syntax.sh` refuses a bare `$BASHPID`, so a host call no longer fails after the ledger is 24 h old.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-axsy-run-proves-unattended
- **Issue:** #4034
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4035 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/budget-rotates-on-bash-32`
- **Delivered:** 2026-12-08
- **Released:** 2026-12-09, v2.44.0

## Changelog

- Every `plot-host.sh` call completes on bash 3.2 once `budget.tsv` is older than 24 h. The ledger rotation and the rate memo name their scratch files with `${BASHPID:-$RANDOM}`, and the bash 3.2 gate refuses a bare `$BASHPID`.

<!-- Board impact: none. No plan-format, template, helper-script interface or docs/plans change; a Bitbucket run on a Mac stops failing after 24 h. -->

## Motivation

Verified on `origin/main` at `9e5041973` on 2026-12-08. IGuthmann reported the defect and its cause in #4030, closed by its author on 2026-12-08; this plan adopts that fix.

- **A bare `$BASHPID` ends the shell.** `budget_gen_write` builds `scratch="$path.$$.$BASHPID.tmp"` (`skills/plot/scripts/plot-budget.sh:184`), and `budget_rate` writes its memo through `"$file.$BASHPID.tmp"` (`:808`, `:809`). `plot-host.sh` runs under `set -uo pipefail`, and bash 3.2 does not define `BASHPID`. `/bin/bash -c 'set -u; echo $BASHPID'` answers `BASHPID: unbound variable` on this Mac.
- **The rotation never completes, so every later call fails.** After a host call, `budget_record_call` calls `budget_append`, `budget_maybe_rotate`, `budget_rotate` and `budget_gen_write`. Once `~/.plot/state/budget.tsv` is older than `BUDGET_GENERATION_MS` (24 h), the shell exits 1 inside `_bb_paged_walk`'s command substitution and discards the successful answer. `pr-list` then prints "the host failed the request and said nothing", and the board's Approve refuses with "pr-list: no state answered". Observed on 2.43.0 with the Bitbucket backend.
- **No gate catches it.** `scripts/check-bash32-syntax.sh` lists eight bash-4+ constructs, all syntax; it has no rule for a variable that bash 3.2 lacks. CI runs bash 5, where `BASHPID` exists.

## Design

### Approach

- **`[decision-guarded-name]` Both scratch names use `${BASHPID:-$RANDOM}`.** `budget_gen_write` and the `budget_rate` memo write take the guarded form. The guard is not a stand-in for a pid: on bash 3.2 `$RANDOM` differs between subshells, so two concurrent writers collide with the odds of a 15-bit draw, and the `mv -f` that follows keeps the last write whole. The memo write reads its scratch name once into a `local` so the `printf`, `mv` and `rm` name the same file.
- **`[decision-gate-rule]` The bash 3.2 gate gains a ninth construct.** `check-bash32-syntax.sh` refuses a bare `$BASHPID` and `${BASHPID}`, and passes `${BASHPID:-…}`. A comment that names the variable is not a hit, as for the other eight. On the old tree the gate names `plot-budget.sh:184`, `:808` and `:809`.
- **`[decision-test-unset]` The rotation test unsets `BASHPID` on bash 5.** `unset BASHPID; set -u` gives the CI runner the shell a Mac has, so the test fails on the old code where a bare `$BASHPID` would end the caller.

### Open Questions

- [ ] `[question-scratch-uniqueness]` Should the scratch name carry a second discriminator, such as a counter, where `$RANDOM` is the only per-subshell part? This plan keeps `${BASHPID:-$RANDOM}` as #4030 proposes: both writes end in an atomic `mv -f` of a complete line, so a collision loses one write and never tears one.

## Slices

### Budget scratch names

- `bug/budget-rotates-on-bash-32` — the two scratch names take `${BASHPID:-$RANDOM}`, and the bash 3.2 gate refuses a bare `$BASHPID` <!-- builds: the guarded scratch names in plot-budget.sh, the bash 3.2 gate's BASHPID rule --> <!-- tests: tests that fail before the fix. test/reconcile/budget-rotation.test.mjs: a due rotation under set -u with BASHPID unset completes, the old generation becomes .1 and budget.gen is even (fails before the fix: the shell exits 1). test/reconcile/bash32-gate.test.mjs: a fixture with a bare $BASHPID fails the gate naming its line, a fixture with ${BASHPID:-$RANDOM} passes --> → #4036

## Notes

Created on 2026-12-08 from issue #4034, which carries IGuthmann's analysis from #4030. The sprint file is unchanged.

**Docs to update:** the comment above `budget_rate`'s memo (`plot-budget.sh:705-712`) names `BASHPID` as the wrong scope for the memo and stays true; the header of `bash32-gate.test.mjs` counts the constructs and reads nine after this change.

**Proposed MoSCoW tier:** Must.
