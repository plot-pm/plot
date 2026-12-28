# The path release check skips a row set that measured nothing

> The path eval's release check reads changes after the last row set that can be a baseline, so a run that measured nothing still asks for a new run before a release. A run that failed as a whole, the first evaluation or the rerun, confirms no fall and opens no issue.

## Status

- **State:** Released
- **Type:** bug
- **Issue:** #4434
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one script pair and its shared reader, `evals/path/release-check.ts`, `evals/path/record.ts` and `evals/path/lib/results.ts`; nobody special
- **Approved:** 2026-12-28, Jan Wloka, plan-PR #4435 merged
- **Started:** 2026-12-28, Jan Wloka, `bug/the-path-release-check-skips-an-empty-baseline`
- **Delivered:** 2026-12-28
- **Released:** 2026-12-28, v3.3.1

## Changelog

- The path eval's release check now ignores a recorded run that measured nothing, such as a run that failed as a whole or one where no case ran. It names every path skill that changed after the last run that measured a case, so a failed run no longer hides a needed rerun before a release. A run that failed as a whole no longer opens a fall issue, whether the first evaluation or the rerun failed, and a failed first evaluation reruns no case.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes; the change is limited to evals/path/, its test and one unreleased changeset. -->

## Motivation

The automatic review of #4433 (slice *The path eval reads the measured commit* of `the-path-eval-reads-the-measured-commit`) found HIGH 0, MEDIUM 2, LOW 2, filed as #4434. The PR merged at `0feee5014` with them open.

- **F2 (MEDIUM).** `evals/path/release-check.ts:34` takes the last row set with `sets.at(-1)`. That row set can carry a `- Run: failed` line, or have every row `not measured`. The check then lists the path-skill commits after a run that measured nothing, which are none, and does not ask for a new run, although no valid measurement covers the current skills. `previousRow` in `evals/path/lib/results.ts:64` already skips such row sets for the per-case baseline.
- **F3 (LOW).** `.changeset/the-path-eval-reads-the-measured-commit.md` declares `bumps: skills: plot: patch`, but #4433 touched no file under `skills/`. `RELEASING.md:33` says the `bumps:` block "can be omitted entirely" for such a change, so removing it is allowed and a bump with no skill change gives the `plot` skill a version with nothing in it. The changeset is not yet released.
- **F4 (LOW).** `evals/path/record.ts:125-145` reruns a case at five runs and opens a fall issue where the three-run evaluation reported a run-wide failure. The row set gets a `- Run: failed` line, which makes it no baseline, but the issue comes from that same run's rates.
- **Outside #4433.** `skillCommits` in `record.ts:106-113` calls `execFileSync`, which throws where `git log` fails, for example where `--repo` names no git repository. It runs inside the case loop, after the runs are paid for and before the row set is written, so a throw loses the measurement.

## Design

### Approach

- **`[decision-last-baseline]` The release check reads after the last baseline.** `lib/results.ts` exports `lastBaseline(sets)`: the newest row set that has no `failed` reason and at least one row with runs. `release-check.ts` reads changes after that row set, by the existing `changeBasis` rule, in place of `sets.at(-1)`. Where it skips newer row sets, it prints one line per skipped row set, `plot-path-release-check: the row set <at> is no baseline (<reason>); read changes after <baseline at>`, with the reason `run failed` or `no case measured`. Where no row set is a baseline, the skip lines end with `read changes from the start of history`, and the check reads as it does today for a file with no row set: it names every path skill with a commit. The rule is set-level: a row set where some cases ran is a baseline for every path skill, because `PATH_SKILLS` names skills and no file maps a case to the skills it reads. `previousRow` keeps its per-case rule.
- **`[decision-failed-run-confirms-nothing]` A failed run confirms no fall.** Where the three-run evaluation reports a run-wide failure (`runFailure` in its `--json` result), `record.ts` still writes the rows and the `- Run: failed` line, and runs no five-run rerun and opens no issue. A case that fell against its previous row gets the Fall text `fell from <previous> to <three>; run failed, not confirmed`. Where the five-run rerun of a case reports a run-wide failure, `record.ts` writes the rerun's count, opens no issue for that case, and gives it the Fall text `fell from <previous> to <three>; rerun <five>, rerun failed, not confirmed`. In both cases the summary line says that no issue was opened because the run failed, and `note` adds the failure to the `- Run: failed` line as today. The reason is that `[decision-unmeasured-is-no-baseline]` of the earlier plan already reads such a row set as no evidence for the next run; it is no evidence for an issue either.
- **`[decision-commit-read-cannot-stop-the-record]` A failed commit read is a line, not an exit.** `skillCommits` reads `git log` through `spawnSync`. Where git exits non-zero, the issue body gets the line `` `git log` failed: <stderr> `` in place of the commit list, and the issue still opens. `record.ts` writes the row set in every case.
- **`[decision-changeset-without-bumps]` No skill bump for an eval change.** The slice removes the `bumps:` block from `.changeset/the-path-eval-reads-the-measured-commit.md` and keeps its `plan:` line and its `'plot': patch` frontmatter. Its own changeset is `'plot': patch` with a `plan:` line and no `bumps:` block.
- **Exit codes do not change.** `release-check.ts` exits 0 and prints lines, and 2 where a git call fails. `record.ts` exits 0 whether or not a rate fell, and 2 where nothing was recorded.

