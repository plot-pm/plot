## Implementation brief — a-recorded-slice-pr-reaches-the-index-in-one-pass (slice: Fold)

- **Plan (canonical):** `docs/plans/2026-12-04-a-recorded-slice-pr-reaches-the-index-in-one-pass.md` on `main`
- **Approved:** 2026-12-04, jwloka, plan-PR #3880 merged
- **Branch:** `feature/the-pr-pass-asks-a-recorded-pr` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

This slice comes first in heading order. The slice `bug/a-slice-row-reads-its-recorded-pr` (Board) waits on it and touches the board's reading only; this slice writes nothing in `packages/board/`.

### What to build

In the Bitbucket run of 2026-12-03 the agent opened PR #77 at 15:27:10 CET, and the board read `no PR yet` for the slice at 15:28:10 (issue #3879). The review pass (`slicePrNext`, `packages/domain/src/rules/slice-pr-next.ts:612`) and the merge arm select from the PR index's OPEN rows only, so a PR the index does not hold reaches neither pass. The listing interval stretches to about 5 minutes on Bitbucket (`prRefreshMsFor`, `packages/fleet/src/shared/pr-refresh.ts`; `listingSpend`, `packages/domain/src/rules/listing-spend.ts:79`), and that is how long a fleet-opened PR stays invisible.

Add `refreshRecordedPrs`: on each PR beat, the reader-lock holder takes the `→ #N` numbers that a live plan's slice lines record for this repository, asks `Host.prState(N, { withChecks: true })` for each number the PR index holds no row for, and folds the answered rows into the index and the served maps through `writePrStore` with `kind: 'partial'`, under the same `fenceFold` as the listing fold.

The model to copy is `refreshForeignPrStore` (`packages/fleet/src/shared/foreign-pr-refresh.ts:51-80`) and its call at `pr-refresh.ts:1778`: a world with a `named` callback, one host question per missing PR through the caller's `ask` slot, one writer. Its two wirings, `registryd-main.ts:3650` (fleetd) and `pr-reader.ts:248` (`plot-pr-reader.mjs`), take `namedForeignPrsOf` from `packages/fleet/src/shared/walk-index.ts`. The recorded-number callback belongs beside it, over one domain rule that reads the plan text. Both processes must wire it, or `plot-pr-reader.mjs` stays blind.

**Read this first: the gate sits in the wrong place for this slice.** `fleetPrs` (`packages/fleet/src/shared/fleet-clock.ts:297-327`) elects, heartbeats, returns on `held`, and then returns at `prGateOpen(state.prNextAt, …)` (`:312`) before `refreshPrs`. `prNextAt` carries the stretched listing interval. The targeted ask therefore cannot live inside `refreshPrs`' happy path (where `refreshForeignPrStore` lives): that path runs only when the listing is due, and the listing is the thing that is late. The ask runs after the election and the `held` return, before or beside the `prGateOpen` return, on the 60 s beat (`PR_READ_BEAT_MS`, `packages/domain/src/rules/pr-status.ts:117`). Decide where it goes after reading that function, and name the choice in the PR.

### Decisions the plan settles — do not re-derive them

**The opener does not write the index.** The agent that opens the PR knows the number, but it runs on a desk, does not hold the reader lock, and cannot write the index without a second writer. `one-pr-index-writer.test.ts` fails a second writer. The record that `plot-open-pr.sh` pushes (`plot-record-pr.mjs`, spends no host request) is the channel from opener to reader. Do not add an opener-side write.

**The listing interval is not shortened.** An unstretched open listing costs about 96 more Bitbucket requests an hour (182 to about 278 against the 800 limit) whether or not a PR opened. The targeted ask costs 1 request per slice PR (2 where checks come from build statuses): 182 to at most 184. Do not touch `prRefreshMsFor` or `listingSpend`.

**The index never says no.** A not-found, `null` or failed answer writes no row and removes none. An OPEN row from `prState` is a bought, non-terminal answer like a listing's OPEN row; the review and merge controllers re-ask the head before they act (`reviewPr`, `mergeAt`), so a stale row costs one refused start. Do not add a path that writes `pr: 'none'`.

