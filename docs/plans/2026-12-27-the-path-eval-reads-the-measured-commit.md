# The path eval records the commit it measured and reads changes from it

> Each row set in `evals/path-results.md` names the commit the run measured, so the release check and a fall issue read path-skill changes as a commit range and miss no change a merge brings in. A row set that measured nothing is no baseline.

## Status

- **State:** Released
- **Type:** bug
- **Issue:** #4430
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one script pair and its results file, `evals/path/record.ts` and `evals/path/release-check.ts`; nobody special
- **Approved:** 2026-12-27, Jan Wloka, plan-PR #4432 merged
- **Started:** 2026-12-27, Jan Wloka, `bug/the-path-eval-reads-the-measured-commit`
- **Delivered:** 2026-12-28
- **Released:** 2026-12-28, v3.3.1

## Changelog

- The path eval's release check now names every path skill whose `SKILL.md` changed after the last recorded run, including a change that a merge commit brings in with an older date. Each row set in `evals/path-results.md` records the commit the run measured, and the check reads the commits after it. A rerun that measured nothing, and a run that `evals/path/run.ts` failed as a whole, no longer count as a baseline for the next run.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes; the change is limited to evals/path/ and its test. -->

## Motivation

The automatic review of #4428 found four defects in the path eval's run script and release check, filed as #4430. The PR merged with them open, because no fixer runs on a passing review.

- **F1 (MEDIUM).** `evals/path/release-check.ts:36-41` names a path skill as changed where `git log --format=%cI` lists a commit date after the last row set's timestamp. `skillCommits` in `evals/path/record.ts:81` reads `git log --since=<previous.at>` for the fall issue. A merge commit keeps the branch commit's original date: a `skills/plot-idea/SKILL.md` commit dated 12-20, a row set recorded on 12-22 and a merge into `main` on 12-23 give no line, although the row set measured a tree without the change. Slices merge into `sprint/*` branches and sprint branches into `main` with merge commits, so this case is normal on this repository. `evals/path/run.ts:33` measures `git archive HEAD`, but no row set records that commit.
- **F2 (LOW).** Where the cost ceiling or a harness error cuts the five-run rerun short, `count([])` in `record.ts` gives `0/0`. The row reads "rerun 0/5, not confirmed", and the next run reads a previous rate of `NaN`, so `fell` stays false and the case cannot fall again until it has a new row.
- **F3 (LOW).** `run.ts:474-477` fails the whole run where cases leave untracked paths in the repository, and exits 1. `evaluate` in `record.ts` ignores that status, so such a run can be recorded as 3/3 on every case.
- **F4 (LOW).** `test/reconcile/path-record.test.ts:99` expects `--max-cost-usd 24`. `record.ts` derives the ceiling from the number of `case.yaml` directories under `evals/path/`, 8 today, so adding or removing a case breaks the test with no defect.

## Design

### Approach

