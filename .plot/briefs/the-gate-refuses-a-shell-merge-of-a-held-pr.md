## Implementation brief — a-person-holds-a-pr-until-a-person-lifts-it (slice: The gate refuses a shell merge of a held PR)

- **Plan (canonical):** docs/plans/2026-12-06-a-person-holds-a-pr-until-a-person-lifts-it.md on main
- **Approved:** 2026-12-06, jwloka, plan-PR #3947 merged
- **Branch:** `bug/the-gate-refuses-a-shell-merge-of-a-held-pr` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`plot/review` status on the PR head)

This is the last slice of the plan. The four slices above it have merged: #3949 (record), #3957 (every merge refuses), #3959 (loop), #3962 (board routes and controls). Nothing waits on this slice.

### What to build

Today a held PR refuses every merge that goes through Plot code (`mergeArm`, `mergeAt`, `plot-ask.mjs merge`, the board). It does not refuse a merge that an agent session types in a shell. `gh pr merge 3940 --match-head-commit <sha>` and `plot-host.sh pr-merge 3940 --match-head <sha>` pass the controller gate today, because the gate only refuses an UNPINNED merge. The hold record at `.plot/state/pr-hold/<pr>.json` exists, and the gate does not read it.

Make the controller gate read the PR number out of a merge command, read that PR's hold record, and refuse `person-hold` (or `pr-hold-unreadable`) naming `by`, `since` and the reason. The same call for an unheld PR passes as before.

Build it from parts that exist on `main`:

- `mergeCalls(command)` in `packages/domain/src/rules/controller-gate.ts` reads which merge programs a command runs, and `mergeCall` (private, same file) already finds the words from the program on. It returns programs and no targets. Add a rule beside it that returns the PR number each merge names. Read `gh pr merge <n>` and `plot-host.sh pr-merge <n>`, skipping flags and `--flag=value` forms (`PIN_FLAG` and `isFlag` show the pattern). Keep it a pure function with a table test in `packages/domain/test/controller-gate.test.ts`.
- `prPersonHold(pr, reading)` (`rules/pr-hold-person.ts`) decides. Do not re-decide any part of it.
- `prHoldPersonFile(home)` / `prHoldPersonIn(answer)` (`packages/board/src/server/state-home.ts`) read the record. The gate entry is `controllerGateOf` in `packages/board/src/server/entry/gate.ts`, and `ControllerReadings` is its injected world. Add the hold reading there, so `packages/board/test/unit/controller-gate-readings.test.ts` can replace it.
- The refusal text goes beside `unpinnedMergeRefusal` in `controller-gate.ts`. It names the PR, `by`, `since` and the reason, and says that only a person's lift ends the hold and names `plot-ask.mjs pr-hold-lift <pr>`.

### Decisions the plan settles — do not re-derive them

**The refusal comes before the linked-worktree return.** `controllerGateArm` answers `worker-own-call` for a call in a linked worktree, and `controllerGateOf` returns `null` on that arm. A desk agent is exactly the caller the plan names ("an agent session that passes the head pin still cannot merge a held PR"). A check placed after `if (arm === 'allow' || arm === 'worker-own-call') return null` never fires for it. Place the hold check where `writesReviewStatus` and the final HTTP refusals sit: before git is read for the arm, and before the desk return. A test with `where` answering a linked worktree must refuse.

**The record is read from the common git dir.** The record lives under the state home that `release-hold-person.json` uses, which is shared by every worktree of the clone. A desk's cwd is a linked worktree, so reading `<cwd>/.plot/state/` finds nothing and fails open. Resolve the home through the same `StateHomeAnswer` the board uses, and test a read from a linked worktree.

**Fail closed where the file exists and does not read.** `prPersonHold` already answers `pr-hold-unreadable` for that. Pass it through unchanged. A missing file holds nothing. A read that fails (`failed`) is a different case from both. A merge cannot be undone and `ControllerReadings` already refuses where git cannot be read for a guarded call (`refuse-unread`). Treat a failed hold read the same way: refuse, name that the hold could not be read, and do not allow. Note the choice in the PR.

**Both programs, one rule.** `gh pr merge` and `plot-host.sh pr-merge` take their number from the same position, and `mergeCall` already tells them apart. One extraction rule serves both; do not write two.

