## Implementation brief — the-path-release-check-docs-name-its-skip-rule (slice: The release check docs name its skip rule)

- **Plan (canonical):** `docs/plans/2026-12-29-the-path-release-check-docs-name-its-skip-rule.md` on `main`
- **Approved:** 2026-12-29, Jan Wloka, plan-PR #4445 merged
- **Branch:** `bug/the-path-release-check-docs-name-its-skip-rule` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the fleet's automatic review (`plot/review`)

This is the plan's only slice. Nothing waits on it.

### What to build

Three comments and one printed line in the path eval state a skip rule the code does not follow, and #4444 asks for the wording to match the code. The finding is F3 of the review of #4442 (merged at `93345dd60`).

- `evals/path/release-check.ts:12-14` (header comment) says the check prints a line "for each row set that is a baseline for no skill".
- `evals/path/README.md:67` (§ Recorded runs) says "The check prints one line for each row set that is a baseline for no skill, with the reason …".
- `evals/path/lib/results.ts:117-120` (doc comment of `noBaseline`) says it gives "Why a row set is no baseline for any path skill … and undefined where it is a baseline for one".
- `evals/path/release-check.ts:51` prints `plot-path-release-check: the case <name> names no path skill in its prompt; it is no baseline for any skill`. A baseline is a row set, so the term does not fit a case.

The code prints a skip line only where `noBaseline(set, cases)` gives a reason (`release-check.ts:58-61`). A valid row set that a newer row set replaces for every skill it measured is a baseline for no skill, `noBaseline` gives `undefined` for it, and it gets no line. Change only the wording. The plan is canonical; this brief orients.

### The decisions the plan settles — do not re-derive them

**`[decision-docs-state-the-noBaseline-rule]` Fix the docs, not the code.** Do not change which row sets get a skip line. The plan of #4437 chose this rule (`[decision-skip-line-names-no-read-point]`), and the test at `test/reconcile/path-record.test.ts:571` ("a row set that is a valid measurement and no skill's baseline gets no skip line") holds it. A line for every row set that is no skill's baseline would list each older valid row set on every run and ask for no action. Rewrite:

- the header comment and the README sentence: one line for each row set that is no baseline because its run failed, it measured no case, or it measured no path skill (`run failed`, `no case measured`, `no path skill measured`). Keep the existing limit (each such row set newer than the oldest skill baseline, or every such row set where a skill has no baseline). Add that a valid row set that is no skill's baseline gets no line.
- the doc comment of `noBaseline`: it gives the reason a row set cannot be a baseline (the three reasons) and `undefined` where the row set is a valid measurement, whether or not a newer row set replaces it as a skill's baseline.

**`[decision-case-line-measures-no-skill]` The case line ends `it measures no path skill`.** The full line is `plot-path-release-check: the case <name> names no path skill in its prompt; it measures no path skill`. Keep the prefix and the first clause, so a grep for `names no path skill` still finds it. Update the assertion at `path-record.test.ts:625`. **Do not edit the README sentence about this line** (`README.md:67`, "prints one line for a case whose prompt names no path skill"): it quotes no ending, so it stays.

Rules carried over: the exit codes stay (0 with lines, 2 where a git call fails or `<repo>/evals/path` holds no `case.yaml`). Do not run `record.ts` or the eval, and do not edit `evals/path-results.md`, `record.ts`, `run.ts` or any `case.yaml`.

### Done when

The plan's slice line is the specification. The assertions that a naive change would pass without:

- **`path-record.test.ts:625` expects the new case line.** A change that edits only comments leaves this test green and the wrong term in the output.
- **The test at `:571` passes unchanged.** It catches a change that "fixes" the docs by making the code print a line for every row set that is no skill's baseline.
- **A grep of `evals/path` for `baseline for no skill`, `no baseline for any skill`, `no baseline for any path skill` and `a baseline for one` finds nothing.** The third phrase is the `noBaseline` comment, which the first review of #4445 found a two-phrase grep would miss.
- **No line of output changes text or count except the case line.** Every other `release-check` test passes unchanged.

Plus: a changeset `'plot': patch` with the description first and a `plan: docs/plans/2026-12-29-the-path-release-check-docs-name-its-skip-rule.md` line in a trailing comment block, with no `bumps:` block (no skill changes). Run `./scripts/check-changeset-packages.sh`. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. `scripts/check-shell-lines.sh` refuses growth of shell under `skills/`; this slice touches no `.sh` file.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand and do not run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `evals/path/release-check.ts` (header comment and line 51), `evals/path/lib/results.ts` (the `noBaseline` doc comment only), `evals/path/README.md` (§ Recorded runs, the skip-rule sentence only), `test/reconcile/path-record.test.ts` (the assertion at :625) and one new changeset. No other slice in flight touches `evals/path/`.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
