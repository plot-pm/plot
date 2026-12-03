## Implementation brief — a-bitbucket-run-reads-what-the-repository-has (slice: Changesets)

- **Plan (canonical):** `docs/plans/2026-12-03-a-bitbucket-run-reads-what-the-repository-has.md` on `main`
- **Approved:** 2026-12-03, jwloka, plan-PR #3858 merged
- **Branch:** `bug/a-repository-without-changesets-owes-none` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Slice 1 of 5, so nothing waits on it in code. The four slices below it start one after another in heading order, and none of them builds on this one.

### What to build

A Bitbucket repository with no Changesets setup got a false finding on every slice PR. Measured 2026-12-03 in the first Bitbucket run (Plot 2.40.0): `agentFinding` reports `owes a gate` for every PR branch that adds no `.changeset/*.md` (`packages/domain/src/rules/agent-finding.ts:76-81`), `ALL_GATES` holds `changesetGate` unconditionally (`packages/domain/src/rules/gates.ts:229-235`), and the board's `openGateOf` names the same gate (`packages/board/src/server/controllers/acting.ts:73-83`). The supervisor's correction loop can therefore ask an agent for a file the repository refuses. None of the three asks whether the repository uses Changesets.

The change is one reading, passed in as a value, and three places that obey it:

1. **The reading.** A repository uses Changesets where `.changeset/config.json` exists on the default branch (`origin/<default>`, never the working tree, which a desk may have changed). `Refs.showFile(ref, path)` (`packages/domain/src/ports/refs.ts:587`) already reads a file at a ref. Read the port's TSDoc and its adapter (`refs-git.ts`) first: if a missing path and a failed git call both answer `!ok`, add the distinction at the port rather than guessing from an error string. Model the answer as `'uses' | 'none' | 'unknown'`, the shape `changesetReading` already uses.
2. **`agentFinding`** gets one more reading, `usesChangesets`. With `'none'` the `owes a gate` arm is skipped and the function returns `null` at that point. With `'unknown'` it answers `'unknown'`, which keeps the finding the desk already holds — the arm `if (changeset === 'unknown') return 'unknown'` shows the pattern. Both callers of `changesetReading` build the readings (`packages/domain/src/workflows/agent-findings.ts:104` and `:168`: `writeAgentFindings` for the fleet pass and `finalAgentFinding` for the wrapper's final pass), and both need the reading. Read it once per pass, not once per desk.
3. **The supervisor's gate list.** `gatesFor` (`packages/fleet/src/shared/supervisor.ts:309`) already drops `planAnnotatedGate` on a reading it cannot make; it takes the same shape for `changesetGate`. The supervisor's world (`SupervisorWorld`, `:62-64`) holds `changesets` and `workspacePackages`; add the reading to the world beside them and read it once per tick.
4. **`openGateOf`** (`acting.ts:74`) answers `''` for a repository with no `config.json`, and for an unreadable one, because its own TSDoc already says "a gate this could not measure is one it must not claim".

`ALL_GATES` stays as it is. The five gates and their order are documented, and a repository that uses Changesets still gets all five.

### Decisions the plan settles — do not re-derive them

**The default branch is the source, not the desk.** The alternative was to test `existsSync(join(worktree, '.changeset/config.json'))`, which `changesetsIn` (`supervisor.ts:441`) does for the changeset files. A desk reads its own tree, so an agent that deletes or adds `config.json` on its branch would change its own gate. The plan fixes `origin/<default>` as the reading, and it is also what `finalAgentFinding` already compares against (`ports.refs.defaultBranch()`).

**One fact passed as a value.** The domain here takes readings as values, not ports: `agentFinding(readings)` and `gateFailures(readings.desk, gates)` stay synchronous and mock-free. Do not give either an `await` or a port.

**Absent is not false.** A read that fails answers `unknown`, never `none`. `none` is the one answer that removes a gate, so only a successful read of a ref that lacks the path may say it. The index and the findings carry the same rule: an empty result read as *no PR* refused four fully merged plans on 2026-08-27.

**A repository that uses Changesets is unchanged.** Every existing test of `owes a gate`, `changesetGate` and `openGateOf` keeps its meaning. Do not edit an existing assertion to make the new one pass; add the reading to the fixtures as `'uses'`.

**Not in this slice:** `plot-local-checks.mjs` and `check-changeset-packages.sh` read `.changeset/` in this repository, and this repository uses Changesets. Do not touch them. The board's Fleet label, the `jen` message and the other texts belong to `bug/the-bitbucket-run-messages-name-the-repair`.

### Done when

The plan's slice line is the specification: with no `.changeset/config.json` on the default branch, `agentFinding` reports no `owes a gate`, the supervisor runs no `changesetGate`, and the board's `openGateOf` names no gate. Its tests must fail before the fix. Assertions that exist because a naive implementation would pass without them:

- **A PR branch with no changeset in a repository without `config.json` yields `null`; the same branch with `config.json` still yields `owes a gate`.** It catches a fix that removes the finding for every repository.
- **`usesChangesets: 'unknown'` yields `'unknown'`, not `null`.** It catches a fix that reads a failed read as *no Changesets* and drops a finding the desk holds.
- **`gateFailures` with `changesetGate` filtered out passes a desk with no changeset, and the supervisor's `readAgent` filters it on a `none` reading.** It catches a fix that edits `agentFinding` and leaves the correction loop asking for the file. Test through `gatesFor` or the readings the supervisor builds, not only the rule.
- **`openGateOf` answers `''` for `none` and for `unknown`, and still names the gate for `uses` with no changeset.**
- **Both `agent-findings.ts` callers pass the reading.** A test of `writeAgentFindings` and one of `finalAgentFinding` each with a ports fixture whose `showFile` fails with a missing path. It catches a fix applied to the fleet pass and not to the wrapper's.
- **The reading is taken from the default branch**, asserted by the ref the fixture's `showFile` was called with.

Plus: a changeset in `.changeset/` for `plot` or `@plot-pm/board` as the files you touch require (description first, `bumps:` last; run `./scripts/check-changeset-packages.sh`). Name the local checks command, `node skills/plot/scripts/board/plot-local-checks.mjs`: run it before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`. This slice touches no `.sh` file, so `scripts/check-shell-lines.sh` does not bind it; if that changes, growth is paid for in the same change, by removing shell elsewhere or by writing the rule in the domain and asking it through a bundle. Do not commit a rebuilt board bundle.

TSDoc states current behaviour only: no history of the defect in comments. Arrow functions for anything you write. Name the actor `Agent`, and add no `Wave` where `Slice` is meant.

### Bookkeeping

When the PR is created, `plot-open-pr.sh` appends `→ #<number>` to this branch's line in the plan's `## Slices` section. Open the PR with `skills/plot/scripts/plot-open-pr.sh` and never `gh pr create`. Never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/agent-finding.ts`, `packages/domain/src/workflows/agent-findings.ts`, `packages/domain/src/ports/refs.ts` and its adapter only if the missing-path distinction needs it, `packages/fleet/src/shared/supervisor.ts`, `packages/board/src/server/controllers/acting.ts`, their tests, and one changeset. It does not edit `ALL_GATES`' contents or order, `checkChangeset`, the plan file, or any `.sh` file.

The other four slices of this plan are in flight after this one, in heading order: `docs/the-bitbucket-guide-names-its-keys` (adoption guide, `/plot-init`), `bug/a-stopped-fleet-reads-as-stopped` (`plot-fleetctl.sh`), `bug/a-merged-slice-offers-no-restart` (restart controller, `plot-fleetctl.sh`) and `bug/the-bitbucket-run-messages-name-the-repair` (`plot-host.sh`, `auto-dispatch.ts`, `default-branch-refresh.ts`, the board's Fleet section, `pr-reader.log`). The plan `the-fleet-reviews-a-bitbucket-pull-request` shares no code with this one. Run `git fetch origin` and check `git log origin/main -- packages/fleet/src/shared/supervisor.ts` before you start, because `supervisor.ts` is a busy file.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
