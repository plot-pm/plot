## Implementation brief — the-path-eval-reads-the-measured-commit (slice: The path eval reads the measured commit)

- **Plan (canonical):** `docs/plans/2026-12-27-the-path-eval-reads-the-measured-commit.md` on `main`
- **Approved:** 2026-12-27, Jan Wloka, plan-PR #4432 merged
- **Branch:** `bug/the-path-eval-reads-the-measured-commit` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the fleet's automatic review (`plot/review`) on the PR

This is the plan's only slice. Nothing waits on it, and it waits on nothing.

### What to build

The automatic review of #4428 found four defects in `evals/path/`, filed as #4430. Fix all four in this one branch.

1. **F1, the measured commit.** `evals/path/release-check.ts:36-41` and `skillCommits` in `evals/path/record.ts:81` compare commit dates with the last row set's timestamp. A merge commit keeps the branch commit's older date, so a skill change that a merge brings in after the row set is missed. Record the commit the run measured, and read changes as a commit range.
   - `run.ts` already measures `git archive HEAD` (`run.ts:33`). Read the full hash of that `HEAD` at the same place and add it to the `--json` result as `commit`. Under `--plugin`, where no archive runs, leave `commit` out.
   - `record.ts` writes a `- Commit: <hash>` line in the row set, after `- Wall time:`. Where the five-run rerun reports a different commit, write both, for example `- Commit: <first>; rerun <second>`.
   - `readRowSets` in `evals/path/lib/results.ts` reads the line into an optional `RowSet.commit`. `previousRow` returns the set's commit with the row.
   - `release-check.ts` reads `git log --format=%h %cI <commit>..HEAD -- skills/<skill>/SKILL.md` for each path skill where the last row set names a commit. `skillCommits` reads `git log <commit>..HEAD -- skills/<skill>/` for the previous row's commit.
2. **F1, the date fallback.** The one existing row set (2026-12-27T12:08:27Z) names no commit. For a row set with no `Commit:` line, both readers keep today's date read. The release check prints one line that says the last row set names no commit and that it compared dates. Do not edit the existing row set.
3. **F2, an unmeasured case.** Where a case has no runs in an eval result (the rerun was cut short), write the row with no rate and `not measured` in the Fall column. `previousRow` skips a row whose run count is 0.
4. **F3, a run-wide failure.** `run.ts:474-477` fails the whole run where cases leave untracked paths, and exits 1. `record.ts` ignores that today. Add the reason to `run.ts`'s `--json` result, for example `runFailure: { untracked: [...] }`. Write a `- Run: failed — <reason>` line in the row set, and let `previousRow` skip every row of a row set that holds that line. Each such row set stays in the file as the record of what happened.
5. **F4, the test ceiling.** `test/reconcile/path-record.test.ts:99` expects `--max-cost-usd 24`. Derive the expected value from the number of `case.yaml` directories under `evals/path/`, by the rule `record.ts` uses (`USD_PER_RUN * runs * caseCount`).

The plan is canonical. This brief is orientation.

### The decisions the plan settles — do not re-derive them