- **`[decision-commit-in-the-row-set]` The row set names the measured commit.** `run.ts` adds the commit it archived to its `--json` result as `commit`, the full hash of `HEAD` read where it runs `git archive HEAD`. `record.ts` writes it as a `- Commit: <hash>` line in the row set, beside `Cost:` and `Wall time:`, and `readRowSets` in `evals/path/lib/results.ts` reads it into `RowSet.commit`. The commit comes from the run, not from a `git rev-parse` in `record.ts` before the run, because the run is what measured it. Where the five-run rerun reports a different commit, the row set names both.
- **`[decision-range-not-date]` Changes are a commit range.** The release check reads `git log <commit>..HEAD -- skills/<skill>/SKILL.md` for each path skill, and `skillCommits` reads `git log <commit>..HEAD -- skills/<skill>/` for the previous row's commit. A range lists every commit reachable from `HEAD` and not from the measured commit, whatever its date. The "did this land" rule does not apply: the question is which commits the measured tree lacks, which is the range by definition.
- **`[decision-dates-for-old-rows]` A row set with no commit falls back to dates.** The one row set recorded before this change (2026-12-27T12:08:27Z) names no commit. For such a row set the release check and `skillCommits` keep today's date reads, and the release check prints one line that says the last row set names no commit and the check compared dates. The next recorded run writes a commit and ends the fallback. Nothing edits the existing row set.
- **`[decision-unmeasured-is-no-baseline]` A row that measured nothing is no baseline.** A case with no runs in an eval result is written with no rate and `not measured` in the Fall column, and `previousRow` skips a row with `runs === 0`. A run that `run.ts` failed as a whole is recorded with a `- Run: failed — <reason>` line, and `previousRow` skips every row of that row set. Each such row set stays in the file as the record of what happened. `run.ts` names the run-wide failure in its `--json` result, for example the untracked paths, so `record.ts` reads a reason and not only an exit code.
- **`[decision-test-reads-the-count]` The test computes the ceiling.** `path-record.test.ts` derives the expected `--max-cost-usd` from the number of `case.yaml` directories under `evals/path/`, by the rule `record.ts` uses.
- **Exit codes do not change.** `record.ts` exits 0 whether or not a rate fell and 2 where nothing was recorded. `release-check.ts` exits 0 and prints lines, and exits 2 where `git log` fails, which now includes a commit that the clone does not hold; its message names the commit.

### Kept behaviour

- The fall rule and its wording — `FALL_RULE` and `fell` in `evals/path/lib/results.ts`, quoted in the header of `evals/path-results.md`.
- The cost ceiling of 1 USD per case per run — `USD_PER_RUN` and `caseCount` in `evals/path/record.ts`, and the ceiling `run.ts` derives in `evals/path/README.md`.
- The issue on a confirmed fall — `record.ts` through `skills/plot/scripts/plot-host.sh` with the `ai-generated` label, sent to GitHub issues where no `Tracker` is declared on a GitHub checkout.
- The real-host line of each row set — `realHostLine` in `record.ts`, which reaches no real host.
- The release step that runs the check — `RELEASING.md` § Pipeline and `skills/plot-release/SKILL.md` step 4 run `node evals/path/release-check.ts` with no new argument.
- `run.ts`'s exit status and its existing `--json` fields — read by `record.ts` and by the `evals/path/` cases; the change adds fields and removes none.
- The existing row set in `evals/path-results.md` — read as today, through the date fallback.

### Open Questions

- [ ] `[question-shallow-clone]` A clone that does not hold the measured commit (a shallow CI checkout) makes `git log <commit>..HEAD` fail. Should the release check fetch the commit, or exit 2 naming it? Recommendation: exit 2 naming the commit, because the release runs in a full clone and a fetch hides a wrong clone.

## Slices

### The path eval reads the measured commit

- `bug/the-path-eval-reads-the-measured-commit` — `run.ts` reports the commit it archived and a run-wide failure in its `--json` result; `record.ts` writes `Commit:` and `Run:` lines, writes an unmeasured case as `not measured`, and reads fall-issue commits as a range; `release-check.ts` reads each path skill's changes as `<commit>..HEAD` with a date fallback for a row set with no commit; `previousRow` skips unmeasured rows and failed row sets; the test computes the ceiling <!-- builds: the measured-commit range read of the path eval's release check and record script --> <!-- tests: in a sandbox repository, a skill commit dated before the last row set and merged after it is named by release-check.ts and listed by skillCommits, and is missed on main; a row set with no Commit line falls back to dates and says so; a commit the clone lacks exits 2 naming it; a stubbed rerun with no runs writes not measured and the next run can still fall; a stubbed run.ts that fails run-wide writes a Run: failed line and its rows are no baseline; the ceiling assertion follows the case count --> → #4433

## Notes

- 2026-12-27: planned at jwloka's request from #4430, the review findings of #4428 (slice *The path eval runs on a prose change* of `the-path-is-evaluated`). The author chose one slice for all four findings, and the date fallback for a row set with no commit.
