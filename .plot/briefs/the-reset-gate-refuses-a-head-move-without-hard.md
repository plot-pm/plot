## Implementation brief — the-reset-gate-refuses-a-head-move-without-hard

- **Plan (canonical):** `docs/plans/2026-12-08-the-reset-gate-refuses-a-head-move-without-hard.md` on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Branch:** `bug/the-reset-gate-refuses-a-head-move-without-hard` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review (`Review: pr`); issue #2632

This is the only slice of the plan. Nothing waits on it and it waits on nothing.

### What to build

The main-checkout gate (`packages/domain/src/rules/main-checkout-write.ts`) decides which `git reset` calls strand the working tree. It decides wrongly in two directions. Today `stranding` answers true when the arguments hold none of `--hard`, `--soft`, `--keep`, `--merge` (`TREE_CONSISTENT_RESET_FLAGS`, line ~506).

- **`--soft` passes and strands.** `git reset --soft origin/main` moves `HEAD` and leaves the index and the working tree at the old commit. The next plain `git commit` commits the reversal of every skipped commit, with no `git add -A`. The test at `packages/domain/test/main-checkout-write.test.ts:539` asserts `git reset --soft HEAD~1` as tree-consistent.
- **Resets that move no `HEAD` are refused.** `git reset`, `git reset -q`, `git reset -- file.txt` and `git reset origin/main -- file.txt` reset index entries only. The test at `:530-537` asserts all four as stranding, so an unattended main-checkout writer cannot unstage a file.

Change the rule to key on a `HEAD` move: `stranding` answers true where the reset moves `HEAD` and is not `--hard`, `--keep` or `--merge`. Then fix the words that repeat the old error: `commonRefusalLines` and `skills/plot-implement/SKILL.md` (the paragraph around lines 301-311 that says a mixed reset is one "with no --hard/--soft").

The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **A reset moves `HEAD` where it names a commit operand before any `--`.** A `--` makes every later word a path. A reset with no operand, or only paths after `--`, moves no `HEAD`. Skip flag words (those starting with `-`) when looking for the operand, so `git reset -q` has no operand.
- **An operand without `--` reads as a commit.** `git reset file.txt` is ambiguous in text; git decides by looking for a revision of that name. The rule refuses it, and the refusal names `git reset -- <path>` as the allowed form. Rejected alternative: read it as a path. A wrong read strands the tree; a refusal costs one retry.
- **`--soft` is refused where it moves `HEAD`.** `git reset --soft` with no operand is a no-op and passes. So `--soft` leaves `TREE_CONSISTENT_RESET_FLAGS` and is judged like a mixed reset. `--hard`, `--keep` and `--merge` stay allowed whatever they name.
- **`--mixed HEAD~1` and `git reset origin/main` stay stranding** (they name an operand). The old test list keeps them.
- **The refusal text names the rule:** "a `git reset` that moves HEAD without --hard, --keep or --merge, `--soft` included", and gives `git reset -- <path>` for unstaging. The skill uses the same words.
- **The issue's LOW about `--hard` with paths does not apply.** The refusal already names "a re-cut in a disposable worktree" as the recovery. Do not touch it.
- **Scope of the gate is unchanged.** `gatesStrandingReset` (unattended agent, marked writer included) and `treeStrandingResetDirs`/`strandsTree` keep their signatures. Only what `stranding` answers changes, plus TSDoc.

Carried-over rules: a refusal is the end of the action, not advice; absent is not false (an unparseable reset line must not read as "moves no HEAD" and pass — when unsure, refuse).

### Done when

The plan's tests are the specification. Write them first and watch them fail.

- `packages/domain/test/main-checkout-write.test.ts`: `git reset --soft HEAD~1` and `git reset --soft origin/main` read as stranding (fail before the fix). `git reset`, `git reset -q`, `git reset -- file.txt` and `git reset origin/main -- file.txt` read as not stranding (fail before the fix). `git reset origin/main`, `git reset --mixed HEAD~1` and `git reset file.txt` stay stranding — these catch an implementation that allows every reset with a path-like word. `git reset --soft` with no operand reads as not stranding — this catches an implementation that refuses `--soft` outright. Keep the `--hard`, `--keep`, `--merge` cases tree-consistent. Move the `--soft HEAD~1` case out of the tree-consistent list.
- `packages/board/test/unit/main-checkout-gate.test.ts`: with `PLOT_UNATTENDED=1` and `PLOT_MAIN_CHECKOUT_WRITER=1` in the main checkout, `git reset --soft HEAD~1` is refused (the `it.each` at `:161` asserts it allowed today), and `git reset` and `git reset -- file.txt` are allowed (the `it.each` at `:148` asserts them refused today; the other entries there, `git reset origin/main` and the `-C`/`cd` forms of a bare `git reset`, must be re-sorted by what they now answer). The refusal-text test at `:181` must still pass with the new wording; update `:514` of the domain test if it asserts the old paragraph.
- Update the TSDoc of `stranding`, `treeStrandingResetDirs`, `strandsTree` and `gatesStrandingReset` to state the `HEAD`-move rule. Factual API docs only — no history of the decision.

Plus the repo's gates: add a changeset in `.changeset/` bumping `plot-implement` as a patch, description first and the `bumps:` block last (`plan:` line optional, same block). Run `./scripts/check-changeset-packages.sh`. Rebuild with `pnpm build:board` only to test locally; commit no generated bundle (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e`.

`scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base. This slice touches no `.sh` file, so it adds none. `skills/plot-implement/SKILL.md` is prose. `CLAUDE.md` mirrors to `AGENTS.md`; this slice edits neither.

New functions you write are arrows (`export const f = (…) => …`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/domain/src/rules/main-checkout-write.ts`
- `packages/domain/test/main-checkout-write.test.ts`
- `packages/board/test/unit/main-checkout-gate.test.ts`
- `skills/plot-implement/SKILL.md` (the reset paragraph only)
- one new `.changeset/*.md`

Other slices in sprint `the-fleet-stops-only-where-it-must` may touch `main-checkout-write.ts` elsewhere; check `git log origin/main -- packages/domain/src/rules/main-checkout-write.ts` before you push. If you find something the plan did not anticipate, report it rather than improvising outside scope.
