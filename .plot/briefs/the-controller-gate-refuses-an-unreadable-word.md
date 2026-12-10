## Implementation brief — the-controller-gate-refuses-an-unreadable-word (slice: The gate refuses a quoted substitution and an unreadable glob)

- **Plan (canonical):** docs/plans/2026-12-10-the-controller-gate-refuses-an-unreadable-word.md on main
- **Approved:** 2026-12-10, jwloka, plan-PR #4108 merged
- **Branch:** `bug/the-controller-gate-refuses-an-unreadable-word` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** `Review: pr` — the PR is reviewed as code; issue #2773 stays open until the slice merges

This is the only slice of the plan. No slice sits above or below it, and no `waits:` line names a prerequisite.

### What to build

The controller gate reads a command word by word to find a gated script. Two word shapes get past its reading, or get refused for the wrong reason:

- `grep x "$(plot-dispatch.sh s)"` and `[ -n "$(plot-deliver.sh s)" ]` **run the script past the gate.** `wordBasename` (`packages/domain/src/rules/ci-suite.ts:581-588`) strips `` /^`|^\$?["'(]+|^[<>]\(/ `` once. For `"$(plot-dispatch.sh` the strip removes `"` and stops at `$`, so the basename is `$(plot-dispatch.sh`, which is not a key of `GATED`. `isReadSegment` already declines to call such a segment a read, so the segment is kept, and `controllerInvocation` finds no script in it and answers `null`. A quoted backtick fails the same way.
- `'a[$(plot-dispatch.sh'` makes `globToRegExp` build `^a[\$\(plot-dispatch\.sh$`, an unterminated class, and `new RegExp` throws. The gate **does refuse today**, only through `onError: 'refuse'` (`gate.ts:1201`, `:1379-1383`), with a reason that names no word. No call escapes here; the defect is the reason and the dependence on a throw.

Change `ci-suite.ts` so that `wordBasename` strips a leading run of quote and substitution openers in sequence, and so that `scriptNamed` never throws. Add one exported pure function that answers the first unreadable word of a command, or `null`; `scriptNamed` uses the same test. Change `packages/board/src/server/entry/gate.ts` so the controller gate asks that function and refuses with the reason `unreadable-word`, the word quoted. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**Escaping `[` is not the fix.** Escaping the bracket to a literal makes the pattern compile and match no gated name, so `scriptNamed` answers `null` and the gate ALLOWS `grep x "a[$(plot-dispatch.sh s)"`, which bash runs. The gate refuses that word today, so the escape-only fix turns a refusal into an allow. `[decision-no-throw]`: no word that the gate refuses today may be allowed after the change. A regression row asserts both commands are refused before and after.

**An unreadable word is a glob word that ends `.sh` or `.mjs` and holds `*`, `?`, `[` or `]`, and that holds an unmatched `[` or `]`, holds a substitution opener (`$(`, a backtick, `<(`, `>(`), or does not compile.** It is refused under `unreadable-word`, not through a throw. The `onError: 'refuse'` path stays as the backstop for any other throw. A well-formed class (`plot-dispatch.s[h]`) keeps its meaning only if `[question-bracket-class-row]` is settled in its favour — see below.

**The change lives in the domain.** Both changes stay in `ci-suite.ts` as arrow functions with factual TSDoc; `gate.ts` only calls the rule. The private `globToRegExp` in `rules/local-checks.ts` answers file globs and is not this gate's; do not touch it. The private `wordBasename` at `poll-refusal.ts:47` is likewise untouched.

**The `for`-loop MEDIUM from the review does not hold.** `withoutDataLists` tests `body.every(isReadSegment)` at `ci-suite.ts:317`, and `isReadSegment` refuses a substitution. The pinned-hole rows at `ci-suite.test.ts:133-142` still assert `null`; they are the `#2706` rows and are not in scope.

**Open questions the slice closes.** The plan records each with a recommendation; settle each in code and a test row, and record the answer in the plan's Notes in the same PR only if the plan's text must change. Do not leave one silently open.

- `[question-bracket-class-row]` The row `plot-dispatch.s[h] s is 'dispatch'` cannot pass as written: the trailing strip `[)\];,"']+$` (`ci-suite.ts:585`) removes the final `]`, the basename `plot-dispatch.s[h` fails `/\.(sh|mjs)$/`, and the answer is `null` before and after. Either keep a `]` that closes a class in the trailing strip (bash expands the class to the script, so this is a third hole) or drop the row and the claim that a well-formed class keeps its meaning. Cover the negated class `[!x]` and a leading `]` either way.
- `[question-guard-receipt-escape]` / `[question-refusal-action]` `dispatch` is a refusal that an action receipt clears (`gate.ts:1186-1197`). A word that may hide an `approve` or `deliver` call must not be cleared by a `dispatch` receipt. Recommendation: a final refusal with no receipt escape, naming no action. Do not widen `GatedAction` for every caller without need.
- `[question-guard-input]` The reversed range `plot-dispatc[z-a].sh` does not compile: add that row. The test reads any `.sh` or `.mjs` glob word, so `cp tmp/[z-a].sh out/` refuses; accept it and pin it with a row, or narrow the test to words that could name a gated basename. Neither option may allow a word refused today.
- `[question-ansi-c-quote]` The current strip removes `$'` and `$"`, so `$'plot-dispatch.sh' x` answers `dispatch` today. The sequential strip must keep that reading: add `$'plot-dispatch.sh' x` and `$"plot-deliver.sh" x` as rows.
- `[question-single-quote-data]` Stripping `'` before `$(` makes `grep -rn '$(plot-dispatch.sh' packages/` pass today and refuse after. Either strip `$(` and the backtick only after `"`, or accept the refusal of single-quoted data and pin it with a row.
- `[question-caller-readings]` `wordBasename` has more callers than the plan's list: `ci-suite.ts:493`, `:616` (`commandRunsScript`; callers `start-command.ts:97`, `role-gate.ts:65`), `:671`, `:695`, `controller-gate.ts:255` and `:257`, `main-checkout-write.ts:165` and `:648`. They gain readings, none loses one: `x="$(gh pr merge 5)"` is now an unpinned merge, `"$(node .../plot-ask.mjs release-approve ...)"` reaches a final refusal, and a program word `"$(awk` now reads as a text runner. Add a row for each reading that changes.
- `[question-mid-word-substitution]` The strip reads a substitution only at the start of a word. `"a$(plot-dispatch.sh s)"`, `--x=$(plot-dispatch.sh s)` and `x$(plot-dispatch.sh s)` still pass. Recommendation: name this remainder as out of scope and file its own issue; do not widen the slice silently.
- `[question-quote-forms]` Match the strip to `SUBSTITUTION`'s four forms (`ci-suite.ts:62`) and add no new ones.

**Rules carried over:** absent is not false, and an unreadable input is refused, never answered `null`. Read an exit code, never the emptiness of output. The gate fails closed.

### Done when

The plan's `## Slices` `tests:` list is the specification. Rows that exist because a naive implementation would pass without them:

- `grep x "$(plot-dispatch.sh s)"` is `'dispatch'`, `[ -n "$(plot-deliver.sh s)" ]` is `'deliver'`, and a quoted backtick form of `plot-approve.sh` is `'approve'` — each fails before the change with `null`. `grep x "$(skills/plot/scripts/plot-dispatch.sh s)"` stays `'dispatch'`.
- `controllerInvocation` of `'a[$(plot-dispatch.sh'` does not throw (fails before: `SyntaxError`), and the unreadable-word function answers that word for it and for `grep x "a[$(plot-dispatch.sh s)"`.
- `wordBasename` of `"$(plot-dispatch.sh` is `plot-dispatch.sh`, and of `"$(` is the empty string.
- In `packages/board/test/unit/controller-gate-readings.test.ts`: the gate refuses the quoted-substitution command with the bundle named; it refuses both unreadable commands with exit code refuse and the reason `unreadable-word` naming the word, never the could-not-answer reason; a regression row asserts both commands are refused before and after, so the escape-only fix cannot pass.
- A Kept-behaviour list in the tests: `$'plot-dispatch.sh' x`, `$"plot-deliver.sh" x` and the bare-name rows keep their answers.

Plus the repo's gates: add a changeset (`'plot': patch`, description first, `bumps:` block last; `./scripts/check-changeset-packages.sh` refuses the wrong order); `plot-local-checks.mjs` selects the gate bundle tests, so `pnpm build:board` may be needed for its bundle-inputs map, and CI rebuilds the generated bundles after merge — commit none (`scripts/check-no-bundle-diff.sh`). Update the TSDoc of `wordBasename`, `globToRegExp`, `scriptNamed` and the `controllerInvocation` paragraph on glob words, which must add the unreadable case. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

No `.sh` file is in scope. If one is touched after all, `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base: remove shell elsewhere or ask the domain through a bundle. It counts commands, not lines.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Commit message form: `plot: <description>`.

### Scope guard

This branch owns `packages/domain/src/rules/ci-suite.ts`, `packages/domain/test/ci-suite.test.ts`, `packages/board/src/server/entry/gate.ts`, `packages/board/test/unit/controller-gate-readings.test.ts` and one changeset file. The plan names no other slice in flight over these files, and none of the four changed on `origin/main` between `13bfe341f` and `137e90cbc`. A conflict with another branch was not checked beyond that; report one rather than resolving it outside scope.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
