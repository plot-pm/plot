## Implementation brief — the-review-nits-of-october-are-fixed (slice: Domain and fleet)

- **Plan (canonical):** docs/plans/2026-12-10-the-review-nits-of-october-are-fixed.md on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4111 merged
- **Branch:** `bug/the-review-nits-of-october-are-fixed-domain` (base: `main`)
- **Ends as:** one PR to `main`. The PR body ticks the bullets under `Findings > Domain and fleet (slice 4)` and says `Fixes #<n>` for each ticket whose last open finding this slice carries (plan Notes: the last slice to merge for a ticket carries its `Fixes` line). Tickets #2766, #2628 and #2555 are fully covered by the plan; #2756, #2645, #2588, #2547 and #1607 are partly covered and are named without `Fixes`; #1615 is a member of an umbrella and is named without `Fixes`.
- **Review of the code:** per repo convention (`Review: pr`)

This is the last slice of the plan. It waited on PR #4097 (`bug/an-absent-spawn-contract-blames-no-spawner`), which merged on 2026-12-10; its rewrite of `main-checkout-write.ts`, `main-checkout-write.test.ts` and `spawn-contract.ts` is on `main`. The board slice (#4125), contracts slice (#4138) and prose slice (#4139) touch none of this slice's files.

### What to build

Eighteen findings in `packages/domain` and `packages/board`: six behaviour changes, each with a test that fails before the change, and twelve corrections of tests, comments and titles. Line numbers below were read on `origin/main` at `32c6e3285` and several moved with #4097; find edit points by the quoted text.

**The six behaviour changes**