**`withChecks: true`.** The plan's recommendation, so the review pass can select the row in the same pass. On Bitbucket with Jenkins the checks spend Jenkins requests; accept it.

**Bounds, as the plan states them.** At most 5 numbers per pass, newest first. A number is asked once per beat. A number the host does not answer, or answers as not found, is asked again no sooner than 10 minutes later, held in memory in the world (the foreign world's `nextAt` is the shape). A held rate-limit back-off skips the asks: read the same gate `refreshPrs` reads (`gate.backoffUntil` on this connector and account, `pr-refresh.ts:1396-1406`, and `entry.prNextIsBackoff`).

**Recorded numbers are own-repository only.** A `→ owner/repo#N` reference belongs to the foreign store (`foreign-pr-refresh.ts`), not to this ask. Take only numbers for this repository, from live plans (Draft, Design, Approved, Delivered — not Released, Superseded or Rejected).

**Open questions the plan leaves to this slice:** `[question-record-source]` (recommended: fleetd from its plan walk's slice lines, `plot-pr-reader.mjs` from the board's plan reading, both through one domain rule), and `[question-record-latency]` (measure how soon fleetd sees a record pushed to `origin/<default>` in the tests, name the number in the PR, add no fetch). Settle both in the PR body.

Rules carried over, unchanged:

- Only `pr-refresh.ts` calls `foldPrIndex`. Reach the index through `writePrStore`, never a second fold.
- `packages/domain/**` is arrow functions and factual TSDoc — no decision history in comments; that goes in the commit message. Any function you write or rewrite elsewhere is an arrow too.
- The domain rule that reads the plan text takes readings as values and spawns nothing; the callback in `packages/fleet/` does the reading.
- Absent is not false, and read the exit code, not the emptiness.

### Done when

The plan's slice `<!-- tests: … -->` list is the specification:

- a recorded number with no row is asked once, and its OPEN row is in the index and the maps after the pass;
- a number the index holds is not asked;
- a not-found or failed answer writes no row and is not asked again within 10 minutes;
- a held back-off asks nothing;
- a pass asks at most the cap (5);
- a process that does not hold the reader lock asks nothing;
- `one-pr-index-writer.test.ts` holds.

Assertions that a naive implementation would pass without:

- **The ask runs on a beat where the listing is not due.** Drive the pass with `prNextAt` in the future and the gate shut, and assert the ask happens. A test that runs the pass with the gate open proves nothing about the defect.
- **A fenced pass writes nothing.** Make `fenceFold` answer `false` and assert the index is untouched, as for the listing fold.
- **The fold keeps rows it was not asked about.** After the ask, rows already in the index are still there and `complete` is unchanged: `kind: 'partial'` must not mark a whole store partial or replace it.
- **Both wirings.** One test per process composition (fleetd and `plot-pr-reader.mjs`) shows the callback is passed; a world built in one place and not the other passes every unit test.

Plus: the repo gates. This slice changes no skill text, so no `bumps:` block is needed, but add a changeset for package `plot` (patch) with the description first. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Do not commit rebuilt bundles (`scripts/check-no-bundle-diff.sh`); a `packages/fleet` change is read by the bundles, so the local-checks map will name the tests.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If it does, pay for the growth in the same change — remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` on this slice's line in the plan; never edit the plan by hand. Push the first real commit as soon as it exists. Commit messages follow `plot: <description>`, and the message carries the reasoning, not the code comments.

### Scope guard

This branch owns `packages/fleet/src/shared/` (the new `refreshRecordedPrs`, the call in `fleet-clock.ts` or `pr-refresh.ts`, the callback in `walk-index.ts`), the two wirings in `packages/fleet/src/server/entry/registryd-main.ts` and `pr-reader.ts`, one new rule under `packages/domain/src/rules/` (and its export), their tests, and one changeset.

Out of scope: `packages/board/` and `unrecordedSlicePrs` (`packages/domain/src/rules/unrecorded-slice-prs.ts`) — that is `bug/a-slice-row-reads-its-recorded-pr`; the progress pill wording; the listing's cadence; `plot-open-pr.sh` and `plot-record-pr.mjs`. The other plan slice is not in flight and waits on this one. If you find something the plan did not anticipate, report it rather than improvising outside scope.
