## Implementation brief — plot-runs-in-a-bitbucket-code-repository (slice: Fixes)

- **Plan (canonical):** `docs/plans/2026-12-02-plot-runs-in-a-bitbucket-code-repository.md` on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Branch:** `bug/fixes-from-the-bitbucket-run` (base: `main`)
- **Ends as:** one PR to `main`, or no PR where no finding is left (see Scope guard)
- **Review of the code:** per plan `Review: pr` — a pull request, reviewed before merge

This slice is last in the plan (`### Fixes`) and waits on `docs/bitbucket-person-run`, which is merged (#3857). Nothing waits on it.

### What to build

The slice fixes each failed step of the Bitbucket run record that no other plan owns. The run (Ralph Bänziger, 2026-12-03, Plot 2.40.0, `quatico/axsy-integrationlayer`) built one slice to a merged PR and recorded eight failed steps in the plan's Notes, section "Failed steps, for `bug/fixes-from-the-bitbucket-run`". Each fix needs a contract or unit test that fails before the fix.

**The Draft plan `the-fleet-reviews-a-bitbucket-pull-request` (branch `idea/the-fleet-reviews-a-bitbucket-pull-request`, file `docs/plans/2026-12-03-the-fleet-reviews-a-bitbucket-pull-request.md`) already claims this slice's findings.** Its Notes say it "replaces the slice `bug/fixes-from-the-bitbucket-run`". Its slices, read at dispatch, own these findings:

| Run finding | Owner |
|---|---|
| `plot/review` never starts: no Bitbucket PR row carries `base` (`plot-host.sh:2216`, `bitbucket-pr-listing.ts:297`, `fleet-scope.ts:135`) | `bug/bitbucket-pr-rows-carry-their-base` |
| Changeset gate in a repository with no `.changeset/` | `bug/a-repository-without-changesets-owes-none` |
| `jen` keychain, `Implement command`, `Brief command`, `Default branch job` missing from the guide | `docs/the-bitbucket-guide-names-its-keys` |
| `--status` after `--stop` reads `interrupted` | `bug/a-stopped-fleet-reads-as-stopped` |
| A merged slice reads `failed` and offers a restart | `bug/a-merged-slice-offers-no-restart` |
| `jen` 0.4.0 message, no-brief text, `parallel agents 3` label, `pr-reader.log` mode line | `bug/the-bitbucket-run-messages-name-the-repair` |

That plan's Notes also record two findings it leaves unsliced: `no PR yet` on the board one minute after PR #77 opened, and `plot/state` deleted by a PR merged with "close source branch".

### Decisions settled — do not re-derive them

**Do not fix a finding another plan owns.** A second fix for `base` or for the changeset gate collides with that plan's slice in `plot-host.sh`, `bitbucket-pr-listing.ts` and the corpus fixtures, which change on both sides in one commit. Measured: both readers drop `base` (0 of 77 rows carried it), so the fix is one change in two declared-duplicate places, and a half-fix fails `packages/domain/corpus/bitbucket-pr-listing.corpus.test.ts`.

**`no PR yet` is a listing-cadence reading, not a defect found.** `delivery-work-columns.ts:72` reads the PR listing; the run's index held PR #77 at its 15:35 write, eight minutes after the PR opened. Measured against the draft plan's check, a fix needs a faster listing read, which spends the Bitbucket request budget. The run spent 182 requests in its highest rolling hour against the 800 ceiling, so a budget argument exists, but a person decides it.

**`plot/state` deleted on merge is not Plot's defect on the evidence.** `state-sync.ts:197` calls `plot-host.sh pr-create` → `bb pr create`, which passes no `--close-branch`. The report does not record how PR #78 was merged. Reopen the finding only with that fact.

**Rules carried over unchanged.** Absent is not false: a missing `base` or a missing index row never means "no PR". A decision reads the index, and the index never says `pr: 'none'` (CLAUDE.md, *A Decision Reads The Index*). A duplicated shell and domain rule joins the corpus tier, and a corpus disagreement stops the branch — re-record fixtures with `corpus/record-bitbucket-pr-listing.mjs`, never edit them to pass.

### Done when

The plan's `<!-- tests: one failing-first test per fixed step -->` is the specification: each fix names one test that fails on `main` and passes on the branch. Lift two more assertions:

- **A finding the branch fixes names its failed step from the Notes.** Without that, a fix for "base" and a fix for a different reading look the same in review.
- **Before the first commit, re-read the draft plan's state.** Run `git fetch origin` and read `docs/plans/2026-12-03-the-fleet-reviews-a-bitbucket-pull-request.md` on `main` and on `origin/idea/the-fleet-reviews-a-bitbucket-pull-request`. A finding whose owning slice is merged or open is not yours. If no finding is left, write no code and report it (see Scope guard).

Plus: a changeset for a change under `packages/` or `skills/` (description first, `bumps:` block last, `plan:` line naming this plan). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. A change to a `.sh` file pays for its growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, so joining statements with `;` or `&&` is not a payment, and it has no override. Write any function you add as an arrow.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` on this branch's line in the plan. Do not edit the plan by hand and do not run `gh pr create`. Push the first real commit as soon as it exists. The opener refuses a branch with no commit its base lacks, which is the correct result where no finding is left.

### Scope guard

This branch owns only a finding in the table above that no slice of the draft plan owns, plus the two findings the draft leaves unsliced if a person decides them. It owns no file that those slices change: `skills/plot/scripts/plot-host.sh` (`bb_fold_mergeable_stream`), `packages/domain/src/adapters/host/bitbucket-pr-listing.ts`, `packages/domain/src/rules/agent-finding.ts`, `packages/domain/src/rules/gates.ts`, `skills/plot/scripts/plot-fleetctl.sh`, `docs/adoption-guide.md`.

In flight at dispatch: `idea/the-fleet-reviews-a-bitbucket-pull-request` (Draft plan, with worktree `idea-bitbucket-run-fixes`). No slice branch of it exists yet.

If you find something the plan did not anticipate, report it rather than improvising outside scope. **If every finding is owned elsewhere, stop and write a `PLOT-BLOCKED` marker naming this: the slice is a placeholder the draft plan replaces, and a person defers it in the plan.**
