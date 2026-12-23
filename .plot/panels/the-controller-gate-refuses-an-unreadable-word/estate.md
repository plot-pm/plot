# Estate juror: the-controller-gate-refuses-an-unreadable-word

Position: amend

Lens: does this already exist, and does the plan's account of the code hold. Read on HEAD `78a4fedac`; node_modules absent, so every trace below is by reading.

## Estate

- No other plan fixes either hole. `grep` over docs/plans for `wordBasename|controllerInvocation|ci-suite.ts|#2773` finds 16 older gate plans (e.g. 2026-12-07-the-controller-gate-passes-a-print-only-read.md, 2026-11-21-the-controller-gate-reads-every-command-segment.md); none names the quoted-prefix strip or the glob compile. #2773 appears only in the subject plan. The sibling an-absent-spawn-contract-blames-no-spawner does not touch ci-suite.ts.
- The plan's line references hold: `SUBSTITUTION` ci-suite.ts:62, `controllerInvocation` :490-497, `GATED` :573, `wordBasename` :581-588, `globToRegExp` :596-599, `gluedScript` :660, `scriptNamed` :670-680, `hasSubstitution` used at :692, gate.ts:1119/:1141/:1184 unguarded. The separate `globToRegExp` at local-checks.ts:209 is correctly excluded. A third private `wordBasename` exists at poll-refusal.ts:47 (not part of the gate; worth one line in the Notes).
- The MEDIUM claim holds and is subtle: the existing row ci-suite.test.ts:98 `[ -n "$(skills/plot/scripts/plot-deliver.sh s)" ]` passes today only because the `/` split recovers the basename after `$(` survives. The bare form fails. The plan's "stays dispatch" row for the path form is correct.

## Findings

1. HIGH — the row `plot-dispatch.s[h] s` is 'dispatch' fails after the change. `wordBasename`'s trailing strip `[)\];,"']+$` (ci-suite.ts:585) removes the final `]`, giving `plot-dispatch.s[h`. That fails `/\.(sh|mjs)$/` at ci-suite.ts:672, so `scriptNamed` returns null; `gluedScript` with runs=false splits only on `[;&|]` (:661) and finds nothing. The answer is null today and stays null under both decisions. `[decision-no-throw]` says a well-formed class "keeps its meaning"; it has none today. It is a third hole (bash expands `skills/plot/scripts/plot-dispatch.s[h]` to the script), and the slice needs a decision on the trailing strip for a bracket class, or the row must go.

2. HIGH — the row "`'a[$(plot-dispatch.sh'` returns an action" contradicts `[decision-no-throw]`. The word reduces to `a[$(plot-dispatch.sh` (the leading `'` is stripped at :584, the trailing `'` at :585). After the unmatched `[` is escaped, `^a\[\$\(plot-dispatch\.sh$` compiles and matches no gated name, so `controllerInvocation` answers null. The guard in `[decision-unparseable-refuses]` never fires. The summary and the Changelog ("both words become a refusal") are therefore false under the design. The real case is the double-quoted form: `grep x "a[$(plot-dispatch.sh s)"` runs the script in bash. Today it throws; after the plan it passes the gate silently. The plan must decide whether an unmatched `[` is escaped (then add a substitution check) or refused.

3. MEDIUM — the sequential strip covers only a substitution at the start of a word. `grep x "a$(plot-dispatch.sh s)"`, `grep --x=$(plot-dispatch.sh s) f` and `echo x$(plot-dispatch.sh s)` keep `$(` mid-word. The glued-assignment strip at :583 matches only `NAME=` and not `--x=`. No path in `controllerInvocation` (:490-497) finds the name. This is the same MEDIUM class and stays open after the slice. Either widen the slice (e.g. split a word at every `SUBSTITUTION` opener) or name the remainder as out of scope.

4. LOW — no row exercises the compile guard. An out-of-order class such as `plot-dispatc[z-a].sh x` throws "Range out of order" today (`-` is not escaped at :597). Escaping unmatched brackets leaves it as it is, so only the guard turns it into 'dispatch'. This is the one fail-before row for `[decision-unparseable-refuses]`. Finding 2 removes the only row the plan assigns to it.

5. LOW — the caller list in `[decision-strip-in-sequence]` is incomplete. It omits ci-suite.ts:493 (`ASK_MJS`), :616 `commandRunsScript` (callers start-command.ts:97, role-gate.ts:65), :671 and :695, controller-gate.ts:255/:257 (`gh`, `plot-host.sh`), and main-checkout-write.ts:165/:648 (`git`). Each caller compares the result to a fixed name, so the "loses no reading" conclusion holds. But the strip widens what `gh`, `git` and the worker-loop name match, so these callers gain readings. Name them and add a row for each one that changes.

6. INFO — `[question-loop-and-pinned]` can be answered now for the loop: `withoutDataLists` already tests `body.every(isReadSegment)` (ci-suite.ts:317), and `isReadSegment` refuses a substitution (:692). The old `body.every(isReader)` is gone. The pinned-hole rows stand at ci-suite.test.ts:133-142 and assert null.

7. INFO — a typo in Motivation: the built pattern is `^a[\$\(plot-dispatch\.sh$`, because `.` is escaped at :597.
