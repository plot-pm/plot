## Implementation brief — a-delivery-names-the-sync-it-hands-to-fleetd

- **Plan (canonical):** docs/plans/2026-12-11-a-delivery-names-the-sync-it-hands-to-fleetd.md on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4159 merged
- **Branch:** `bug/a-delivery-names-the-sync-it-hands-to-fleetd` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** the repo's PR review channel (`Review: pr`)

The plan has one slice. Nothing waits on it and it waits on nothing.

### What to build

Issue #4151: with `State branch: plot/state` declared and fleetd running, `plot-deliver-command.mjs <slug>` printed `state-sync: {"done":"none","reason":"fleet-owns-it"}`, and the default branch still read the plan as `Approved` 12 minutes later. The hand-off is by design (a PR that the host's merge rule or a person merges), but nothing makes it visible. Two changes make it visible:

1. **The report names the pull request.** In `packages/domain/src/workflows/state-sync.ts`, `SyncPrResult`'s `none` variant gains an optional `pr`, so the `fleet-owns-it` report reads `{ done: 'none', reason: 'fleet-owns-it', pr: <number> | null }`. `syncPrAt` already holds the `open` reading (called at the top, before `syncPrDecision`) and discards it on the `none` branch; fill `pr` from it. `open` is a number when a sync PR is open, `null` when the host answered none, and `'unknown'` when the host did not answer: for `'unknown'` omit `pr`, so `pr: null` always means the host answered with none. Verify `openSyncPr`'s return type before you write the mapping.
2. **fleetd logs the hand-off.** In `packages/fleet/src/shared/state-sync-tick.ts`, the `--pr` run's last stdout line is already parsed in `causeOf`. Read its `done` word: `opened` (with `url`) warns `plot-fleetd: state-sync pr opened <url>`, and `refreshed` (with `pr`) warns `plot-fleetd: state-sync pr refreshed #<n>`. `unchanged` and every other word log nothing, so a 60 s tick adds no line between changes. The existing `report` helper dedupes on cause and is built for failures; do not route the success lines through it, or a repeated refresh of the same PR logs once and never again. Write them as direct `warn` calls and add a test for two refreshes of one PR.

Update the docs the plan names: the TSDoc of `syncPrDecision`, `syncPrAt` and `stateSyncTick`, and the header comment of `packages/board/src/server/entry/state-sync.ts`, which lists the `--pr` report words.

### Decisions the plan settles — do not re-derive them

- **No new host call.** The PR number is already in hand in `syncPrAt`; asking the host again costs a request on a rate-limited connector and buys nothing.
- **`/plot-deliver` needs no change.** `deliver.ts:615` prints `state-sync: <last line>`, so the new field appears by itself. The summary line stays.
- **`pr: null` versus absent is load-bearing.** An absent field means the host did not answer. Writing `null` for an unread answer would read as "no sync PR open" — the "absent is not false" rule this repo keeps re-learning.
- **fleetd stays the one opener.** A command caller on a live heartbeat still opens nothing; a command caller with no heartbeat still opens or refreshes as today. The merge rule, the sync path set (D6), the squash (D12) and the exit codes of `plot-state-sync.mjs` do not change.
- **Out of scope, in the plan's Open Questions:** whether fleetd opened a PR in the reporter's run (`[question-opened-in-run]`), Bitbucket's `push: unknown` message in `plot-push-main.sh` (`[question-push-unknown]`, shell growth the line ratchet refuses), and a tick counter for a state branch ahead (`[question-ahead-counter]`, decided no). Do not touch them. If you find a cause for a PR that never opened, report it; it needs its own plan.
- **Code style.** Every function you write is an arrow, and TSDoc states facts about the export, not the history of the decision.

### Done when

The plan's slice `tests:` comment is the specification. Tests fail before the change and pass after:

- `packages/domain/test/workflows-state-sync.test.ts`: a live heartbeat with open sync PR #7 answers `{ done: 'none', reason: 'fleet-owns-it', pr: 7 }`; with none open it answers `pr: null`. Add the unread case: an unanswered host omits `pr`. This one catches an implementation that maps `'unknown'` to `null`.
- `packages/board/test/unit/state-sync-entry.test.ts`: the test near `:221-229` asserts the report with `pr` for a fixture holding an open PR, and asserts `g.created` stays empty. The empty `created` catches a fix that opens a PR to get a number.
- `packages/fleet/test/unit/state-sync-tick.test.ts`: a `--pr` report `{"done":"opened","url":"u"}` warns `plot-fleetd: state-sync pr opened u` once; a `refreshed` report warns the refresh line; `unchanged` warns nothing; two refreshes of the same PR across two passes warn twice.

Plus: a patch changeset for `plot` (description first, `bumps:` block last, per CLAUDE.md "Versioning"), and `./scripts/check-changeset-packages.sh` passes. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count. Do not add shell.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (use `--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Do not commit a generated bundle (`scripts/check-no-bundle-diff.sh`).

### Scope guard

This branch owns `packages/domain/src/workflows/state-sync.ts`, `packages/fleet/src/shared/state-sync-tick.ts`, the header comment of `packages/board/src/server/entry/state-sync.ts`, their three test files, and one changeset. Per the plan, no other open plan touches `state-sync.ts` or `state-sync-tick.ts`. The plan names the sprint `the-fleet-reads-what-it-delivered`; this slice does not edit the sprint file.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
