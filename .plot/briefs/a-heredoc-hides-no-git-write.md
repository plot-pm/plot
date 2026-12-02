## Implementation brief — the-gates-close-three-holes (slice: Heredoc)

- **Plan (canonical):** docs/plans/2026-12-01-the-gates-close-three-holes.md on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3824 merged
- **Branch:** `bug/a-heredoc-hides-no-git-write` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This slice has no dependency on the plan's other slice, `bug/a-merge-carries-no-backward-state` (PR #3826). That slice edits `state-transition.ts` and the state gate in `packages/board/src/server/entry/gate.ts`. This slice edits the main-checkout rule. The two share no file.

### What to build

The main-checkout gate refuses an unattended agent's git write in the main checkout. It misses a write hidden in an unquoted heredoc body. `withoutHeredocBodies` (`packages/domain/src/rules/main-checkout-write.ts:213`) blanks the body of every heredoc, quoted or not, before the text is split into commands. The three splitting call sites are `gitCallsWhere` (`:299`), `writeDirsWhere` (`:397`) and `gitPushCalls` (`:484`). Bash still runs `$(…)` and backtick substitutions in an unquoted heredoc body. So `cat <<EOF\n$(git commit -am x)\nEOF` passes the gate today, and `mutatesGitState` answers `false` for it (issue #2541).

Change the reader so that:

- A quoted heredoc (`<<'EOF'`, `<<"EOF"`, `<<\EOF`) keeps its body blanked. Bash does no expansion there, so the body is data.
- An unquoted heredoc's body is never read as a command line. Each `$(…)` and each backtick substitution inside it is extracted and scanned as a command, the same way a substitution on a normal line is.
- A plain `git` word in an unquoted body line, outside a substitution, still passes. The existing test at `packages/domain/test/main-checkout-write.test.ts:153` (`cat <<EOF\ngit checkout x\nEOF` is not a write) must stay green unchanged.

All three call sites must get the fix, so build it once in `withoutHeredocBodies` or in a replacement the three share. A `git push` inside a body substitution is also a push, and `gitPushCalls` reads the same text.

The plan is canonical. This brief is orientation.

### Settled decisions — do not re-derive them

**Kind comes from the delimiter word, and the doc comment is wrong today.** The doc comment at `:204` says "unquoted heredoc" and then blanks every kind. In bash a delimiter word with any quote or backslash turns expansion off for the body. `readShell` (`packages/domain/src/rules/shell-reading.ts`) already reads this: each `ShellHeredoc` carries `quoted` (any quote or backslash in the delimiter word), `singleQuoted`, `bodyStart` and `bodyEnd`. `controller-gate.ts` uses it twice: `withoutQuotedHeredocs` (`:26`) and the `EXPANDS` test (`:36`, `:150`). Reuse `readShell`'s `quoted` meaning. Do not write a third definition of "quoted delimiter".

**Do not copy `controller-gate.ts`'s `EXPANDS` shortcut as the whole answer.** `EXPANDS` asks whether an unquoted body can run something at all. This gate needs more: it must find the git call inside the substitution. The `SEPARATORS` split in `main-checkout-write.ts` already treats `$(` and the backtick as command boundaries, so keeping the unquoted body's text, with plain prose lines neutralised, may be enough. That is your design call. Test it against the three asserted cases below.

**A failed read must refuse more, never less.** `readShell` returns `null` for input it cannot read: `case`, `;;`, an unterminated quote or heredoc. When it returns `null`, treat every heredoc as unquoted and scan its body for substitutions. Do not fall back to blanking every body, which is today's hole. This is the plan's own principle (the `[question-no-merge-base]` recommendation states it for the merge slice). It applies here as well.

**`<<<` is not a heredoc, and the current regex reads it as one.** The opener regex at `:219` matches `<<word` inside `<<<word`. So `cat <<<foo\ngit commit -m x\nfoo` blanks the second line, because it reads `foo` as a delimiter. That hides a write by a second route. `readShell` reads here-strings correctly (`controller-gate.ts:19` says so). If your design routes through `readShell`, this closes for free. Add one test for it. If your design does not route through `readShell`, report the hole in the PR rather than leaving it silent.

