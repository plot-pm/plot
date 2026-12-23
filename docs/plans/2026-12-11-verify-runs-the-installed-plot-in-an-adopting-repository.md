# Verify runs the installed Plot in an adopting repository

> `plot-verify.mjs prepare` expects Plot's own scripts inside a worktree of the judged repository at `origin/<default>`, so in every repository that does not vendor Plot it refuses `tools-unavailable` and no verification can be booked; `prepare` uses the installed Plot as the tools there and builds only the pinned tree from the judged repository, and it keeps the tools tree where the repository holds the scripts.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-reads-what-it-delivered
- **Issue:** #4147
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-11, jwloka, plan-PR #4156 merged
- **Started:** 2026-12-11, Jan Wloka, `bug/verify-runs-the-installed-plot-in-an-adopting-repository`
- **Delivered:** 2026-12-12
- **Released:** 2026-12-12, v2.47.0

## Changelog

- `/plot-deliver --verify <slug>` and the fleet's auto-verify run in a repository that adopts Plot as an installed plugin. `prepare` builds the `pin/` tree from the judged repository and uses the installed Plot's scripts and skill texts as the tools.
- A repository that vendors Plot keeps today's behaviour: the tools tree at `origin/<default>` judges an older delivery.
- Where neither source holds the bundles, `prepare` still refuses `tools-unavailable`, and the message names both locations it looked in.

<!-- Board impact: none on the plan format, the template or the `docs/plans` layout. The helper table row for `board/plot-verify.mjs` and the verify steps in `skills/plot-deliver/SKILL.md` change; the board's verify status reads `run.json` and gains one field. -->

## Motivation

Issue #4147 (seen with plot 2.45.0 from the plugin cache) reports that `node <plugin>/skills/plot/scripts/board/plot-verify.mjs prepare <slug>` refuses `tools-unavailable: <repo>/.plot/state/.claude/plugins/cache/plot-marketplace/plot/2.45.0/skills/plot/scripts/board/plot-verify.mjs` in an adopting repository. The reporter booked no `Verified:` record and ran a refutation review by hand.

Verified on `origin/main` at `ca979a6b9` on 2026-12-11. No merged change since the issue touches `verify.ts`, and no open plan names it. The cause holds:

- **`scriptsRel` is a path inside the tree that holds the running scripts.** `scriptsRelOf` (`packages/board/src/server/entry/verify.ts:868-872`) returns `scriptDir` relative to its git toplevel. For an installed plugin the cache sits under the repository's state home, so the result is the cache path; for the Plot repository it is `skills/plot/scripts`.
- **`prepareTools` looks for that path in the judged repository's tree.** It adds a worktree at `origin/<default>` and requires `<tools>/<scriptsRel>/board/plot-verify.mjs` and `plot-local-checks.mjs` (`:358-363`). Only a repository that vendors Plot at the same relative path holds them, so every other repository fails and `removeRun` deletes the trees.
- **Every later step assumes the same tools tree.** `toolsBundle` (`:285`), `handsOver` and `handOver` (`:297-334`) hand each command after `prepare` to the tools tree's copy; `preparePin` refuses `no tools tree` without one (`:400`); `skills/plot-deliver/SKILL.md:599`, `:626` and the V4 and V5 commands read `.plot/state/verify/<slug>/tools/...` by absolute path.
- **The tests cover only the vendored case.** `test/reconcile/verify-pinned-run.test.mjs:524` asserts `tools-unavailable` where `origin/main` holds no bundle, and its sandbox commits the tools; no test runs `prepare` from a scripts directory outside the judged repository.

## Design

### Approach