**`mayRunController` already names these commands.** The words `merge` and `pr-merge` pass the prefilter, so the gate's `wants` and the `named` fact need no change. A change to the prefilter is out of scope.

**The rules this repo keeps re-learning:**

- Absent is not false. A command with no readable number (`gh pr merge` with no argument, a branch name, a URL) gives the gate no PR to look up. The plan names only the number form. Do not guess a number. Handle the URL form `…/pull/<n>` only if it is a few lines in the same function; for the rest, say in the PR body what the gate cannot read, so a person decides. Do not widen scope to resolve a branch to a PR through the host.
- The index never says no. This gate reads the record and no PR index row.
- Read the exit code, not the emptiness. The gate exits 2 on a refusal (`EXIT.refuse`).
- A new function you write is an arrow function. Leave neighbouring declarations as they are.
- A TSDoc block states what an export does, takes, returns and how it fails. Put the reasoning above in the commit message.

### Done when

The plan's tests for this slice are the specification:

- `packages/domain/test/controller-gate.test.ts`: `gh pr merge 3940 --match-head-commit <sha>` with a hold record for 3940 refuses `person-hold`; the same call for an unheld PR passes; `plot-host.sh pr-merge 3940 --match-head <sha>` refuses the same way.

Add what a naive implementation passes without:

- A linked-worktree reading (`linked: true`) with a held PR still refuses. It catches a check placed after the `worker-own-call` return.
- A hold record in the common dir with cwd inside a linked worktree refuses. It catches a read of `<cwd>/.plot/state`.
- An unreadable record (`pr-hold-unreadable`) refuses, and a lifted record (`act: lift`) passes. They catch an `exists` test in place of `prPersonHold`.
- A merge of PR 12 passes while PR 3940 is held. It catches a gate that refuses every merge once any record exists.
- A segment list `gh pr merge 3940 --match-head-commit <sha> && gh pr merge 12 --match-head-commit <sha>` refuses on the first. It catches a reader that looks only at the first merge or the last.
- `gh pr view 3940` and `git commit -m "gh pr merge 3940"` pass. They catch a reader that skips `isReadSegment` and the message-sink blanking.

Plus these gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite. Do not commit `skills/plot/scripts/board/plot-gate.mjs` or any other generated bundle; `scripts/check-no-bundle-diff.sh` refuses it. Run `pnpm build:board` only to test locally, then restore the generated paths.

This slice edits TypeScript only. If it touches a `.sh` file, `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base: pay for growth in the same change by removing shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines; joining statements with `;` or `&&` is no payment.

The plan's Docs section assigns to this slice (as the last one) any of these that earlier slices left undone: the `CLAUDE.md` paragraph "A person's hold of a PR reads no index row, and only a person writes it", the `pr-hold` and `pr-hold-lift` addition to "The Master Agent Uses The Controllers", the `skills/plot/scripts/README.md` row for `board/plot-ask.mjs`, and the changeset with its `plan:` line. Check which exist on `main` (`git grep`), write the missing ones, and state in the PR which ones you found done. The paragraph must also say that the controller gate refuses a shell `gh pr merge <n>` and `plot-host.sh pr-merge <n>` for a held PR, from any worktree. After a `CLAUDE.md` edit, run `./scripts/check-agents-md.sh --write` to regenerate `AGENTS.md`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work still moves). It records `→ #<number>` in the plan. Never edit the plan by hand, and do not run `gh pr create`. Push the first real commit as soon as it exists. A person may hold this PR: if `.plot/state/pr-hold/<pr>.json` reads `hold`, no merge of it is yours to make.

### Scope guard

This branch owns `packages/domain/src/rules/controller-gate.ts`, `packages/domain/test/controller-gate.test.ts`, `packages/board/src/server/entry/gate.ts`, `packages/board/test/unit/controller-gate-readings.test.ts`, the Docs files named above, and `test/reconcile/controller-gate.test.mjs` only where a shell-level case is needed.

The four earlier slices have merged, so no other branch of this plan is in flight. The last change to `controller-gate.ts` before dispatch is `fa94220b1` (#3962), which added the `pr-hold` routes to the gate. The board routes, `prHoldAction` and the loop were done in #3962 and #3959; do not edit them.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
