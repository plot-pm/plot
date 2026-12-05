## Implementation brief — the-pr-reader-publishes-only-what-it-holds (slice: Publish fence)

- **Plan (canonical):** docs/plans/2026-12-05-the-pr-reader-publishes-only-what-it-holds.md on main
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/a-pr-pass-that-lost-the-lock-publishes-nothing` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** `Review: pr` — the PR is reviewed as code, per the plan's Status

This slice is first in heading order. The second slice, `bug/the-merged-set-asks-the-plain-listing-hourly`, waits on it by order only: the two touch different files and share no seam.

### What to build

`fleetPrs` in `packages/fleet/src/shared/fleet-clock.ts` (the beat starting near `:303`) publishes reader state with `writeReaderState` after `refreshPrs` with no holder check. A pass that lost the reader lock during the host calls still overwrites the new holder's published `prError`, `prNextAt` and `prAt` (#2724). The fence inside `refreshPrs` (`pr-refresh.ts:1781`) only guards the store fold. After it, the pass still awaits `refreshForeignPrStore` and `afterAnswer`, which ask the host, and the lock can move during them. A new holder whose `prAt` is null adopts that stale state on its next beat. Separately, `askRecorded` runs on every won beat and asks up to 5 `prState` calls before its own fence discards them.

The change, in `fleet-clock.ts` only:

- Call `fenceFold(prLock, key)` immediately before `writeReaderState`, on every gate-open path, including a pass whose `refreshPrs` threw (the `catch` path). Publish only where it answers this process. `refreshPrs` keeps its signature.
- Where that check answers another process, skip `askRecorded`. On a gate-closed beat, make the same check once before `askRecorded`.
- Leave the heartbeat unfenced.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

**The heartbeat stays unfenced.** It is written on every beat whose election answered, before the `held` return and the gate (`fleet-clock.ts:312`). It is a liveness signal, not a claim to hold the lock, and a `fleetd` heartbeat is what makes a standalone `plot-pr-reader.mjs` exit. Fencing it would make a live fleetd look dead to the board's reader. #2724's concern that an old holder stamps the heartbeat is obsolete. A guard test must show the heartbeat is still written on a `held` beat.

**No compare-and-swap.** `writeReaderState` is a temp file and a rename (`packages/domain/src/adapters/reader-lock/reader-lock-file.ts:483-495`). A takeover between the holder check and the rename still lets one stale publish through. The plan accepts this and bounds it: a new holder adopts a published state only while its own `prAt` is null (`fleet-clock.ts:314-317`), and the stale state holds real host answers from the previous pass. Do not add a lock, a generation compare or a new port method to close it.

**Reuse `fenceFold`.** It reads `prLock.lock.holder(key)` and compares the pid only. A claim this process published under a later generation carries the same pid. Do not compare generations.

**Not in this slice.** Slice 2's merged-set age bound, the PR index and #2724's LOW findings (adoption on every beat until the first read, unreported publish failures, a typo) are out of scope.

Rules carried over: absent is not false. A failed holder read (`held.ok` false) means this process is not shown to hold the lock, so it does not publish. Read exit codes and answers, not emptiness.

### Done when

The plan's `## Done when` and the slice's `tests:` comment are the specification. The tests extend "fences the fold" in `packages/fleet/test/unit/fleet-pr-index.test.ts` (`:136`). Four must fail before the fix:

- A takeover before the fence leaves `lock.readerState('github')` as the new holder wrote it. This catches a fix that only fences the fold.
- A takeover after a passing fence, during `afterAnswer`, leaves it the same. This catches a check placed early. The check must sit immediately before the write.
- A takeover on a pass whose host call throws leaves it the same. This catches a check placed only on the success path.
- A lost-lock beat asks no recorded `prState`. This catches a fix that skips only the write.

Two guards must pass before and after: a pass that holds the lock still publishes on a gate-open beat, and the heartbeat is still written on a held beat. Note the existing test's fixture trick: the process's own pid reads dead (`isAlive`), so `elect` by `process.pid + 1` takes over.

Plus: a changeset for `@plot-pm/fleet` is not among the allowed packages. Check `./scripts/check-changeset-packages.sh`, which accepts only `plot` or `@plot-pm/board`, and write a `plot` patch changeset with the description first and any `bumps:` block last. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. No `.sh` file is touched, so `scripts/check-shell-lines.sh` needs no payment. Do not commit a rebuilt bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Commit messages use `plot: <description>` or the package scope the repo uses.

### Scope guard

This branch owns `packages/fleet/src/shared/fleet-clock.ts` and `packages/fleet/test/unit/fleet-pr-index.test.ts`. It touches no other file except the changeset.

In flight: `bug/the-merged-set-asks-the-plain-listing-hourly` (slice 2) holds `packages/domain/src/rules/known-pr.ts`, `packages/fleet/src/server/entry/registryd-main.ts`, `registryd.ts`, `queue-reading.ts`, and `CLAUDE.md`/`AGENTS.md`. Collision with this branch: none expected.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
