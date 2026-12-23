## Implementation brief — a-closed-pr-is-tried-once-per-head

- **Plan (canonical):** `docs/plans/2026-12-08-a-closed-pr-is-tried-once-per-head.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4010 merged
- **Branch:** `bug/a-closed-pr-is-tried-once-per-head` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention (PR review, CI green)
- **Issue:** #4007

The plan has one slice. Nothing waits on it, and it waits on nothing.

### What to build

fleetd's merge pass retries a PR that the host reports merged or closed on every pass. Measured in #4007: 1,079 identical `failed: pr-not-open` lines for one branch and head in `.plot/logs/run-log.tsv`, and 3,371 failed merge lines in all. The cause: the index row still says OPEN until the PR pass re-reads it, so `slicePrNext` selects the PR, `mergeAt` refuses `pr-not-open`, and `mergeTick` records nothing for that refusal.

The fix adds one hold, beside two that exist. Locations on `origin/main` at dispatch (2026-12-08, `2de46485c`):

- `packages/fleet/src/shared/auto-merge.ts:67` — `MergeRefusals = Map<number, string>`, the `host-refused` set. `:82` — `ConversationHolds`, the model to copy. `:85` — `holds()` wraps `personCommentHolds`. `:90` — `laterOf`.
- `auto-merge.ts:302-307` — the candidate filter. `:316` — `if (!result.merged && result.reason === 'host-refused') refused.set(...)`, and the block after it that sets `conversationHolds`. A `pr-not-open` result reaches the log (`logMergeAttempt`, `:108-128`) and nothing else.
- `packages/domain/src/rules/person-comment.ts` — `personCommentHolds`, the test to mirror.
- `packages/domain/src/workflows/merge.ts:353` — where `mergeAt` answers `pr-not-open`.
- The map's owner: `packages/fleet/src/server/entry/registryd-main.ts:3723` creates `conversationHolds`, and `packages/fleet/src/shared/auto-writes.ts:46` and `:129` pass it to `runAutoMergePass`, which passes it to `mergeTick` (`auto-merge.ts:437-442`). The new map follows the same path, as one more optional trailing parameter at each hop.

Build:

1. `packages/domain/src/rules/merge-not-open.ts` exports `notOpenHolds(hold, row)` as an arrow function with TSDoc. The hold is `{ head, at }`. It holds where `hold.head` equals the row's head and the row's `updatedAt` is not newer than `hold.at`.
2. `mergeTick` takes a `NotOpenHolds` map (`Map<number, { head: string; at: string }>`). A candidate with a covering hold is skipped with `{ step: 'none', why: 'pr-not-open' }`, in the same filter as `host-refused` and `human-comment`. After `mergeAt`, a `pr-not-open` refusal sets `{ head: pick.head, at: row.updatedAt }`.
3. Thread the map from `registryd-main.ts` through `auto-writes.ts` and `runAutoMergePass`, created once per daemon like `conversationHolds`.
4. Update the `mergeTick` TSDoc (`auto-merge.ts:226-250`) to name the `pr-not-open` hold beside the `host-refused` set.

### Settled decisions — do not re-derive them

**Key the hold on the head AND the row's `updatedAt`, not on the head alone.** `refused` is keyed on the head only and is right for `host-refused`, where the host's answer depends on the head. A reopened PR keeps its head, so a head-only key would hold it for the daemon's life. The PR pass gives a reopened row a newer `updatedAt`, so `updatedAt` releases it. A new push changes the head, which also releases it. This is the test `personCommentHolds` already applies to a conversation hold.

**An unparseable or missing time keeps the hold, which is the opposite of `personCommentHolds`.** There, an unparseable time covers nothing, because a retry costs one refused attempt and may find a reply. Here a merge of a closed PR cannot succeed, and a retry only spends host calls, so `notOpenHolds` answers true when `updatedAt` is unparseable on either side. Do not reuse `personCommentHolds` for this reason; write the rule and test the unparseable case both ways round. The test lists "an unparseable updatedAt holds".

**Do not correct the index row.** The plan's open question `[question-index-correction]` is settled as "leave the index alone": `pr-refresh.ts` is the index's one writer (`one-foreign-pr-writer`-style rules hold that), and the hourly open sweep already re-asks dropped OPEN rows. A write from the merge pass would be a second writer. Do not add one.

**Nothing is persisted.** The map lives for the daemon's life, as `refused` does. A restart costs at most one attempt per closed PR. Do not write a file under `.plot/state/`.

**Other refusals keep their rules.** `host-refused` stays in `refused`. `head-moved`, red checks and every other refusal are retried on the next pass. The new hold sets only on `result.reason === 'pr-not-open'`.

**The skipped PR must not block the next one.** The skip happens in the candidate filter, so `nextMerge` picks the next candidate in the same pass, as it does for `host-refused`. A hold that returned early would starve every higher-numbered PR.

**One log line per head, as a consequence.** The attempt that sets the hold writes the one `failed: pr-not-open` line. Later passes skip before `mergeAt` and write nothing. Do not add a new log line for the skip.

Rules carried over: absent is not false (a row with no `updatedAt` keeps the hold here by the rule above, and you must say so in the TSDoc); read the exit code, not the emptiness. A function you write is an arrow (`CLAUDE.md`, *The Domain Package*), including test helpers. TSDoc states what the export does and how it fails, with no history.

### Done when

The plan's slice tests are the specification:

- `packages/domain/test/merge-not-open.test.ts`: same head and same `updatedAt` holds; a newer `updatedAt` releases; another head releases; an unparseable `updatedAt` holds.
- `packages/fleet/test/unit/auto-merge.test.ts`: a port whose `mergeAt` answers `pr-not-open`, three `mergeTick` passes over the same row and the same map — `mergeAt` is called once (it is called three times before the fix) and the run log holds one `failed: pr-not-open` line. A fourth pass with a newer `updatedAt` calls `mergeAt` again. A pass with a new head calls it again.

Add two assertions that a naive implementation passes without:

- **A second PR is still tried while the first is held.** Two open rows, the lower one held: the pass merges the higher one. This catches a hold that returns early or sits in `nextMerge`'s input unfiltered.
- **A `head-moved` refusal sets no hold.** Two passes over the same row call `mergeAt` twice. This catches a hold set on every refusal, which would silence red-check retries.

Plus the repo's gates:

- Add a changeset in `.changeset/` for package `plot`, description first and the `bumps:` block last, with `plan: docs/plans/2026-12-08-a-closed-pr-is-tried-once-per-head.md` inside the comment block. The plan's `## Changelog` entry is the description's source. Run `./scripts/check-changeset-packages.sh`.
- Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.
- The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not bind it. If a `.sh` file changes after all, pay for the growth in the same change.
- A new file under `packages/domain/src/rules/` imports `zod` and nothing else outside `adapters/` (the purity gate).
- The fleet bundle: `packages/fleet/src/**` changes select `pnpm --filter @plot-pm/fleet exec tsc --noEmit -p .`. Commit no generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Do not claim the branch by hand: the supervisor handed you this slice.

### Scope guard

This branch owns `packages/fleet/src/shared/auto-merge.ts`, `packages/fleet/src/shared/auto-writes.ts`, the one line in `packages/fleet/src/server/entry/registryd-main.ts` that creates the map, `packages/domain/src/rules/merge-not-open.ts`, the two test files above, and one changeset. Leave `packages/domain/src/workflows/merge.ts` unchanged: `mergeAt` already answers `pr-not-open` and its reasons stay as they are. Leave `pr-refresh.ts` and the index unchanged.

Open PRs at dispatch (2026-12-08) touch none of these files: #4006 (sprint Finish), #3956 (tracker word on the Delivery tab), #3943 (board path), and the plan-only branches #3994, #3939 and #3935. Two sibling plans from the same triage, `an-absent-spawn-contract-blames-no-spawner` and `jira-issue-list-reads-closed-as-issue-view-does`, concern spawn and Jira code and not the merge pass.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
