# Contradiction lens: the-controller-gate-refuses-an-unreadable-word

Position: amend

The sibling plan `an-absent-spawn-contract-blames-no-spawner` touches `main-checkout-write.ts`, `spawn-contract.ts` and `prompt.ts`, and does not overlap this plan. The subject plan contradicts itself and existing gate behaviour in the four places below.

## Findings

### HIGH: the unterminated-class example is a pass under the plan's own decision but a refusal in its tests
- `docs/plans/active/the-controller-gate-refuses-an-unreadable-word.md:38` (`[decision-no-throw]`) says that `a[$(plot-dispatch.sh` "compiles and matches no gated name". Changelog `:18` agrees: an unmatched `[` "is read as a literal".
- `:3` says that "both words become a refusal". The slice test at `:52` expects `controllerInvocation` of `'a[$(plot-dispatch.sh'` to "return an action", and the board test expects "the gate refuses ... the unterminated-class command with the bundle named".
- After the escape, `scriptNamed` returns `null` for that word (`ci-suite.ts:201-210`). `gluedScript` finds nothing either, because the word is not `runsText` and holds no `;&|` (`:188-195`). So `controllerInvocation` answers `null` and the gate passes the word. The tests at `:52` cannot pass. The `[decision-unparseable-refuses]` guard does not apply, because the escaped pattern compiles.
- Fix: decide one answer. Either the word is a literal and the test asserts `null` and no throw, or the word is a refusal and decision-no-throw goes.

### MEDIUM: `[decision-unparseable-refuses]` disagrees with the gate's existing glob policy and its receipt escape
- Existing tests answer `null` for a glob that matches all three gated names or none of them (`packages/domain/test/ci-suite.test.ts:166-174`, `:256`), and the `controllerInvocation` TSDoc says the same. An ambiguous glob therefore fails open today. The plan makes an uncompilable glob fail closed as `dispatch`, so two readings of "which script does this glob name" get opposite defaults. The plan names neither the inconsistency nor a reason for it. Notes `:62` only adds the new case to the TSDoc.
- `dispatch` is not a final refusal. `gate.ts:1186-1197` clears it with an action receipt (`actionReceiptsFile(...).clears('dispatch')`). An unreadable word could hide an `approve` or `deliver` call, but under this plan a `dispatch` receipt clears it. That is not "fails closed" (`:39`). The refusal text also sends the caller to `plot-dispatch-command.mjs`, a route that does not apply. The plan raises this only as an open question (`:44`).
- Fix: make the unreadable word a final refusal with no receipt escape, as `gate.ts:1186` does for the `loose-delete` family. Alternatively, record why a dispatch receipt may clear a word that names no action.

### MEDIUM: the new strip list drops the `$'` and `$"` forms that the current regex covers
- The current strip `^\$?["'(]+` (`ci-suite.ts:115`) removes `$'`, `$"` and `$(`. So `$'plot-dispatch.sh'` reduces to `plot-dispatch.sh` today.
- `[decision-strip-in-sequence]` (`:37`) lists `"`, `'`, `` ` ``, `(`, `$(`, `<(` and `>(`, with no bare `$` before a quote. `[question-quote-forms]` (`:45`) recommends that the strip match `SUBSTITUTION`'s four forms (`ci-suite.ts:62`) and add none.
- That contradicts the claim at `:37` that "No other caller of `wordBasename` ... loses a reading". `$'plot-dispatch.sh' x` would go from `dispatch` to `null`, which opens a hole that does not exist today. No test pins the `$'` form now, so nothing would catch the regression.
- Fix: keep the `$`-before-quote prefix in the strip and add a row for `$'plot-dispatch.sh' x`.

### LOW: an Approach decision is recorded as settled while its open question is still open
- `:39` says "the plan records that choice", meaning `dispatch`, as a decision. `:44` keeps `[question-refusal-action]` open and offers a neutral `'unreadable'` as an alternative. The slice's build line `:52` does not say which answer it builds. Fix: settle the question or mark the decision provisional.

## Checked with no finding
- Escaping an unmatched `[` as a literal agrees with POSIX bash, where an unmatched `[` matches itself. zsh refuses such a word as "bad pattern" and runs nothing, so a literal reading does not open a hole in either shell.
- With the escape in place, a word can still fail to compile, for example a reversed range such as `plot-[z-a].sh`, so the guard at `:39` is reachable. A shell treats that word as a literal, so the refusal would be a false refusal of a harmless word. That is rare, and it is acceptable only after the receipt-escape finding is fixed.
- The `#2706` rows (`ci-suite.test.ts:92-104`) already expect `dispatch` for the path form `"$(skills/plot/scripts/...`. The plan keeps that row at `:52`, so the rows agree.
- `[decision-domain-rule]` follows the layering rule, the arrow-function rule and the factual-TSDoc rule.
