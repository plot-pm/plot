## Implementation brief — a-refused-desk-reset-is-retried-and-named

- **Plan (canonical):** `docs/plans/2026-12-10-a-refused-desk-reset-is-retried-and-named.md` on `main`
- **Approved:** 2026-12-10, jwloka, plan-PR #4130 merged
- **Branch:** `bug/a-refused-desk-reset-is-retried-and-named` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** the PR, per repo convention
- **Issue:** #4127

The plan has one slice. Nothing waits on it and it waits on nothing.

### What to build

Measured on 2026-12-08: agent `b6f20791` met a refused desk reset on `bug/an-absent-spawn-contract-blames-no-spawner`. The slice stayed held as `refused` for two days and four auto-dispatch passes, until a person ran `plot-dispatch-command.mjs --branch`. Two more refusals, 2026-11-24 and 2026-12-10, ended the same way. The line fleetd printed named no git error, and auto-dispatch reported the plan as `in-flight`.

Four changes, one chain. The cause is dropped at the port, so nothing downstream can name it, and a retry that nobody can read repeats the refusal.

1. **Cause at the port.** `resetOnto` in `packages/domain/src/adapters/trees/trees-git.ts` (about line 692) returns `failed<void>()` with no reason at the `checkout --detach` step and at the end, where both branch checkouts failed. Pass the first line of the refusing step's stderr, at most 200 characters, to `failed(reason)`. `failed` already accepts one (`port-result.ts:33`), so no port shape changes. For the two branch checkouts, use the stderr of the second (`checkout <branch>`) attempt. Mirror the behaviour in `trees-fixture.ts`. Update the TSDoc of `resetOnto` to name the two failing steps.
2. **Cause on the record.** `AgentLoopReadings` gains `takeUpCause: string`, empty where none is known. `worker-loop.ts` reads it from the failed result (`takeUpLine` is near line 1417). `agent-loop.ts` row 4 writes the `refused-slice` reason as `the desk reset at take-up was refused: <cause>, claim: <claim>`. `takeUpLine` prints the same cause. The queue's refusal line reads the record, so it needs no edit.
3. **One retry.** New rule `packages/domain/src/rules/refused-retry.ts` exports `REFUSED_RETRY_MS` (10 minutes) and `refusedRetryDue(at, reason, retries, now)`, which answers `due`, `waiting` or `spent`. Only a reason that starts `the desk reset at take-up was refused` is ever retried. fleetd's tick (`packages/fleet/src/server/entry/registryd-main.ts`) calls `RefusedSliceRecord.release(branch)` for a due branch and writes a retry mark to `.plot/state/refused-retries.tsv` under the common git dir, beside the record. The next refusal of the same branch finds the mark and reads `spent`. A person's dispatch clears the mark with the hold. The mark store is a port with a file adapter and a fixture, following `adapters/refused-slices/`.
4. **Place and name the leftover.** `delivery-placement.ts` gains the You reason `slice-refused` in group `unblock`, verb Dispatch, action `dispatch`. The row names the slice, the cause and the `dispatchCommandHint` command. `refusedDispatchAction` in the same file answers enabled where the branch is startable, and otherwise disabled with the missing criterion in words (`no brief`, `slice not claimable`, `agent live`). `PlanSkipReason` in `rules/auto-dispatch.ts` gains `refused`, and `skippedPlans` takes the set of refused branches and counts such a branch under `refused` before `flying`.

### Settled decisions — do not re-derive them