### Kept behaviour

- The per-case baseline — `previousRow` in `evals/path/lib/results.ts`, which skips a row with no runs and every row of a failed row set.
- The range read and its date fallback — `changeBasis` in `lib/results.ts` and its use in `release-check.ts` and `skillCommits`, including the fallback lines for a row set with no commit, a commit the clone does not hold, and a commit `HEAD` does not reach.
- The fall rule and its wording — `FALL_RULE` and `fell` in `lib/results.ts`, quoted in the header of `evals/path-results.md`.
- The rerun and the issue for a run with no run-wide failure — `record.ts`, through `skills/plot/scripts/plot-host.sh issue-open` with the `ai-generated` label.
- The rows of a failed run — `record.ts` writes them with the `- Run: failed` line, and they stay in the file.
- The release step that runs the check — `RELEASING.md` § Pipeline and `skills/plot-release/SKILL.md` step 4 run `node evals/path/release-check.ts` with no new argument.
- The existing row set in `evals/path-results.md` — it has no failure and measured every case, so it stays the baseline.

## Slices

### The release check skips an empty baseline

- `bug/the-path-release-check-skips-an-empty-baseline` — `lib/results.ts` exports `lastBaseline`; `release-check.ts` reads changes after it and names each row set it skips; `record.ts` runs no rerun and opens no issue after a run-wide failure, and reads `skillCommits` through `spawnSync`; the header comments of `release-check.ts` and `record.ts` and `evals/path/README.md` § Recorded runs say so; the unreleased changeset of `the-path-eval-reads-the-measured-commit` loses its `bumps:` block <!-- builds: lastBaseline, the release check's baseline row set --> <!-- tests: in a sandbox repository, a last row set with a Run: failed line and a skill commit after the row set before it makes release-check.ts name the skill and print the skip line; a last row set where every row is not measured does the same with the reason no case measured; with no baseline row set every skill with a commit is named; a stubbed run-wide failure with a case that fell writes run failed, not confirmed, calls the eval once and opens no issue; a stubbed five-run rerun that reports a run-wide failure and a confirming count writes rerun failed, not confirmed and opens no issue; with only failed row sets the skip lines end with read changes from the start of history; a stubbed git failure in skillCommits still writes the row set and puts the git log failed line in the issue body --> → #4436

## Notes

- 2026-12-28: planned at jwloka's request from #4434, the review findings of #4433. The author chose one slice, no rerun and no issue after a run-wide failure, and to include the `skillCommits` throw.
- 2026-12-28: F1 of #4433 is settled and needs no slice. The delivered plan `docs/plans/2026-12-27-the-path-eval-reads-the-measured-commit.md` says that a commit the clone does not hold makes the release check exit 2, and lists `[question-shallow-clone]` as open. The implementation falls back to commit dates and prints the commit and the reason, as the booked brief of that slice decided after review F1 of #4432: an exit 2 would stop every release check after a squash merge until a new run is recorded. The delivered plan is not edited.
