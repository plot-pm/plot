## Implementation brief — the-pending-re-ask-costs-one-call-per-interval

- **Plan (canonical):** `docs/plans/2026-12-07-the-pending-re-ask-costs-one-call-per-interval.md` on `main`
- **Approved:** 2026-12-07, jwloka, plan-PR #3969 merged
- **Branch:** `bug/the-pending-re-ask-costs-one-call-per-interval` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

One slice, no wave above or below it. Issue #2605, sprint `plot-proves-axsy-unattended`.

### What to build

fleetd's PR pass re-asks pending, failing and `none` PRs with one `pr-list --state open --rich` call. That call answers every open PR, but `pr-refresh.ts:1616-1622` stamps `prReaskAt` and `:1636-1638` folds only the numbers in `askable`. PRs that went pending at different times keep separate 5-minute schedules. Measured on `origin/main` at `4058e7148`, 2026-12-07: two spent PRs cost two listings per 5 minutes, and five or more add about one listing to every PR pass. A Bitbucket run counts requests against a smaller window than GitHub's, so an uncounted listing per delta spends it.

Add the rule `pendingReaskNumbers` in `packages/domain/src/rules/pending-reask.ts` (arrow function, TSDoc stating inputs, return and failure, no history; export it from `packages/domain/src/index.ts`). It takes the pending numbers, the streak per number, the last re-ask time per number and `now`. It answers the empty list where no number is due by today's test (`streak < PR_PENDING_REASK_LIMIT` or `now - lastReaskAt >= PR_PENDING_REASK_SLOW_MS`), and every pending number where at least one is. Move `PR_PENDING_REASK_LIMIT` (5) and `PR_PENDING_REASK_SLOW_MS` (300 000) into that file. Replace the `askable` filter in `pr-refresh.ts` with the rule. Everything downstream of `askable` (the stamp, `boundShasFor`, `stillPending`, the fold) then works on the rule's answer and needs no other change. The streak update stays per number. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**One schedule, not a per-number stamp that follows the fold.** The listing answers every open PR at no extra cost, so the fix folds and stamps every pending number from that one answer. Stamping only what the filter selected is the defect. Do not fix it with a second listing, a per-number call or a cache of the listing.

**The fast path keeps today's cost.** A number under its streak limit still fires the pass on every delta. That cost ends after 5 answers without progress, and the plan accepts it. Do not change the limit or the fast test.

**The bound is a consequence of the stamp.** Once every pending number has spent its streak, a fire stamps all of them at one time, so the next fire is at least `PR_PENDING_REASK_SLOW_MS` later. No new timer, no new state field.

**Open question `[question-failing-end]` stays open.** With one shared schedule a `failing` row costs one call per 5 minutes in total. This slice adds no end point for it, and adds no `PR_FULL_READ_MS` cutoff. Do not re-add the `Checks wait` cutoff that #2586 removed: it answered "is this branch old", not "are its checks still running" (#2560).

**Rules carried over unchanged:** a refused or partial re-ask answer is no answer, and the stored rows carry forward (the existing `reasked.answer === 'answered'` guard and the `catch`); the index never says no; `pr-refresh.ts` is the one writer of the PR index. Keep `withCarriedChecks`, `storeRow` and the `noProgress` test as they are.

**Constants stay importable from `pr-refresh.ts`.** `packages/fleet/test/unit/pr-row-commit.test.ts:12` imports both from there. Re-export them from `pr-refresh.ts` rather than rewriting that import. Also update the doc comments at `pr-refresh.ts:264-310` to state the total bound, and the reference at `packages/board/src/server/fleet.ts:773` if it names a location. Do not edit `docs/plans/2026-10-24-the-pr-index-keeps-checks-pending.md`.

**Style.** `packages/domain/**` takes arrow functions and factual TSDoc. The TSDoc states what the export does, not the argument for it. The reasoning goes in the commit message.

### Done when

The plan's `## Done when` list (the slice's `<!-- tests: -->` annotation) is the specification. The two tests that fail before the fix:

- `packages/domain/test/pending-reask.test.ts`: two spent numbers stamped 150 s apart, at a time when only the older one is due, answer both. It catches a rule that answers only the due numbers, which is today's behaviour. Add the case where none is due and the answer is empty, and one where a number is under its streak limit and fires the rest.
- `packages/fleet/test/unit/pr-store.test.ts`: two PRs pending with spent streaks and `prReaskAt` 150 s apart, deltas every 60 s for 10 minutes, count the `open --rich` re-ask calls. At most 2. It fails before the fix with 4. Also assert that both rows carry the answer's checks after the first re-ask, which catches a fix that stamps both but folds one. Check the existing re-ask tests in `pr-row-commit.test.ts` (around `:169-178`) still pass unchanged.

Plus: add a changeset (`'plot'` or `@plot-pm/board`, whichever package the change ships in, description first and `bumps:` block last, with the `plan:` line in the block). Its description is the plan's `## Changelog` line. Do not commit a rebuilt bundle (`scripts/check-no-bundle-diff.sh`). For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses growth of shell under `skills/`; this slice touches no `.sh` file.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand, and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/pending-reask.ts`, its export in `packages/domain/src/index.ts`, `packages/fleet/src/shared/pr-refresh.ts` (the re-ask block at `:1590-1680` and the constants' doc comments), `packages/domain/test/pending-reask.test.ts`, `packages/fleet/test/unit/pr-store.test.ts` and one changeset. No other slice of this plan exists. Other plans of sprint `plot-proves-axsy-unattended` may touch `pr-refresh.ts`; check `git log origin/main -- packages/fleet/src/shared/pr-refresh.ts` before you push and rebase over any change in the re-ask block.

If you find something the plan did not anticipate (the LOW findings on #2605 are out of scope and stay on the issue), report it rather than improvising outside scope.
