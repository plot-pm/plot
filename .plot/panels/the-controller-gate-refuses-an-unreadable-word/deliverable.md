# Deliverable lens: the-controller-gate-refuses-an-unreadable-word

Position: amend

The one slice ships an observable change: the quoted-substitution rows are real holes on the current code and the sequential strip closes them. Two test rows cannot pass as the design is written, and one design decision contradicts another. Findings were traced by reading `packages/domain/src/rules/ci-suite.ts`; no code was run.

## Findings

1. **HIGH: the row `plot-dispatch.s[h] s` is 'dispatch' fails after the change.** `wordBasename` (`ci-suite.ts:584`) strips trailing `[)\];,"']+`, so `plot-dispatch.s[h]` becomes `plot-dispatch.s[h`. `scriptNamed` (`ci-suite.ts:673`) then tests `/\.(sh|mjs)$/`, which `.s[h` does not match, and returns `null` before `globToRegExp` runs. The row answers `null` before and after the change. The design keeps "the trailing punctuation as today" (plan:37) and claims "A well-formed class (`plot-dispatch.s[h]`) keeps its meaning" (plan:38), but that class never reaches the glob path. Required: keep a `]` that closes a class in the trailing strip, or drop the row. The companion row `plot-dispatch.s[x] s` is null passes for the same reason and proves nothing.

2. **HIGH: `[decision-no-throw]` contradicts the row for `'a[$(plot-dispatch.sh'`.** The word reaches `scriptNamed` whole, because `nonReadSegments` splits words on whitespace only (`ci-suite.ts:514`). Its basename is `a[$(plot-dispatch.sh`: it ends in `.sh` and holds `[`, so today `new RegExp` throws, as the plan says. After `[decision-no-throw]` escapes the unmatched `[`, the pattern compiles and matches no gated name (plan:38 says so). `gluedScript` finds nothing, because the word has no `;&|` and the program is not in `RUNS_TEXT`. `controllerInvocation` then returns `null`, but the row requires "returns an action and does not throw" (plan:52), so the row fails after the change. `[decision-unparseable-refuses]` never runs for this word, because the word compiles after the escape. Required: state which answer the word gets, and make the row and the decision agree.

3. **MEDIUM: for a real run, the escape turns a throw into a silent pass.** `echo a[$(plot-dispatch.sh s)]` runs the script in bash. Today its word `a[$(plot-dispatch.sh` throws, and the hook exits with code 1 and does not block: the command runs, but the failure is visible. After the escape, the word compiles and matches nothing, and the gate answers `null` with no sign of the failure. The sequential strip removes leading openers only (plan:37), so a `$(` after a literal prefix stays unread. The general embedded case (`a$(plot-dispatch.sh s)`) is an older hole and outside this plan. However, the Changelog claim "the gate refuses it" (plan:18) does not hold for this shape. Required: refuse a glob word that holds a substitution opener, or name the shape as out of scope.

4. **MEDIUM: Changelog line 3 (plan:19) overclaims.** It says the unterminated-class row fails before and passes after. Finding 2 shows that the row does not pass after the change as designed. The rows for `"$( )"`, the quoted backtick and `[ -n "$( )" ]` are accurate.

5. **LOW: the plan names no changeset.** The slice changes shipped behaviour in `packages/domain` and in the board's gate bundle (`skills/plot/scripts/board/plot-gate.mjs`, which main rebuilds). CLAUDE.md "Versioning" asks for a changeset with the description first. Notes (plan:62) list only TSDoc. Required: add a `plot: patch` changeset to the slice. The plan has no bundle or AGENTS.md obligation, because CLAUDE.md does not change.

6. **LOW: the done-when is implicit.** The plan has no done-when line, and the `<!-- tests: -->` list is the only check. A reviewer can use that list only after findings 1 and 2 are fixed.

## What holds

- `grep x "$(plot-dispatch.sh s)"`, `[ -n "$(plot-deliver.sh s)" ]` and the quoted backtick of `plot-approve.sh` answer `null` today: `ci-suite.ts:583` strips `"` once and stops at `$` or at the backtick. `hasSubstitution` (`ci-suite.ts:692`) keeps each segment as a non-read, so the sequential strip makes each row pass. These are correct fail-before rows.
- `grep x "$(skills/plot/scripts/plot-dispatch.sh s)"` already answers 'dispatch', because the `split('/')` tail drops the `$(` prefix. The plan correctly marks it as "stays".
- The `wordBasename` rows for `"$(` (empty string) and `"$(plot-dispatch.sh` can pass.
- The board row can pass: `gate.ts` calls `controllerInvocation` with no guard, so the second command throws today.
