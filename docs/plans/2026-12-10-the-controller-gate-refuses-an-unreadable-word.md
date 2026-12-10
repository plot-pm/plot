# The controller gate refuses an unreadable word

> The controller gate reads a command word by word to find a gated script. `wordBasename` leaves `$(` on a quoted substitution, so `"$(plot-dispatch.sh s)"` names no gated script and the script runs, and `globToRegExp` leaves `[` unescaped, so a word such as `'a[$(plot-dispatch.sh` throws out of `new RegExp` and reaches the hook as an exception; both words become a refusal.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #2773
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches

## Changelog

- `wordBasename` strips a leading quote and then a substitution opener in sequence, so `"$(plot-dispatch.sh`, ``"`plot-dispatch.sh`` and `'<(plot-dispatch.sh` reduce to a gated basename and `controllerInvocation` answers the action.
- `scriptNamed` never throws. A word that holds an unmatched `[` is read as a literal, and a glob word that still does not compile is read as a run, so the gate refuses it.
- Rows for a bare gated name inside `"$( )"`, inside a quoted backtick and inside `[ -n "$( )" ]`, and a row for the unterminated class, fail before the change and pass after it.

<!-- Board impact: none on the plan format, the template, the helper scripts or the `docs/plans` layout. The board's gate (`packages/board/src/server/entry/gate.ts`) calls `controllerInvocation` and gains refusals for two word shapes. -->

## Motivation

The reviewer of PR #2770 found these holes in the controller gate's command parsing and filed them as issue #2773 (`plot-review: findings on PR #2770`, review at `8ff380bd3`). The reviewer calls both holes older than the PR. A gate that lets a gated call through is a security-relevant defect, because it is the one hard stop between an agent and a lifecycle write ("The Master Agent Uses The Controllers", CLAUDE.md).

Verified on `origin/main` at `13bfe341f` on 2026-12-10. Two of the three findings hold and one is outside this plan:

