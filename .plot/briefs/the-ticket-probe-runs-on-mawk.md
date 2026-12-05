## Implementation brief — the-shell-runs-on-an-adopter-machine (slice: Ticket probe)

- **Plan (canonical):** docs/plans/2026-12-05-the-shell-runs-on-an-adopter-machine.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/the-ticket-probe-runs-on-mawk` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** PR review, per the plan's `Review: pr`
- **Ordering:** none. The second slice, `bug/the-bash32-gate-reads-past-a-hash`, touches other files and neither slice waits on the other.

### What to build

`top_prefix` in `skills/plot/scripts/plot-detect-repo.sh:67` finds ticket prefixes such as `QUACDS-12` with an awk that uses the interval expression `{1,9}`. mawk 1.3.4, the default `awk` of Ubuntu 22.04 and Debian 12, does not support intervals. The pattern matches nothing there, and the probe reports no ticket scheme for a Jira repository (#2704). CI runs Ubuntu 24.04 and macOS awk, which support intervals, so CI never shows it.

The awk also keeps only the leftmost match on a line. `Fix UTF-8 decoding for QUACDS-12` counts `UTF` and not `QUACDS`. `xFOO-1 QUACDS-2` counts nothing, because the first match fails the boundary check. `proposeStack` reads these counts with a two-occurrence threshold, so a lost count loses the proposal.

Replace the awk with a pipeline that has no interval expression in awk:

- `grep -noE '[A-Z][A-Z0-9]+-[0-9]+'` lists every match with its line number.
- Drop a match whose prefix is longer than 10 characters (a length check in the pipeline).
- Remove the number, de-duplicate on `line:prefix`, drop the line number, then count and take the top one as before.

Callers at lines 185 and 196 read one `count prefix` pair and need no change.

### Decisions the plan settles — do not re-derive them

- **Count each prefix once per line, not the first match only.** Dedupe on `line:prefix`. A line that names `QUACDS` twice counts once; a line that names `UTF` and `QUACDS` counts both. The old header comment says "at most one match per line"; that statement is wrong after this change, so rewrite the comment to state the new behaviour.
- **`grep -oE`, not `awk` with a `[A-Z0-9]` loop.** `grep -o` keeps the `\b` boundary meaning, with `_` as a word character, and carries no interval in awk. The old awk `RSTART` boundary check goes away with it. Do not add a second awk with intervals.
- **The test stubs awk.** mawk is not on the CI runner and the claim comes from the review of #2703, which could not run it. A test that puts an awk stub rejecting `{n,m}` first on `PATH` proves the probe no longer needs intervals.
- **The probe reports counts and never the scheme.** The threshold lives in `proposeStack` (`packages/domain/src/rules/stack.ts`). Do not add a threshold here.
- Absent is not false: an empty result means no prefix was seen, and the probe keeps reporting `ticket_prefix: ""` and count 0 for it.

### Done when

The plan's `## Slices` entry for this branch is the specification. Cases in `test/reconcile/init.test.mjs` that fail before the fix and pass after:

- The subject `Fix UTF-8 decoding for QUACDS-12` plus `QUACDS-13 more` gives `QUACDS` with count 2. This catches the leftmost-match defect.
- The subject `xFOO-1 QUACDS-2` counts `QUACDS`. This catches the boundary check that discards the whole line.
- A run of the probe with an awk stub that rejects `{n,m}` still finds the prefix. This catches any interval left in awk.
- The existing cases (`QUACDS-12`/`QUACDS-13`, `ONEOFF` count 1, plain commits count 0, branch-name cases) stay green. The branch-name case where one branch names the prefix twice must still count once.

Plus: add a changeset (`'plot': patch`, description first, `bumps:` block last, `plot-init: patch` if the skill text changes; run `./scripts/check-changeset-packages.sh`). Do not edit versions by hand. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shipped shell under `skills/` is longer than at its merge base. This slice edits `plot-detect-repo.sh`, so the change must remove as many commands as it adds. The old one-line awk and its comment shrink; count commands, not lines. Joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. The gate stores no number and has no override. If the new pipeline is longer, remove shell elsewhere in the same change or move the rule into the domain behind a bundle.

Bash 3.2 applies: the macOS `bash` an adopter runs has no `mapfile`, no associative arrays and no `${x^}`. `scripts/check-bash32-syntax.sh` is in the local checks.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. The PR body names issue #2704. Commit subject form: `plot-init: <description>`.

### Scope guard

This branch owns `skills/plot/scripts/plot-detect-repo.sh`, `test/reconcile/init.test.mjs` and one changeset file. The sibling branch `bug/the-bash32-gate-reads-past-a-hash` owns `scripts/check-bash32-syntax.sh` and its tests. Do not touch either of them. #2704's LOW findings (the `RSTART` comment, the `plot-board-setup` paragraph order) stay on the issue, and the `RSTART` comment disappears with the awk anyway.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
