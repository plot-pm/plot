## Implementation brief — the-fleet-reviews-a-bitbucket-pull-request (slice: Base)

- **Plan (canonical):** docs/plans/2026-12-03-the-fleet-reviews-a-bitbucket-pull-request.md on main
- **Approved:** 2026-12-03, jwloka, plan-PR #3858 merged
- **Branch:** `bug/bitbucket-pr-rows-carry-their-base` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (fleet review, `plot/review` status)

This is the plan's only slice. The sibling plan `a-bitbucket-run-reads-what-the-repository-has` shares no code, and its slices run in parallel. Nothing waits on this slice.

### What to build

On Bitbucket, fleetd never reviews or fixes a slice PR. Measured in the 2026-12-03 run: 0 of 77 rows in `bitbucket.json` carried `base`, so `fleetScopeRow` answered `base-unread` (`packages/domain/src/rules/fleet-scope.ts:135`) for every PR, and the review and fixer passes logged nothing. A person wrote the brief, reviewed and merged PR #77 by hand.

Both Bitbucket readers compute `base` through the row projection (`bitbucket-pr-row.ts:51`) and then drop it:

- Shell: `bb_fold_mergeable_stream` ends in `jq -c 'del(.base)'` (`skills/plot/scripts/plot-host.sh:2216`). `bb_fold_mergeable` needs `base` to fold `mergeable`, and the stream strips it afterwards.
- In-process: `project` in `packages/domain/src/adapters/host/bitbucket-pr-listing.ts:297` runs `const { base: _base, ...output } = folded;`.

Keep `base` on the stored row on both sides, so a Bitbucket row has the shape a GitHub row has (`github-pr-row.ts:49`). Then make the review pass (`readReviewPass`, `packages/fleet/src/shared/auto-review.ts`) and the fixer pass (`readFixerPass`, `packages/fleet/src/shared/auto-fixer.ts`) log one line per pass with the count of rows dropped as `base-unread`, so a missing field shows in `fleetd.log`.

The plan is canonical. This brief gives orientation only.

### Settled decisions — do not re-derive them

- **`base` stays on the stored row.** Do not add a second field or a read-time lookup. The GitHub row already carries `base`, and every consumer (`fleetScopeRow`, `mergeArm`) reads `row.base`.
- **Shell and in-process readers are a declared duplicate, and both change in this slice.** The corpus tests `packages/domain/corpus/bitbucket-pr-listing.corpus.test.ts` and `bitbucket-pr-listing-jenkins.corpus.test.ts` hold the pair. Re-record the fixtures with `node packages/domain/corpus/record-bitbucket-pr-listing.mjs`. **Never edit a fixture to make a test pass.** A disagreement between the two sides stops the branch: the failure message names both answers, and adjusting either side to match is the one forbidden move.
- **Log once per pass, not once per row.** One line carries the count. Log nothing when the count is 0.
- **Rules carried over:** the index never says no. A row without `base` stays `base-unread` (ask again), never in-scope by default. An absent `base` is not an empty `base`. `fleetScopeRow` is unchanged by this slice, and its existing tests stay green.

### Open questions — resolve them in the slice and state the answer in the commit message

- `[question-base-reason]` Did dropping `base` serve a reader that needs the field absent? `git log -S'del(.base)'` names `762022739` (Merge-tree reading, #2207), which added `base` for the mergeable fold only. The plan recommends: no other reader needs it absent. Grep the readers of Bitbucket rows (board, fleet, `plot-pr-index-lookup`, shell consumers) to confirm, then say so in the commit message.
- `[question-index-version]` Stored Bitbucket rows without `base` otherwise wait for the 24 h full read (`PR_FULL_READ_MS`). The plan recommends bumping `PR_INDEX_VERSION` (now 8, `packages/domain/src/entities/pr-index.ts:12`) so the next pass makes a full read. If you bump it, update every test and bundle that pins 8. A bump makes every shell consumer fall back to the host for one pass, so say that in the commit message. If the bump touches more than the constant and its pinned tests, report it rather than widen scope.

### Done when

The plan's `## Slices` entry for `Base` is the specification:

- The Bitbucket listing corpus tests pass against re-recorded fixtures with `base` on every row on both sides. Catches: one side keeping the strip.
- A contract test in `test/reconcile/` runs `plot-host.sh pr-list --rich` over a stubbed `bb` and asserts `base` is printed. Catches: the shell fold passing while the stream still strips. Extend `test/reconcile/bitbucket-mergeable.test.mjs` if it fits.
- `fleetScopeRow` answers in-scope for a Bitbucket slice row into the default branch. Catches: a row shape the rule still refuses.
- A review pass over a row with no `base` logs one `base-unread` line, and the fixer pass does the same. Catches: a silent drop.

Plus the repo gates. Add a changeset (description first, `bumps:` block last, package `plot`). Never edit versions by hand. Do not commit a rebuilt board bundle (`scripts/check-no-bundle-diff.sh`).

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

The slice edits `plot-host.sh`. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base. Here the change should remove or keep shell lines (delete the `jq` stage, or keep the line count equal). If it adds any, pay for them in the same change by removing shell elsewhere. The gate counts commands, not lines, so joining statements is not a payment.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `skills/plot/scripts/plot-host.sh` (`bb_fold_mergeable_stream` only)
- `packages/domain/src/adapters/host/bitbucket-pr-listing.ts`
- `packages/domain/corpus/` Bitbucket fixtures and their recorder output
- `packages/fleet/src/shared/auto-review.ts` and `auto-fixer.ts` (the log line)
- Tests for these, and one changeset

In flight elsewhere:

- `bug/a-failed-restart-keeps-its-branch`
- `bug/a-stopped-release-finish-leaves-a-record`
- `bug/auto-deliver-reads-commit-named-slices`
- `bug/the-write-probe-runs-with-the-loop-environment`
- The slices of `a-bitbucket-run-reads-what-the-repository-has` (changesets, guide, stop marker, merged restart, messages). The messages slice also edits `plot-host.sh`, in other functions (`jen` version text, skip line). Expect a textual merge only if both touch the same hunk.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