- **`[decision-commit-in-the-row-set]` The commit comes from the run.** Do not read `git rev-parse HEAD` in `record.ts` before the run. The run lasts about 12 minutes (753 s measured on 2026-12-27), and `HEAD` can move in that time. `run.ts` archived the tree it measured, so `run.ts` names it.
- **`[decision-range-not-date]` A range, not a date or ancestry test.** `git log <commit>..HEAD` lists every commit that `HEAD` reaches and the measured commit does not, whatever its date. That is the question here: which commits does the measured tree lack. Do not use `git merge-base --is-ancestor` per commit, and do not use `--since`, which reads commit dates as before. A `git log <a>..<b>` range is not an ancestry decision; the only ancestry call this slice adds is the reachability check below.
- **`[decision-dates-for-old-rows]` Fall back, do not fail.** A row set with no commit keeps the date read and says so. The next recorded run ends the fallback.
- **`[decision-unmeasured-is-no-baseline]` Skip, do not delete.** A row with zero runs and every row of a failed run stay in the file. Only `previousRow` skips them.
- **Exit codes do not change.** `record.ts` exits 0 whether or not a rate fell, and 2 where nothing was recorded. `release-check.ts` exits 0 and prints lines, and exits 2 where `git log` fails.
- **The range starts at the first run's commit (review of #4432, F2 MEDIUM).** Where the five-run rerun reports a different commit, the row set names both, but `release-check.ts` and `skillCommits` start the range at the first run's commit. The rerun's commit is the same or later, so a range from it would miss a skill change between the two commits for every case only the first run measured.
- **A measured commit that `HEAD` cannot reach falls back to dates (review of #4432, F1 MEDIUM; this answers `[question-shallow-clone]`).** The plan assumed `HEAD` always reaches the measured commit. It does not where `record.ts` ran on a branch that later landed by squash or rebase (`plot-host.sh:142` offers `pr-merge --squash`), and not in a clone that lacks the commit. In the first case `<commit>..HEAD` lists all of `main` since the fork point and names every skill; in the second, an exit 2 would stop every release check until a new run is recorded. So before the range read, ask git whether the clone holds the commit (`git cat-file -e <commit>^{commit}`) and whether `HEAD` reaches it (`git merge-base --is-ancestor <commit> HEAD`). Where either answer is no, use the date read and print one line that names the commit and the reason (`not in this clone` or `not reached from HEAD`). `scripts/check-ancestry-decisions.sh` does not scan `evals/` (`ROOTS`, line 68), but write the declaration `# plot-ancestry: evidence` within five lines above the call anyway, naming the date fallback as what decides: it is the one case CLAUDE.md § One Answer To "Did This Land" allows, a commit named by hash. Do not fetch. The release check exits 2 only where a git call fails for another reason.
- **A rerun cut short keeps its three-run result (review of #4432, open question).** `record.ts:98` writes the five-run counts for a case that fell. Where the rerun has no runs for that case, write the three-run counts as the row's rate and `fell from <previous> to <three>; rerun not measured` in the Fall column. That row measured three runs and stays a baseline. Only a case with no runs in the three-run evaluation is written as `not measured` with no rate, and only that row is skipped by `previousRow`.

**Rules carried over unchanged:** read the exit code, not the emptiness. An empty `git log` range with exit 0 means no change; a non-zero exit is a failure. Remove every temporary directory by the exact name `mkdtempSync` returned. New helpers are arrow functions.

### Done when

The plan's slice line lists the tests. Each assertion below exists because a naive change passes without it:

- **A skill commit dated before the last row set and merged after it** is named by `release-check.ts` and listed by `skillCommits`. Build it in the sandbox: commit `skills/plot-idea/SKILL.md` on a side branch with a date before the row set, record a row set whose `Commit:` is the `main` tip, then merge the side branch with a later date. The test must fail against `main`, where the date read misses it. This catches a fix that only changes the date format.
- **A row set with no `Commit:` line** falls back to dates and prints the fallback line. This catches a fix that breaks the existing results file.
- **A `Commit:` the clone does not hold, and a `Commit:` on a squashed side branch that `HEAD` does not reach,** each fall back to dates and print the line that names the commit and the reason. The second case must not name every path skill. This catches a range read that trusts any hash.
- **Two commits in one row set** (first run and rerun differ): a skill change between them is named. This catches a range that starts at the rerun's commit.
- **A stubbed three-run evaluation with no runs for a case** writes `not measured`, and the next run of that case reads the row before it as its baseline. **A stubbed rerun with no runs** keeps the three-run rate and writes `rerun not measured`. These catch a fix that still reads `0/0` as a previous rate.
- **A stubbed `run.ts` that reports a run-wide failure** writes a `Run: failed` line, and the next run does not take that row set as its baseline.
- **The ceiling assertion** follows the case count: adding a `case.yaml` directory in a test copy changes the expected value.

Plus the repo's gates: a changeset `'plot': patch` with the plan line `plan: docs/plans/2026-12-27-the-path-eval-reads-the-measured-commit.md` in its comment block, after the description. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push, and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` grows; this slice changes no shell.

Update the text that describes the date read and the row set lines (review of #4432, F4 LOW): the header comment of `release-check.ts` (lines 7-9, "It reads the commit dates of `HEAD`'s history"), the header comment of `record.ts` (lines 6-13), and `evals/path/README.md` § Recorded runs (lines 63 and 67). Change `RELEASING.md` § Pipeline only where its text about the check becomes false. The plan's Motivation cites `release-check.ts:36-41`; the call is at lines 35-40 (F3 LOW), and the plan's Shape line names fewer files than this slice changes. Do not edit the plan for either.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`. It records `→ #<number>` in the plan; never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `evals/path/run.ts`, `evals/path/record.ts`, `evals/path/release-check.ts`, `evals/path/lib/results.ts`, `evals/path/README.md`, `test/reconcile/path-record.test.ts`, a new changeset, and `RELEASING.md` only for the check's description. Do not run `node evals/path/record.ts` or the eval itself: a real run costs about $12 and needs no repeat for this fix. Do not edit `evals/path-results.md`. Do not touch `skills/`, `packages/` or `test/e2e/`.

No other slice is in flight in `evals/path/`: slice 4 of `the-path-is-evaluated` (#4428) merged and that plan is Delivered.

If you find something the plan did not anticipate, report it instead of improvising outside scope.