- **`[decision-tools-source]` One domain rule names where the tools come from.** `toolsSourceOf` in `packages/domain/src/rules/` takes whether the tools tree at `origin/<default>` holds both bundles at `scriptsRel` and returns `vendored` or `installed`. `vendored` keeps the current build and hand-over. `installed` uses the running bundle's own installation root, the scripts directory's `../..` (`skills/plot/scripts` up to the plugin root), as the tools. The entry adds the tools worktree, checks the two paths and calls the rule; it decides nothing.
- **`[decision-installed-tools]` An installed run builds no tools tree.** `prepare` fetches `origin/<default>` as before, because `preparePin` and the delivery commit read it, but it adds only `pin/`. The running process is already the installed bundle, so `handsOver` answers false and `claims`, `fold` and `record` run in place. Dependencies are installed in `pin/` as before.
- **`[decision-run-json]` `run.json` records the source.** `RunFacts` gains `toolsSource` and `toolsRoot` (the tools tree's path for `vendored`, the installation root for `installed`) and `tools` holds the tools tree's commit for `vendored` and the installed Plot's version for `installed`. The `Verified:` record carries the tools identity it carried before. A `run.json` without `toolsSource` reads `vendored`, so a run prepared by an earlier bundle still finishes.
- **`[decision-print-root]` `prepare` prints the tools root and the skill steps read it.** `prepare` prints `tools-root: <path>` beside `summary:`. V4 and V5 in `skills/plot-deliver/SKILL.md` use that path for the claims command and the `/plot-panel` text in place of the fixed `.plot/state/verify/<slug>/tools/` path. The sentence at `:599` states both sources.
- **`[decision-refusal-names-both]` `tools-unavailable` names both places.** It prints the vendored path it checked and the installed root it checked, so a person reads which source is missing the bundles.
- **`[decision-local-checks]` `plot-local-checks.mjs` runs from the tools root against `pin/`.** Its working directory stays `pin/`, as today. The slice's test asserts that the installed bundle's `--files` option reaches the pinned files.

### Open Questions

- [ ] `[question-version-skew]` An installed Plot judges a delivery made under another Plot version, as a vendored default branch's tools do not. Does `Verified:` record the installed version only, or also warn where the plan's `Delivered:` commit predates it? Recommendation: record the version only; the record already names the judged commit.
- [ ] `[question-vendored-detection]` Does a repository that vendors Plot at a different relative path than the installed copy count as `vendored`? Recommendation: no. `scriptsRel` is the running bundle's own path, and a mismatch reads `installed`.
- [ ] `[question-auto-verify-bound]` The fleet's auto-verify starts `prepare` under `Verify command`. Does the installed run need its own time bound beyond `Worker bound`? Recommendation: no, the same bound applies and the slice measures the install time it prints.

## Slices

### Prepare uses the installed Plot as the tools

- `bug/verify-runs-the-installed-plot-in-an-adopting-repository` — `prepare` builds only `pin/` when the tools tree at `origin/<default>` lacks the bundles and uses the installed Plot as the tools; the vendored path is unchanged; `run.json`, the printed `tools-root:`, the verify steps in `skills/plot-deliver/SKILL.md` and the helper table row follow <!-- builds: toolsSourceOf in packages/domain/src/rules, prepareTools, handsOver, preparePin and RunFacts in packages/board/src/server/entry/verify.ts, the tools-root line, V3 to V5 and the sentence at line 599 of skills/plot-deliver/SKILL.md, the row in skills/plot/scripts/README.md --> <!-- tests: tests that fail before the change. packages/domain/test: toolsSourceOf returns vendored where both bundles are present, installed where either is absent (fails before: the export is missing). test/reconcile/verify-pinned-run.test.mjs: with the scripts directory outside the sandbox repository and origin/main holding no bundle, prepare exits 0, adds no tools tree, prints tools-root naming the installed root, and writes run.json with toolsSource installed (fails before: exit 1 tools-unavailable); claims, fold and record then run in place with no hand-over line on stderr; the existing vendored tests still pass, and the tools-unavailable test now asserts both paths in its message. packages/board/test/unit: a run.json without toolsSource reads vendored. --> → #4170

## Notes

Created on 2026-12-11 from issue #4147. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The issue's second suggestion, a clearer refusal, is kept as `[decision-refusal-names-both]` for the case where neither source holds the bundles. The issue's first suggestion (use the running bundle's directory or `PLOT_PLUGIN_ROOT`) is `[decision-tools-source]`; the plan derives the root from the scripts directory and adds no environment variable.

The slice stays one branch: the rule, the entry change, the skill steps and the test sandbox change together, and a test needs all of them to prove an installed run end to end.

**Docs to update:** the TSDoc of `prepareTools`, `handsOver` and `RunFacts`; `skills/plot-deliver/SKILL.md` (V3 to V5 and the sentence at `:599`); the `board/plot-verify.mjs` row in `skills/plot/scripts/README.md`; the changeset.

**Proposed MoSCoW tier:** Should. The defect loses no work and merges nothing wrongly; it stalls every verification, manual and automatic, in every adopting repository, and sends a person to a hand-run review that records nothing.
