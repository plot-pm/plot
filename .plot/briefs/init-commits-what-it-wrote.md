## Implementation brief — init-commits-what-it-wrote (slice: Adoption commit)

- **Plan (canonical):** `docs/plans/2026-12-31-init-commits-what-it-wrote.md` on `main`
- **Approved:** 2026-12-31, Jan Wloka, plan PR #4459 merged
- **Issue:** #4416
- **Branch:** `bug/init-commits-what-it-wrote` (base: `main`)
- **Ends as:** one PR to `main`, opened with `plot-open-pr.sh`
- **Review of the code:** the PR's `plot/review` status; a person merges

This is the first of two slices. `bug/the-init-eval-reads-a-clean-tree` waits for this one: it reads the `committed` list that this slice's command prints.

### What to build

`/plot-init` leaves every file it writes uncommitted. The path eval ran the init case three times on 2026-12-24, and each time `git status` showed `M .gitignore`, `M CLAUDE.md` and three untracked skeleton files. The next step, `/plot-idea`, then commits those files with the plan. Build three things:

1. **The snapshot** (`[decision-a-snapshot-before-the-first-write]`). Before the first adoption write, read `git status --porcelain=v1 -z --untracked-files=all` and the `git hash-object` of the work-tree content of each listed path (no hash for a listed path that is deleted). Store the reading, the hashes and `head` (the commit `HEAD` names, or `null` in a repository with no commit) in `.plot/state/adoption.json`. A dry run and a refusal store nothing.
2. **`node plot-adopt.mjs commit [--dry-run] [--expect <listId>]`** (`[decision-the-commit-takes-the-difference]`, `[decision-the-commit-refuses-by-name]`). It reads the record and the status now, and sorts the paths:
   - `committed`: new or changed now, and absent from the snapshot.
   - `left` with reason `dirty-before`: listed in the snapshot, and the content now differs from the stored hash, or the path was deleted.
   - Neither list: listed in the snapshot with content equal to the stored hash.

   It stages the `committed` paths and runs `git commit -- <paths>`. It prints one JSON line `{committed, sha, branch, left, listId}`, where `listId` is the SHA-256 of the sorted `committed` list. `--dry-run` applies every refusal, prints the same line with no `sha`, and commits nothing.
