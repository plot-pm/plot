# The reconcile scan ends in minutes

> A full reconcile sweep of this repository ends in under 5 minutes and prints section 1 within 60 seconds, where it took 47 minutes and printed section 1 after 39.

## Status

- **State:** Draft
- **Type:** bug
- **Issue:** #4417
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — two hot loops in one shell script; nobody special

## Changelog

- The reconcile sweep ends in minutes again on a repository with about 1000 plans. It matches plans to their index links in one pass, where it searched a growing text once per plan, and it reads open issues in one list where that list is complete.

<!-- Board impact: none. The change is inside skills/plot/scripts/plot-reconcile-scan.sh and its tests; the report's sections, findings and summary keys do not change. -->

## Motivation

#4417 measured 45 min 07 s for `plot-reconcile-scan.sh --no-fetch` on 2026-12-24. Every delivery waits for this scan (the delivery-landed gate of `/plot-deliver`), and on 2026-12-30 one gate run took about 2 hours.

A timed run on 2026-12-30 at `cfde0566e`, with 938 plan files, 941 links in `docs/plans/delivered/` and no other job running, prefixed each output line with the seconds since start:

| Where | Seconds | Share |
|---|---|---|
| start to `== 1.` (no output in between) | 2339 | 83 % |
| section 23, open issues | 383 | 14 % |
| section 17, sprint releases | 53 | 2 % |
| section 6, released plans | 17 | 1 % |
| every other section | 23 | 1 % |
| total | 2815 | |

**The 2339 s before section 1.** A 180 s `bash -x` trace with `$EPOCHREALTIME` in `PS4` puts 177 s of 180 on the index lookup in the loop at `plot-reconcile-scan.sh:896-916`. Line 916, `_rest=${IDX_DELIVERED#*"$_needle"}`, is the cost; its trace line prints after the expansion, so the trace credits line 915. Bash's shortest-prefix removal `${s#*pat}` tries each prefix in turn, so its time grows with the square of the match position. Measured on the 83,737-byte delivered index: 0.0004 s for the first of 941 entries, 1.2 s for entry 470, 4.9 s for entry 941. The `case "$IDX_DELIVERED" in *"$_needle"*)` test before it costs 0.0004 s and is not the problem. The single `plot-plan-meta.sh` parse of all 938 files takes 0.94 s.

The lookup came from `docs/plans/2026-09-17-the-index-is-read-once.md`, which removed 130,128 forks per sweep and gated the fork count. At 297 plans the expansion was cheap; at 941 links it is the whole delay. The fork-count test cannot see it, because the expansion forks nothing.

**The 383 s in section 23.** The section asks `plot-host.sh issue-view` once per issue key: 638 distinct keys named by 549 Delivered or Released plans, about 0.6 s each. The per-key read is deliberate (`plot-reconcile-scan.sh:2804-2810`): a windowed `issue-list` reads an issue outside its window as closed, measured on 2026-10-21 for an open issue past row 200. This repository has 11 open issues.

## Design

### Approach

