## Implementation brief — the-checks-wait-fetches-the-base-before-a-conflict-read

- **Plan (canonical):** docs/plans/2026-12-07-the-checks-wait-fetches-the-base-before-a-conflict-read.md on main
- **Approved:** 2026-12-07, jwloka, plan-PR #3968 merged
- **Branch:** `bug/the-checks-wait-fetches-the-base-before-a-conflict-read` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review through the plan's `Review: pr` channel
- **Ordering:** the plan has one slice. Nothing waits on it and it waits on nothing.

### What to build

The worker loop's checks wait re-reads mergeability on every pass after the entry pass (`packages/fleet/src/server/entry/worker-loop.ts:1189`, `ports.trees.mergeConflict(worktree, clock.base)`). `mergeConflict` (`packages/domain/src/adapters/trees/trees-git.ts:536-552`) runs `git merge-tree --write-tree` against the local `origin/<base>` and fetches nothing. A merge that lands on the base during the wait is therefore invisible unless another process, such as the board scan, fetched in between. Issue #2620 records this from the review of PR #2618.

The fix: before `mergeConflict`, the mid-wait read calls `ports.refs.fetchRemoteHead(clock.base)`. That port already exists (`packages/domain/src/adapters/refs/refs-remote-git.ts:56-63`), runs `git fetch -q origin <branch>` under a 30 s bound and moves `origin/<branch>`. The worker loop already composes it (`worker-loop.ts:1294`). The plan is canonical; this brief orients.

### Decisions the plan settles — do not re-derive them

- **No new port, no new adapter.** `fetchRemoteHead` answers the question. A new port would break nothing but adds a second way to fetch a branch. The layering rule (controller → domain → port ← adapter) holds as is.
- **A fetch answer other than `present` skips `mergeConflict` and keeps `clock.mergeable` as read on entry.** `RemoteHeadAnswer` has `present`, `absent` and `unknown`; treat `absent`, `unknown` and a failed port result alike. A stale `origin/<base>` can answer `conflicting` for a conflict that a later base commit removed. A confident wrong answer starts a correction turn for nothing. This is the same reason `plot-host.sh:2213` (#2208) fetches the base with a bound before its own `merge-tree`.
- **The entry pass is unchanged.** It reads the host's `prState` and its `mergeable`. The fetch runs only where `enteringWait` is false and `clock.base` is non-empty, the same guard as today's `mergeConflict` call.
- **Fetch on every later pass, with no throttle** (open question `question-fetch-every-pass`, recommended answer: every pass). The pass already makes two network calls (`remoteTip`, `runForSha`). A once-per-minute bound adds state to `clock` to save one call. If the plan's open question is still unchecked when you start, follow the recommendation and say so in the PR body.
- **Only a fresh `conflicting` reading overrides.** Keep the existing rule in the comment at `:1177-1188`: a `mergeable` or `unknown` local answer never downgrades the host's entry reading.
- **Fix the domain comment in the same slice.** `packages/domain/src/workflows/agent-loop.ts:1009-1012` says a mid-wait conflict reaches ROW 16's `no-answer` case. `readPass` returns a mid-wait conflict with `checks` still `null`, so the guard at `:1013` (`readings.checks === null && readings.mergeable === 'conflicting'`) fires mid-wait too. Rewrite the comment to state that. Change no code in that function.
- **Leave the `Checks wait: 0` test alone.** It guards the current order (the `config.checksWaitSeconds <= 0` return sits after the conflict read). The plan decided that removing it buys nothing.
- **Rules carried over:** absent is not false, so an unreadable fetch means "keep the entry reading" and never "no conflict". Read the port result's `ok` and value, never an empty answer.

### Done when

The plan's slice line is the specification, and its assertions are:

1. **Failing test first:** `packages/fleet/test/unit/worker-loop-midwait-base.test.ts`. Use a bare origin and a desk where the PR branch merges cleanly into `main`. Between two passes of the wait, a conflicting commit lands on origin's `main` and the desk's `origin/main` is not fetched. The second pass answers `mergeable: 'conflicting'`. Compose the real `treesGit` and `refsRemoteGit` as the loop composes them. Run it red against the unfixed loop before you change the loop. It catches what the existing test at `worker-loop-run.test.ts:1402` cannot: that test stubs `mergeConflict` to answer `conflicting`, so it proves the call happens and never that the call sees a moved base.
2. **Second case:** `fetchRemoteHead` answers `unknown`, `mergeConflict` is not called (assert the call count is 0), and the pass keeps the entry reading. A naive implementation that fetches and then calls `mergeConflict` regardless passes the first case and fails this one.
3. The existing test at `worker-loop-run.test.ts:1402` still passes. If its fake `refs` lacks `fetchRemoteHead`, extend the fake and keep its assertions.

Plus: add a changeset (`'@plot-pm/board'` or `plot` as the changed package names it; the description first, any `bumps:` block last — `./scripts/check-changeset-packages.sh` checks it). The fleet change ships in a bundle: do not commit generated bundles (`scripts/check-no-bundle-diff.sh` refuses them). Write new functions as arrows. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/fleet/src/server/entry/worker-loop.ts` (the mid-wait read at `:1189`)
- `packages/domain/src/workflows/agent-loop.ts` (comment only, `:1009-1012`)
- `packages/fleet/test/unit/worker-loop-midwait-base.test.ts` (new) and, if its fake needs `fetchRemoteHead`, `packages/fleet/test/unit/worker-loop-run.test.ts`
- one changeset file

Other `bug/` branches on origin at dispatch are `bug/main-repair-*` (three) and `bug/no-tracker-is-not-unread`. None names these files. Report anything the plan did not anticipate rather than improvising outside this scope.