- **MEDIUM, holds: `wordBasename` misses a quoted substitution.** `packages/domain/src/rules/ci-suite.ts:581-588` strips `` /^`|^\$?["'(]+|^[<>]\(/ `` once. For `"$(plot-dispatch.sh` the second alternative removes `"` and stops at `$`, so the basename is `$(plot-dispatch.sh`, which is not a key of `GATED` (`:573`). `isReadSegment` already refuses to call such a segment a read (`hasSubstitution`, `:692`), so the segment is kept; `controllerInvocation` (`:490-497`) then finds no script in it and answers `null`. `grep x "$(plot-dispatch.sh s)"` and `[ -n "$(plot-deliver.sh s)" ]` run the script past the gate. A quoted backtick fails the same way.
- **LOW, holds: `globToRegExp` does not escape `[`.** `ci-suite.ts:596-599` escapes `` . + ^ $ { } ( ) | \ `` and rewrites `*` and `?`, and leaves `[` and `]`. `scriptNamed` (`:670-680`) sends a word that ends `.sh` or `.mjs` and holds `[`, `]`, `*` or `?` to it, so `'a[$(plot-dispatch.sh` builds `^a[\$\(plot-dispatch.sh$`, an unterminated class, and `new RegExp` throws a `SyntaxError`. The callers `controllerInvocation` and `gluedScript` (`:494`, `:660`) do not catch it, and `gate.ts:1119`, `:1141` and `:1184` call `controllerInvocation` with no guard, so the exception reaches the hook and no refusal is produced. A private copy named `globToRegExp` also exists in `packages/domain/src/rules/local-checks.ts`; it answers file globs and is not part of this gate.
- **Not planned here: the `for`-loop MEDIUM** (`body.every(isReader)` at the old `ci-suite.ts:111`) **and the pinned-hole LOW** (the `#2706` tests that assert a hole). The 2026-12-10 triage carried only the two words above forward as still holding, and `[question-loop-and-pinned]` sends the slice to re-read both.

## Design

### Approach

- **`[decision-strip-in-sequence]` `wordBasename` strips a leading quote, then a substitution opener, repeatedly.** The strip order is: a glued assignment (`NAME=`), then any run of leading `"`, `'`, `` ` ``, `(`, `$(`, `<(` and `>(` in any order, then the trailing punctuation as today. A word that is nothing but openers reduces to the empty string and names no script. The doc comment keeps the claim that a quote or substitution prefix is dropped, and it is now true for the quoted form. No other caller of `wordBasename` (`:102`, `:206`, `:233`, `:641`, `:849`, `:903`, and `controller-gate.ts:8`) loses a reading, because each compares the result to a fixed name.
- **`[decision-no-throw]` `scriptNamed` never throws.** `globToRegExp` escapes an unmatched `[` or `]` as a literal, so `a[$(plot-dispatch.sh` compiles and matches no gated name. A well-formed class (`plot-dispatch.s[h]`) keeps its meaning.
- **`[decision-unparseable-refuses]` A glob word that still does not compile is a run.** `scriptNamed` wraps the compile in a guard and answers the first gated basename (`plot-dispatch.sh`) for such a word, so `controllerInvocation` returns an action and the gate refuses. The gate fails closed on a word it cannot read; passing it, or throwing, are the two failures this plan removes. The refusal names the action of that basename, and the plan records that choice because no word names an action in this case.
- **`[decision-domain-rule]` Both changes stay in `packages/domain/src/rules/ci-suite.ts`.** The rule is a pure function over a string and `gate.ts` only calls it, per "The Layering Rule" and "Every rendered state is a domain property". New code is arrow functions with factual TSDoc, and the tests sit in `packages/domain/test/ci-suite.test.ts` beside the `#2706` rows.

### Open Questions

- [ ] `[question-refusal-action]` Which action does an uncompilable glob word answer? `dispatch` is the first key of `GATED`, so it is the cheapest answer, and the refusal text names `plot-dispatch-command.mjs`, which may mislead a caller who typed another script. Recommendation: keep `dispatch` and let the slice add the word itself to the refusal detail, unless `controllerInvocation` can return a neutral `'unreadable'` without widening `GatedAction` for every caller.
- [ ] `[question-quote-forms]` Does the sequential strip cover `$'...'` (ANSI-C quoting) and `${…}` openers? The slice lists the opener forms in a table test and adds any that `SUBSTITUTION` (`ci-suite.ts:62`) names and the strip does not. Recommendation: match the strip to `SUBSTITUTION`'s four forms and add no new ones.
- [ ] `[question-loop-and-pinned]` Do the `for`-loop MEDIUM and the pinned-hole LOW from the same review still hold on `origin/main`? They are outside the two words this plan carries. Recommendation: the slice reads `withoutDataLists` and the `#2706` block first; a finding that still holds gets its own plan and issue reference.

## Slices

### The gate refuses a quoted substitution and an unreadable glob

- `bug/the-controller-gate-refuses-an-unreadable-word` — `wordBasename` strips quote and substitution openers in sequence, and `scriptNamed` escapes an unmatched `[`, catches a glob that still fails to compile and reads it as a run <!-- builds: the sequential strip in wordBasename and the escape-and-guard in globToRegExp and scriptNamed in packages/domain/src/rules/ci-suite.ts, with TSDoc stating the stripped forms and the refusal --> <!-- tests: tests that fail before the change. packages/domain/test/ci-suite.test.ts, one row per form: controllerInvocation of `grep x "$(plot-dispatch.sh s)"` is 'dispatch' (fails before: null); `[ -n "$(plot-deliver.sh s)" ]` is 'deliver' (fails before: null); a quoted backtick form of plot-approve.sh is 'approve' (fails before: null); `grep x "$(skills/plot/scripts/plot-dispatch.sh s)"` stays 'dispatch'; controllerInvocation of `'a[$(plot-dispatch.sh'` returns an action and does not throw (fails before: SyntaxError); `plot-dispatch.s[h] s` is 'dispatch' and `plot-dispatch.s[x] s` is null; wordBasename of `"$(plot-dispatch.sh` is `plot-dispatch.sh` and of `"$(` is the empty string. packages/board/test/unit/controller-gate-readings.test.ts: the gate refuses the quoted-substitution command and the unterminated-class command with the bundle named, and no exception reaches the caller (fails before: the second throws) --> → TBD

## Notes

Created on 2026-12-10 from issue #2773. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch. Both defects live in the one word-reading path of `ci-suite.ts`, and the strip and the glob guard share the table test that proves them.

The issue stays open until the slice merges; this plan neither closes it nor approves itself.

**Docs to update:** the TSDoc of `wordBasename`, `globToRegExp` and `scriptNamed`, and the `controllerInvocation` TSDoc paragraph on glob words, which states that a glob word answers only where exactly one gated name matches and must add the unreadable case.

**Proposed MoSCoW tier:** Should.
