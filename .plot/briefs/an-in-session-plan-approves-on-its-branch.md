## Implementation brief — an-in-session-plan-approves-on-its-branch

- **Plan (canonical):** `docs/plans/2026-12-01-an-in-session-plan-approves-on-its-branch.md` on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3824 merged
- **Branch:** `bug/an-in-session-plan-approves-on-its-branch` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review, `Auto-review` on)

This is the plan's only slice. Nothing waits on it and it waits on nothing.

### What to build

`plot-approve.sh --who <handle> <slug>` refuses an in-session plan with `Impl: same branch` when the plan exists only on its work branch (issue #2528). The refusal reads `<plan> is not present in <repo>/.worktrees/.plot-approve-<slug>.<pid>`, and `--dry-run` passes, so only the real run fails. The cause is in `packages/board/src/server/entry/approve.ts`, measured at `0376feba4`:

- `:936` sets `sameBranch = !inSession && impl === 'same-branch'`, which is false for every in-session plan.
- `:1309` books in the caller's checkout only when `sameBranch` holds. Otherwise `:1328` calls `bookApproval` (`:1416`), which cuts its worktree from `origin/<main>`, where the plan does not exist.
- `applyLocalWrites` then throws `Refused("<rel> is not present in <root>")`.

Add a second reading, `bookHere`, next to `sameBranch`: true when `impl === 'same-branch'` and the checkout holds the plan, whatever the channel. Change the booking arm at `:1309` to take `bookHere`. Leave every other use of `sameBranch` (the merge skip, the channel word) unchanged, so the diff touches only the booking arm and the dry-run output. For an in-session plan the arm commits in `ctx.repoRoot` as it does today (`stageApproval`, `commitStaged`) and pushes nothing. The tracker link is the plan file, because no plan PR exists: `pr.url || #${pr.number}` cannot be used where `pr` is empty. Read what `pr` holds on the in-session path before you reuse that line.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

- **Add `bookHere`, do not rename `sameBranch`.** A rename widens the diff over the merge skip and the channel word, which are correct today. The plan's question `[question-home-name]` recommends the second variable.
- **The channel word stays `in-session`** on the `Approved:` record (`:1274-1280`). The home changes where the record is written, not what it says (`[question-channel-word]`). Do not emit `plan-PR #N reviewed` for this arm: no PR exists.
- **A plan that `origin/<main>` holds keeps its home.** The arm at `:944-953` reads an in-session plan the default branch holds and sets `sameBranch = false`. That plan books on the default branch as today. `bookHere` must be false there, or the existing in-session test breaks.
- **Plan absent from both the checkout and `origin/<main>`: refuse before any write**, in the dry-run too, naming the branch to check out (`[question-plan-absent]`). Never fall through to `bookApproval`, which is the path that produced the misleading `is not present in .worktrees/.plot-approve-…` message.
- **`--dry-run` prints the booking home.** `:1214` is the dry-run branch. A run that would book on the work branch says so; a run that would refuse refuses there as well. The dry-run passing while the real run refused is the defect's signature, so the two paths must read the same `bookHere`.
- **Rules carried over:** a refusal leaves the plan byte-identical (`applyLocalWrites` guarantees it; do not weaken it). Read exit codes, not output emptiness. Absent is not false: a plan the checkout cannot read is a refusal, not `bookHere = false`.

### Done when

The plan's slice test is the specification: an approve-entry test where an in-session `Impl: same branch` plan exists only on its work branch must show all of:

1. the run exits 0;
2. the plan reads Approved with an in-session record, in a commit on that branch (`git log` on the work branch, not a dirty tree);
3. `origin/main` is untouched (same sha before and after);
4. no booking worktree is created (nothing under `.worktrees/.plot-approve-*`, which catches an implementation that books through `bookApproval` and then copies back);
5. the dry-run names the work branch as the booking home;
6. an in-session plan read from `origin/main` still books on the default branch, which catches a `bookHere` that is true too widely.

Add a seventh case for the absent-everywhere refusal: it exits non-zero, writes nothing and names the branch, in dry-run and real run alike.

Put the tests beside `test/reconcile/approve-in-session.test.mjs` and `approve-entry.test.mjs`, and reuse `approve-sandbox.mjs`.

Plus: the repo gates. Add a changeset, description first and the `bumps:` block last (`plot-approve` patch; package `plot`), and run `./scripts/check-changeset-packages.sh`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e` locally. This slice edits no `.sh` file, so `scripts/check-shell-lines.sh` needs no payment; if you touch one, pay for growth in the same change. `approve.ts` is bundled, so run `pnpm build:board` to test but never commit a generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists.

### Scope guard

Owned: `packages/board/src/server/entry/approve.ts`, its tests under `test/reconcile/approve-*.test.mjs`, one changeset, and `skills/plot-approve/` prose only if its text contradicts the new behaviour (it documents same-branch records on the work branch already). Branches in flight on origin at dispatch: `bug/bitbucket-checks-read-build-statuses`, `bug/the-bitbucket-api-budget-reads-an-estimate`, `feature/a-fleet-reads-plans-from-a-planning-clone`, `fix/board-free-desks-unknown`, three `bug/main-repair-*`. None of their slices names `approve.ts`; verify with `git diff origin/main...origin/<branch> --stat` before you touch the file, and report an overlap rather than resolve it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
