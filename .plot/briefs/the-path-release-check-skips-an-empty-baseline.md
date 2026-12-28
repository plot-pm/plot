## Implementation brief — the-path-release-check-skips-an-empty-baseline (slice: The release check skips an empty baseline)

- **Plan (canonical):** `docs/plans/2026-12-28-the-path-release-check-skips-an-empty-baseline.md` on `main`
- **Approved:** 2026-12-28, Jan Wloka, plan-PR #4435 merged
- **Branch:** `bug/the-path-release-check-skips-an-empty-baseline` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the fleet's automatic review (`plot/review`) on the PR

This is the plan's only slice. Nothing waits on it, and it waits on nothing.

### What to build

The automatic review of #4433 found the defects filed as #4434. Fix them in this one branch.

1. **The release check skips a row set that measured nothing.** `evals/path/release-check.ts:34` takes `sets.at(-1)`. After a run with a `- Run: failed` line, or one where every row is `not measured`, the check lists the commits after that run and names no skill, although no valid measurement covers the current skills. Export `lastBaseline(sets)` from `evals/path/lib/results.ts`: the newest row set that has no `failed` reason and at least one row with runs. The release check reads changes after that row set through the existing `changeBasis`. It prints one line per newer row set it skips: `plot-path-release-check: the row set <at> is no baseline (<reason>); read changes after <baseline at>`, with the reason `run failed` or `no case measured`. Where no row set is a baseline, each skip line ends with `read changes from the start of history`, and the check reads as it does today for a file with no row set.
2. **A failed run opens no fall issue.** `record.ts:125-160` reruns and opens an issue where the evaluation reported `runFailure`. Where the three-run evaluation reports `runFailure`, write the rows and the `- Run: failed` line as today, but run no five-run rerun and open no issue. A case that fell gets the Fall text `fell from <previous> to <three>; run failed, not confirmed`. Where a case's five-run rerun reports `runFailure`, write the rerun's count, open no issue for that case, and use the Fall text `fell from <previous> to <three>; rerun <five>, rerun failed, not confirmed`. In both cases the summary line for the fall says that no issue was opened because the run failed. `note` keeps adding the failure to the `- Run: failed` line.
3. **A failed commit read does not lose the row set.** `skillCommits` (`record.ts:106-113`) calls `execFileSync`, which throws after the runs are paid for and before the row set is written. Read `git log` through `spawnSync`. Where git exits non-zero, put `` `git log` failed: <stderr> `` in the issue body in place of the commit list, and still open the issue.
4. **No skill bump for an eval change.** Remove the `bumps:` block from `.changeset/the-path-eval-reads-the-measured-commit.md`. Keep its description, its `plan:` line and its `'plot': patch` frontmatter.

The plan is canonical. This brief is orientation.

### The decisions the plan settles — do not re-derive them

