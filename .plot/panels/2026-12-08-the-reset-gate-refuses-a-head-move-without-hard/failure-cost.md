Position: amend

## 1. Stated cause against current main

The cause matches `main` at `a5f0a25bf`. `TREE_CONSISTENT_RESET_FLAGS` holds `--hard`, `--soft`, `--keep` and `--merge` at `packages/domain/src/rules/main-checkout-write.ts:506`, and `stranding` at `:514-515` refuses every `reset` that carries none of them.

The refusal text at `:593` says "A mixed `git reset` (no --hard/--soft)", and `skills/plot-implement/SKILL.md:310-311` says "with neither `--hard` nor `--soft`". Both repeat the error the plan names.

`packages/domain/test/main-checkout-write.test.ts:530-537` asserts `git reset`, `git reset -q`, `git reset -- file.txt` and `git reset origin/main -- file.txt` as stranding, and `:539-542` asserts `git reset --soft HEAD~1` as tree-consistent. `packages/board/test/unit/main-checkout-gate.test.ts:148-154` refuses `git reset` and `git reset -- file.txt` for a marked writer, and `:161` allows `git reset --soft HEAD~1`.

The `--soft` harm is real and larger than the mixed harm: a mixed reset needs a later `git add -A` to commit the reversal, a soft reset needs only `git commit`, because the reversal is already staged.

## 2. Slice against its claim and its failing-first tests

The listed tests fail before the fix and pass after it, as far as the plan states the rule.

The decision text contradicts one of its own tests. `[decision-head-move]` says "A reset moves `HEAD` where it names a commit operand before any `--`". `git reset origin/main -- file.txt` names a commit operand before `--`, so that sentence reads it as a HEAD move, yet the test list asserts it as not stranding. Git does not move HEAD when paths follow the commit. The rule needs to say: a reset moves HEAD where it names one operand and no path, with paths being every word after `--`, or every operand after the first.

The plan does not say how `git reset HEAD file.txt` (two operands, no `--`) reads. Git reads it as commit plus path and moves no HEAD. Under "an operand without `--` reads as a commit" an implementer can refuse it or allow it; the plan must pick one and test it.

The existing placement tests break under the new rule and the plan does not list them. `main-checkout-write.test.ts:550-551` expects `git -C /abs/main reset` and `cd /abs/main && git reset` to place at `/abs/main`; with no operand they read as no HEAD move and return `[]`. `main-checkout-gate.test.ts:148` uses `git -C /nowhere/repo reset` and `cd /nowhere/repo && git reset` to prove refusal by placement. Each of those cases needs an operand added, or the placement coverage is silently lost.

## 3. What the change can destroy, hide or stall

A wrong allow regresses one shape that main refuses today. The reader splits a command at `$(` and at a backtick (`SEPARATORS`, `:328`), so a substitution operand never reaches the predicate. Measured by running `strandsTree` over a copy of the current source with the predicate logging its arguments: `git reset $(git rev-parse HEAD~1)` reaches `stranding` with `args = []`, and `git reset --soft $(git merge-base HEAD origin/main)` with `args = ["--soft"]`. Today the first is refused because it carries no flag. Under the plan's rule both read as "no operand, moves no HEAD" and pass. A quoted operand is safe: `git reset "$REF"` reaches the predicate as `[""""]`, a word, and reads as a commit.

What that allow loses: in the main checkout, HEAD moves and the tree and index stay at the old commit. For a marked writer the next `git commit` (soft) or `git add -A && git commit` (mixed) records the reversal of every skipped commit, and the marker lets that writer commit and push there. Recovery exists before the commit (`git reset --soft ORIG_HEAD` or `HEAD@{1}`) and after a push (a revert of the reversal commit), but an unattended agent does not see the loss, and the board reads that tree in the meantime.

The plan must treat a substitution word (an argument the split removed, or a word that runs into `$(` or a backtick) as an operand of unknown kind, and so as a HEAD move, and add `git reset $(git rev-parse HEAD~1)` and `git reset --soft $(git merge-base HEAD origin/main)` to the stranding tests.

A wrong refusal stalls nothing. The gate refuses with exit code and text, the agent reads the text, and the plan's new text names `git reset -- <path>` as the allowed form. The refused forms that move no HEAD are `git reset HEAD`, `git reset HEAD -- file.txt` if the decision sentence is implemented literally, and `git reset file.txt`; each costs one retry. `git reset --soft HEAD` is a no-op that the rule also refuses; it costs one retry and loses nothing.

No refused form pushes the agent to a destructive workaround: the refusal text's alternatives are `git reset -- <path>`, `git reset --hard <ref>` on owned files, and a re-cut in a disposable worktree. `--hard` discards uncommitted tree changes, and the text already limits it to "files you own".

## 4. What a person or the fleet sees

The gate cost per Bash call does not change. `mainCheckoutGateOf.wants` (`packages/board/src/server/entry/gate.ts:911-912`) is a text parse over the command; it reads git (`readings.where`) only for a command the predicate accepts. The new predicate is one more pass over the same argument list. A marked writer's `git reset` and `git reset -- file` no longer trigger the git read at all.

The refusal is the same `strandingResetRefusal` (`main-checkout-write.ts:679`) with corrected wording, so a marked writer still reads no sentence about a missing marker. The Changelog line is accurate for a marked writer; an unmarked unattended agent is still refused every reset in the main checkout by the first arm (`gitWriteDirs`), and the Changelog does not claim otherwise.

The current text is false today for `--soft` ("no --hard/--soft" implies `--soft` is safe). The plan's text "moves HEAD without --hard, --keep or --merge, `--soft` included" is true for the new rule, except for the substitution case above, where the gate would allow a HEAD move the text says it refuses.

## 5. What the plan must add before the slice lands

Restate `[decision-head-move]` so a commit followed by paths moves no HEAD, and say how two operands without `--` read; add `git reset HEAD file.txt` and `git reset HEAD` to the tests with the chosen answer.

Read a substitution argument as an operand that moves HEAD, and add the two substitution commands to the stranding tests in both test files.

Name the placement tests at `main-checkout-write.test.ts:549-552` and `main-checkout-gate.test.ts:148` as changed, giving each `-C` and `cd` case a commit operand so placement stays covered.
