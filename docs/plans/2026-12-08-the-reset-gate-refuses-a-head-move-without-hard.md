# The reset gate refuses a HEAD move without --hard

> The main-checkout reset rule refuses a `git reset` that moves `HEAD` without updating the working tree, `--soft` included, and allows a reset that moves no `HEAD`, such as `git reset -- <path>`.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #2632
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Rounds:** 1
- **Started:** 2026-12-08, Jan Wloka, `bug/the-reset-gate-refuses-a-head-move-without-hard`
- **Delivered:** 2026-12-08
- **Released:** 2026-12-09, v2.44.0

## Changelog

- The main-checkout gate refuses `git reset --soft <commit>` in the main checkout for an unattended agent, including one marked as a main-checkout writer, because it moves `HEAD` and stages the reversal of every commit it skips. A reset whose commit comes from a command substitution, such as `git reset $(git rev-parse HEAD~1)`, is refused too. The gate now allows a marked writer `git reset`, `git reset -q`, `git reset -- <path>` and `git reset HEAD <path>`, which only unstage and move no `HEAD`.
- The refusal a marked writer reads for such a reset no longer tells it that it is in the wrong checkout. It names the reset, says a main-checkout writer may commit there but may not leave the working tree behind `HEAD`, and gives `git reset -- <path>` for unstaging.

<!-- Board impact: none. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `ab2bf0ba6` on 2026-12-08. The rule the issue reviews has shipped: `treeStrandingResetDirs` and `strandingResetRefusal` are on `main`.

- **`--soft` counts as tree-consistent.** `TREE_CONSISTENT_RESET_FLAGS` (`packages/domain/src/rules/main-checkout-write.ts:506`) holds `--hard`, `--soft`, `--keep` and `--merge`. `git reset --soft origin/main` moves `HEAD` and leaves the index and the working tree at the old commit, so the next plain `git commit` commits the reversal of the skipped commits, without a `git add -A`. `packages/domain/test/main-checkout-write.test.ts:539` asserts `git reset --soft HEAD~1` as tree-consistent.
- **Resets that move no `HEAD` are refused.** `stranding` (`:514-515`) refuses every reset without one of those flags. `git reset`, `git reset -q`, `git reset -- file.txt` and `git reset origin/main -- file.txt` move no `HEAD`; they reset index entries only. The test at `:530-537` asserts all four as stranding, so an unattended main-checkout writer cannot unstage a file.
- **The refusal text repeats the error.** `commonRefusalLines` (`:593-595`) says a mixed reset is one "with no --hard/--soft", and `skills/plot-implement/SKILL.md:310-311` says the same.

## Design

### Approach

- **`[decision-head-move]` The rule keys on a `HEAD` move.** `stranding` answers true where the reset moves `HEAD` and is not `--hard`, `--keep` or `--merge`. A reset moves `HEAD` where it has no path list and names one commit. It has no path list where no word follows `--`, it carries no `--pathspec-from-file`, and at most one non-option word stands before `--`. Git reads every reset with a path list as an index-only reset from the named commit (`HEAD` where none is named), so `git reset origin/main -- file.txt` moves no `HEAD`, and `git reset HEAD~1 --` does, because no path follows its `--`. A reset with no operand moves no `HEAD`.
- **`[decision-two-operands]` Two operands without `--` read as a commit and a path.** `git reset HEAD file.txt` is the unstage form older git printed in `git status`. Git reads it as a tree-ish and a path and moves no `HEAD`, so the rule allows it. Decided in the amendment of 2026-12-08: refusing it would cost a retry for a form that cannot strand the tree.
- **`[decision-substitution]` A command substitution counts as a `HEAD`-moving operand.** The command reader splits a command at `$(` and at a backtick, so `git reset $(git rev-parse HEAD~1)` reaches the rule with no operand word. Where a reset's text runs into a substitution, the rule reads the reset twice: once with the substitution as no word and once with it as one word, and it refuses where either reading moves `HEAD`. `git reset $(git rev-parse HEAD~1)` and `git reset --soft $(git merge-base HEAD origin/main)` are refused; `git reset -- $(git ls-files -m)` is allowed. `git reset HEAD~1 -- $(…)` is refused, because a substitution that expands to no word leaves `git reset HEAD~1 --`.
- **An operand without `--` reads as a commit.** `git reset file.txt` is ambiguous in text: git decides by looking for a revision of that name. The rule reads it as a commit and refuses it, and the refusal names `git reset -- <path>` as the form it allows. A refusal costs one retry; reading a commit as a path would strand the tree.
- **`--soft` is refused where it moves `HEAD`.** `git reset --soft` with no operand is a no-op and passes.
- **`[decision-writer-opening]` The stranding refusal opens with the reset, not with the checkout.** Only a marked writer reads `strandingResetRefusal`: an unmarked unattended agent is refused every git write in the main checkout by the first arm of `mainCheckoutGateOf` first. Its opening says the `git reset` moves `HEAD` in the main checkout and leaves the working tree behind it, and that a main-checkout writer may commit there but may not do that. The desk instruction stays as the route for work that belongs outside the main checkout. `mainCheckoutWriteRefusal` keeps its opening.
- **The refusal text and the skill say what is refused.** The reset paragraph both refusals share names "a `git reset` that moves HEAD without --hard, --keep or --merge, `--soft` included", and gives `git reset -- <path>` for unstaging. `skills/plot-implement/SKILL.md:310-311` uses the same words, and keeps the sentence `test/reconcile/implement-brief-write-path.test.mjs` checks: it says "never" rules out a reset as the recovery, and names neither `main-checkout-write.ts` nor `gatesStrandingReset` nor `strandsTree`. The issue's LOW about `--hard` with paths does not apply on `main`: the refusal already names "a re-cut in a disposable worktree" as the recovery.
- **`[decision-parser]` The gate parses the command; it does not compare `HEAD` before and after.** `mainCheckoutGateOf` is a PreToolUse gate: it answers before the call runs, and a refusal there keeps the tree as it was. A check of `HEAD` and the tree after the call could only report a stranded tree that already exists, and the board reads that tree in the meantime. The parser classifies `git reset` only. Other commands that move `HEAD` without the tree stay out of this plan: `git update-ref HEAD <sha>`, `git checkout <sha>` and `git switch --detach <sha>` in a dirty tree, `git branch -f` on the checked-out branch, and a reset whose directory the text does not give (`cd "$x" && git reset --soft HEAD~1`). A marked writer can run each of them in the main checkout today, and this plan neither widens nor closes that.

