## Implementation brief — the-bundle-drift-line-says-what-to-do

- **Plan (canonical):** docs/plans/2026-12-04-the-bundle-drift-line-says-what-to-do.md on main
- **Approved:** 2026-12-04, jwloka, plan-PR #3881 merged
- **Branch:** `bug/the-bundle-drift-line-says-what-to-do` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — the PR is reviewed as code; `Auto-review` is on.

One slice, nothing waits on it and it waits on nothing.

### What to build

The board's bundle-drift status entry reads `bundle differs from <path> (evidence, not the verdict)`. It names no cause and no action, and the label is an implementer's note from the brief `the-board-and-fleetd-report-their-contract` that leaked into shipped output. `plot-fleetctl.sh:834` and `:869` print the same label after `last tick: <N>s ago`. Fix both strings (#3726).

- `bundleDriftText` (`packages/domain/src/rules/spawn-contract.ts:202`) returns: `The board runs older code than <file>: the file changed after the board started. Restart the board to load it.` Where the spawner's contract number equals the gate's, append ` Its spawn contract still matches, so the runs it starts are not affected.`
- `bundleDriftText` takes only `bundlePath` today, so it cannot know the contract numbers. Add a parameter that carries the equality, derived from the `SpawnerStatusVerdict` the caller already holds (`current` means equal; `stale` means different; `unknown` means do not claim it). Thread it through the callers: `bundleDriftEntry` (`:247`, called from `packages/board/src/app/components/AgentList.tsx:1221`) and `packages/board/src/server/entry/main.ts:487`, `:495`, `:534`. Never write the "not affected" sentence for `unknown`: absent is not equal.
- `plot-fleetctl.sh:834` and `:869` print `last tick: ${tick_age}s ago (a busy tick writes at most every 60 s)`.
- Add a changeset for package `plot`, description first and `bumps:` block last.

### Settled decisions — do not re-derive them

**The drift line stays a separate line from the `current` / `stale` / `unknown` word.** A content-hash difference is never `stale`; only a different `SPAWN_CONTRACT` number is. The doc comment on `bundleDriftDetected` states it, and `spawnerStatus` and the drift text keep separate inputs for that reason. Changing the wording changes nothing about which line carries which fact. Do not fold the two.

**The label goes, the 60 s fact stays.** The label was addressed to an implementer, not to an operator. Replace it with what the operator needs: the cause and the action.

**No comparison against the installed plugin version.** Open question `[question-compare-installed-version]` is deferred by the plan: #3726 records the marketplace-checkout warning as an unverified observation. Do not change `bundleDriftDetected`.

**The parser changes only if it reads the label.** `supervisor-reading.ts` must still parse `last tick:`. Read it first; if it matches only `last tick: <N>s ago`, change the fixture at `supervisor-reading.test.ts:17` and nothing else.

### Done when

The plan's `## Done when` is the specification — here its slice line: `spawn-contract.test.ts` pins the new text for equal and different contract numbers; `ask-spawner.test.ts`, `boardctl.test.mjs` and `fleetctl.test.mjs` pin the new lines; `supervisor-reading.test.ts` parses the new tick line; a grep finds no `evidence, not the verdict` in shipped output strings.

Assertions a naive implementation would pass without:

- **An `unknown` verdict gets no "not affected" sentence.** A test with `unknown` catches an implementation that claims safety where nothing was compared.
- **A `stale` verdict gets no "not affected" sentence either.** It catches an implementation that tests only for drift.
- **The grep covers shipped strings, not only `.ts`.** `board-server.mjs` and `plot-ask.mjs` are generated bundles: do not commit them (`scripts/check-no-bundle-diff.sh`). `main` rebuilds them. Run the grep over `skills`, `packages` and `test` source, and expect only a comment in `bundleDriftDetected` to remain if it names the phrase; reword that comment too.

Pinned strings to update: `spawn-contract.test.ts:146-147`, `:157-158`, `:173`; `ask-spawner.test.ts:280`; `boardctl.test.mjs:565`; `fleetctl.test.mjs:2388`; `supervisor-reading.test.ts:17`.

Gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. The slice edits `plot-fleetctl.sh` in place without adding lines. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base, so keep the two lines as two lines. The gate counts commands, not lines, and stores no number.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Use the commit prefix `plot: ` for the domain and board code and `plot-fleetctl: ` is not a spoke, so keep one `plot: <description>` subject.

### Scope guard

This branch owns `packages/domain/src/rules/spawn-contract.ts`, its test, the three call sites in `packages/board/src/` named above, `skills/plot/scripts/plot-fleetctl.sh` lines 834 and 869, the four tests and fixture named above, and one changeset. Other slices of sprint `plot-builds-axsy` are separate plans (for example `a-released-version-reads-released-on-its-card`) and touch the card, not these files; no other slice of this plan exists.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
