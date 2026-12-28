# The path release check reads each skill's baseline

> The path eval's release check takes each path skill's baseline from the newest row set that measured a case for that skill, so a run of one case no longer hides the changes to the other skills. Its skill line names that baseline, or says that no row set is a baseline.

## Status

- **State:** Draft
- **Type:** bug
- **Issue:** #4437
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one script and its shared reader, `evals/path/release-check.ts` and `evals/path/lib/results.ts`; nobody special

## Changelog

- The path eval's release check now reads each path skill's changes after the last recorded run that measured a case for that skill. A run of only the `init` case no longer counts as a measurement of `plot-idea`, so a `plot-idea` change made before that run still asks for a new run before a release. Where recorded runs exist and none measured a skill, the check says so instead of saying that no run exists.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes; the change is limited to evals/path/, its test, the release skill's step 4 wording and one changeset. -->

## Motivation

The automatic review of #4436 (slice *The release check skips an empty baseline* of `the-path-release-check-skips-an-empty-baseline`) found HIGH 0, MEDIUM 0, LOW 1, and asked one question, filed as #4437. The PR merged at `ae90f7b0d` and shipped in 3.3.1.

- **The skill line where no row set is a baseline (LOW).** Where row sets exist and none is a baseline, `evals/path/release-check.ts:62` ends each skill line with `after no row set`. The skip lines printed above it name those same row sets, so the two lines contradict each other.
- **A partial row set is the baseline for every skill (question).** `lastBaseline` in `evals/path/lib/results.ts:89` takes a row set as the baseline for all five path skills as soon as one case ran in it (`[decision-last-baseline]` of the plan above). A row set that measured only the `init` case hides a `plot-idea` change made before it, although no run of a `plot-idea` case covers that change. The earlier plan chose the per-row-set rule because `PATH_SKILLS` names skills and no file maps a case to the skills it reads.

The map exists already: each case's `case.yaml` holds a `prompt:` line that starts with the command it runs. The eight cases measured on 2026-12-27 map as follows.

| Case | Prompt command | Path skill |
|---|---|---|
| `init`, `node22` | `/plot-init` | `plot-init` |
| `idea`, `reused-name` | `/plot-idea` | `plot-idea` |
| `approve` | `/plot-approve` | `plot-approve` |
| `implement` | `/plot-implement` | `plot-implement` |
| `board`, `second-install` | `/plot-board` | `plot-board` |

## Design

### Approach

- **`[decision-case-skill-from-prompt]` The case's prompt names its skill.** `lib/results.ts` exports `caseSkills(evalDir)`, which reads the `prompt:` line of each `case.yaml` under `evals/path/` and maps the case name to the `plot-<name>` skill of the first `/plot-<name>` token, where `PATH_SKILLS` names that skill. No new file holds the map, so a new case maps itself and the map cannot drift from the prompts. A case whose prompt names no path skill maps to no skill, and the release check prints one line for it: `plot-path-release-check: the case <name> names no path skill in its prompt; it is no baseline for any skill`.
- **`[decision-skill-baseline]` Each skill has its own baseline.** `lib/results.ts` exports `skillBaseline(sets, cases)`: the newest row set that has no `failed` reason and a row with runs for one of `cases`. `release-check.ts` asks it once per path skill, with the cases `caseSkills` maps to that skill, and reads that skill's changes after that row set by the existing `changeBasis` rule. This replaces `[decision-last-baseline]` of `docs/plans/2026-12-28-the-path-release-check-skips-an-empty-baseline.md`. `lastBaseline` and `noBaseline` stay for the skip lines, which keep their set-level reasons `run failed` and `no case measured`.
- **`[decision-skill-line-names-its-baseline]` The skill line names its own baseline.** Where a skill has a baseline, the line ends `after the baseline row set <at> for <case>, <case>` with the commit as today. Where row sets exist and none is a baseline for the skill, it ends `after no baseline row set`. Where the results file holds no row set, it keeps `after no row set`. The date-fallback line (`the baseline row set <at> names no commit; compared commit dates`) prints once per distinct baseline row set, not once per skill.
- **Exit codes do not change.** `release-check.ts` exits 0 and prints lines, and 2 where a git call fails or no `case.yaml` reads.

### Kept behaviour

- The skip lines for a row set that is no baseline for any skill — `release-check.ts:39-41` with `lastBaseline` and `noBaseline` in `lib/results.ts`, reasons `run failed` and `no case measured`.
- The per-case baseline of `record.ts` — `previousRow` in `lib/results.ts`.
- The range read and its date fallback — `changeBasis` in `lib/results.ts`, and the fallback reasons for a row set with no commit, a commit the clone does not hold, and a commit `HEAD` does not reach.
- The commit list in a confirmed fall's issue — `skillCommits` in `record.ts`, which reads every path skill after the case's previous row.
- The output where no path skill changed — the check prints no skill line and exits 0.
- The release step that runs the check — `RELEASING.md` § Pipeline and `skills/plot-release/SKILL.md` step 4 run `node evals/path/release-check.ts` with no new argument.
- The existing row set in `evals/path-results.md` — it measured all eight cases, so it stays the baseline for every skill.

## Slices

### The release check reads each skill's baseline

- `bug/the-path-release-check-reads-each-skills-baseline` — `lib/results.ts` exports `caseSkills` and `skillBaseline`; `release-check.ts` reads each skill after its own baseline, names that baseline in the skill line, writes `after no baseline row set` where row sets exist and none is a baseline for the skill, and names a case whose prompt names no path skill; the header comment of `release-check.ts`, `evals/path/README.md` § Recorded runs and `skills/plot-release/SKILL.md` step 4 (which still says "after the last row set") say so; a changeset `'plot': patch` with a `plan:` line and `bumps: skills: plot-release: patch` <!-- builds: skillBaseline, a path skill's baseline row set --> <!-- tests: in a sandbox repository, a newest row set that measured only init and a plot-idea commit before it makes release-check.ts name plot-idea after the older row set that measured idea, and not name plot-init; a case.yaml whose prompt names no path skill prints the no-skill line; with row sets and none a baseline the skill line ends after no baseline row set; with no row set it ends after no row set (the assertion at test/reconcile/path-record.test.ts:500 moves to the right case); two skills on one dateless baseline print the date-fallback line once; caseSkills maps the eight shipped cases as the plan's table says -->

## Notes

- 2026-12-28: planned at jwloka's request from #4437, the review findings of #4436. The plan takes the per-skill rule with the map read from the case prompts, one slice, Type bug, a plan PR and Draft; jwloka can change any of these in the plan PR.
