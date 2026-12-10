# Panel, round 1

Subject: `docs/plans/2026-12-10-drop-matches-a-desk-by-either-path-form.md`. Code: `origin/main` at `f2cf27e5f`. Lenses: correctness, operator, factory-fit. Commitment: `Position: proceed|amend|reject`, gated with `plot-panel.mjs check` (all three committed on the first ask, no send-back).

Reconciliation: `unanimous	amend	correctness,operator,factory-fit`

## Positions and evidence

| Juror | Position | Evidence kind |
|---|---|---|
| correctness | amend | read: `drop.ts`, `registry.ts`, `desk-manifest.ts`, `drop.test.ts`, `registry.test.ts`; ran: git reads only, no tests |
| operator | amend | read: `drop.ts`, `registry.ts`, `merged-desk.ts`, `drop.test.ts`; ran: git reads only, no tests |
| factory-fit | amend | read: the same sources plus four open plan branches; ran: git reads and `gh pr list --search "Plan:" --state open`, no tests |

All three confirm the defect on `origin/main`: `drop.ts` matches `entry.worktree` to the listed path as a plain string, and `branchOf` resolves only the manifest side. All three hold the domain rule `deskBranch` sound and inside the layering rule. `registry.ts` and `drop.ts` are unchanged between `13bfe341f` and `f2cf27e5f`. No open plan touches these files (factory-fit).

## Disagreements

No juror disagrees on the position. Two jurors differ on the detail of one amendment:

- **What the registry exports for the drop.** Correctness asks for one exported reading builder that both `branchOf` and the drop call. Operator accepts either the realpath helper or a reading builder. Factory-fit asks that the drop build its own input from its own lister call, through a helper `registry.ts` exports. They agree that the drop cannot reach the readings `readRegistry` builds, because the drop runs in a separate request and those readings are local variables. The plan must choose one export.
- **The "starts no `git` process" test.** Correctness says the claim behind it is overstated: only the 6 drop cases that use `waiting` liveness and pass no `worktrees` reach `gitWorktrees`. Factory-fit asks to replace or remove the test. Operator asks the slice to say how the absence is observed. They agree that the test, as written, does not fail first.

## Shared blind spot

No juror ran a test. Every "fails before the change" verdict comes from reading code paths, not from running them. That includes the fleet-test direction claim (only manifest-real / listing-symlinked fails today). An earlier, unrecorded panel in `.plot/panels/drop-matches-a-desk-by-either-path-form/` has the same blind spot and the same main finding about exported readings, and the plan was not amended after it. All three lenses also accept that `drop` and `branchOf` must share one function. None asks whether sharing only the realpath readings is enough.

## Amendments

1. Rewrite `[decision-one-resolver]`: delete "the registry exports the readings it already builds", and name the one export in `packages/fleet/src/shared/registry.ts` that the drop calls (a reading builder over one entry and a `WorktreeInfo[]`, or the exported `realpathOrUndefined`). The drop must build its readings from its own lister call. Add that export to the slice's builds list.
2. Correct the references: `branchOf` is at `packages/fleet/src/shared/registry.ts:895-898`, not `registry.ts:903-906`. The synthesis loop is at `:862-887`.
3. Retarget the fleet test to `packages/fleet/test/unit/registry.test.ts`. Drive it through `readAgentRegistryWithInfo`, not `readRegistry`, and assert `entry.state`. Mark the manifest-in-real-form / listing-in-symlinked-form case with `branch: ''` as the one that fails before the change. The reverse direction already passes through the existing fallback.
4. Name the inputs of the drop symlink cases: `waiting` liveness, a cleared `branch`, a merged index row, a dead pid, and a realpath'd fixture directory. Assert the reason `manifest removed — agent was finished`, not only `dropped: true`.
5. Add a drop case for a live worker: symlinked manifest, real listed path, merged branch, `pidAlive: () => true`. It must assert `dropped: false`, a reason matching `/still running/`, and that the manifest file is still present.
6. Restate the LOW finding: `git` runs only in the 6 drop cases that use `waiting` and pass no `worktrees`. Replace the "starts no `git` process" test with an observable assertion, such as a counting lister injected as the default, or remove it. Say what the default-lister pin asserts, independent of where `TMPDIR` lives.
7. Add a domain case for an empty desk path. List the two other drop docblocks that say "mirrors" under Docs to update.
8. Tick `[question-synthesis-join]` with its recommendation. State that no page under `docs/domain/` mentions `deskManifest`. Name the changeset package.
