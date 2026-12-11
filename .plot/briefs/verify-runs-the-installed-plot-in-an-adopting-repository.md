## Implementation brief — verify-runs-the-installed-plot-in-an-adopting-repository

- **Plan (canonical):** `docs/plans/2026-12-11-verify-runs-the-installed-plot-in-an-adopting-repository.md` on `main`
- **Approved:** 2026-12-11, jwloka, plan-PR #4156 merged
- **Branch:** `bug/verify-runs-the-installed-plot-in-an-adopting-repository` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review through the declared channel)

One slice, nothing above or below it, no `waits:` line.

### What to build

In every repository that does not vendor Plot, `node <plugin>/skills/plot/scripts/board/plot-verify.mjs prepare <slug>` refuses `tools-unavailable: <repo>/.plot/state/.claude/plugins/cache/plot-marketplace/plot/2.45.0/skills/plot/scripts/board/plot-verify.mjs` (issue #4147, plot 2.45.0), so no `Verified:` record can be booked. Make `prepare` use the installed Plot as the tools when the judged repository's `origin/<default>` lacks the bundles, and build only `pin/` in that case. A repository that vendors Plot keeps today's behaviour exactly.

The cause is in `packages/board/src/server/entry/verify.ts`: `scriptsRelOf` returns the running scripts directory relative to its git toplevel (a cache path for a plugin install), and `prepareTools` requires `<tools>/<scriptsRel>/board/plot-verify.mjs` and `plot-local-checks.mjs` inside a worktree of the judged repository. Line numbers in the plan are a few lines off on current `main`; find the symbols by name (`scriptsRelOf`, `prepareTools`, `toolsBundle`, `handsOver`, `handOver`, `preparePin`, `RunFacts`).

The plan is canonical. This brief is orientation.

### Decisions the plan settles — do not re-derive them

- **One domain rule names the source (`[decision-tools-source]`).** `toolsSourceOf` in `packages/domain/src/rules/` takes whether the tools tree holds both bundles at `scriptsRel` and returns `vendored` or `installed`. The entry adds the tools worktree, checks the two paths and calls the rule; it decides nothing. Alternative rejected: an environment variable such as `PLOT_PLUGIN_ROOT` (issue suggestion 1). The root derives from the scripts directory's `../..` and the plan adds no variable. Per the layering rule, the decision lives in the domain, not in the entry. Write the function as an arrow with TSDoc that states behaviour only, no history.
- **An installed run builds no tools tree (`[decision-installed-tools]`).** `prepare` still fetches `origin/<default>`, because `preparePin` and the delivery commit read it, but adds only `pin/`. The running process is already the installed bundle, so `handsOver` answers false and `claims`, `fold` and `record` run in place. Dependencies install in `pin/` as before. Alternative rejected: copying the installed scripts into a tools worktree. It duplicates what is already running and breaks every later step's identity with the running bundle.
- **`run.json` records the source (`[decision-run-json]`).** `RunFacts` gains `toolsSource` and `toolsRoot` (tools tree path for `vendored`, installation root for `installed`). `tools` holds the tools tree's commit for `vendored` and the installed Plot's version for `installed`. The `Verified:` record carries the tools identity as before. A `run.json` without `toolsSource` reads `vendored`: absent is not a failure, and a run prepared by an earlier bundle must still finish.
- **`prepare` prints `tools-root: <path>` beside `summary:` (`[decision-print-root]`).** V4 and V5 in `skills/plot-deliver/SKILL.md` use that path for the claims command and the `/plot-panel` text in place of the fixed `.plot/state/verify/<slug>/tools/` path. The sentence at about line 599 states both sources. `preparePin` currently refuses `no tools tree` without one; it must accept an installed run.
- **`tools-unavailable` names both places (`[decision-refusal-names-both]`).** The message prints the vendored path checked and the installed root checked. The existing test at `test/reconcile/verify-pinned-run.test.mjs:524` asserts `tools-unavailable`; it now asserts both paths.
- **`plot-local-checks.mjs` runs from the tools root against `pin/` (`[decision-local-checks]`).** Its working directory stays `pin/`. A test asserts the installed bundle's `--files` option reaches the pinned files.
- **Open questions carry the plan's recommendations; do not reopen them.** Record the installed version only, no warning on `Delivered:` skew. A vendored copy at a different relative path reads `installed`, because `scriptsRel` is the running bundle's own path. No extra time bound beyond `Worker bound`; the slice measures and reports the install time `prepare` prints.

Carried-over invariants: read the exit code, never the emptiness of output; a missing field reads the old behaviour, never a failure; a `Refused` names both facts that disagree.

### Done when

The plan's `## Done when` list is not present in this plan; the slice's `<!-- tests: -->` comment is the specification. Each test must fail before the change:

- `packages/domain/test`: `toolsSourceOf` returns `vendored` where both bundles are present and `installed` where either is absent. Catches the missing export.
- `test/reconcile/verify-pinned-run.test.mjs`: scripts directory outside the sandbox repository and `origin/main` holding no bundle. `prepare` exits 0, adds no tools tree, prints `tools-root` naming the installed root, and writes `run.json` with `toolsSource: installed`. Today it exits 1 `tools-unavailable`. Then `claims`, `fold` and `record` run in place with no hand-over line on stderr. This is the test that proves the installed run end to end; a unit test of the rule alone passes without the entry change.
- The existing vendored tests still pass unchanged (the sandbox commits the tools).
- `packages/board/test/unit`: a `run.json` without `toolsSource` reads `vendored`.

Plus: add a changeset (description first, `bumps:` block last, package `plot`; patch for `plot-deliver` and `plot`). Update the TSDoc of `prepareTools`, `handsOver` and `RunFacts`, V3 to V5 and the sentence near line 599 of `skills/plot-deliver/SKILL.md`, and the `board/plot-verify.mjs` row in `skills/plot/scripts/README.md`. Bundles are generated: commit no `board-server.mjs` or other bundle diff (`scripts/check-no-bundle-diff.sh`).

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`.

Shell gate: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If one changes, pay for the growth in the same change by removing shell elsewhere or writing the rule in the domain. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/board/src/server/entry/verify.ts`, the new rule and its test under `packages/domain/`, `test/reconcile/verify-pinned-run.test.mjs`, `packages/board/test/unit` for the `run.json` read, `skills/plot-deliver/SKILL.md` verify steps, the `plot-verify.mjs` row in `skills/plot/scripts/README.md`, and one changeset. At dispatch, no open branch names `verify.ts` and no open plan does (checked 2026-12-11; `git log ca979a6b9..origin/main -- packages/board/src/server/entry/verify.ts` is empty). If you find something the plan did not anticipate, report it rather than improvising outside scope.