3. **The skill step** (`[decision-one-commit-on-a-yes]`) in `skills/plot-init/SKILL.md`, after step 5's verify and before step 6's board offer:
   - Run `commit --dry-run`. On a refusal (`nothing-to-commit` included), ask no question: the summary names the refusal and each `left` path with `git add <path> && git commit`, and init goes on to step 6.
   - Otherwise ask once, *Commit these files Plot wrote?* (default yes), and show the `committed` list.
   - On a yes, run `commit --expect <listId>`. The subject is `chore: adopt Plot` for conventional commits (step 2's answer), else `Adopt Plot`. Nothing is pushed.
   - Step 3 copies `.plot/templates/plan.md` only where it is absent, and adapts only a copy made in this run.
   - Update the Model Guidance table for the new step.

The plan is canonical; this brief orients.

### Decisions the plan settles — do not re-derive them

**One snapshot, not a list per writer.** Four places write during init: `plot-write-config.sh`, the step 3 prose (`.gitkeep` files, template copy), the step 4 prose (`docs/plans/README.md`, the plugin block in `.claude/settings.json`, hub notes) and `plot-install-hooks.sh`. The first plan draft had each writer record its paths. The second review (on `65eadec`) found that the step 4 prose writes files that no writer records. The difference from one snapshot catches every writer, also one that a later change adds. Do not add a path list that writers fill in.

**The hash decides `left`, not the status listing.** The third review (on `5c1fae1`) found that without the hash, every file dirty before init went to `left`, including unrelated work such as an edited `src/foo.ts`. The summary would then tell the person to commit it. The Done-when case for `src/foo.ts` catches a version without the hash.

**An ignored path is in neither list.** It appears in neither status reading, so it is never staged and cannot stop the commit. Do not add `.gitignore` handling.

**`git commit -- <paths>`, never `git add -A`.** Changes the person staged elsewhere stay staged and out of the commit. A naive `git add -A` commits the person's edit in `CLAUDE.md`, and the first Done-when case catches that.

**`nothing-to-commit` wherever `committed` is empty.** Never run `git commit` with no paths: that commits the person's staged changes.

**The refusals, by name:** `unattended` (under `PLOT_UNATTENDED=1`, before any read), `no-record`, `head-moved` (`HEAD` differs from the record, or the record holds `head: null` and `HEAD` now names a commit), `nothing-to-commit`, `list-changed` and `commit-failed` (with git's first error line). A refusal commits nothing and leaves every file where it is. In a repository with no commit where `HEAD` still names nothing, `git commit` makes the first commit.

**Nothing is pushed.** The default branch may be protected (`[question-push]`).

**Correction from the plan's fifth review (LOW, F15 on `7137c8b`), folded into this brief:** the plan says that on `list-changed` the summary names the paths that differ, but `listId` is a hash, and the command cannot get the shown list back from it. Fix: the `list-changed` refusal prints the current `committed` list in its JSON line. The skill compares it with the dry run's list and names the paths that differ in the summary. The Done-when line "refuses `list-changed`, commits nothing, and names that path" means that the refusal prints the current list and the skill names the difference.

### Where the code goes

- **Take the snapshot in the `plot-adopt.mjs` entry** (`packages/board/src/server/entry/adopt.ts`), after `decide()` passes and before `createFiles` (`adopt.ts:334`). That point is the first write of the whole run. The bundle's refusal returns before it, and `request.dryRun` skips it. `plot-write-config.sh` runs the bundle before it appends to the hub doc and `.gitignore`, so the snapshot still comes before every write. This keeps the decision ("before the first write; a dry run and a refusal store nothing") and adds no shell line. `scripts/check-shell-lines.sh` refuses a PR that grows the shell under `skills/`, and joining statements with `;` is not a payment.
- **Reach git through an adapter, not through a new `spawn` in `adopt.ts`.** *One place reaches a process* (`ci.yml:1427`) is a ratchet at `allowed=6`. Look at `packages/domain/src/adapters/trees/trees-git.ts` and `adapters/processes/` for an existing status read, and add the status, `hash-object` and commit operations behind a port. The rule that sorts paths into `committed`, `left` and neither is a pure function of two readings and the stored hashes. Put it in `packages/domain/src/rules/` as an arrow function with unit tests, per the layering rule.
- **Find `.plot/state/` through the state home** (`adapters/state-home/state-home-git.ts`), the way other records do.
- `skills/plot/scripts/README.md`: update the `board/plot-adopt.mjs` row (`:105`) for the `commit` subcommand.
- A changeset (`'plot': patch`; `bumps:` `plot-init: minor` for the new step), with the description first and `plan: docs/plans/2026-12-31-init-commits-what-it-wrote.md` in the block.

### Done when

The plan's `## Done when`, *Adoption commit* part, is the specification. These items exist because a naive implementation passes without them:

- `CLAUDE.md` with an uncommitted edit before init is in `left`, and the edit stays uncommitted. This catches `git add -A`.
- `src/foo.ts`, dirty before the snapshot and not changed after it, is in neither list and is not named. This catches a `left` without the hash.
- An edited `.claude/settings.json` that a writer merges into after the snapshot is in `left`. A `docs/plans/README.md` written after it is in `committed`. No writer names either path to the command. This catches a per-writer list.
- Where `.gitignore` ignores `.claude/`, a new `.claude/settings.json` is in neither list, and the other paths are committed.
- Only `left` paths plus an unrelated staged file give `nothing-to-commit`, run no `git commit`, and the staged file stays staged.
- A repository with no commit stores `head: null` and gets its first commit. A commit made there after the snapshot refuses `head-moved`.
- A path written between the dry run and `commit --expect` refuses `list-changed`, prints the current list, and commits nothing.
- `PLOT_UNATTENDED=1` refuses `unattended` before any read. A commit hook that exits 1 gives `commit-failed` with its first line.

Put the scratch-repository tests in `test/reconcile/` beside `init.test.ts`. Remove each temp directory by the exact name `mkdtempSync` returned.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. Wrap a contract or board run as `scripts/owned-run.sh bash -c '<cmd>'`. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Commit no generated bundle: `scripts/check-no-bundle-diff.sh` refuses it.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`. It records `→ #<number>` in the plan. Never edit the plan by hand, and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/board/src/server/entry/adopt.ts`
- a new domain rule and its tests
- the git operations it needs behind an adapter
- `skills/plot-init/SKILL.md` (steps 3 and 5, Model Guidance)
- the `plot-adopt.mjs` row in `skills/plot/scripts/README.md`
- new tests under `test/reconcile/`
- one changeset

It does not touch `evals/path/`: the grader, the persona and `evals/path/README.md` belong to `bug/the-init-eval-reads-a-clean-tree`. It does not change `createFiles`, the adoption rule's file list or `plot-install-hooks.sh`.

The other branches in flight in sprint `holds-and-releases-run-clean` are the reconcile-scan slices, `bug/the-index-lookup-is-one-join` (#4458) and `bug/open-issues-are-read-in-one-list`. They change `skills/plot/scripts/plot-reconcile-scan.sh` and `plot-host.sh`, and this branch shares no file with them.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