- `[decision-join-the-index-once]` Section 1's pass reads each plan's links from a join done once, not from a search per plan. One `awk` reads the two index listings that `read_index` already holds and `plan_rows`, and appends two fields to each row: the link in `active/` and the link in `delivered/`, empty where none. The `while` loop at `:896` reads them as fields and does no string search over `IDX_ACTIVE` or `IDX_DELIVERED`. The first-match rule stays: where one index holds two links to the same target, the join keeps the first in `ls -l` order, as `${s#*"$needle"}` did.
- `[decision-keep-the-fork-bound]` The join is one more process per sweep, not one per plan. `test/reconcile/index-read-once.test.ts` counts forks through a `PATH` shim; its bound may grow by the one `awk`, and by nothing else.
- `[decision-one-open-list]` Section 23 first reads one list of open issues: `plot-host.sh issue-list --state open --limit <L>`, with `L` at least 500. The list is **complete** where it exits 0, prints fewer than `L` rows and prints no `possibly truncated` line on stderr. With a complete list, a key is open exactly where the list holds it, and no `issue-view` runs. With an incomplete list, or any non-zero exit, the section asks per key as it does today. The three outcomes the section keeps apart stay apart: exit 4 is *no tracker to ask*, another failure marks only the affected keys unchecked, and nothing reads as closed because a read failed.
- `[decision-jira-unchanged]` A Jira tracker caps a page at 100 and needs `--paged`. Where the open list on Jira needs more than one page, the section treats it as incomplete and asks per key. Paging the open list is a later change.
- `[decision-bound-from-measurement]` The bound is set from the timing above: a full `--no-fetch` sweep of this repository ends in under 300 s and prints `== 1.` within 60 s, on an otherwise idle machine. The measured remainder after both slices is section 17 (53 s), section 6 (17 s) and the rest (23 s), about 95 s; the bound leaves room for a loaded machine and repository growth. A timing is not a CI assertion (`index-read-once.test.ts` explains why: a fork costs 38 ms loaded and 2 ms idle), so each slice PR states its own measured times, and the tests hold the structure that produces them.

### Kept behaviour

- Section 1 phase↔symlink drift, including the both-links case (#2284) and each `fix:` line — `plot-reconcile-scan.sh`, the loop at `:896` and `emit_drift`.
- Section 5's attention findings collected in the same pass: dangling links (`IDX_DANGLING`) and files with no phase.
- Section 12 index drift (convenience): a plan with no link in either index, and the `optional: ln -s` line.
- The first-match rule for two links to one target, and the `*.md` filter of `read_index`.
- The fork bound of `test/reconcile/index-read-once.test.ts`, grown by at most one process.
- Section 23's findings: `delivered, still open: #N` with its `inspect:` line; `pr_source=off` reports the section unevaluated; an unaskable or `nobody` tracker reports its reason; exit 4 from the host prints once, not per key; a failed key read is reported as unchecked for that key alone.
- The `summary:` line keys and counts, and the `== blocking sections end ==` marker, which `/plot-deliver`'s gate reads.

### Open Questions

- [x] `[question-section-17]` Section 17 costs 53 s. It is under the bound after both slices, so this plan does not change it.

## Slices

### Index join

- `bug/the-index-lookup-is-one-join` — section 1's pass reads each plan's index links from one `awk` join instead of a prefix removal over the index text per plan <!-- builds: the index join of plot-reconcile-scan.sh section 1 -->

### Open issue list

- `bug/open-issues-are-read-in-one-list` — section 23 reads one complete open-issue list and asks per key only where the list is incomplete <!-- builds: the open-issue list read of plot-reconcile-scan.sh section 23 -->

## Done when

- **Index join:**
  - A fixture of 1200 plans, each linked in `delivered/`, gives the right drift findings for the first, the middle and the last plan in `ls` order, and a plan with links in both indexes gives the both-links finding. The existing `scan.test.ts` and `index-read-once.test.ts` cases pass unchanged, apart from the fork bound growing by one.
  - A test asserts that the per-plan loop of section 1 holds no `${IDX_ACTIVE#`, `${IDX_DELIVERED#`, `case "$IDX_ACTIVE"` or `case "$IDX_DELIVERED"`. A naive fix that swaps one pattern for another stays quadratic, and this catches it.
  - The PR states the measured time to `== 1.` and the total for a `--no-fetch` sweep of this repository.
- **Open issue list:**
  - With a stub host: a complete open list with one finished plan's key in it gives the `still open` finding and makes no `issue-view` call; a key absent from a complete list gives no finding and no `issue-view` call.
  - A list that prints `L` rows, or prints `possibly truncated`, or exits non-zero other than 4, falls back to `issue-view` per key, and the findings equal today's.
  - Exit 4 from the list prints the no-tracker line once and asks no key.
  - The PR states the measured section 23 time and the total, and the total is under 300 s with `== 1.` under 60 s.

## Notes

- 2026-12-30: plan written for #4417 from a timed run at `cfde0566e` (2815 s) and a 180 s `xtrace`.
