## Implementation brief — the-budget-rotates-on-bash-32

- **Plan (canonical):** `docs/plans/2026-12-08-the-budget-rotates-on-bash-32.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4035 merged
- **Branch:** `bug/budget-rotates-on-bash-32` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per the plan's `Review: pr`

One slice, no ordering. Nothing waits on it and it waits on nothing.

### What to build

A host call fails on macOS `/bin/bash` 3.2 once `~/.plot/state/budget.tsv` is older than 24 h (`BUDGET_GENERATION_MS`). Bash 3.2 does not define `BASHPID`. `plot-host.sh` runs under `set -uo pipefail`, so a bare `$BASHPID` ends the shell with `BASHPID: unbound variable`. Three lines in `skills/plot/scripts/plot-budget.sh` use it bare: `:184` (`budget_gen_write`'s scratch name) and `:808`, `:809` (`budget_rate`'s memo write, three uses). The rotation never completes, `_bb_paged_walk`'s command substitution exits 1 and discards the good answer, and `pr-list` prints "the host failed the request and said nothing". Observed on 2.43.0 with the Bitbucket backend (#4030, #4034). CI runs bash 5, where `BASHPID` exists, so no job saw it.

Make three changes. The plan is canonical; this is orientation.

1. Replace the bare variable with `${BASHPID:-$RANDOM}` in both scratch names.
2. Add a ninth construct to `scripts/check-bash32-syntax.sh`: a bare `$BASHPID` and `${BASHPID}` are refused, `${BASHPID:-…}` passes.
3. Add the two tests named under Done when.

### Settled decisions — do not re-derive them

**The guard is not a stand-in for a pid.** On bash 3.2 `$RANDOM` differs between subshells, so two concurrent writers collide with the odds of a 15-bit draw. Both writes end in an atomic `mv -f` of one complete line, so a collision loses one write and never tears one. A second discriminator (a counter) is the plan's open question `question-scratch-uniqueness`; the plan keeps `${BASHPID:-$RANDOM}` as #4030 proposes. Do not add one.

**`budget_rate` reads its scratch name once into a `local`.** The `printf`, `mv` and `rm` must name the same file. Without that, three separate `$RANDOM` expansions name three different files and the `mv` moves nothing.

**`$$` stays where it is.** `budget_rate`'s memo scope is `$$` on purpose (comment at `plot-budget.sh:705-712`). That comment names `BASHPID` as the wrong scope and stays true. Do not touch it.

**`bash -n` cannot be the gate.** A missing variable is a run-time error. The existing gate is a static `grep -rEn` per construct, with comment stripping and a `plot-bash32:` marker, and the ninth construct follows that shape. Its header and its violation message count the constructs as eight; update both to nine. `NAME_CLASS` and the other eight patterns stay as they are.

**The gate flags the bare form only.** The pattern must match `$BASHPID` and `${BASHPID}` and must not match `${BASHPID:-…}`. A comment that names the variable is not a hit, as for the other eight. On the old tree the gate names `plot-budget.sh:184`, `:808` and `:809`.

**The test runs on bash 5 and must fail on the old code.** `unset BASHPID; set -u` gives the CI runner the shell a Mac has. Without the unset the test passes on the broken code, which is the CI blind spot this fix exists for. Prove it: run the new rotation test against the old `plot-budget.sh` and see it fail.

### Done when

The plan's `## Slices` entry is the specification. The assertions that a naive change would pass without:

- `test/reconcile/budget-rotation.test.mjs`: a due rotation under `set -u` with `BASHPID` unset completes, the old generation becomes `.1` and `budget.gen` is even. It fails before the fix because the shell exits 1. Catches a test that never unsets `BASHPID` and so passes on bash 5 either way.
- `test/reconcile/bash32-gate.test.mjs`: a fixture with a bare `$BASHPID` fails the gate and names its line; a fixture with `${BASHPID:-$RANDOM}` passes. Update the file's header comment, which counts eight constructs, to nine. Also run the existing "gate passes on this repo's own tree" test: it fails if any bare `BASHPID` remains in shipped shell.
- The memo write names one scratch file in its `printf`, `mv` and `rm`.

Plus the repo gates: add a changeset (`.changeset/`, package `plot`, description first and the `bumps:` block last; patch for the `plot` skill) and carry no generated bundle in the diff. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice changes lines in `plot-budget.sh`. If the memo write gains a `local` line, remove a line elsewhere in the same change or fold the assignment into an existing statement without joining commands with `;` or `&&`. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `skills/plot/scripts/plot-budget.sh` (lines 184, 808, 809), `scripts/check-bash32-syntax.sh`, `test/reconcile/budget-rotation.test.mjs`, `test/reconcile/bash32-gate.test.mjs` and one changeset. No other slice of this plan exists and no other branch is known to touch these files (no commit to them on `origin/main` since `9e5041973`). If you find something the plan did not anticipate, such as another bash-4+ variable (`EPOCHSECONDS`, `SRANDOM`) in shipped shell, report it rather than improvising outside scope.