- **`[decision-last-baseline]` The rule is per row set, not per case.** `PATH_SKILLS` names skills and no file maps a case to the skills it reads, so a row set where at least one case ran is a baseline for every path skill. Do not try to map cases to skills. `previousRow` keeps its per-case rule; do not change it, and do not build `lastBaseline` on top of it.
- **`[decision-failed-run-confirms-nothing]` A failed run is no evidence for an issue.** The earlier plan's `[decision-unmeasured-is-no-baseline]` already reads a failed row set as no baseline for the next run. The same run is no evidence for an issue either.
- **`[decision-commit-read-cannot-stop-the-record]` A line, not an exit.** The runs cost money (about $12 for a full run). A failed `git log` must never discard their result.
- **`[decision-changeset-without-bumps]`** `RELEASING.md:33` allows a change that touches no skill to omit the `bumps:` block. This slice's own changeset is `'plot': patch` with a `plan:` line and no `bumps:` block.
- **Exit codes do not change.** `release-check.ts` exits 0 and prints lines, and 2 where a git call fails. `record.ts` exits 0 whether or not a rate fell, and 2 where nothing was recorded.
- **`rerun not measured` comes first (review of #4435, F4 LOW).** A rerun can fail as a whole and also measure no run of the case. Keep the existing branch at `record.ts:135-138` first: where `five.runs === 0`, write the three-run count and the Fall text `fell from <previous> to <three>; rerun not measured`, and open no issue, whatever `runFailure` says. The `rerun failed, not confirmed` text applies only where the rerun measured at least one run of the case.
- **The output names the baseline row set (review of #4435, F5 LOW).** Once `lastBaseline` can skip newer row sets, the row set the check reads from is not always the last one. Change the two output lines that say "the last row set" to say "the baseline row set": the fallback line at `release-check.ts:40` (`the baseline row set <at> <reason>; compared commit dates`) and the `since` text at line 55 (`after the baseline row set <at> (commit …)`). Where no row set is a baseline, the skill line keeps `after no row set`. Update the test assertions that match the old wording (`fallbackLines` in `test/reconcile/path-record.test.ts`, lines 211-312).

**Rules carried over unchanged:** read the exit code, not the emptiness. An empty `git log` with exit 0 means no change; a non-zero exit is a failure. Remove every temporary directory by the exact name `mkdtempSync` returned. New helpers are arrow functions.

### Done when

The plan's slice line lists the tests. Each assertion below exists because a naive change passes without it:

- **A last row set with a `- Run: failed` line,** with a skill commit after the row set before it: `release-check.ts` names the skill and prints the skip line with `run failed`. The test must fail on `main`, where the check names nothing. This catches a fix that only reads the failed reason in `previousRow`.
- **A last row set where every row is `not measured`** does the same with `no case measured`. This catches a `lastBaseline` that checks only `failed`.
- **Only failed row sets:** the skip lines end with `read changes from the start of history`, and every path skill with a commit is named.
- **A stubbed run-wide failure in the three-run evaluation with a case that fell:** the stub is called once (no rerun), no issue opens, and the row reads `run failed, not confirmed`. Count the stub's calls; the row text alone does not prove that no rerun ran.
- **A stubbed five-run rerun that reports `runFailure` and a confirming count:** no issue opens, and the row reads `rerun failed, not confirmed`.
- **A stubbed rerun that reports `runFailure` and measures no run:** the row reads `rerun not measured` with the three-run count. This catches the wrong precedence.
- **A stubbed git failure in `skillCommits`** (for example `--repo` set to a directory that is not a git repository for the commit read, or a stub that makes `git log` fail): the row set is still written, and the issue body holds the `git log failed` line.
- **The baseline wording:** an existing test that matched "the last row set" now matches "the baseline row set".

Plus the repo's gates: a changeset `'plot': patch` with the plan line `plan: docs/plans/2026-12-28-the-path-release-check-skips-an-empty-baseline.md` in its comment block, after the description, and no `bumps:` block. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push, and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` grows; this slice changes no shell.

Update the text that describes the changed behaviour: the header comment of `release-check.ts` (lines 1-13), the header comment of `record.ts` (lines 6-20), and `evals/path/README.md` § Recorded runs (lines 63 and 67). Do not edit the plan.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`. It records `→ #<number>` in the plan; never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `evals/path/record.ts`, `evals/path/release-check.ts`, `evals/path/lib/results.ts`, `evals/path/README.md`, `test/reconcile/path-record.test.ts`, `.changeset/the-path-eval-reads-the-measured-commit.md` (the `bumps:` block only) and a new changeset. Do not run `node evals/path/record.ts` or the eval itself: a real run costs about $12. Do not edit `evals/path-results.md` or `evals/path/run.ts`. Do not touch `skills/`, `packages/` or `test/e2e/`.

No other slice is in flight in `evals/path/`: `the-path-eval-reads-the-measured-commit` (#4433) merged and that plan is Delivered.

If you find something the plan did not anticipate, report it instead of improvising outside scope.
