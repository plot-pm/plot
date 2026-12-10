# Moderation: the-controller-gate-refuses-an-unreadable-word

Round 1, panel engine, unattended. siblings: 1 read, 0 unread (no sprint active; unfinished plans: an-absent-spawn-contract-blames-no-spawner).

Reconcile: `unanimous amend` (estate, contradiction, deliverable, cost). Every verdict passed the commitment gate. No juror ran code: `node_modules` is absent, so every trace is by reading `packages/domain/src/rules/ci-suite.ts`.

## What the four lenses share

Four jurors read the same plan and the same file, so a shared blind spot would agree perfectly. What they have in common: all four traced `controllerInvocation` through the plan's own test rows, and none executed one. The two HIGH findings below rest on reading the regexes at `ci-suite.ts:583-585` and `:672`. A first step of the slice is to run both rows against `origin/main` and confirm the fail-before claim.

## Agreement (all four lenses)

1. **The row `'a[$(plot-dispatch.sh'` contradicts `[decision-no-throw]`.** After the unmatched `[` is escaped, the pattern compiles and matches no gated name, so `controllerInvocation` answers `null`. The compile guard never fires for this word. The plan's summary, Changelog and slice tests say the word "becomes a refusal". One of the two must change.
2. **`[decision-unparseable-refuses]` has no reachable input in the plan.** The one word that still fails to compile after the escape is a reversed range such as `plot-dispatc[z-a].sh`. No test row reaches the guard.

## Held by three or more lenses

3. **The row `plot-dispatch.s[h] s` is 'dispatch' cannot pass.** The trailing strip `[)\];,"']+$` (`ci-suite.ts:585`) removes the final `]`, so the basename is `plot-dispatch.s[h` and fails `/\.(sh|mjs)$/` (`:672`). Estate, deliverable and the shape juror each trace this. It is a third hole the plan does not name (bash expands the class to the script).
4. **The strip drops `$'` and `$"`.** Today `^\$?["'(]+` strips `$'plot-dispatch.sh'`. The planned list has no bare `$` before a quote, and `[question-quote-forms]` recommends adding no form. Contradiction and shape name this as a regression the plan's "no caller loses a reading" claim hides.
5. **The `wordBasename` caller list is incomplete and its direction is wrong.** Missing: `ci-suite.ts:493`, `:616` (`commandRunsScript`, used by `start-command.ts:97` and `role-gate.ts:65`), `controller-gate.ts:255/:257` and `main-checkout-write.ts:165/:648`. A wider strip gives these callers new readings, so the claim should say which refusals are new (`x="$(gh pr merge 5)"`, `"$(node .../plot-ask.mjs release-approve ...)"`).

## Held by one lens, no counter-position

- **Cost:** `grep -rn '$(plot-dispatch.sh' packages/` (single-quoted data) passes today and would refuse after the strip treats `'` as an opener. The fix is to strip `$(` after `"` only, or to record the cost and pin a row.
- **Contradiction:** `dispatch` is a refusal an action receipt clears (`gate.ts:1186-1197`), so a word hiding an `approve` or `deliver` call is cleared by a `dispatch` receipt. The plan calls the choice fail-closed. The same lens notes that an ambiguous glob answers `null` today (`ci-suite.test.ts:166-174`), so the two glob defaults disagree.
- **Estate and deliverable:** a substitution after a literal prefix (`"a$(plot-dispatch.sh s)"`, `--x=$(...)`) stays unread. Estate names it the same MEDIUM class; deliverable says the Changelog claim fails for the `a[$(` shape and asks for a refusal of a glob word that holds a substitution opener, or an out-of-scope line.
- **Deliverable:** no changeset is named, and no done-when line exists.
- **Shape:** `[question-loop-and-pinned]` assigns the slice a reading task its builds and tests do not carry. Estate answers the loop half: `withoutDataLists` uses `body.every(isReadSegment)` at `ci-suite.ts:317`, so that hole is already closed. The negated class `[!x]` and a leading `]` are unnamed.

## Disagreement

None on position. The lenses differ on the remedy for finding 1: cost prefers `null` plus no throw (the word is single-quoted data), and estate and deliverable prefer a refusal of the double-quoted form that runs the script. That choice is a person's.

## Evidence kinds

Every juror read code and did not run it. Estate also searched 16 older gate plans for overlap and found none. The shape juror read the blind copy only.
