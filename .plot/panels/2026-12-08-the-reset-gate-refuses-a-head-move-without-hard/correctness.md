Position: amend

## 1. Stated cause against current main

The cause matches the code. `TREE_CONSISTENT_RESET_FLAGS` at `packages/domain/src/rules/main-checkout-write.ts:506` holds `--hard`, `--soft`, `--keep` and `--merge`, and `stranding` at `:514-515` answers true for every `reset` without one of them, so `git reset`, `git reset -q` and `git reset -- file.txt` read as stranding and `git reset --soft HEAD~1` reads as tree-consistent.

The tests the plan cites are where it says: `packages/domain/test/main-checkout-write.test.ts:530-537` asserts the six stranding forms and `:539` asserts `--soft HEAD~1` as tree-consistent; `packages/board/test/unit/main-checkout-gate.test.ts:148` refuses `git reset` and `git reset -- file.txt` for a marked writer and `:160` allows `git reset --soft HEAD~1` for one.

The refusal text at `main-checkout-write.ts:593` says "no --hard/--soft", and `skills/plot-implement/SKILL.md:311` says "with neither `--hard` nor `--soft`".

## 2. Does the slice fix what it claims

Gate scope is correct as planned. `mainCheckoutGateOf` (`packages/board/src/server/entry/gate.ts:909-929`) refuses only where `where.root.ok && !where.linked`, so a desk (linked worktree) is never refused by either arm. The stranding arm runs only for a marked writer: for an unmarked unattended agent, `mainCheckoutArm` is true and `gitWriteDirs` refuses every reset in the main checkout whatever the new rule says (`gate.ts:917-918`). The plan's "allows a marked writer" claim is therefore exact, and an unmarked agent still cannot run `git reset -- <path>` in the main checkout.

Placement forms already work and the slice does not touch them. `subAndArgsOf` (`main-checkout-write.ts:160-181`) skips `-c <value>`, `--git-dir=…`, `--no-pager` and joins `-C` paths, so `git -c x=y reset --soft HEAD~1` and `git -C <dir> reset …` reach the reset arguments correctly. `cd /abs && git reset …` and `&&`/`;` chains are split by `SEPARATORS` (`:328`) and placed by `cdOf`.

The design's HEAD-move sentence contradicts its own test list. `[decision-head-move]` says "A reset moves `HEAD` where it names a commit operand before any `--`". `git reset origin/main -- file.txt` names a commit operand before `--`, yet the slice's test expects it to read as not stranding, which matches git: any pathspec makes `git reset <tree-ish> <paths>` an index-only reset that moves no `HEAD`. The rule the tests need is: a reset moves `HEAD` where it has no pathspec, that is no word after `--`, no `--pathspec-from-file`, and at most one non-option word before `--`. The plan must state the rule in that form, because an implementer who codes the sentence as written makes the `origin/main -- file.txt` test fail, and one who codes "has a `--`" allows the case in the next paragraph.

A missing case can produce a false allow. `git reset HEAD~1 --` and `git reset --soft HEAD~1 --` carry a `--` with no path after it; git moves `HEAD` in both. The slice's test list holds no such form, so an implementation that reads "a `--` is present" as "path reset" passes every listed test and allows a stranding reset. The plan must add both as stranding.

The remaining forms classify correctly under the corrected rule, in the safe direction where ambiguous. `-q`/`--quiet` and `--mixed` with no operand move no `HEAD` and pass. `git reset -q HEAD~1`, `git reset --mixed HEAD~1`, a sha, `HEAD~1`, `@~1` and `ORIG_HEAD` are operands and refuse. `git reset HEAD` and `git reset --soft HEAD` move nothing but read as an operand and refuse; the cost is one retry, and the plan accepts it for `git reset file.txt` on the same ground. `git reset origin/main file.txt` (two words, no `--`) is a path reset in git and refuses under the plan; safe. A quoted operand survives as a non-option word: `withoutQuotes` (`packages/domain/src/rules/ci-suite.ts:32-33`) turns `"$sha"` into `""`, so `git reset "$sha"` reads as an operand and refuses, and `git reset $(git rev-parse x)` gets a `$` word through `runsOn` (`main-checkout-write.ts:496-497`) and refuses. `git reset --soft` with no operand passes, as planned. `--soft`, `--hard`, `--keep` and `--merge` with paths are refused by git itself, so allowing them hides nothing.

The failing-first tests are correctly chosen for the behaviour they name: each `--soft HEAD~1` and no-operand case asserts the opposite of today's assertion at the cited lines, so each fails before the fix and passes after.

## 3. What the change can destroy, hide or stall

The change opens no new allow for an unmarked agent and no new allow in a desk. For a marked writer it opens only the forms that reset index entries; those strand nothing because `HEAD` does not move. It closes `--soft <commit>`, which today can lead a plain `git commit` to commit the reversal of skipped commits.

One pre-existing hole is unchanged: a reset whose directory the text does not give (`cd "$x" && git reset --soft HEAD~1`) is unplaced and dropped (`writeDirsWhere`, `main-checkout-write.ts:498-499`), so it passes even when `$x` is the main checkout. The plan neither widens nor claims to close it.

`git reset --hard <ref>` stays allowed for a marked writer in the main checkout, and it discards uncommitted work there. That is today's behaviour and the refusal text recommends it; it is outside this plan's stated scope.

## 4. What a person or the fleet sees

`strandingResetRefusal` (`main-checkout-write.ts:679-680`) prints `commonRefusalLines`, whose first paragraph (`:586-588`) says the command mutates git state in the main checkout and that an unattended agent "writes to its own worktree, never to the checkout the board reads". For a marked writer, the only caller this arm refuses, that sentence is false: its spawn marks it as a main-checkout writer by design. The plan rewrites only the mixed-reset paragraph (`:593-595`). The `strandingResetRefusal` TSDoc (`:668-674`) promises the marked writer "must never read a sentence about a missing marker", which holds, but the worktree sentence is still wrong for that reader. This is pre-existing and worth fixing in the same slice, since the slice already edits `commonRefusalLines`.

The planned refusal wording "a `git reset` that moves HEAD without --hard, --keep or --merge, `--soft` included" and the allowed form `git reset -- <path>` are true under the corrected rule.

## 5. What the plan must add before the slice lands

State the HEAD-move rule as "no pathspec": no word after `--`, no `--pathspec-from-file`, at most one non-option word before `--`; the current sentence contradicts the `git reset origin/main -- file.txt` test.

Add `git reset HEAD~1 --` and `git reset --soft HEAD~1 --` to the domain test as stranding, and one of them to the board gate test as refused for a marked writer.

Name the existing tests that flip besides the two cited: `main-checkout-write.test.ts` "places the call by -C and cd" expects `git -C /abs/main reset` and `cd /abs/main && git reset` to return `['/abs/main']`, and `main-checkout-gate.test.ts:148` refuses `git -C /nowhere/repo reset` and `cd /nowhere/repo && git reset`. With no operand all four become allowed, so each must gain an operand (for example `HEAD~1`) to keep testing placement.

Keep the `skills/plot-implement/SKILL.md` edit inside what `test/reconcile/implement-brief-write-path.test.mjs:56-75` demands: the recovery sentence must still match `never … reset` and must not name `main-checkout-write.ts`, `gatesStrandingReset` or `strandsTree`.
