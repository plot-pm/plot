# The reset gate refuses a HEAD move without --hard

> The main-checkout reset rule refuses a `git reset` that moves `HEAD` without updating the working tree, `--soft` included, and allows a reset that moves no `HEAD`, such as `git reset -- <path>`.

## Status

- **State:** Approved
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #2632
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Rounds:** 1
- **Started:** 2026-12-08, Jan Wloka, `bug/the-reset-gate-refuses-a-head-move-without-hard`

## Changelog

- The main-checkout gate refuses `git reset --soft <commit>` in the main checkout for an unattended agent, including one marked as a main-checkout writer, because it moves `HEAD` and stages the reversal of every commit it skips. It now allows a marked writer `git reset`, `git reset -q` and `git reset -- <path>`, which only unstage and move no `HEAD`.

<!-- Board impact: none. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `ab2bf0ba6` on 2026-12-08. The rule the issue reviews has shipped: `treeStrandingResetDirs` and `strandingResetRefusal` are on `main`.

- **`--soft` counts as tree-consistent.** `TREE_CONSISTENT_RESET_FLAGS` (`packages/domain/src/rules/main-checkout-write.ts:506`) holds `--hard`, `--soft`, `--keep` and `--merge`. `git reset --soft origin/main` moves `HEAD` and leaves the index and the working tree at the old commit, so the next plain `git commit` commits the reversal of the skipped commits, without a `git add -A`. `packages/domain/test/main-checkout-write.test.ts:539` asserts `git reset --soft HEAD~1` as tree-consistent.
- **Resets that move no `HEAD` are refused.** `stranding` (`:514-515`) refuses every reset without one of those flags. `git reset`, `git reset -q`, `git reset -- file.txt` and `git reset origin/main -- file.txt` move no `HEAD`; they reset index entries only. The test at `:530-537` asserts all four as stranding, so an unattended main-checkout writer cannot unstage a file.
- **The refusal text repeats the error.** `commonRefusalLines` (`:593-595`) says a mixed reset is one "with no --hard/--soft", and `skills/plot-implement/SKILL.md:310-311` says the same.

## Design

### Approach

- **`[decision-head-move]` The rule keys on a `HEAD` move.** `stranding` answers true where the reset moves `HEAD` and is not `--hard`, `--keep` or `--merge`. A reset moves `HEAD` where it names a commit operand before any `--`; a `--` makes every later word a path, and a reset with no operand, or with only paths after `--`, moves no `HEAD`.
- **An operand without `--` reads as a commit.** `git reset file.txt` is ambiguous in text: git decides by looking for a revision of that name. The rule reads it as a commit and refuses it, and the refusal names `git reset -- <path>` as the form it allows. A refusal costs one retry; reading a commit as a path would strand the tree.
- **`--soft` is refused where it moves `HEAD`.** `git reset --soft` with no operand is a no-op and passes.
- **The refusal text and the skill say what is refused.** `commonRefusalLines` names "a `git reset` that moves HEAD without --hard, --keep or --merge, `--soft` included", and gives `git reset -- <path>` for unstaging. `skills/plot-implement/SKILL.md:310-311` uses the same words. The issue's LOW about `--hard` with paths does not apply on `main`: the refusal already names "a re-cut in a disposable worktree" as the recovery.

### Open Questions

None.

## Slices

### Head-move rule

- `bug/the-reset-gate-refuses-a-head-move-without-hard` — `stranding` refuses a `HEAD`-moving reset without `--hard`, `--keep` or `--merge` and allows a reset that moves no `HEAD`; the refusal text and the skill name the rule <!-- tests: tests that fail before the fix. packages/domain/test/main-checkout-write.test.ts: 'git reset --soft HEAD~1' and 'git reset --soft origin/main' read as stranding (fail before the fix); 'git reset', 'git reset -q', 'git reset -- file.txt' and 'git reset origin/main -- file.txt' read as not stranding (fail before the fix); 'git reset origin/main', 'git reset --mixed HEAD~1' and 'git reset file.txt' stay stranding; 'git reset --soft' with no operand reads as not stranding. packages/board/test/unit/main-checkout-gate.test.ts: with PLOT_UNATTENDED=1 and PLOT_MAIN_CHECKOUT_WRITER=1 in the main checkout, 'git reset --soft HEAD~1' is refused (the test at :160 asserts it allowed today), and 'git reset' and 'git reset -- file.txt' are allowed (the test at :148 asserts them refused today) --> → #4017

## Notes

Created on 2026-12-08 from the triage of open issues for sprint `the-fleet-stops-only-where-it-must`. The sprint file is unchanged.

**Proposed MoSCoW tier:** Should.

**Docs to update:** the TSDoc of `stranding`, `treeStrandingResetDirs`, `strandsTree` and `gatesStrandingReset` (`main-checkout-write.ts:505-545`); `commonRefusalLines`; `skills/plot-implement/SKILL.md:310-311`, with a changeset bumping `plot-implement` as a patch.

**Scope:** #2632 reviewed the plan that built this rule. Its MEDIUM (`--soft`) and its first LOW (forms that move no `HEAD`) are planned here. Its LOW on Open Question 2 concerned that plan's text and no longer applies. Its LOW on `--hard` with paths is already answered on `main`.