- **The cause comes from git's stderr at the adapter, not from a guess in the loop.** The comment at `trees-git.ts:719` says the usual cause is another worktree holding the branch, and no line recorded it. A reason invented in `agent-loop.ts` would name the usual cause and not the actual one.
- **The reset gate stays as it is.** `resetOnto` runs `checkout`, never `reset --hard`, so `the-reset-gate-refuses-a-head-move-without-hard` is not in this path. Do not touch the gate.
- **One retry, not a backoff.** A second refusal of the same branch stays held. `[question-retry-bound]` recommends one retry at 10 minutes, then a person, and measuring the spent count in the run log before a second constant. Add no second constant.
- **A refusal of any other origin is never retried by this rule.** A refused `commit` or `push` writes no `refused-slice` today, and `refusedRetryDue` answers `spent` or never `due` for any reason that is not the desk-reset sentence. The prefix test is on the reason text, so item 2's wording must keep the prefix `the desk reset at take-up was refused`.
- **`[question-retry-vs-person]`: skip the retry where the cause names a held branch.** Another worktree holding the branch needs a person or a reap, and a blind retry re-fails. Where the stderr says the branch is checked out or used by another worktree, `refusedRetryDue` answers `spent` at once, so the row shows under You without waiting 10 minutes. Test this case. If the stderr wording differs between git versions, match on `already checked out` and `already used by worktree`, and name the two strings in the TSDoc.
- **`[question-in-flight-cause]`: confirm before you fix.** The plan reads the `in-flight` report as `pruneInFlight` keeping a mark for a startable refused branch (`rules/auto-dispatch.ts:894-945`), where a delivery pass renews the mark past the 90 s TTL. Write the failing `skippedPlans` test first, from a pulse that holds the refused branch, and let it show the cause. If the cause differs, state the finding in the PR and fix what the test shows. Do not widen `pruneInFlight` on the plan's guess.
- **No `.tsx` decides a view state.** The placement reason, the verb and the enabled state are domain properties, asserted in domain unit tests. The board reads them. Add no component logic, and add a browser test only if the Delivery tab needs one proof that the row shows.
- **The control is always shown.** The dispatch action on the `slice-refused` row is disabled with its reason, never hidden (see the repo's no-hidden-UI rule).
- **Carried over unchanged.** Absent is not false: a missing retry mark means no retry happened, and an unreadable mark file must not read as `spent` silently, so name it in the tick line. Read the exit code, never the emptiness of stdout.
- **Domain style.** New code in `packages/domain` uses arrow functions and factual TSDoc, with no history narrative. A function you write in a board or test file is an arrow too. The domain imports `zod` and nothing else outside `adapters/`, and the retry mark is read through a port, not a direct `fs` call.
- **Arrow of the tick call.** `registryd-main.ts` is a controller: it calls the domain, never spawns. Add no `spawn` or `execFile` site. The CI ratchet counts them.

### Done when

The plan's `## Done when` list is the specification. The plan names these tests, each failing before the change:

- `packages/domain/test/trees-git.test.ts`: `resetOnto` over a repository where the base does not exist answers `failed` with the checkout stderr, and where another worktree holds the branch answers `failed` naming it. Catches an implementation that still returns the bare `failed<void>()`.
- `packages/domain/test/workflows-agent-loop.test.ts`: a refused `desk-reset` with `takeUpCause` set writes a `refused-slice` whose reason holds the cause. Catches a reason that still carries only the claim.
- `packages/domain/test/refused-retry.test.ts`: `due` at the bound, `waiting` below it, `spent` after one retry, never `due` for a non-reset reason, `spent` at once for a held-branch cause.
- `packages/domain/test/delivery-placement.test.ts`: a spent refused slice places under You › Unblock with reason `slice-refused`, and `refusedDispatchAction` is disabled with `no brief` where none exists. Catches a placement that hides the action.
- `packages/domain/test/auto-dispatch.test.ts`: `skippedPlans` names a plan whose only eligible branch is refused and in flight as `refused`.
- `packages/fleet/test/unit/registryd-main.test.ts`: a counting record shows the tick releases a due branch once and not a second time. Catches a retry that loops every tick.

Plus the repo gates: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to count; if you find you must touch one, pay for any growth in the same change. Add a changeset in the `plot` package with the description first and the `bumps:` block last (see CLAUDE.md, Versioning). Commit no generated bundle (`scripts/check-no-bundle-diff.sh`). Update the TSDoc of `resetOnto`, `RefusedSliceRecord` (its "nothing ages out" paragraph, which is now false) and `skippedPlans`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns:

- `packages/domain/src/adapters/trees/` (`trees-git.ts`, `trees-fixture.ts`)
- `packages/domain/src/adapters/refused-slices/` and `ports/refused-slices.ts`, plus the new retry-mark port and adapter beside them
- `packages/domain/src/workflows/agent-loop.ts`
- `packages/domain/src/rules/refused-retry.ts` (new), `delivery-placement.ts`, `auto-dispatch.ts`
- `packages/fleet/src/server/entry/worker-loop.ts`, `loop-writes.ts` and `registryd-main.ts`, only for the lines above
- the matching tests

Branches in flight that could collide, read from `origin` at dispatch: `bug/a-large-bitbucket-store-narrows-the-merged-set`, `bug/one-open-listing-per-fleetd-pass` and `bug/the-default-label-refusal-names-its-own-stop` touch fleetd's PR and listing passes and may edit `registryd-main.ts` in other places. `feature/the-board-serves-under-a-path` touches the board server. Rebase on `origin/main` before you push; none of them holds the files named in items 1 to 3.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
