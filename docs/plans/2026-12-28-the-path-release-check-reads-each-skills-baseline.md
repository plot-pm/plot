# The path release check reads each skill's baseline

> The path eval's release check takes each path skill's baseline from the newest row set that measured a case for that skill, so a run of one case no longer hides the changes to the other skills. Its skill line names that baseline, or says that no row set is a baseline.

## Status

- **State:** Released
- **Type:** bug
- **Issue:** #4437
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one script and its shared reader, `evals/path/release-check.ts` and `evals/path/lib/results.ts`; nobody special
- **Approved:** 2026-12-28, Jan Wloka, plan-PR #4440 merged
- **Started:** 2026-12-28, Jan Wloka, `bug/the-path-release-check-reads-each-skills-baseline`
- **Delivered:** 2026-12-29
- **Released:** 2026-12-29, v3.3.2

## Changelog

- The path eval's release check now reads each path skill's changes after the last recorded run that measured a case for that skill. A run of only the `init` case no longer counts as a measurement of `plot-idea`, so a `plot-idea` change made before that run still asks for a new run before a release. Where recorded runs exist and none measured a skill, the check says so instead of saying that no run exists.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes; the change is limited to evals/path/, its test, the release skill's step 4 wording, one line of RELEASING.md and one changeset. -->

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

- **`[decision-case-skill-from-prompt]` The case's prompt names its skill.** `lib/results.ts` exports `caseSkills(evalDir)`, which reads the `execution.prompt` value of each `<case>/case.yaml` in `evalDir` — the `prompt:` key indented under `execution:`, with its value bare or in double quotes — and ignores every other key, `append_system_prompt` included, whose text can name a command (`idea/case.yaml:20`), and maps the case name to the `plot-<name>` skill of the first `/plot-<name>` token, where `PATH_SKILLS` names that skill. No new file holds the map, so a new case maps itself and the map cannot drift from the prompts. A case whose prompt names no path skill maps to no skill, and the release check prints one line for it: `plot-path-release-check: the case <name> names no path skill in its prompt; it is no baseline for any skill`.
- **`[decision-cases-from-the-repo]` The cases come from the repository the check reads.** `release-check.ts` passes `<repo>/evals/path` to `caseSkills`, where `<repo>` is the `--repo` value or the repository root that holds the script. The history and the cases then come from one repository, and the check takes no new argument. Where that directory holds no `case.yaml`, the check prints `plot-path-release-check: no case.yaml under <dir>` on stderr and exits 2. The tests' `sandbox()` in `test/reconcile/path-record.test.ts` therefore writes five case files, `evals/path/{init,idea,approve,implement,board}/case.yaml`, in the shipped layout: an `execution:` line, then `  prompt: "/plot-<case>"` for `idea` and `board` and `  prompt: /plot-<case>` for the others, and an `append_system_prompt:` line that names another command. These are the row names the existing fixtures use, so their rows map to skills. A test that needs another map writes its own case files into its sandbox.
- **`[decision-skill-baseline]` Each skill has its own baseline.** `lib/results.ts` exports `skillBaseline(sets, cases)`: the newest row set that has no `failed` reason and a row with runs for one of `cases`. `release-check.ts` asks it once per path skill, with the cases `caseSkills` maps to that skill, and reads that skill's changes after that row set by the existing `changeBasis` rule. This replaces `[decision-last-baseline]` of `docs/plans/2026-12-28-the-path-release-check-skips-an-empty-baseline.md`.
- **`[decision-skip-line-names-no-read-point]` The skip line names no read point.** A skip line names a row set that is a baseline for no skill: `plot-path-release-check: the row set <at> is no baseline (<reason>)`, with the set-level reasons `run failed` and `no case measured` from `noBaseline`. Where every skill has a baseline, it prints one line for each such row set newer than the oldest skill baseline. Where any skill has no baseline, it prints one line for every such row set, because that skill reads from the start of history. A row set whose measured rows all belong to cases that name no path skill is a baseline for no skill, so `noBaseline(set, cases)` takes the `caseSkills` map and gives it the reason `no path skill measured`. The suffix `; read changes after <at>` and `; read changes from the start of history` is removed, because with a baseline per skill one time is wrong for some skills: with row sets A (all cases), B (`init` only) and C (failed), "read changes after B" is right for `plot-init` and wrong for `plot-idea`, which reads after A. The skill line names the read point instead. `lastBaseline` has no caller left and is removed; `noBaseline` stays, with the map as its second argument.
- **`[decision-skill-line-names-its-baseline]` The skill line names its own baseline.** Where a skill has a baseline, the line reads `<skill>: skills/<skill>/SKILL.md changed in <n> commit(s) after the baseline row set <at> (commit <hash>) for <case>, <case>, newest <hash> <date>; run node evals/path/record.ts`. The `(commit <hash>)` part sits directly after the timestamp, as today, and is left out where the row set names no commit the check reads. The case list holds the skill's cases that ran in that row set, in name order, so a row set that measured `init` and not `node22` lists `for init`. Where row sets exist and none is a baseline for the skill, the line ends `after no baseline row set`. Where the results file holds no row set, it keeps `after no row set`. The date-fallback line (`the baseline row set <at> names no commit; compared commit dates`) prints once per distinct baseline row set, not once per skill.
- **Exit codes.** `release-check.ts` exits 0 and prints lines, and 2 where a git call fails or `<repo>/evals/path` holds no `case.yaml`.

