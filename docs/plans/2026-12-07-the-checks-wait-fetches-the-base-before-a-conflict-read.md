# The checks wait fetches the base before a conflict read

> Each later pass of the worker loop's checks wait fetches `origin/<base>` before it runs `merge-tree`, so a merge that lands on the base during the wait is seen without another process fetching.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-proves-axsy-unattended
- **Issue:** #2620
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-07, jwloka, plan-PR #3968 merged
- **Started:** 2026-12-07, Jan Wloka, `bug/the-checks-wait-fetches-the-base-before-a-conflict-read`
- **Delivered:** 2026-12-07
- **Released:** 2026-12-08, v2.43.0

## Changelog

- The worker loop's checks wait fetches the PR's base branch before each mid-wait conflict read. A merge onto the base during the wait that makes the PR conflict now ends the wait with the conflict correction. Before, the read compared against the last-fetched `origin/<base>` and saw the new merge only where another process, such as the board scan, had fetched in between.

<!-- Board impact: none. The plan format, the template, the helper scripts and the docs/plans layout do not change; the change sits in the fleet's worker loop. -->

## Motivation

Issue #2620, from the review of PR #2618. Verified on `origin/main` at `4058e7148` on 2026-12-07; the line moved from `:1025` to `packages/fleet/src/server/entry/worker-loop.ts:1189`.

- `:1189` calls `ports.trees.mergeConflict(worktree, clock.base)` on every pass after the entry pass.
- `mergeConflict` (`packages/domain/src/adapters/trees/trees-git.ts:536-552`) resolves the local `origin/<base>` through `remoteBase` (`:106-111`) and runs `git merge-tree --write-tree` against it. It fetches nothing.
- The only fetch in the wait is `refs.remoteTip` (`:1203`), which reads the head branch, not the base.
- The test "re-reads mergeability on a later pass of the wait…" (`packages/fleet/test/unit/worker-loop-run.test.ts:1402`) stubs `mergeConflict` to answer `conflicting`, so it proves the call happens and not that the call sees a moved base.

The Bitbucket `pr-state` fold already fetches the base with a time bound before its own `merge-tree` (`skills/plot/scripts/plot-host.sh:2213`, #2208), because a stale `origin/<base>` answers wrongly with confidence.

## Design

### Approach

- **Reuse the existing fetch port.** `Refs.fetchRemoteHead(branch)` (`packages/domain/src/adapters/refs/refs-remote-git.ts:56-63`) runs `git fetch -q origin <branch>` under a 30 s bound, which moves `origin/<branch>`. The worker loop already composes it (`worker-loop.ts:1294`). The mid-wait read calls `ports.refs.fetchRemoteHead(clock.base)` before `mergeConflict`, so no new port and no new adapter are needed, and the layering rule holds.
- **A failed fetch overrides nothing.** Where the fetch answers anything other than `present`, the pass skips the mid-wait `merge-tree` and keeps `clock.mergeable` as read on entry. A stale ref can answer `conflicting` for a conflict a later base commit removed, and a confident wrong answer starts a correction turn for nothing.
- **The entry pass is unchanged.** The entry pass already asks the host's `prState`, which carries the host's own `mergeable`; the fetch runs only on the passes that read through local git.
- **The cost is one fetch per pass.** A pass runs once per loop beat while a PR waits for checks. The fetch names one branch, so it moves one ref.
- **The domain comment is corrected in the same slice.** `packages/domain/src/workflows/agent-loop.ts:1009-1012` still says a mid-wait conflict reaches ROW 16's `no-answer` case; `readPass` returns a mid-wait conflict with `checks` still `null`, so the guard at `:1013` fires mid-wait too, and the comment states that.

### Open Questions

- [ ] `[question-fetch-every-pass]` Fetch on every later pass, or at most once per minute of wait? Recommended: every pass. The pass already makes two network calls (`remoteTip`, `runForSha`), and a bound adds state to `clock` for a saving of one call.

## Slices

### Fetch

- `bug/the-checks-wait-fetches-the-base-before-a-conflict-read` — the mid-wait conflict read fetches `origin/<base>` first and keeps the entry reading where the fetch fails <!-- tests: failing first: packages/fleet/test/unit/worker-loop-midwait-base.test.ts — a bare origin and a desk where the PR branch merges cleanly into `main`; between two passes of the wait a conflicting commit lands on origin's `main` and the desk's `origin/main` is not fetched; the second pass answers `mergeable: conflicting` with the real `treesGit` and `refsRemoteGit` composed as the loop composes them. A second case: `fetchRemoteHead` answers `unknown`, `mergeConflict` is not called, and the pass keeps the entry reading. --> → #3975

## Notes

Created on 2026-12-07 from the triage of #2620 for the sprint plot-proves-axsy-unattended. Docs to update: none outside code comments; no skill or doc under `docs/` describes the mid-wait read. The two LOW findings of #2620 are covered as follows: the `agent-loop.ts` comment is fixed in the slice above; the `Checks wait: 0` test that passes on old code is left as it is, because it guards the current order and removing it buys nothing.
