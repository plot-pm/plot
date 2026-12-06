## Implementation brief — a-person-holds-a-pr-until-a-person-lifts-it (slice: The loop leaves a held PR alone)

- **Plan (canonical):** `docs/plans/2026-12-06-a-person-holds-a-pr-until-a-person-lifts-it.md` on `main`
- **Approved:** 2026-12-06, jwloka, plan-PR #3947 merged
- **Branch:** `bug/the-loop-does-not-mark-a-held-pr-ready` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review through the `plot/review` channel, as for every slice of this repository

This slice waits on `bug/a-person-holds-a-pr-in-a-record` (merged as #3949) and `bug/a-held-pr-refuses-every-merge` (merged as #3957). `bug/the-board-holds-and-lifts-a-pr` and `bug/the-gate-refuses-a-shell-merge-of-a-held-pr` come after it and do not depend on its code.

### What to build

PR #3940 shows the failure. A person converted it to a draft at 21:53 UTC. The worker loop marked it ready at 22:27 on the person's own token (`pr-ready` write on the seal), and fleetd's merge arm merged it at 22:58. Slice 1 added the record (`.plot/state/pr-hold/<pr>.json`), the rule `prPersonHold(pr, reading)` and the writers. Slice 2 made every merge path refuse a held PR. The loop still lifts the draft, so a held PR still becomes ready. This slice makes the loop read the hold and write no `pr-ready` for a held PR.

Three changes:

- `markReadyDecision` and `MarkReadyReadings` (`packages/domain/src/rules/mark-ready.ts`): add `held: boolean`. The decision answers `false` where it is `true`. Update the TSDoc: it lists what answers `false`.
- `AgentLoopReadings` and `settled()` in `packages/domain/src/workflows/agent-loop.ts` (row 13): add a reading `prHeld` next to `prDraft` and `prHeadSha`, and pass it to `markReadyDecision` as `held`. The seal still declares `ok`, records the spend and clears the assignment. Only the `pr-ready` write is missing.
- `readings` in `packages/fleet/src/server/entry/worker-loop.ts` (around lines 1130-1180, where `prDraft` and `prHeadSha` are set from the `WaitClock`): read the record once per pass that reaches row 13, through a new `WorkerLoopPorts.prHold` (a `PrHoldPersonStore`), and fold it with `prPersonHold(pr, reading)`. Compose the port in `workerLoopPorts` with `prHoldPersonFile(home)` (adapter in `packages/domain/src/adapters/pr-hold-person/`), where `home` comes from `stateHomeAtSync(context.repoRoot)`; `packages/fleet/src/shared/action-log.ts` has `stateHomeOfOpts`, which does the same for fleetd. The loop runs in a linked worktree, and the state home resolves to the common git dir, so the loop and fleetd read one file.

### Settled decisions — do not re-derive them

**The loop does not write the record, and a lift does not mark ready.** The loop is the reader only. Only `prHoldAt` and `prHoldLiftAt` write it. After a lift the next agent pass marks ready, or the person does. Do not add a `pr-ready` write to the lift workflow.

**A held PR stays a draft if it is one.** The seal carries no `pr-ready`. Do not convert a ready PR back to draft: a hold is about the merge, and slice 2 already refuses the merge.

**The loop still seals.** The assignment clear and the spend record are not conditional on the hold. A seal that skips them leaves the slice assigned to a loop that has nothing left to do. The test asserts `['declaration', 'slice-spend', 'assignment-clear']` exactly.

**Review and fixer arms do not change** (`[question-review-while-held]`). Do not touch `slice-pr-next.ts` review selection or fixer code.

**Fail closed on a read that does not answer.** The plan names `prPersonHold`'s three answers and leaves the failed read open. A read that fails (`ok: false`) holds, so `held` is `true` and no `pr-ready` is written. A wrong `pr-ready` is exactly the #3940 failure and a missed one costs one pass: the next pass reads again. `pr-hold-unreadable` also holds, by `prPersonHold`. A missing file (`absent`) does not hold. If you choose differently, say so in the PR body. An unread state home (`stateHomeAtSync` answers `unread`) is the same failed read: `held` is `true`.

**The other `pr-ready` writers are out of scope.** `workflows/approve.ts` (lines 466 and 671) and `packages/board/src/server/entry/approve.ts` also write `pr-ready`. The plan lists them in its Motivation and slices none of them: approval is a person's act. Do not read the hold there. If you think one needs it, report it.

**The hold reads no index row and no clock.** The same rule as slice 2: no expiry, no check of the PR's index row. A hold lasts until a person lifts it.

**Rules carried over from related work.**

- Absent is not false. A missing record is `no-record` and holds nothing. A `prHeld` left `undefined` by a caller that does not wire the port must not read as "not held" silently: make `prHeld` a required field of `AgentLoopReadings` so the compiler names every caller, as slice 2 did with `MergePorts.prHold`.
- Read the `ok` flag of a `PortResult`, never the emptiness of `value`.
- `prDraft: null` outside the wait stays `null`; `prHeld` outside the wait is `false` and nothing consults it there, as for `prDraft`.
- No new `function` declarations. Write an arrow.

### Done when

The plan's `## Slices` entry for this branch is the specification: `markReadyDecision` reads `held` and answers `false`; the worker loop reads the record and the seal carries no `pr-ready` write.

Assertions a naive implementation passes without:

- **`mark-ready.test.ts`:** a finished worker, open draft PR and matching head with `held: true` answers `false`. The existing "answers true" case gains `held: false` in its readings helper. This catches a decision that ignores the new field.
- **`workflows-agent-loop.test.ts`:** the checks-passed seal of a held PR carries no `pr-ready` write and still has `assignment-clear` and `slice-spend`. The paired case with `prHeld: false` still carries `pr-ready`. This catches an implementation that drops the write for every PR, and one that drops the whole seal.
- **A fleet test for `worker-loop.ts`'s readings:** a hold record on disk reaches `prHeld: true`; a lift record gives `false`; a missing file gives `false`; an unparseable file gives `true`; a failing store gives `true`. A compile error catches a missing port. It does not catch a port wired to an empty store.

Plus: the plan's single changeset (`.changeset/a-person-holds-a-pr-until-a-person-lifts-it.md`) and the one from slice 2 already exist, so add none unless the gate asks. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite. If the slice touches a `.sh` file, `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. It counts commands, not lines, stores no number and has no override. This slice should need no shell change.

### Bookkeeping

Open the PR with `plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Where `skills/plot/scripts/board/*.mjs` bundles change, do not commit the rebuild: `main` builds its own bundles (`scripts/check-no-bundle-diff.sh`).

### Scope guard

This branch owns `packages/domain/src/rules/mark-ready.ts`, `packages/domain/src/workflows/agent-loop.ts`, `packages/fleet/src/server/entry/worker-loop.ts` and their tests (`mark-ready.test.ts`, `workflows-agent-loop.test.ts`, the fleet worker-loop tests). It does not touch `rules/slice-pr-next.ts`, `workflows/merge.ts`, `workflows/pr-hold.ts`, the controller gate or board code: slices 1, 2, 4 and 5 own those. In flight at dispatch: `bug/the-board-holds-and-lifts-a-pr` and `bug/the-gate-refuses-a-shell-merge-of-a-held-pr` (not started; each touches the gate and board files this branch leaves alone). `CLAUDE.md` paragraphs and the README row belong to the board slice; do not write them here unless a changed behaviour makes an existing sentence false.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
