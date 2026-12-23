## Implementation brief — the-brief-push-gate-reads-each-push-where-it-runs

- **Plan (canonical):** docs/plans/2026-12-08-the-brief-push-gate-reads-each-push-where-it-runs.md on main
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Branch:** `bug/the-brief-push-gate-reads-each-push-where-it-runs` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** per repo convention (`Review: pr`); issue #2647

This is the only slice of the plan. Nothing waits on it and it waits on nothing.

### What to build

A `--brief-only` implement run can push a slice branch past the `brief-push` gate, and the push is a claim: `claimedBranches` reads every remote branch as claimed, the queue drops the slice and no agent works it (#2162). Three defects let that happen, all verified on `origin/main` at `ab2bf0ba6`:

1. **No brief branch, no gate.** `briefPushGateOf.wants` (`packages/board/src/server/entry/gate.ts`, search `name: 'brief-push'`) requires `PLOT_BRIEF_BRANCH`. `startImplement` sets it only when the caller passed a branch, so a run started with no branch is not gated at all.
2. **One directory for every push.** `ask` reads `readings.currentBranch(process.cwd(), …)` once. `git -C <wt> push -u origin HEAD` and `cd <wt> && git push` push the branch checked out in `<wt>`, and the gate judges them by the hook's directory.
3. **Option values read as operands.** `pushesBriefBranch` (`packages/domain/src/rules/brief-push.ts`) drops only words that start with `-`. The value of `-o`/`--push-option`, `--repo`, `--receive-pack` or `--exec` becomes the remote, and the real remote becomes a refspec: `git push -o ci.skip origin` on the brief branch reads `origin` as a refspec and passes.

Two doc comments also describe behaviour the code lacks: `brief-push.ts` says `--set-upstream` counts (no arm handles it), and `briefPushGateOf`'s TSDoc says `ask` reads the current branch only where the push names no branch (it reads it for every push). Correct both.

The plan is canonical; this brief orients.

### Decisions the plan settles — do not re-derive them

**The rule takes each push call with its directory.** Replace `gitPushCalls` at the gate with `gitCallsWhere(command, (sub) => sub === 'push')` (`packages/domain/src/rules/main-checkout-write.ts`). It already places each call by `cd`, `pushd` and `-C`, and returns `{placed: true, dir, args}` or `{placed: false, args}`. `gitPushCalls` cannot do this: it returns bare argument lists and drops the placement. `pushesBriefBranch` takes the calls and a `currentBranchOf(dir)` reading, so the branch a no-refspec or `HEAD` push writes is read from that call's own directory (`dir: null` means the process's working directory). The gate entry only reads directories and the default branch and passes them in; the decision stays in the domain as arrow functions with factual TSDoc.

**An unplaced call that needs the branch refuses.** `cd "$wt" && git push` gives no directory the text can read. If it names no refspec, or names `HEAD`, refuse with a line asking for an explicit refspec. Do not guess the working directory. A brief run pushes the default branch, and naming it costs nothing.

**Value-taking options skip their value.** Skip the next word after `-o`, `--push-option`, `--repo`, `--receive-pack` and `--exec`. The inline `--opt=value` form stays one word, as today. Rejected: treating every `-`-prefixed word's successor as a value — `-u`, `-f`, `--force` and `--tags` take none, so that eats real operands.

**With no brief branch, only the default branch passes.** `wants` holds wherever `PLOT_BRIEF_ONLY=1`, no longer needing `PLOT_BRIEF_BRANCH`. Where `PLOT_BRIEF_BRANCH` is unset, `ask` reads the default branch (the `refs.defaultBranch` reading the role gate already uses, search `defaultBranch` near `gate.ts:1260`) and refuses any push whose destination is another branch, `--all` and `--mirror` included. A delete (`:<branch>`, `--delete`) and a `--tags` push write no claim and pass.

**Open question `[question-unread-default]`, answered by the plan's proposal: where the default branch cannot be read in a no-brief-branch run, refuse every push.** The run's only legitimate push is the default branch and an unread name cannot prove it. This differs from `onError: 'allow'` on the brief-branch arm; keep that arm's behaviour for a thrown read, and make the unread-default arm refuse explicitly. If the open question is unresolved in the plan when you start, implement the refusal and name it in the PR body.

**Rules carried over unchanged.** Absent is not false: an unreadable `currentBranch` (`''`) never equals the brief branch, but an unplaced call that needs it refuses rather than allowing. Read the exit code, not the emptiness. New code in `packages/domain` is arrow functions with factual TSDoc, no history in comments.

### Done when

The plan's `## Slices` test list is the specification. The assertions below exist because a naive implementation passes without them:

- `packages/domain/test/brief-push.test.ts`: `git -C /tmp/x push origin HEAD` with `/tmp/x` on the brief branch and the cwd on main refuses, and with `/tmp/x` on main allows. The existing test of this command passes today only because it hands `currentBranch` in directly; the new pair fails before the fix and proves the directory is read per call.
- Same file: `git push -o ci.skip origin` on the brief branch refuses (fails before the fix: `origin` reads as a refspec).
- Same file: with no brief branch, `git push origin bug/x` refuses, `git push origin main` allows, `git push origin --delete bug/x` allows.
- `packages/board/test/unit/brief-push-gate.test.ts`: `PLOT_BRIEF_ONLY=1`, `PLOT_BRIEF_BRANCH` unset, `git push -u origin bug/x` is refused (fails before the fix: `wants` answers false). `cd /wt && git push` with a `currentBranch` reading that answers the brief branch for `/wt` only is refused.
- Also assert: an unread default branch refuses (the open question's answer), and `--all`/`--mirror` refuse with no brief branch.

Plus: update `skills/plot-implement/SKILL.md` (around line 461) so it names the no-brief-branch rule, and add a changeset (description first, `bumps:` block last, package `plot` or `@plot-pm/board`; bump `plot-implement` as patch). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`.

If the slice touches a `.sh` file, `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base: remove shell elsewhere, or write the rule in the domain. The gate counts commands, not lines, and has no override. This slice should touch no `.sh`.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/brief-push.ts`, `packages/domain/test/brief-push.test.ts`, `packages/board/test/unit/brief-push-gate.test.ts`, the `brief-push` gate block in `packages/board/src/server/entry/gate.ts`, the `plot-implement` SKILL.md line and one changeset. It reads `gitCallsWhere` in `main-checkout-write.ts` and does not change it; if it needs a change there, report it first. Board impact: none. The `same-branch` placement LOW on `SKILL.md:357` stays on the issue — dispatch refuses `same-branch` plans (`impl-same-branch`).

If you find something the plan did not anticipate, report it rather than improvising outside scope.
