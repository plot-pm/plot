Position: amend

# Operator juror: the reset gate refuses a HEAD move without --hard

Read on `a5f0a25bf` (worktree `panel-w51`). Lens: the everyday resets of a person and of agents, the scope of the gate, the refusal text, and the ways around it.

## 1. Stated cause against current main

The cause matches the code. `TREE_CONSISTENT_RESET_FLAGS` holds `--hard`, `--soft`, `--keep` and `--merge` (`packages/domain/src/rules/main-checkout-write.ts:506`), and `stranding` answers true for every `reset` with none of them (`:514-515`).

`packages/domain/test/main-checkout-write.test.ts:530-537` asserts `git reset`, `git reset -q`, `git reset -- file.txt` and `git reset origin/main -- file.txt` as stranding, and `:539` asserts `git reset --soft HEAD~1` as tree-consistent, as the plan says.

`packages/board/test/unit/main-checkout-gate.test.ts:148` refuses `git reset` and `git reset -- file.txt` for a marked writer, and `:160` allows `git reset --soft HEAD~1` for one, as the plan says.

The refusal text says "A mixed `git reset` (no --hard/--soft)" at `main-checkout-write.ts:593`, and `skills/plot-implement/SKILL.md:310-311` says "with neither `--hard` nor `--soft`". Both claims hold.

## 2. Does the slice fix what it claims, and do its tests fail first

The `--soft` half holds: the tests for `git reset --soft HEAD~1` and `git reset --soft origin/main` fail before the fix and pass after it.

The rule as written in `[decision-head-move]` contradicts one of the slice's own tests. The plan says "A reset moves `HEAD` where it names a commit operand before any `--`". `git reset origin/main -- file.txt` names a commit operand before `--`, so that rule reads it as a HEAD move and refuses it, while the slice's test expects it as not stranding. Git moves no `HEAD` whenever paths follow the commit. The plan must state the rule as: a reset moves `HEAD` where it has exactly one non-option operand and no path, that is, no `--` with words after it and no second operand.

`git reset HEAD file.txt` is the unstage form older git printed in `git status` and that agents still write. Git reads it as a tree-ish plus a path and moves no `HEAD`. The plan reads any operand without `--` as a commit, so it refuses this form. The cost is one retry, because the refusal names `git reset -- <path>`. The plan must either accept that cost in its text or read a second operand without `--` as a path, and it must add a test for whichever it picks.

The rule reads the operand from text, and a command substitution removes it. `SEPARATORS` (`main-checkout-write.ts:328`) splits on `$(` and backticks, and `writeDirsWhere` appends a `$` word only where the word runs on into the substitution with no space (`:493-494`). `git reset $(git rev-parse origin/main)` and `git reset --soft $(git merge-base HEAD origin/main)` therefore read as a reset with no operand. Today both are refused, because neither carries a tree-consistent flag. After the slice both read as "moves no HEAD" and pass. That is a regression for the mixed form and leaves the `--soft` hole open for the substitution form. A quoted operand is safe: `withoutQuotes` (`packages/domain/src/rules/ci-suite.ts:32-33`) leaves `""` as a word, so `git reset "$ref"` keeps an operand.

## 3. What the change can destroy, hide or stall

The gate only refuses. It deletes, moves or writes nothing, so a false refusal costs one retry and a person's session is never touched.

The scope is narrow. `wants` (`packages/board/src/server/entry/gate.ts:910-912`) fires only for `PLOT_UNATTENDED=1`. `ask` refuses only where the directory is the main checkout, not a linked worktree (`:919-921`). An unmarked unattended agent is already refused every mutating git call in the main checkout by the first arm. The new behaviour therefore reaches only the marked writers, which are the deliver, reslice, story, auto-deliver and brief runs (`gate.ts:890-892`; `plot-dispatch.sh:822`, `auto-deliver.ts:304`, `brief-ask.ts:188`). Agents at their desks and attended operator sessions see no change.

A miss can hide damage. A substitution operand that passes (point 2) lets a marked writer strand the main checkout's tree. A later `git add -A` and commit then push the reversal of the skipped commits, and the board reads that checkout. A refusal by name does not cover that outcome.

`git update-ref HEAD <sha>` moves `HEAD` without the tree for a marked writer, because the second arm reads only `reset` (`stranding`, `:514-515`), and the first arm exempts marked writers (`gatesMainCheckout`, `:35-36`). The bypass exists today, and the plan neither closes it nor names it.

The CLAUDE.md procedure for a bundle conflict uses `git restore --staged --worktree --source=...` (`docs/definition-of-done.md:47`), not `git reset`, so the slice does not block it.

## 4. What a person or the fleet sees

A marked writer that runs `git reset --soft <commit>` in the main checkout gets `strandingResetRefusal` (`main-checkout-write.ts:679-680`), the shared `commonRefusalLines`. The plan rewrites the reset paragraph to name "--soft included" and to give `git reset -- <path>` for unstaging. That names the command to use instead, which is what an operator needs.

The refusal opens "this command mutates git state in the MAIN checkout ... An unattended agent writes to its own worktree" (`:584-586`). For a marked writer, whose run writes the main checkout by design, the opening is false, and only the reset paragraph applies. The gate's TSDoc (`gate.ts:903-907`) says each arm returns its own text, but both arms share the opening. This text is shipped today, the plan does not cause it, and the slice is the place to give the stranding arm its own first line.

Two tests assert the word `mixed` in the text: `packages/domain/test/main-checkout-write.test.ts:516` and `packages/board/test/unit/main-checkout-gate.test.ts:186`. The plan's new wording must keep the word, or the slice must list those two tests as changed.

## 5. What the plan must add before the slice lands

Restate `[decision-head-move]` so that a commit followed by paths moves no `HEAD`, which makes it agree with the slice's `git reset origin/main -- file.txt` test.

Decide `git reset HEAD file.txt` (refuse as ambiguous, or read the second operand as a path), and add a test for the decision.

Read a command substitution or backtick operand as a commit operand, and add failing-first tests: `git reset $(git rev-parse origin/main)` and `git reset --soft $(git merge-base HEAD origin/main)` stay stranding, and the backtick form likewise.

Name `git update-ref HEAD` as a known bypass for marked writers in the plan's Scope, or file it as an issue.

List the two `toContain('mixed')` tests in the slice's tests note if the new wording drops the word, and give the stranding arm a first line that does not tell a marked writer it is in the wrong checkout.