**`[question-shell-copy]` is answered: there is no shell-side copy.** Searched `skills/`, `packages/domain/corpus/`, `packages/domain/src` and `packages/board/src` for heredoc handling at 8eac2ea47. The only other reader is `readShell` and its callers in `controller-gate.ts`, which is TypeScript in the same package. `plot-gate.mjs` is the generated bundle of that code. `plot-release-refs.sh` mentions a heredoc only as an inline script body. No corpus pair is needed. Re-run `git grep -n -i heredoc -- 'skills/**/*.sh'` once before you push. If a scanner appears, add the pair under `packages/domain/corpus/` and name both answers in the failure, as `sprint-score.corpus.test.ts` does.

**Carried-over rules.** Absent is not false: an unreadable command is not a safe command. Read the exit code, not the emptiness. A gate that cannot tell refuses.

### Done when

The plan's `## Slices` entry for this branch lists the tests that must fail before the fix. These are the specification, in `packages/domain/test/main-checkout-write.test.ts`:

- `$(git commit -am x)` inside an unquoted heredoc body is read as a mutating git call. Fails today because the body is blanked.
- A backtick `git commit` inside an unquoted heredoc body is read as a mutating git call. Same cause.
- The same two texts inside `<<'EOF'` and inside `<<"EOF"` stay unread. This keeps the quoted-body rule and stops a fix that un-blanks every body.
- A plain `git checkout x` line in an unquoted body, outside any substitution, stays unread. This stops a fix that scans the body as command lines. The existing test at `:153` already asserts it. Keep it.

Lift these as well, because a naive implementation passes without them:

- `gitPushCalls` finds `git push origin x` inside `$(…)` in an unquoted body. This catches a fix applied at two of the three call sites.
- A `<<-EOF` body with a tab-indented terminator and a substitution inside is read. This catches a fix that handles `<<` and forgets `<<-`.
- A `<<<word` here-string followed by a git write on the next line is read as a write. This catches the regex hole above.
- A command `readShell` returns `null` for, with an unquoted heredoc body that holds `$(git commit -m x)`, is read as a write. This catches the fallback to blanking.
- A quoted-delimiter heredoc followed by a real git write on the line after the terminator is still read. The existing test at `:157` covers the unquoted case. Add the quoted one.

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. It selects the related tests and typecheck for `packages/domain` and the gate tests. The suites in the `CI suites` key run in CI only. Do not run `test:e2e` locally. Also add a changeset: package `plot`, the description first and the `bumps:` block last, with `plot: patch` under `skills`, because the rule ships in the `plot-gate.mjs` bundle. Do not commit any generated bundle under `skills/plot/scripts/board/`; `scripts/check-no-bundle-diff.sh` refuses it.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If it does, pay for the growth in the same change by removing shell elsewhere or by asking the domain through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR through the controller, never `gh pr create`:

```bash
../plot/scripts/plot-open-pr.sh          # current branch
../plot/scripts/plot-open-pr.sh --draft  # while the work is still moving
```

When the PR exists, append `→ #<number>` to this branch's line under `### Heredoc` in the plan's `## Slices` section. The changelog lines in the plan already describe this change. Do not edit them.

### Scope guard

This branch owns `packages/domain/src/rules/main-checkout-write.ts`, `packages/domain/test/main-checkout-write.test.ts`, and a changeset. Touch `packages/board/test/unit/main-checkout-gate.test.ts` or `test/reconcile/main-checkout-gate.test.mjs` only if an existing case there asserts the blanked-body behaviour and must change. Say so in the PR if it does. Do not edit `packages/board/src/server/entry/gate.ts` or `controller-gate.ts`; the gate wiring needs no change.

Other branch in flight: `bug/a-merge-carries-no-backward-state` (PR #3826) holds `packages/domain/src/rules/state-transition.ts`, the state gate in `gate.ts`, and `state-gate.test.mjs`. There is no overlap. No `origin/main` commit has touched `main-checkout-write.ts` since 2026-12-01 (checked at dispatch).

Out of scope: `git merge --continue` handling in the gate (`[question-merge-continue]`, to be filed as its own issue), and any change to what counts as a mutating git subcommand.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
