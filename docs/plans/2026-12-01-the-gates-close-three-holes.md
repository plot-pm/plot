# The gates close three holes

> The state gate clears a merge only for a `State:` move the other side made from a parent the default branch holds, and the main-checkout gate reads command substitutions inside an unquoted heredoc.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #2582
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-01, jwloka, plan-PR #3824 merged
- **Started:** 2026-12-01, Jan Wloka, `bug/a-merge-carries-no-backward-state`
- **Started:** 2026-12-02, Jan Wloka, `bug/a-heredoc-hides-no-git-write`
- **Delivered:** 2026-12-02
- **Released:** 2026-12-02, v2.40.0

## Changelog

- The state gate no longer clears a backward `State:` move in a merge commit. A merge passes with no receipt only when the other parent made the move from the merge base and the default branch holds that parent.
- The main-checkout gate reads `$(…)` and backtick substitutions in the body of an unquoted heredoc, so a git write there is refused. A quoted heredoc's body stays unread.

<!-- Board impact: none. The plan format, the template, the helper scripts and the docs/plans layout do not change. -->

## Motivation

Three review findings stay open on `origin/main`, verified on 2026-12-01:

- **#2582 and #2601: a merge can clear a backward move.** `stateTransitionOf` (`packages/domain/src/rules/state-transition.ts:305`) returns `null` when the staged text equals any other parent's text, and `spikeTransitionOf` (`:347`) and the rename arm (`:392`) do the same. A desk branch at `Delivered` that merges a main at `Approved` and runs `git checkout --theirs <plan>` commits `Delivered -> Approved` with no receipt, and no command moves a plan backward.
- **#2582: any `MERGE_HEAD` counts.** The state gate reads every merge parent (`packages/board/src/server/entry/gate.ts:382-386`) and checks none of them. `.git/MERGE_HEAD` is a plain file, and a local ref that never passed the gate can carry the wanted text. The phase gate in the same file (`:716-720`) already requires every merge parent to be contained in `origin/<main>`.
- **#2541: a heredoc hides a git write.** `withoutHeredocBodies` (`packages/domain/src/rules/main-checkout-write.ts:213`) blanks the body of every heredoc, quoted or not, before `gitWriteDirs` splits the command (`:299`, `:397`, `:484`). Bash still runs `$(…)` and backticks in an unquoted heredoc body, so `$(git commit -am x)` there passes the gate.

## Design

### Approach

- **The other side made the move.** The merge bypass clears a transition only when the merge base's value equals `before` (the `HEAD` value) and the other parent's whole text equals the staged text. Then the move came from the other side, and `HEAD`'s side made no move. The gate reads the merge base through `refs.mergeBase` and hands its text to the rule as one more reading.
- **The other side passed the gate.** The bypass counts only a merge parent that `refs.contains(sha, origin/<main>)` answers `yes` for, as the phase gate does. `no` and `unknown` count the parent out, so the transition needs a receipt.
- **One rule for three arms.** The state, spike and rename arms call one predicate, so the three cannot drift.
- **Heredoc bodies by kind.** A quoted heredoc (`<<'EOF'`, `<<"EOF"`) keeps its body blanked. An unquoted heredoc's body is never read as a command line, but each `$(…)` and backtick substitution in it is extracted and scanned as a command.

### Open Questions

- [ ] `[question-no-merge-base]` What does the bypass do when the merge base cannot be read? Recommended: count the bypass out, so the transition needs a receipt; a failed read must refuse more, never less.
- [ ] `[question-octopus]` Which merge base holds for an octopus merge? Recommended: the base of `HEAD` and the one parent whose text matches, read per parent.
- [ ] `[question-merge-continue]` Does `git merge --continue`, which the gate's `git commit` match does not see (#2582, outside this change), belong here? Recommended: no; file it as its own issue, because it widens which commands the gate reads, not what a merge may carry.
- [ ] `[question-shell-copy]` Does a shell-side copy of the heredoc scanner exist that would need a corpus pair? Recommended: check with a grep before the heredoc slice starts, and add the pair to `packages/domain/corpus/` if one exists.

## Slices

### Merge

- `bug/a-merge-carries-no-backward-state` — the state gate clears a merge only for a move the other parent made from the merge base, from a parent `origin/<main>` contains <!-- builds: a merge-provenance predicate in state-transition.ts shared by the state, spike and rename arms --> <!-- tests: domain tests that fail before the fix: HEAD at Delivered, other parent at Approved, staged text equal to the other parent's, merge base at Approved, is refused; the same move with the merge base equal to HEAD's value clears; a matching parent that origin/main does not contain is refused; an unreadable merge base is refused; a state-gate.test.mjs case for the checkout --theirs merge --> → #3826

### Heredoc

- `bug/a-heredoc-hides-no-git-write` — the main-checkout gate scans command substitutions in an unquoted heredoc body and still skips a quoted heredoc body <!-- builds: a heredoc reader in main-checkout-write.ts that keeps substitutions of unquoted bodies --> <!-- tests: domain tests that fail before the fix: $(git commit -am x) and a backtick git commit inside an unquoted heredoc body are refused; the same text inside <<'EOF' and <<"EOF" passes; a plain git word in an unquoted body line, outside a substitution, passes --> → #3830

## Notes

Created on 2026-12-01 from the issue sweep of 2026-12-01, for the sprint plot-builds-axsy.
