# Panel: the-reset-gate-refuses-a-head-move-without-hard

Reconciled 2026-12-08. Mechanism: `unanimous amend` (correctness, operator, failure-cost). All three read the plan, issue #2632 and the cited code (`main-checkout-write.ts`, `gate.ts`); failure-cost also ran the gate's command reader over a copy of the source with logging. None ran the project's tests; the worktree has no `node_modules`.

## What all three found

- **The cause holds and the scope is right.** The gate fires only for `PLOT_UNATTENDED=1` writers in the main checkout (`gate.ts:910-921`). Desks are never refused, and unmarked agents are already refused every git write there. So the change reaches only the marked writers: deliver, reslice, story, auto-deliver and brief runs. Operator sessions and desks see no change.
- **The written rule contradicts the slice's own test (all three).** `[decision-head-move]` says a commit operand before `--` moves `HEAD`, so `git reset origin/main -- file.txt` would be refused, yet the slice's test expects it allowed — and git agrees, since any path list touches only the index. Required (correctness's wording): a reset moves `HEAD` where it has **no path list** — nothing after `--`, no `--pathspec-from-file`, and at most one non-option word before `--`. Decide `git reset HEAD file.txt` (two operands, no `--`) explicitly and test it.
- **Four existing placement tests lose their meaning (correctness, failure-cost, operator mentions two).** `main-checkout-write.test.ts:550-551` ("places the call by -C and cd") and `main-checkout-gate.test.ts:148` use `git -C <dir> reset` and `cd <dir> && git reset` with no operand; under the new rule these read as no `HEAD` move. Each needs an operand such as `HEAD~1`. operator adds two refusal-text tests that check for the word "mixed".

## Where they add to each other

- operator and failure-cost: **a command substitution hides the commit.** The reader splits at `$(` and backticks (`main-checkout-write.ts:328`, `:493-494`); failure-cost logged `git reset $(git rev-parse HEAD~1)` arriving with no arguments and `git reset --soft $(git merge-base …)` arriving as `["--soft"]`. Under "no operand moves no HEAD" both pass — a regression for the mixed form, which `main` refuses today, and the `--soft` gap the plan exists to close stays open. correctness read substituted operands as handled; the two jurors who traced the split disagree, and failure-cost's logged run is the stronger evidence. Required: a substitution counts as an operand that moves `HEAD`; add both commands as refused, failing first.
- correctness: `git reset HEAD~1 --` and `git reset --soft HEAD~1 --` move `HEAD`; an implementation that reads "has `--`" as "path reset" passes every listed test and allows both. Add both as refused.
- operator: `git update-ref HEAD <sha>` moves `HEAD` without touching the files and is not named. The refusal's opening tells a marked writer it is in the wrong checkout, which is false for that reader (correctness says the same).
- failure-cost: a wrong refusal costs one retry with the `-- <path>` form the refusal names; it does not stall an agent or push it toward a destructive workaround. Cost per Bash call is unchanged (a text parse; git is read only on a match).
- correctness: the `SKILL.md` edit must keep the wording `test/reconcile/implement-brief-write-path.test.mjs` checks for.

## A shared blind spot

All three tested the classifier against forms of `git reset`. None asked whether classifying commands is the right gate for "the main checkout's tree must not be stranded": the substitution split, `update-ref`, `checkout <sha>`, `switch --detach` and `branch -f` each move `HEAD` past a reset parser, and the list will keep growing. A post-check — `HEAD` before and after the call, refused or reported where it moved and the tree differs — answers the plan's real question without enumerating syntax. The plan should at least say why it chose the parser, and name what it leaves open.

## Required amendments

1. State the rule as "no path list" (correctness's three conditions); decide and test `git reset HEAD file.txt`.
2. Treat a command substitution as a `HEAD`-moving operand; add `git reset $(git rev-parse HEAD~1)` and `git reset --soft $(git merge-base HEAD origin/main)` as refused, failing first.
3. Add `git reset HEAD~1 --` and `git reset --soft HEAD~1 --` as refused.
4. Give the four placement tests a commit operand, and name the two refusal-text tests the slice changes.
5. Name `git update-ref HEAD` (and the other `HEAD` movers) as out of scope or close them; say why a command parser rather than a before/after `HEAD` check.
6. Fix the refusal's opening for a marked writer; keep the `SKILL.md` wording the brief test checks.

Verdicts: `correctness.md`, `operator.md`, `failure-cost.md` in this directory.
