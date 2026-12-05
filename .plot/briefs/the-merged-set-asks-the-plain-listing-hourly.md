## Implementation brief — the-pr-reader-publishes-only-what-it-holds (slice: Merged-set age)

- **Plan (canonical):** docs/plans/2026-12-05-the-pr-reader-publishes-only-what-it-holds.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/the-merged-set-asks-the-plain-listing-hourly` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** `Review: pr` — the PR is reviewed as code, per the plan's Status

This slice is second in heading order. Slice 1 (`bug/a-pr-pass-that-lost-the-lock-publishes-nothing`, #3922) merged on 2026-12-05. The two share no file and no seam.

### What to build

fleetd's merged set (`mergedBranches` in `packages/fleet/src/server/entry/registryd-main.ts`, near `:1143`) asks the host for a delta once the PR store is complete and watermarked. `mergedSetWindowFor` (`packages/domain/src/rules/known-pr.ts:222`) answers `delta` with no age question. GitHub's search index updates late, so a merged PR the delta missed, with `updatedAt` more than 60 s below the next watermark, is not asked again until the daily full read (`PR_FULL_READ_MS`, 24 h). Until then the queue reads the branch as not merged and a slice waiting on it holds (#2739).

The change:

- **Domain rule.** `mergedSetWindowFor(held, lastWholeAt, now)` answers `{ kind: 'full', aged: true }` where `lastWholeAt` is null or at least `MERGED_SET_WHOLE_MAX_MS` (new export, 1 hour, 3_600_000 ms) before `now`. Its other answers stay as they are. `MergedSetWindow`'s `full` arm gains an optional `aged` flag.
- **fleetd memory.** `mergedBranches` keeps two values in the closure of the world it builds, never on disk and never in the PR index: `lastWholeAt` (the later of the last whole plain listing and the last aged attempt) and the merged heads of the last whole plain listing. A fleetd start reads null, so the first tick asks the plain listing.
- **Carried heads.** The heads of a whole plain listing (an aged read, a store-forced full read, or a delta-trouble fallback) are unioned into every later delta tick's set until the next whole plain listing replaces them. Without the carry, a missed merge shows for the one tick of the listing and drops out on the next delta tick.
- **Failed aged listing.** An aged plain listing that fails or answers partial records its attempt time as `lastWholeAt`, and the same tick asks the delta and returns the delta's set unioned with the carried heads, with `whole: true`. It never returns the failed listing's empty set. A throttled host therefore gets at most one aged attempt per hour. A store-forced full read (missing, incomplete or other-version store) keeps today's behaviour, including its failed answer.
- **Tick line.** `MergedListing.kind` gains `'aged'`, and `mergedSetOf` (`packages/fleet/src/shared/queue-reading.ts:614`) maps it to `{ state: 'whole', kind: 'aged' }`, so `registryd.ts:817` prints `merged-set=whole(aged)`. This is distinct from `whole(delta)` and from a fallback after a failed delta.
- **Docs.** Rewrite the `mergedSetWindowFor` TSDoc (`known-pr.ts:196-221`): it states that the rule asks nothing about age and takes no `now`, and both claims become false. Add the age bound and the carried heads to CLAUDE.md › "One consumer reads a complete store plus a host delta" (about `CLAUDE.md:521`), then run `./scripts/check-agents-md.sh --write`.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**One hour, from the panel.** All three jurors agreed (`[question-whole-age]`). One aged listing an hour is one `pr-list` call, about 5 GraphQL requests on GitHub against 5000 an hour. Do not make it configurable and do not shorten it.

**fleetd's memory, not the PR index.** Folding the tick's listing into the store would make a second caller of `foldPrIndex`, and `pr-refresh.ts` is its one writer. The index keeps an OPEN row for a missed merge until `prWindowFor`'s daily read, and the board shows it open. That gap is #3910 and is out of scope. This slice writes no index and no file.

**The carry is safe because a merged answer is terminal.** A `MERGED` head cannot revert on the host, the same licence `indexMergedHeads` already holds. Do not carry `OPEN` or `not-merged` readings.

**A failed aged listing is not an empty set.** The existing `full()` returns `merged: new Set()` with `whole: false` on a failure. Using that on an aged tick would drop every store-held head for the tick and read a throttled host as "nothing merged". The aged path must fall through to the delta and union the carried heads. Stamp the attempt time before the listing resolves its answer, so a throwing call also counts as an attempt.

**`mergedSetWindowFor` stays a sibling of `prWindowFor`, not a call to it.** Both refuse on a missing store, a missing watermark and `complete: false`. The aged question is this rule's own and takes the caller's clock as parameters, so the rule stays pure. Do not import `prWindowFor`, and do not read `Date.now()` inside the rule.

**Reach, named.** The plain listing reads the 500 most recently created merged PRs on GitHub (`limit` 500) and 50 on Bitbucket (`registryd-main.ts:1152`). A missed merge of an older-created PR waits for the daily read as today. On Bitbucket the delta is a REST `updated_on>=` query, not a search index, so the bound buys nothing there and applies for simplicity.

**`subjectProofOf` is unchanged.** A refless branch settles from its host merge subject (`queue-reading.ts:400`); this slice does not touch that path.

Rules carried over: absent is not false — a missing store, an unread backend word and a failed `index.read` all mean `full`, as today. Read answers and exit codes, not emptiness. A listing that is not whole must not shrink the set below the carried heads.

### Done when

The plan's slice `tests:` comment is the specification. Domain tests in `packages/domain/test/known-pr.test.ts` (extending the `mergedSetWindowFor` block at `:92`), each failing before the fix:

- No recorded time answers `{ kind: 'full', aged: true }`. This catches an age check that treats null as fresh.
- A time 61 minutes old answers `full` aged.
- A time 59 minutes old answers `delta`. This is the guard that catches a bound set too low.

The existing unparametrised cases (null store, `complete: false`, no watermark, wrong version) must keep answering plain `full`, with no `aged` flag, whatever the time says. Update their calls to the new signature.

Fleet tick tests in `packages/fleet/test/unit/registryd-tick.test.ts` or `registryd-main.test.ts` (read which one already drives `mergedBranches`), each failing before the fix:

- A merged head absent from the store and from the delta, and present in the aged plain listing, is in the merged set on that tick and on the next delta tick. This catches a fix that returns the listing for one tick and drops it.
- An aged plain listing that fails returns the delta's set with `whole: true`, and the next tick within the hour asks the delta and not the plain listing. This catches a fix that returns the failed listing's empty set, and one that retries every tick.
- An aged listing prints `merged-set=whole(aged)`. This catches a fix that reuses `delta` or null as the kind.

Plus: a changeset for `plot` (patch). `./scripts/check-changeset-packages.sh` accepts only `plot` or `@plot-pm/board`; write the description first and any `bumps:` block last, and no `plan:` line first. No skill text changes, so no skill version bump. The `MergedListing.kind` union is shared, so run `pnpm --filter @plot-pm/fleet exec tsc --noEmit -p .` and `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .` and fix every exhaustive switch over it. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. No `.sh` file is touched, so `scripts/check-shell-lines.sh` needs no payment. Do not commit a rebuilt bundle (`scripts/check-no-bundle-diff.sh`). Write new functions as arrows. The domain's TSDoc states what the export does, its parameters, its return and how it fails, and carries no decision history.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Commit messages use `plot: <description>` or the package scope the repo uses.

### Scope guard

This branch owns `packages/domain/src/rules/known-pr.ts`, `packages/domain/test/known-pr.test.ts`, `packages/fleet/src/server/entry/registryd-main.ts`, `packages/fleet/src/server/entry/registryd.ts` (only if the tick line needs a change beyond the kind it already renders), `packages/fleet/src/shared/queue-reading.ts`, the fleet tests that drive `mergedBranches`, `CLAUDE.md`, the regenerated `AGENTS.md`, and one changeset.

In flight: slice 1 merged (#3922) and held only `packages/fleet/src/shared/fleet-clock.ts` and `packages/fleet/test/unit/fleet-pr-index.test.ts`. Collision: none. #3910 (the PR index's own delta gap) is not in flight here and stays out of scope.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
