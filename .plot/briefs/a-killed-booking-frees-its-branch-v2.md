## Implementation brief — a-killed-booking-frees-its-branch (slice: Stale booking)

- **Plan (canonical):** `docs/plans/2026-12-07-a-killed-booking-frees-its-branch.md` on `main`
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Branch:** `bug/a-killed-booking-frees-its-branch-v2` (base: `main`; `origin` holds no `sprint/plot-proves-axsy-unattended` branch, and the dispatch manifest names the base)
- **Ends as:** one PR to the base
- **Review of the code:** PR review per repo convention (`Review: pr`)

One slice, no slice above or below it, no `waits:` line. This is the second branch of the slice: PR #3974 on `bug/a-killed-booking-frees-its-branch` predated the panel's amendments and was closed unmerged. Do not reuse, rebase or push to that branch. Its tip is pinned at `refs/plot/reaped/bug/a-killed-booking-frees-its-branch/<sha>` on the operator's clone; cut `-v2` from the base and write the fix as the plan now states it.

### What to build

A booking killed before its `finally` (SIGKILL, or a board stop) leaves a worktree `.plot-brief-book-<slug>.<pid>` that holds branch `plot/brief-book-<slug>`. Every later booking for that slug runs `git worktree add -q --no-track -B <branch> <path> <start>` (`trees-git.ts:571-581`). Git refuses because another worktree holds the branch, and the booking throws `could not prepare a booking worktree` (`brief-book.ts:185`, `record-pr.ts:175`) until a person removes the worktree. Issue #2741 (the MEDIUM finding on PR #2740) is the observed failure. `record-pr.ts` has the same shape with `plot/record-pr-<slug>`. Ten booking cuts share it (the plan's Motivation lists them).

Build two pieces and wire them:

1. **`staleBookingTree`** in `packages/domain/src/rules/stale-booking.ts`: an arrow function with TSDoc. Inputs: the caller's own booking path, the booking branch, the worktree list (path, branch, `isMain` per entry) and an `alive(pid)` answer. Output: the path to remove, or `null`. The prefix is the caller's own path less its final `.<decimal>` segment. A worktree is stale only where it is not the main checkout, its short branch name equals the booking branch (`worktreesOf` strips to the short name, `trees-git.ts:221`), its path is the prefix, `.`, then a decimal pid of 1 or more with no leading zero, and that pid reads not alive. TSDoc names the one-pid-namespace assumption.
2. **`clearStaleBooking(ctx, tmpwt, bookbr)`** in `packages/board/src/server/entry/ladder.ts`: reads `Trees.list()`, asks `Processes.isAlive` per candidate pid, and acts on the path the rule names. It pins the tip, removes the worktree, deletes the branch, re-reads `Trees.list()` and logs only a confirmed removal.

Wiring: `cutBooking` (`ladder.ts:267`) runs the step in `'add'` mode before it cuts. The direct `addBranch` calls (`brief-book.ts:184`, `record-pr.ts:174`) and the `--branch` route of deliver, before its `resetBranch` (`deliver.ts:524`), run it first. `LadderContext` (`ladder.ts:37`) gains optional `processes`, `refs` and `pinnedTips`, defaulting to `processesShell` (`processes-shell.ts:119`), `refsGit` (`refs-git.ts:550`) and `pinnedTipsFile` (`pinned-tips-file.ts:68`). `release-finish.ts:343` changes its worktree name to `.plot-release-finish-<tag>.<pid>` so it has the common shape. Line numbers come from the plan, re-read at `41f5a90c2`: confirm each before you edit.

