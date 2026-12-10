# Shape and slices: the-controller-gate-refuses-an-unreadable-word

Position: amend
Shape: O

The hard part is the shell word grammar: which quote and substitution openers bash allows, and what a glob class means. One small rule in one function has no interface or technology risk. The plan's own open questions (`$'...'`, `${…}`, class forms) are domain-rule questions.

## 1. Feature Overlap

- The plan has no `### Kept behaviour` list.
- Regression: the plan drops `$'` and `$"`. Today `wordBasename` strips `^\$?["'(]+` (ci-suite.ts:583), so `$'plot-dispatch.sh'` reduces to `plot-dispatch.sh`. The new strip order lists only "any run of leading `"`, `'`, `` ` ``, `(`, `$(`, `<(` and `>(`". `$'` and `$"` are not in that list, so the `$` stays and the word names no gated script. `[question-quote-forms]` makes this worse: "match the strip to `SUBSTITUTION`'s four forms and add no new ones". `SUBSTITUTION` (ci-suite.ts:62) does not hold `$'` or `$"`. Add a Kept behaviour line and a test row: `$'plot-dispatch.sh'` and `$"plot-deliver.sh"` keep their action.
- The caller list in `[decision-strip-in-sequence]` is incomplete. It omits `:493` (`ASK_MJS`), `:616` (`commandRunsScript`, used by `startCommand`) and `controller-gate.ts:255` and `:257` (the `gh pr merge` and `plot-host.sh pr-merge` gates). After the change, `"$(gh pr merge 1)"` falls under the merge gate. That fails closed, but it is new behaviour. Name it in the plan or keep it out. `isReader` also widens: `"$(cat` now reads as `cat`. It stays safe only because `isReadSegment` checks `hasSubstitution` second (ci-suite.ts:691-692). Name that order as kept behaviour, because the out-of-scope for-loop finding is about an `isReader` call with no such check.

## 2. Behaviour-slicing symmetry

- `[decision-unparseable-refuses]` has no input. Once `[decision-no-throw]` escapes every unmatched `[` and `]`, the plan names no word that "still does not compile". The guard branch has no test row, so its claimed output ("answers the first gated basename (`plot-dispatch.sh`)") is never proved. Name one input that reaches the guard (for example a class such as `[z-a]`, which a RegExp refuses) or remove the guard.
- Glob-class failure forms are not named. `plot-dispatch.s[!x]` is a negated class in a glob but matches `!` or `x` in a RegExp. `[]h]` and `[^h]` are the same kind of case. The plan's rows (`s[h]` matches, `s[x]` gives null) leave negation and a leading `]` unstated.
- The `[question-refusal-action]` recommendation ("add the word itself to the refusal detail") has no output row. The board row asserts only "with the bundle named".

## 3. Scattered Slices

- `[question-loop-and-pinned]` gives the slice a reading task ("the slice reads `withoutDataLists` and the `#2706` block first"). The slice's `builds:` and `tests:` contain no part of it. Move it to Notes as a pre-step, or file it, so that no work is assigned to a slice that does not build it.
- All the other scenarios (quoted `$(`, quoted backtick, `[ -n "$( )" ]`, unterminated class) map to the one slice.

## 4. Feature Gap

- None. The rows keep the earlier increment: `grep x "$(skills/plot/scripts/plot-dispatch.sh s)"` stays 'dispatch', and `plot-dispatch.s[h] s` stays 'dispatch'.

## 5. Obfuscated Slices

- Not applicable: one slice. The duplicate-builds report is empty, and with one slice it cannot show a duplicate.

## 6. Groundwork first (V)

- Not applicable: the shape is O, not V.

## 7. Tracer first (A)

- Not applicable: the shape is O, not A.
