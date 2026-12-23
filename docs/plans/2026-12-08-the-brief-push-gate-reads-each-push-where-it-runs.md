# The brief-push gate reads each push where it runs

> The `brief-push` gate reads the current branch from the directory each `git push` runs in, skips the values of value-taking push options, and in a brief-only run with no brief branch refuses every push that writes a branch other than the default branch.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #2647
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/the-brief-push-gate-reads-each-push-where-it-runs`
- **Delivered:** 2026-12-08
- **Released:** 2026-12-09, v2.44.0

## Changelog

- A `--brief-only` implement run can no longer push a slice branch past the `brief-push` gate. The gate reads the branch of the directory a push runs in (`git -C <dir>`, `cd <dir> &&`), reads `-o ci.skip origin` as an option value and a remote, and, where the run was started with no brief branch, allows only a push of the default branch.

<!-- Board impact: none. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `ab2bf0ba6` on 2026-12-08. The issue cites `gate.ts:568` and `:572`; on `ab2bf0ba6` the same lines are `:956` and `:960`.

- **No brief branch, no gate.** `briefPushGateOf.wants` (`packages/board/src/server/entry/gate.ts:956`) needs `PLOT_BRIEF_BRANCH`. `startImplement` sets it only where the caller passed a branch (`packages/fleet/src/shared/implement-run.ts:753`), and `briefBranchFromPulse` answers `null` where the pulse is missing or no slice can start. The run then reads a branch from `## Slices` itself, and nothing stops a push of it: the #2162 failure.
- **One directory for every push.** `ask` reads `readings.currentBranch(process.cwd(), …)` once (`gate.ts:960`). `git -C <wt> push -u origin HEAD` and `cd <wt> && git push` push the branch checked out in `<wt>`, and the gate judges them by the hook's directory. The domain test `['git -C /tmp/x push origin HEAD', B]` (`packages/domain/test/brief-push.test.ts`) passes only because it hands `currentBranch` in directly.
- **Option values read as operands.** `pushesBriefBranch` drops only words that start with `-` (`packages/domain/src/rules/brief-push.ts:38`), so the value of `-o`/`--push-option`, `--repo`, `--receive-pack` or `--exec` becomes the remote, and the real remote becomes a refspec. `git push -o ci.skip origin` on the brief branch reads `origin` as a refspec and is allowed.
- **The two doc comments describe behaviour the code lacks.** `brief-push.ts:28-29` says `--set-upstream` counts; no arm handles it. `gate.ts:950-951` says `ask` reads the current branch only where the push names no branch; it reads it for every push.

## Design

### Approach

- **`[decision-calls-carry-their-dir]` The rule takes each push call with its directory.** `gitPushCalls` is replaced at the gate by `gitCallsWhere(command, (sub) => sub === 'push')` (`main-checkout-write.ts:378`), which already places each call by `cd`, `pushd` and `-C`. `pushesBriefBranch` takes the calls and a `currentBranchOf(dir)` reading per placed call, so the branch a no-refspec or `HEAD` push writes is read from that call's directory.
- **An unplaced call that needs the branch refuses.** A push in a directory the text does not give (`cd "$wt" && git push`) that names no refspec, or names `HEAD`, refuses with a line asking for an explicit refspec. A brief run pushes the default branch, and naming it costs nothing.
- **Value-taking options skip their value.** `pushesBriefBranch` skips the next word after `-o`, `--push-option`, `--repo`, `--receive-pack` and `--exec`, and the inline `--opt=value` form stays one word, as today.
- **`[decision-no-brief-branch]` With no brief branch, only the default branch passes.** `wants` holds wherever `PLOT_BRIEF_ONLY=1`. Where `PLOT_BRIEF_BRANCH` is unset, `ask` reads the default branch (the `refs.defaultBranch` reading the role gate already uses at `gate.ts:1260`) and refuses any push whose destination is another branch, `--all` and `--mirror` included. A delete (`:<branch>`, `--delete`) and a `--tags` push write no claim and pass, which also answers the LOW on #2647's second review comment.
- **Domain first.** The decision stays in `packages/domain/src/rules/brief-push.ts` as arrow functions with factual TSDoc; the gate entry only reads the directories and the default branch and passes them in.

### Open Questions

- [ ] `[question-unread-default]` Where the default branch cannot be read in a run with no brief branch, should the gate refuse every push, or allow as `onError: 'allow'` does today? This plan proposes refusing, because the run's only push is the default branch and an unread name cannot prove it.

## Slices

### Push placement

- `bug/the-brief-push-gate-reads-each-push-where-it-runs` — `pushesBriefBranch` reads each push call's own directory and skips option values, and the gate refuses a non-default push where no brief branch is named <!-- tests: tests that fail before the fix. packages/domain/test/brief-push.test.ts: 'git -C /tmp/x push origin HEAD' with /tmp/x on the brief branch and the cwd on main refuses, and with /tmp/x on main allows (fails before the fix); 'git push -o ci.skip origin' on the brief branch refuses (fails before the fix); with no brief branch, 'git push origin bug/x' refuses and 'git push origin main' allows; 'git push origin --delete bug/x' allows. packages/board/test/unit/brief-push-gate.test.ts: PLOT_BRIEF_ONLY=1 and PLOT_BRIEF_BRANCH unset, 'git push -u origin bug/x' is refused (fails before the fix: wants answers false); 'cd /wt && git push' with a currentBranch reading that answers the brief branch for /wt only is refused --> → #4012

## Notes

Created on 2026-12-08 from the triage of open issues for sprint `the-fleet-stops-only-where-it-must`. The sprint file is unchanged.

**Proposed MoSCoW tier:** Should.

**Docs to update:** the TSDoc of `pushesBriefBranch` and `briefPushGateOf` (both stated above as wrong today); `skills/plot-implement/SKILL.md:461` names the gate and gains the no-brief-branch rule. The `same-branch` placement LOW on `SKILL.md:357` stays on the issue: dispatch refuses `same-branch` plans (`impl-same-branch`), so the two lines do not meet.

**Scope:** #2647 holds two MEDIUM and two LOW findings in its body and repeats them, with three further LOW findings, in its comment. This plan covers both MEDIUM findings, the option-value LOW, the two doc-comment LOW findings, and the delete/`--tags` LOW.