The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **Stale means a dead pid in the caller's own path prefix, and nothing else.** Age, an `occupied` state and a lock file are not the rule. `isAlive` answers `false` for a pid that is not a positive integer (`processes-shell.ts:124`), so the rule refuses `.0` itself and must not read that `false` as dead. Do not add a second signal.
- **An unknown keeps the tree.** A live pid, a failed liveness answer, a path with no pid suffix, a path outside the desk root, another prefix and the main checkout all answer `null`. Removing a tree on a failed read is the destructive error; a refusal costs one retry ("absent is not false").
- **Pin before delete, and no pin means no delete.** Resolve `refs/heads/<bookbr>` and pin it through `PinnedTips.pin` at `refs/plot/reaped/<bookbr>/<sha>` with a row in `.plot/state/reaped.tsv`, as `reap.ts:380-386` and `loose-delete-command.ts:116` do (`ports/pinned-tips.ts:13-15`). A tip that does not resolve, or a pin that does not land, removes nothing. The v1 brief said `removeWithBranch` and no pin; that was wrong. `removeWithBranch` always answers ok (`trees-git.ts:615-623`), so it hides a failed removal. Call `Trees.removeOnly(path)` then `Trees.deleteBranch(bookbr)`, which report failures (`trees-git.ts:625-629`). Add no port operation.
- **The removal discards the dead booking's uncommitted files, and that is safe.** Every booking re-derives its write from the plan file and its arguments, so the re-run writes the same content. The unpushed booking commit stays reachable through the pin. Do not extend the rule to a worktree whose content cannot be regenerated.
- **Log only a confirmed removal.** After the removal, re-read `Trees.list()`. If no worktree holds the branch, print `removed a leftover booking worktree <path> (pid <n> is gone); its tip is pinned at refs/plot/reaped/<bookbr>/<sha>`. If a worktree still holds it (a locked worktree) or the re-read fails, print no removal line.
- **A live or unremovable leftover refuses by name.** The refusal replaces `could not prepare a booking worktree at <tmpwt>` and names the leftover path, its pid, whether that pid is alive, and `git worktree remove --force <path> && git branch -D <bookbr>`. Two bookings for one slug at once keep today's behaviour: the second sees a live pid, removes nothing and refuses. A race over one dead leftover stays safe because git refuses `branch -D` on a branch another worktree holds.
- **A failed `Trees.list()` removes nothing.** The cut then runs and refuses as today.
- **The rule is pure, and the reads live in the ladder.** The rule takes readings as values and imports nothing but `zod` and types (layering rule; the purity gate counts it). `clearStaleBooking` is the caller that reads.
- **Two paths differ from the common shape, and the plan says how.** `state-cut.ts:133` takes its path from `plot-dispatch.sh:3036` (`.plot-start-<slug>.$$`): its pid is the dispatching shell's, which outlives the node process, so a live pid keeps the tree. `needs-design.ts:471` never cuts the plan's own branch (its PR and caller-checkout targets return before the cut). Neither needs an edit beyond what the shared step gives it.
- **Out of scope:** a booking in another pid namespace sharing the desk root, and the five LOW findings on #2741.

### Done when

The slice's `tests:` annotation in the plan is the specification. The plan has no separate `## Done when` list. Tests that fail before the fix:

- `test/reconcile/brief-book-entry.test.mjs`: with a worktree `.plot-brief-book-<slug>.<pid of an exited process>` holding `plot/brief-book-<slug>`, a booking exits 0, pushes the brief, leaves `refs/plot/reaped/plot/brief-book-<slug>/<sha>` and a `reaped.tsv` row, and the leftover path is gone. The same with `--branch`. Use a pid you spawned and reaped, so the answer is not a guess.
- `test/reconcile/record-pr.test.mjs`: the same for `plot/record-pr-<slug>`, with and without `--branch`.
- One entry test through another `cutBooking` caller (approve or story-status-move), and one through `deliver --branch`. Each proves the shared step runs where the plan says, not only in the two direct callers.
- Guard: a leftover whose pid is the test's own process keeps the tree, the booking exits 1, and the refusal names the leftover path and pid. Without it, a rule that removes every leftover passes the tests above.
- Guard: a locked leftover keeps the tree, prints no removal line and refuses by name. It catches a step that logs a removal it did not make.
- Guard: a failed pin removes nothing. It catches a step that deletes first and pins after.
- `packages/domain/test/stale-booking.test.ts`: a dead pid at the caller's prefix names the path; a live pid, a failed liveness answer, no pid suffix, pid 0, a leading-zero pid, another branch, another prefix, a path outside the desk root, the main checkout, and the release-finish shape with a tag containing dots each answer as the rule states. The failed-liveness case catches a rule that reads "not alive" as "dead". The dotted tag catches a prefix cut at the wrong dot.

Plus the repo's gates:

- Add a changeset: package `plot`, the description first, the `plan:` line and the `bumps:` block last. No skill bump is needed unless a `SKILL.md` changes.
- Update the `board/plot-brief-book.mjs` and `board/plot-record-pr.mjs` rows in `skills/plot/scripts/README.md` with one sentence on the leftover worktree and its pin.
- Write every new function as an arrow. Commit no generated bundle: `scripts/check-no-bundle-diff.sh` refuses it.
- Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.
- `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches no `.sh` file. The `release-finish.ts` rename is TypeScript. If a `.sh` file changes, remove an equal amount of shell elsewhere in the same change, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/stale-booking.ts` (new), `packages/domain/test/stale-booking.test.ts` (new), `packages/board/src/server/entry/ladder.ts`, `brief-book.ts`, `record-pr.ts`, the `deliver.ts` `--branch` route, `release-finish.ts` (its worktree name only), the reconcile tests above, one changeset and the two README rows. Do not edit the other callers (`approve.ts`, `verify.ts`, `story-status-move.ts`, `supersession.ts`, `needs-design.ts`, `state-cut.ts`): they gain the fix through `cutBooking`. Do not touch `plot-dispatch.sh`. `ladder.ts` is shared: check `git diff --stat origin/<base>` against it before the first push, and name any other branch in flight on it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