### Open Questions

None.

## Slices

### Head-move rule

- `bug/the-reset-gate-refuses-a-head-move-without-hard` — `stranding` refuses a `HEAD`-moving reset without `--hard`, `--keep` or `--merge` and allows a reset that moves no `HEAD`; the refusal text and the skill name the rule <!-- tests: tests that fail before the fix. packages/domain/test/main-checkout-write.test.ts: 'git reset --soft HEAD~1', 'git reset --soft origin/main', 'git reset HEAD~1 --', 'git reset --soft HEAD~1 --', 'git reset $(git rev-parse HEAD~1)', the backtick form of it, and 'git reset --soft $(git merge-base HEAD origin/main)' read as stranding (fail before the fix); 'git reset', 'git reset -q', 'git reset -- file.txt', 'git reset origin/main -- file.txt', 'git reset HEAD file.txt' and 'git reset -- $(git ls-files -m)' read as not stranding (fail before the fix); 'git reset origin/main', 'git reset --mixed HEAD~1', 'git reset HEAD' and 'git reset file.txt' stay stranding; 'git reset --soft' with no operand reads as not stranding. The 'places the call by -C and cd' test gives each reset the operand HEAD~1. The strandingResetRefusal tests assert the new opening and paragraph instead of the word 'mixed', and that the text does not say the agent writes to its own worktree. packages/board/test/unit/main-checkout-gate.test.ts: with PLOT_UNATTENDED=1 and PLOT_MAIN_CHECKOUT_WRITER=1 in the main checkout, 'git reset --soft HEAD~1', 'git reset HEAD~1 --' and 'git reset --soft $(git merge-base HEAD origin/main)' are refused (the test at :160 asserts --soft HEAD~1 allowed today), and 'git reset', 'git reset -- file.txt' and 'git reset HEAD file.txt' are allowed (the test at :148 asserts the first two refused today); its -C and cd placement cases take the operand HEAD~1; the refusal-text test at :181 asserts the new wording instead of 'mixed' --> → #4017

## Notes

Created on 2026-12-08 from the triage of open issues for sprint `the-fleet-stops-only-where-it-must`. The sprint file is unchanged.

**Proposed MoSCoW tier:** Should.

**Docs to update:** the TSDoc of `stranding`, `treeStrandingResetDirs`, `strandsTree` and `gatesStrandingReset` (`main-checkout-write.ts:505-545`); `commonRefusalLines`; `skills/plot-implement/SKILL.md:310-311`, with a changeset bumping `plot-implement` as a patch.

**Scope:** #2632 reviewed the plan that built this rule. Its MEDIUM (`--soft`) and its first LOW (forms that move no `HEAD`) are planned here. Its LOW on Open Question 2 concerned that plan's text and no longer applies. Its LOW on `--hard` with paths is already answered on `main`.
