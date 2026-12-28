## Implementation brief — the-path-release-check-reads-each-skills-baseline (slice: The release check reads each skill's baseline)

- **Plan (canonical):** `docs/plans/2026-12-28-the-path-release-check-reads-each-skills-baseline.md` on `main`
- **Approved:** 2026-12-28, Jan Wloka, plan-PR #4440 merged
- **Branch:** `bug/the-path-release-check-reads-each-skills-baseline` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the fleet's automatic review (`plot/review`) on the PR

This is the plan's only slice. Nothing waits on it, and it waits on nothing.

### What to build

The review of #4436 found the two defects filed as #4437. Fix them in this one branch.

1. **A partial row set hides other skills' changes.** `lastBaseline` (`evals/path/lib/results.ts:89`) makes a row set the baseline for all five path skills as soon as one case ran in it. A row set that measured only `init` then hides a `plot-idea` change made before it. Give each skill its own baseline: the newest row set with no `failed` reason and a row with runs for one of that skill's cases.
2. **The skill line contradicts the skip lines.** Where row sets exist and none is a baseline, `release-check.ts:62` ends each skill line with `after no row set`. Write `after no baseline row set` there, and keep `after no row set` only for a results file with no row set.

The case-to-skill map comes from the cases themselves: each `case.yaml` holds `execution.prompt`, which starts with the `/plot-<skill>` command the case runs. The plan's table shows how the eight shipped cases map.

The plan is canonical. This brief is orientation.

### The decisions the plan settles — do not re-derive them

- **`[decision-case-skill-from-prompt]` No map file.** `caseSkills(evalDir)` reads `execution.prompt` of each `<case>/case.yaml`: the `prompt:` key indented under `execution:`, its value bare or in double quotes. It takes the first `/plot-<name>` token where `PATH_SKILLS` names `plot-<name>`. It ignores every other key. `append_system_prompt` in `idea/case.yaml:20` contains `` `[/plot-idea] Which ...?` ``, so a reader that greps the whole file for `/plot-` maps wrong on a case whose system prompt names another command. Use no YAML library: the repo adds no dependency for this, and the two-line shape is fixed by the shipped files.
- **`[decision-cases-from-the-repo]` The cases come from `<repo>/evals/path`**, where `<repo>` is the `--repo` value or the repository root that holds the script. No new argument. Where that directory holds no `case.yaml`, print `plot-path-release-check: no case.yaml under <dir>` on stderr and exit 2. `record.ts` keeps reading its own directory (`record.ts:52`); do not change it.
- **`[decision-skill-baseline]`** `skillBaseline(sets, cases)` replaces `lastBaseline`, which has no caller left: remove it.
- **`[decision-skill-line-names-its-baseline]` The exact skill line:** `<skill>: skills/<skill>/SKILL.md changed in <n> commit(s) after the baseline row set <at> (commit <hash>) for <case>, <case>, newest <hash> <date>; run node evals/path/record.ts`. The `(commit <hash>)` part sits directly after the timestamp and is left out where the check reads by date. The case list holds the skill's cases that ran in that row set, in name order. The date-fallback line prints once per distinct baseline row set.
- **`[decision-skip-line-names-no-read-point]`** `plot-path-release-check: the row set <at> is no baseline (<reason>)`, with no `; read changes …` ending. `noBaseline(set, cases)` takes the map and gives `run failed`, `no case measured`, or the new `no path skill measured`.
- **Which row sets get a skip line (review of #4440, F8 LOW).** A skip line covers exactly the row sets where `noBaseline(set, cases)` gives a reason. Within those: where every skill has a baseline, print the ones newer than the oldest skill baseline; where any skill has no baseline, print all of them. A row set that is a valid measurement but is no skill's baseline, because a newer row set measured the same cases, gets no skip line. Never print `(undefined)`.
- **Exit codes.** 0 with lines, 2 where a git call fails or no `case.yaml` reads.

**Rules carried over unchanged:** read the exit code, not the emptiness. Remove every temporary directory by the exact name `mkdtempSync` returned. New helpers are arrow functions.

### Done when

The plan's slice line lists the tests. Each assertion below exists because a naive change passes without it:

- **Row sets A (all cases), then B (`init` only), with a `plot-idea` commit between A and B:** the check names `plot-idea` after A `for idea`, and does not name `plot-init`. This must fail on `main`, where B hides the commit.
- **A, B (`init` only), C (failed):** one skip line for C with no read point; `plot-idea` after A, `plot-init` after B.
- **A, B (`init` only), C (`init` only):** no skip line at all. This catches a skip rule that prints every row set that is no skill's baseline, and the `(undefined)` reason.
- **A failed row set older than the only baseline, where `plot-idea` has no baseline:** its skip line prints.
- **A row set that measured only a case whose prompt names no path skill:** skip line with `no path skill measured`, and the no-skill case line.
- **Row sets exist and none is a baseline for a skill:** the line ends `after no baseline row set`. With no row set: `after no row set` (the assertion at `test/reconcile/path-record.test.ts:500` moves to that case).
- **No `case.yaml` under `<sandbox>/evals/path`:** exit 2 with the no-case line.
- **Two skills on one dateless baseline:** the date-fallback line prints once.
- **`caseSkills` over the eight shipped cases** maps them as the plan's table says. Run it against the repository's own `evals/path`, not a sandbox, so the shipped layout (indented, partly quoted, with `append_system_prompt`) is what is read.
- **Existing tests:** `sandbox()` writes `evals/path/{init,idea,approve,implement,board}/case.yaml` in the shipped layout (`execution:`, an indented `prompt:`, quoted for `idea` and `board`, and an `append_system_prompt:` line that names another command). The tests at `:213` and `:299` get row sets that measure all five cases, so each keeps its purpose and expected output: `:299` must still test the squashed-branch date fallback. `:458`, `:477` and `:496-497` lose the `; read changes` ending; `:459` gains `for <case>` after `(commit <hash>)`.

Plus the repo's gates: a changeset `'plot': patch` with the description first, then a comment block holding `plan: docs/plans/2026-12-28-the-path-release-check-reads-each-skills-baseline.md` and `bumps: skills: plot-release: patch`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push, and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` grows; this slice changes no shell.

Update the text that describes the changed behaviour: the header comment of `release-check.ts` (lines 1-16), `evals/path/README.md` § Recorded runs (line 67), `RELEASING.md` § Pipeline (line 51) and `skills/plot-release/SKILL.md` step 4 (line 412). The last two still say "after the last row set". Do not edit the plan.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`. It records `→ #<number>` in the plan; never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `evals/path/release-check.ts`, `evals/path/lib/results.ts`, `evals/path/README.md`, `test/reconcile/path-record.test.ts`, `RELEASING.md` (line 51), `skills/plot-release/SKILL.md` (step 4 wording only) and a new changeset. Do not run `node evals/path/record.ts` or the eval itself: a real run costs about $12. Do not edit `evals/path-results.md`, `evals/path/record.ts`, `evals/path/run.ts` or any `case.yaml`. Do not touch `packages/` or `test/e2e/`.

No other slice is in flight in `evals/path/`: the plan `the-path-release-check-skips-an-empty-baseline` (#4436) is Released.

If you find something the plan did not anticipate, report it instead of improvising outside scope.