### Kept behaviour

- The skip line's reasons for a row set that is no baseline — `noBaseline` in `lib/results.ts`, `run failed` and `no case measured`; it adds `no path skill measured`. The line's read-point suffix changes, as `[decision-skip-line-names-no-read-point]` says.
- The per-case baseline of `record.ts` — `previousRow` in `lib/results.ts`.
- The range read and its date fallback — `changeBasis` in `lib/results.ts`, and the fallback reasons for a row set with no commit, a commit the clone does not hold, and a commit `HEAD` does not reach.
- The commit list in a confirmed fall's issue — `skillCommits` in `record.ts`, which reads every path skill after the case's previous row.
- The output where no path skill changed — the check prints no skill line and exits 0.
- The release step that runs the check — `RELEASING.md` § Pipeline and `skills/plot-release/SKILL.md` step 4 run `node evals/path/release-check.ts` with no new argument.
- The existing row set in `evals/path-results.md` — it measured all eight cases, so it stays the baseline for every skill.

## Slices

### The release check reads each skill's baseline

- `bug/the-path-release-check-reads-each-skills-baseline` — `lib/results.ts` exports `caseSkills` and `skillBaseline` and drops `lastBaseline`; `release-check.ts` reads the cases under `<repo>/evals/path`, reads each skill after its own baseline, names that baseline in the skill line, writes `after no baseline row set` where row sets exist and none is a baseline for the skill, names a case whose prompt names no path skill, and prints skip lines with no read point; `sandbox()` in `test/reconcile/path-record.test.ts` writes one case file per path skill; the header comment of `release-check.ts`, `evals/path/README.md` § Recorded runs, `RELEASING.md` § Pipeline (line 51) and `skills/plot-release/SKILL.md` step 4 (both still say "after the last row set") say so; a changeset `'plot': patch` with a `plan:` line and `bumps: skills: plot-release: patch` <!-- builds: skillBaseline, a path skill's baseline row set --> <!-- tests: in a sandbox repository, a newest row set that measured only init and a plot-idea commit before it makes release-check.ts name plot-idea after the older row set that measured idea, and not name plot-init; a case.yaml whose prompt names no path skill prints the no-skill line; with row sets and none a baseline the skill line ends after no baseline row set; with no row set it ends after no row set (the assertion at test/reconcile/path-record.test.ts:500 moves to the right case); the assertions at path-record.test.ts:458, :477 and :496-497 lose the ; read changes ending and :459 gains for <case> after (commit <hash>); the existing tests at path-record.test.ts:213 (only plot-idea changed after the row set) and :299 (the squashed-branch date fallback names no skill) get fixture row sets that measure all five sandbox cases, so each keeps its purpose and its expected output; a row set that measured only a case whose prompt names no path skill prints a skip line with the reason no path skill measured; a failed row set older than the only baseline, where plot-idea has no baseline, prints its skip line; two skills on one dateless baseline print the date-fallback line once; row sets A (all cases), B (init only) and C (failed) print a skip line for C with no read point, plot-idea named after A and plot-init after B; a sandbox with no case.yaml under evals/path exits 2 with the no-case line; caseSkills maps the eight shipped cases as the plan's table says --> → #4442

## Notes

- 2026-12-28: planned at jwloka's request from #4437, the review findings of #4436. The plan takes the per-skill rule with the map read from the case prompts, one slice, Type bug, a plan PR and Draft; jwloka can change any of these in the plan PR.
- 2026-12-28: the hand review of #4440 found HIGH 0, MEDIUM 2, LOW 1. The plan now names the case directory (`[decision-cases-from-the-repo]`), drops the skip line's read point (`[decision-skip-line-names-no-read-point]`), and updates `RELEASING.md:51`.
- 2026-12-28: the second hand review of #4440 found HIGH 0, MEDIUM 1, LOW 1. The plan now names the sandbox case directories, keeps the tests at `path-record.test.ts:213` and `:299` on their purpose, prints every skip line where a skill has no baseline, and adds the reason `no path skill measured`.
- 2026-12-28: the third hand review of #4440 found HIGH 0, MEDIUM 0, LOW 2. The plan now gives the full skill line, lists only the cases that ran, reads `execution.prompt` in the shipped layout, and names the assertions that change.
