# The path release check docs name its skip rule

> The header comment of the path release check, the doc comment of `noBaseline` and the path eval's README state the skip-line rule the check holds: a line for each row set that `noBaseline` rejects. The line for a case whose prompt names no path skill says that the case measures no path skill.

## Status

- **State:** Released
- **Type:** bug
- **Issue:** #4444
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one script's comment and one printed line, one function's doc comment and the README, `evals/path/release-check.ts`, `evals/path/lib/results.ts` and `evals/path/README.md`; nobody special
- **Approved:** 2026-12-29, Jan Wloka, plan-PR #4445 merged
- **Started:** 2026-12-29, Jan Wloka, `bug/the-path-release-check-docs-name-its-skip-rule`
- **Delivered:** 2026-12-29
- **Released:** 2026-12-29, v3.3.2

## Changelog

- The path eval's release check and its README now say which recorded runs get a skip line: only a run that failed, measured no case, or measured no path skill. The line for a case that runs no path skill now says that the case measures no path skill.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes; the change is limited to evals/path/ (release-check.ts, lib/results.ts, README.md), its test and one changeset. -->

## Motivation

The automatic review of #4442 (slice *The release check reads each skill's baseline* of `the-path-release-check-reads-each-skills-baseline`) found HIGH 0, MEDIUM 0, LOW 4. It routed F3 to a ticket, filed as #4444. The PR merged at `93345dd60`, and the plan is Delivered.

- **The skip rule in three places.** `evals/path/release-check.ts:12` (header comment) and `evals/path/README.md:67` (§ Recorded runs) say that the check prints a line for "each row set that is a baseline for no skill". The doc comment of `noBaseline` at `evals/path/lib/results.ts:117-120` says that the function gives the reason a row set is "no baseline for any path skill", and undefined "where it is a baseline for one". The check prints a skip line only for a row set that `noBaseline(set, cases)` rejects (`release-check.ts:60`), as `[decision-skip-line-names-no-read-point]` of the delivered plan asks. A valid row set that a newer row set replaces for every skill it measured is a baseline for no skill and gets no line, and `noBaseline` gives undefined for it. The test at `test/reconcile/path-record.test.ts:571` holds that.
- **The row-set term on a case.** The line at `release-check.ts:51` ends `it is no baseline for any skill`. A baseline is a row set, so the term does not fit a case.

## Design

### Approach

- **`[decision-docs-state-the-noBaseline-rule]` The docs name the rule by its reasons.** The header comment of `release-check.ts` and the README sentence say that the check prints one line for each row set that is no baseline because its run failed, it measured no case, or it measured no path skill (the reasons `run failed`, `no case measured` and `no path skill measured`). They keep the existing limit: each such row set newer than the oldest skill baseline, or every such row set where a skill has no baseline. They add that a valid row set that is no skill's baseline gets no line. The doc comment of `noBaseline` says that the function gives the reason a row set cannot be a baseline (`run failed`, `no case measured`, `no path skill measured`), and undefined where the row set is a valid measurement, whether or not a newer row set replaces it as a skill's baseline. The code does not change: the plan of #4442 chose this rule, and the test at `path-record.test.ts:571` holds it. Printing a line for every row set that is no skill's baseline would list each older valid row set on every run, which says nothing a person must act on.
- **`[decision-case-line-measures-no-skill]` The case line names what the case measures.** The line at `release-check.ts:51` reads `plot-path-release-check: the case <name> names no path skill in its prompt; it measures no path skill`. The assertion at `path-record.test.ts:625` follows it. The README sentence about the line (`README.md:67`, "prints one line for a case whose prompt names no path skill") quotes no ending, so it stays as it is. The line keeps its prefix and its first clause, so a reader that greps `names no path skill` still finds it.
- **Exit codes.** Unchanged: 0 with lines, 2 where a git call fails or `<repo>/evals/path` holds no `case.yaml`.

### Kept behaviour

- The skip lines and their reasons — the code of `noBaseline` in `evals/path/lib/results.ts` and `release-check.ts:60`; no line changes text or count. Only the doc comment of `noBaseline` changes.
- The skip-line limit — newer than the oldest skill baseline, or all where a skill has no baseline (`release-check.ts`).
- The skill lines and the date-fallback line — `release-check.ts`, unchanged.
- The case map — `caseSkills` in `lib/results.ts`, unchanged.
- The release step that runs the check — `RELEASING.md` § Pipeline and `skills/plot-release/SKILL.md` step 4; their wording ("after each skill's baseline") states no skip rule, so neither changes.

## Slices

### The release check docs name its skip rule

- `bug/the-path-release-check-docs-name-its-skip-rule` — the header comment of `evals/path/release-check.ts` and `evals/path/README.md` § Recorded runs state the `noBaseline` rule by its three reasons and say that a valid row set that is no skill's baseline gets no line; the doc comment of `noBaseline` in `evals/path/lib/results.ts` says that it gives the reason a row set cannot be a baseline and undefined for a valid measurement; the case line at `release-check.ts:51` ends `it measures no path skill`, and the assertion at `test/reconcile/path-record.test.ts:625` follows; a changeset `'plot': patch` with a `plan:` line and no `bumps:` block <!-- builds: no new element; wording of the release check's comment, README and one line --> <!-- tests: the assertion at path-record.test.ts:625 expects the new case line; the test at :571 (a valid row set that is no skill's baseline gets no skip line) passes unchanged; a grep of evals/path for "baseline for no skill", "no baseline for any skill", "no baseline for any path skill" and "a baseline for one" finds nothing --> → #4446

## Notes

- 2026-12-29: planned at jwloka's request from #4444, finding F3 of the review of #4442. The plan keeps the code's skip rule and changes the docs, with one slice, Type bug, a plan PR and Draft; jwloka can change any of these in the plan PR.
- 2026-12-29: the hand review of #4445 found HIGH 0, MEDIUM 1, LOW 2. The plan now fixes the doc comment of `noBaseline` (`lib/results.ts:117-120`) and adds its wording to the grep, and leaves the README sentence about the case line as it is.
- 2026-12-29: the second hand review of #4445 found HIGH 0, MEDIUM 0, LOW 1. The `Shape:` line now names `evals/path/lib/results.ts`.
