## Implementation brief — plot-runs-in-a-bitbucket-code-repository (wave 1: Checks)

- **Plan (canonical):** `docs/plans/2026-12-02-plot-runs-in-a-bitbucket-code-repository.md` on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Branch:** `bug/bitbucket-checks-read-build-statuses` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan's `Review: pr`)

This is the first wave of five and nothing else of the plan runs beside it. `bug/auto-deliver-refuses-a-restricted-default-branch` (wave 2) and the guide slice wait on it. Branches of other plans that edit `plot-host.sh` were not checked at dispatch; `/plot-merge-queue` predicts a same-file collision.

### What to build

On Bitbucket with no readable Jenkins, every pull request row reads `checks: unknown` (#3732). `pr-list` sets it with a literal (`plot-host.sh:4760`, the `else` arm under `# Bitbucket without Jenkins`), and `pr-state` gets it from `bb_state_row` (`plot-host.sh:2224`), which asks Jenkins only when `--with-checks` is set and `CI` is `jenkins`. Measured 2026-12-01 in `quatico/axsy-integrationlayer`: every row unknown, and `plot/main success was not written (unaskable)` for PR #53, so its `.plot/state/default-branch.json` reads `head: unknown` and the merge arm has nothing to act on.

Build one reading: for an OPEN row's head commit, read `GET /repositories/{ws}/{repo}/commit/<sha>/statuses` and fold the build statuses into the row's `checks` word. `pr-review` already makes this read for `plot/review` (`plot-host.sh:4172`, through `_bb_paged_walk` with `?sort=-created_on&pagelen=50`); reuse the walk and its failure rule rather than writing a second pager.

Put the fold in the domain and ask it through the bundle, as the Jenkins overlay does: `rules/jenkins-pr-checks.ts` (`rowsToBind`, `bindChecks`, `SHA_LOOKUPS_PER_PASS = 5`) is the shape, and `board/plot-jenkins-pr-checks.mjs` (built from `packages/board/src/server/entry/jenkins-pr-checks.ts`, verbs `rows`, `bind`, `state`, `review`) is the seam the shell calls. A new rule and a new verb are the expected change. New functions are arrows.

### Decisions the plan settles — do not re-derive them

**The Jenkins repository is the measured case, and "no Jenkins CI" is not "no `CI` key".** `axsy-integrationlayer` declares `CI: jenkins` and has no Jenkins credential (`Jenkins reads stay on the shell: no Jenkins credential`). Today `jen_status != ok` marks every row `unknown`. If the statuses read runs only where `CI` is absent, the run in that repository still reads `unknown` on every row and the slice fixes nothing it was cut for. The plan's rule: Jenkins where `CI: jenkins` is declared and answered `ok`; build statuses otherwise, including Jenkins declared and unreadable. `[question-checks-source]` in the plan is still open; close it in the plan in this branch (the recommended answer is the rule above), and do not leave it to a reviewer. A declared `CI: jenkins` with no instance still exits 3 as `jenkins_no_instance` does today; do not change that.

**The statuses read cannot use the branch-colour path.** A Jenkins colour is per branch and carries no commit, which is why `rowsToBind` exists. Commit statuses are per commit, so the answer is bound to the head by construction and `checksSha` is the head sha. Every OPEN row needs the lookup (there is no colour to settle it), so the cap bites on all of them. Reuse `SHA_LOOKUPS_PER_PASS` and the rotation `rowsToBind` uses (rows whose stored `checksSha` is not their current head go first, most recently updated first) by writing a sibling rule or generalising the colour test; do not copy the 5 into a second constant. Raising the cap is out: the measured tick spent 1112 requests an hour against `bb`'s 800 ceiling, and each lookup is one more charged request.

**Settled rows are not asked.** A MERGED or DECLINED row spends no slot (the Jenkins arm filters them out before binding; follow it).

**The fold, per context, newest wins.** A commit carries a history of statuses per `key`; read the newest of each key, not all of them. Then: any `FAILED` is `failing`; else any `INPROGRESS` is `pending`; else every `SUCCESSFUL` is `green`. A commit with no status reads `unknown`, never `none` and never `green` (the plan's test says so: a row with no status reads unknown). `STOPPED` is the one word the plan lists without a target. `bindChecks` reads Jenkins `ABORTED` as `unknown` because the row's `checks` word has no `cancelled`; a stopped build is a person's act and no verdict. The recommendation is `unknown` for `STOPPED` by that precedent. Pick one, test it, and record it in the plan's Notes.

**`plot/review` is not a check.** The review status (context `plot/review`) is on the same commit, written by `plot-bitbucket-commit-status.mjs`. If it folds in, a pending review reads as a pending build and a succeeded review reads as green CI. Exclude that context by name and test it with a head whose only status is `plot/review` (it reads `unknown`) and a head with a failing build next to a successful `plot/review` (it reads `failing`). A naive fold passes every other test without this one.

**Failure keeps the Jenkins arm's words.** A row past the cap reads `unknown` with `checksLookup: skipped`; a lookup that was named and then failed reads `unknown` with `checksLookup: broken`. Neither is `none`. A failed read is never `green` and never an empty list: `_bb_paged_walk` already refuses to hand back a partial page as complete (#2484), so treat its non-zero exit as `broken`.

**Rules carried over unchanged.** Absent is not false. Read the exit code, not the emptiness. `failing_checks` carries the failing context's name (the Jenkins arm carries the job); keep the key present on every row, as both arms emit it today. Do not add a field to the PR index for "which source answered" without reading `PR_INDEX_VERSION` and its consumers first; the plan asks only that the board name the source, so if that needs a stored field, stop and report it.

### Done when

The plan's slice line is the specification: `pr-list` and `pr-state --with-checks` fold build statuses into `green`, `failing`, `pending`, capped per pass like the Jenkins overlay, with a contract test over a stubbed `bb` answer for each state, a row with no status reading `unknown`, and the cap holding over 50 open rows. Lift these assertions, because a naive patch passes without them:

- One contract test per state (`SUCCESSFUL`, `FAILED`, `INPROGRESS`, `STOPPED`) asserts the row's `checks`, `checksSha` and `failing_checks`. Without the `FAILED` case asserting the context name, a fold that returns `failing` and an empty list passes.
- With 50 open rows and every one asked, the stub records at most `SHA_LOOKUPS_PER_PASS` status requests, and the other 45 rows read `unknown` with `checksLookup: skipped`. Without it, a fold that asks every row passes in a stub that has no rate limit.
- A repository with `CI: jenkins` and an unreadable Jenkins reads statuses. A repository with `CI: jenkins` and a readable Jenkins reads Jenkins, and the stub records zero status requests. Without both, the source rule is untested.
- A newer `SUCCESSFUL` of a context after an older `FAILED` of the same key reads `green`. Without it, the fold reads history instead of the current state.
- The `plot/review` cases above.
- A status read that fails mid-walk reads `unknown` with `checksLookup: broken`, and the op still exits 0 (one dead read must not blank the whole list; the Jenkins arm's header explains why).
- The domain rule has a unit test; the contract test lives beside `test/reconcile/bitbucket-mergeable.test.mjs` and uses its stub shape.

Plus the repo's gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches `plot-host.sh`, so any added shell is paid for in the same change: write the fold in the domain and ask it through the bundle, and remove shell elsewhere if the call site still grows. The gate counts commands, not lines, and has no override. Generated bundles carry no diff in the PR (`scripts/check-no-bundle-diff.sh`); run `pnpm build:board` to test and restore the generated paths before the push. Add a changeset: description first, the `bumps:` block last, package `plot`, `plan: docs/plans/2026-12-02-plot-runs-in-a-bitbucket-code-repository.md`, skill `plot: patch`.

### Bookkeeping

Open the PR through the controller once a first real commit exists: `skills/plot/scripts/plot-open-pr.sh` (or `--draft` while it moves). Do not run `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section. Push the first real commit as soon as it exists.

### Scope guard

This branch owns the Bitbucket `pr-list` and `pr-state` check arms of `skills/plot/scripts/plot-host.sh`, `bb_state_row`, `skills/plot/scripts/board/plot-jenkins-pr-checks.mjs`'s source (`packages/board/src/server/entry/jenkins-pr-checks.ts`), the new rule under `packages/domain/src/rules/`, its tests, the contract test, the plan's `[question-checks-source]` entry and Notes, and the changeset.

Not in this branch: the auto-deliver refusal, the adoption guide, the access-token plan (`the-bitbucket-client-sends-an-access-token`), the `plot/review` writer, and any change to the budget gate. The `plot-host.sh` README row needs no edit unless the op's documented output changes; if it does, change that row only.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