1. **GitHub page divisor (#2766).** `adapters/tracker/tracker-github.ts` (~`:168`) divides by `ISSUE_PAGE_ROWS`; use `GH_PAGE_ROWS` (`rules/listing-page.ts:99`). Both are 100, so no page count changes: this corrects a name. Correct the comment at `~:142`. `tracker-fixture.ts` (`pagesOf`, ~`:109`) takes the divisor from the connector the fixture names: `GH_PAGE_ROWS` for `github`, `ISSUE_PAGE_ROWS` for every other connector (`fixture`, its default at ~`:259`, and `jira` included). `tracker-shell.ts` (~`:306`) takes the divisor from `shell.connector` (~`:218`) the same way, and its comment at ~`:274` and `ports/tracker.ts` (~`:202`) are corrected. `entities/issue-index.ts:14-20` documents `ISSUE_PAGE_ROWS` as Jira's `maxResults` only. `tracker-jira-reads.ts` keeps `ISSUE_PAGE_ROWS`.
2. **`readsOnly` reads `git tag` and `git notes` lists as reads (#2588).** `rules/main-checkout-write.ts` `readsOnly` (~`:105`). Rules in "Settled decisions" below.
3. **The unmarked refusal offers no `git reset` (#2645).** Split `RESET_LINES` (~`:669-674`) into the explanation both arms share and the allowance sentence. `commonRefusalLines` (~`:684`) keeps the explanation and carries no allowance. `strandingResetRefusal` (~`:788`), which a marked writer reads, keeps the whole paragraph. The comment at ~`:668` says which arm shows which part. The closing paragraph of `mainCheckoutWriteRefusal` ("disposable worktree", ~`:762-770`) is the one allowance an unmarked refusal keeps, and a skewed refusal already omits it.
4. **`parsePhaseMap` refuses a comma in a phase name (#1615).** `rules/workflow-phases.ts` (~`:69-75`): add a `refuse(raw, …)` arm after the empty-name check, whose reason names the comma. `Build, Test = plan:approved` is today one phase named `Build, Test`. The board's only reader, `declaredPhaseMap` (`board.ts` ~`:1741-1746`), already shows the default columns and the refusal line on a refusal. Do not edit the archived spec `DESIGN-phases.md`.
5. **`worker-loop-run.test.ts` duplicate-answer test (#2628).** ~`:2529-2561` writes `.plot-worker.continue.md` over a file the first run never consumed and asserts nothing about `r.runs`. Make the first run consume it, assert the file is gone, write the identical text, and assert `r.runs.length` is 1 after the second run.
6. **`strandingResetRefusal` forbidden-word test (#2756).** `main-checkout-write.test.ts` (~`:532`, in the `strandingResetRefusal` block) passes regexes to `not.toContain`, which searches for the regex's source text and always passes. Use `not.toMatch`.

**Comment, TSDoc and title corrections**

- `gate.ts` (~`:1412`, #2756): "SERVES WAVE 2 ONLY — this wave never calls it" is false; the bridge calls `--spawn-contract` (`gate-contract-file.ts:109`, read as `gate-path` in `schema.ts:1701`). State what the flag answers and who asks.
- `main-checkout-write.ts` (~`:19`, #2756): a TSDoc names an issue, a commit and a date of a removal. State which spawns set the variable.
- `spawn-contract.ts` (~`:15-24`, #2756): the TSDoc lists `PLOT_SPAWN_CONTRACT` as one of the variables whose setters are binding. `SPAWN_CONTRACT_SHAPE` has no entry for it, because that variable carries the number the shape is keyed to. Name the five variables the shape holds, drop `PLOT_SPAWN_CONTRACT` from the list and say why. `spawn-contract-gate.test.mjs:63` keeps its exclusion.
- `rules-ending-action.test.ts` (~`:480`, #2547): "its twelve". Recount the endings that compose a marker (the loop at ~`:471-478` derives them) and write that number.
- `transitions/agent.ts` (~`:427-439`, #2547): the `permission-denied IS THE TWELFTH` block comes before `nothing-done IS THE ELEVENTH`. Swap them.
- `ports-real-state.test.ts` (~`:84-88`, #1607): "released or withdrawn" becomes "released, rejected or superseded".

### Settled decisions — do not re-derive

- **`GH_PAGE_ROWS` versus `ISSUE_PAGE_ROWS` is a name, not a number.** Both are 100. The fails-first tests are source tests: `tracker-github.ts` imports no `ISSUE_PAGE_ROWS`, and `tracker-fixture.ts` references `GH_PAGE_ROWS`. Do not add a numeric assertion that passes before the change.
- **The divisor comes from the connector name the shell adapter already holds, not from the script.** The script prints no page size, and the plan closed `[question-shell-divisor]` on this.
- **`readsOnly` for `git tag`.** The value-taking options are `--contains`, `--no-contains`, `--points-at`, `--merged`, `--no-merged`, `--sort` and `--format`; the arm skips the value word that follows each, in both the `--opt=v` and `--opt v` forms. The filters (`--contains`, `--no-contains`, `--points-at`, `--merged`, `--no-merged`), `-n` (also `-n<num>`, as in `-n3`), `-l` and `--list` put `git tag` in list mode, where a further word is a pattern, as `git` does. **`--sort` and `--format` do not put it in list mode:** `git tag --sort=v:refname v1` creates `v1`, so a positional word after them is a tag name and the call is a write. A bare `git tag` lists and reads as a read. `-d`, `--delete`, `-a`, `-s`, `-u`, `-f`, `-m`, `-F` and `-e` keep the call a write. A naive "skip every flag and read the rest as a pattern" fails on `git tag --sort=x v1`.
- **`readsOnly` for `git notes`.** `--ref <value>` and `--ref=<value>` consume their value, and the call reads as a read when `list` or `show` is the first word after the options. The write case is `git notes --ref list add` (`list` is the ref, `add` the subcommand). `git notes --ref x list add` is a read: it lists the notes of the object `add`.
- **An unmarked refusal offers no `git reset` at all.** `reset` is in `MUTATING_GIT_SUBCOMMANDS` (~`:42`) and `readsOnly` has no `reset` arm, so the writer arm refuses every `git reset` in the main checkout. Offering `git reset -- <path>` or `git reset --hard <ref>` sends an agent to a command its own gate refuses. The "disposable worktree" sentence in `RESET_LINES` is also what sent #2725's agent around the refusal (#2728). Consequence: a skewed `mainCheckoutWriteRefusal` contains no "disposable worktree" only after the split, because `commonRefusalLines` carries it today. That is the fails-first assertion for the skewed case.
- **A phase name with a comma is refused, not split.** The spec allows any text without `;`, `=` or `,`. No refusal table exists to extend.
- **The word "every" stays in the three `permission-denied` texts** (`ended-desk.ts`, `ending-action.ts`, `agent-loop.ts`: "was refused every write"). Which denials count belongs to a separate plan (`[question-hook-denials]`), and that plan rewords all three. Change no operator-visible ending text here.
- **Prove each fails-first test red on `origin/main` before you write the fix.** The panel ran no test in either round. Run the new test against unchanged code and watch it fail for the stated reason, then fix.
- **Function style.** Any function you write or rewrite is an arrow, and its TSDoc states behaviour only: what it does, its parameters, what it returns, how it fails. No history, no plan names, no line numbers of other files. Leave neighbouring `function` declarations alone.
- **Rules carried over:** absent is not false; read exit codes, not emptiness.

### Done when

The plan's `Findings > Domain and fleet (slice 4)` bullets are the specification. Then the assertions that exist because a naive change passes without them:

- `mutatesGitState` is **false** for `git tag`, `git tag --contains X`, `git tag --contains X 'v*'`, `git tag --points-at HEAD`, `git tag -n`, `git tag -n3`, `git notes --ref=x list` and `git notes --ref x list`.
- `mutatesGitState` is **true** for `git tag v1`, `git tag -d v1`, `git tag -a v1 -m x`, `git tag --sort=x v1`, `git tag --format=x v1` and `git notes --ref list add`. These catch an arm that reads every flagged `git tag` as a read.
- `mainCheckoutWriteRefusal` for an unmarked agent contains neither `git reset -- <path>` nor `git reset --hard`; `strandingResetRefusal` contains both.
- A skewed `mainCheckoutWriteRefusal` contains no "disposable worktree".
- `parsePhaseMap` refuses `Build, Test = plan:approved`, with a reason naming the comma and the entry; `workflow-phases.test.ts` holds the case.
- The `strandingResetRefusal` forbidden-word test fails when the refusal text holds a forbidden word. Insert one temporarily and watch it fail.
- The `worker-loop-run.test.ts` duplicate-answer test fails when `correctionHasContinuation` is removed. Remove it temporarily and watch it fail.
- Source tests: `tracker-github.ts` imports no `ISSUE_PAGE_ROWS`; `tracker-fixture.ts` references `GH_PAGE_ROWS`.

Plus the repo gates. The changeset is `plot`, patch, with `plot: patch` in the `bumps:` block: the rules (`readsOnly`, the refusal text, `parsePhaseMap`) ship to the plot skill through the bundles under `skills/plot/scripts/board/`. Write the description first and the `bumps:` block last, with a `plan:` line in the same trailing comment block; `scripts/check-changeset-packages.sh` refuses a description under 20 characters or a `bumps:` block first. Do not commit a rebuilt `board-server.mjs` or any generated bundle (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to pay.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/main-checkout-write.ts` and its test, `packages/domain/src/rules/spawn-contract.ts`, `packages/domain/src/rules/workflow-phases.ts` and its test, `packages/domain/src/adapters/tracker/tracker-github.ts`, `tracker-fixture.ts` and `tracker-shell.ts`, `packages/domain/src/ports/tracker.ts`, `packages/domain/src/entities/issue-index.ts`, `packages/domain/src/transitions/agent.ts` (comment order only), `packages/domain/test/ports-real-state.test.ts`, the test file holding `rules-ending-action` and `worker-loop-run` cases, `packages/board/src/server/entry/gate.ts` (one comment), and one changeset.

Other branches in flight: the board, contracts and prose slices of this plan hold none of these files. Open PR #4115 edits `fleet.ts`, which this slice does not touch. If you find something the plan did not anticipate, report it rather than improvising outside scope.
