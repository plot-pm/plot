## Implementation brief — the-reconcile-scan-ends-in-minutes (slice: Index join)

- **Plan (canonical):** `docs/plans/2026-12-30-the-reconcile-scan-ends-in-minutes.md` on `main`
- **Approved:** 2026-12-30, Jan Wloka, plan-PR #4457 merged
- **Issue:** #4417
- **Branch:** `bug/the-index-lookup-is-one-join` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the PR's `plot/review` status; a person merges

This is the first of two slices. `bug/open-issues-are-read-in-one-list` (section 23) waits on this one merging.

### What to build

A `--no-fetch` reconcile sweep of this repository took 2815 s on 2026-12-30 at `cfde0566e`, and 2339 s of that passed before `== 1.` printed. The cost is one line in the section 1 loop, `plot-reconcile-scan.sh:916`: `_rest=${IDX_DELIVERED#*"$_needle"}`. Bash's shortest-prefix removal tries each prefix in turn, so its time grows with the square of the match position. On the 83,737-byte delivered index it measured 0.0004 s for entry 1, 1.2 s for entry 470 and 4.9 s for entry 941. Line 913 runs the same expansion over `IDX_ACTIVE`.

Replace the per-plan lookup at `:906-917` with one `awk` join done once before the loop. The `awk` reads `IDX_ACTIVE`, `IDX_DELIVERED` (both `"\n<target>\t<link>"` per link, in `ls -l` order, built by `read_index` at `:847`) and `plan_rows`. It writes a separate row list: each `plan_rows` row with two more `US`-separated fields, the `active/` link and the `delivered/` link, empty where none. The loop at `:897` reads that list instead of `plan_rows` and takes `in_active` and `in_delivered` from the two new fields.

The plan is canonical; this brief orients.

### Decisions the plan settles — do not re-derive them

**`plan_rows` does not change** (`[decision-join-the-index-once]`). Three other loops read it and put the rest of the line into their last field: `:1146` (section 2, `_psprint`), `:1623` (the sprint map for sections 9 to 11, `psprint`) and `:3194` (section 6, `_psprint`). Two appended fields would land in `psprint` at `:1623`, and every linked plan would read a sprint name that is not its own. Write the join to a new variable, and feed only the loop at `:897` from it. The field lookup at `:677` reads field 6 and stays as it is.

**First match wins.** Where one index holds two links to the same target, the join keeps the first in `ls -l` order, as `${s#*"$needle"}` did. In `awk`, set the field only where it is still empty.

**Not another string search.** A swap from `${s#*pat}` to `${s%%pat*}`, `grep`, or any per-plan search over the index text stays quadratic or forks once per plan. The test below catches both.

**The fork bound** (`[decision-keep-the-fork-bound]`). `test/reconcile/index-read-once.test.ts` shims only `readlink` and `basename` today (`:123`). Add `awk` to that shim. Do not assert a fixed `awk` count: other sections start `awk` too, and some of those grow with the estate. Section 4 starts one per `active/` link (`:1346-1350`, through `plan_branches` at `:677`), and the sprint lookups start one per sprint member (`:1639`). Instead run the sweep over two fixtures, N plans and 2N plans, where the N extra plans are linked only in `delivered/`, belong to no sprint and name no branch with a ref. Assert that both runs start the same number of `awk` processes. Keep the existing `readlink` and `basename` bound as it is.

**A timing is not a CI assertion** (`[decision-bound-from-measurement]`). A fork costs 38 ms loaded and 2 ms idle. The tests hold the structure; the PR body states the measured times.

**Rules carried over:** bash 3.2 (no `declare -A`, no `declare -n`; `scripts/check-bash32-syntax.sh`). Read exit codes, not the emptiness of output.

### Done when

The plan's `## Done when` list is the specification. The cases that exist because a naive implementation passes without them:

- **A 1200-plan fixture, each linked in `delivered/`**, gives the right section 1 findings for the first, the middle and the last plan in `ls` order. Catches an off-by-one in the join and a join that stops early.
- **A plan with links in both indexes** gives the both-links finding (#2284). Catches a join that keeps one index only.
- **A source-text assertion** that the section 1 loop holds no `${IDX_ACTIVE#`, `${IDX_DELIVERED#`, `case "$IDX_ACTIVE"` or `case "$IDX_DELIVERED"`. Catches a swap of one pattern for another.
- **Equal `awk` counts over N and 2N plans**, with the fixture built as above. Catches an `awk` started once per plan.
- **A fixture whose plans carry a `Sprint:` field and links in both indexes** gives the same section 2, 6, 9, 10 and 11 findings before and after the change. Catches fields appended to `plan_rows`.
- The existing `scan.test.ts` and `index-read-once.test.ts` cases pass unchanged.
- The PR body states the measured time to `== 1.` and the total for a `--no-fetch` sweep of this repository. Expect `== 1.` well within 60 s.

Test conventions: every helper is an arrow function. Remove each temporary directory by the exact path `mkdtempSync` returned, never by a glob.

Plus the repo's gates: a changeset `.changeset/the-index-lookup-is-one-join.md` with `'plot': patch`, the description first and a `plan: docs/plans/2026-12-30-the-reconcile-scan-ends-in-minutes.md` line in the trailing comment block. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches `plot-reconcile-scan.sh`: pay any growth in the same change by removing shell elsewhere. The gate counts commands, not lines; joining statements with `;` or folding `fi` onto the line before is not a payment.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`; it records `→ #<number>` in the plan. Do not edit the plan by hand and do not run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `skills/plot/scripts/plot-reconcile-scan.sh` (section 1 and the join), `test/reconcile/index-read-once.test.ts`, `test/reconcile/scan.test.ts` and its changeset. Section 23 and `plot-host.sh` belong to `bug/open-issues-are-read-in-one-list`. If you find something the plan did not anticipate, report it rather than improvising outside scope.
