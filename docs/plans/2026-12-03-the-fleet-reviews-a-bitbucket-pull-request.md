# The fleet reviews a Bitbucket pull request

> A Bitbucket PR row carries its `base`, so fleetd reviews and fixes a Bitbucket slice PR, and the defects the first person's Bitbucket run found on 2026-12-03 are fixed or documented.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:**
- **Story:**
- **Review:** pr
- **Impl:** own branches

## Changelog

- On Bitbucket, the PR rows of both readers carry `base`, so fleetd's review and fixer passes act on a slice PR. A review or fixer pass that drops a row for an unread base logs the count once per pass.
- A repository with no `.changeset/config.json` owes no changeset: fleetd's AgentMonitor, the supervisor's gates and the board name no changeset gate there.
- `/plot-fleet --status` after `/plot-fleet --stop` reports a stopped fleet, not an interrupted start.
- A claimed slice whose PR merged reads as merged in `/plot-fleet --status` and the stop summary, and the restart controller refuses it.
- The adoption guide's Bitbucket section names `jen` 0.5.0, the `jen` file store, `Implement command`, `Brief command` and `Default branch job`, and `/plot-init` proposes `Implement command`.
- The `jen` version message names 0.5.0, the no-brief line names the default branch, the default-branch skip line names `Default branch job`, the board labels the parallel-agents cap as a cap, and `pr-reader.log` records each change of read mode.

<!-- Board impact: the board's Fleet section relabels the parallel-agents cap, and the board stops naming a changeset gate in a repository without changesets. No plan-format, template or docs/plans change. -->

## Motivation

On 2026-12-03 Ralph Bänziger ran the Bitbucket run sheet in a Bitbucket code repository with Plot 2.40.0. The fleet built one slice to a merged PR (#77 there), and a person wrote the brief, reviewed the PR and merged it. The run record is `docs/bitbucket-person-run` of plan `plot-runs-in-a-bitbucket-code-repository`. Each finding below was checked against `origin/main` at `cf3168739` on 2026-12-03.

- **No Bitbucket PR row carries `base`.** The shell reader ends its stream with `jq -c 'del(.base)'` (`skills/plot/scripts/plot-host.sh:2216`, `bb_fold_mergeable_stream`). The in-process reader removes it too (`packages/domain/src/adapters/host/bitbucket-pr-listing.ts:297`, `const { base: _base, ...output } = folded;`). `fleetScopeRow` answers `base-unread` for a row with no `base` (`packages/domain/src/rules/fleet-scope.ts:135`), and the review and fixer passes log nothing for it. Measured: 0 of 77 rows in the run's `bitbucket.json` carried `base`, with either reader. A GitHub row carries `base` (`packages/domain/src/rules/github-pr-row.ts:49`), and the Bitbucket row projection computes it (`packages/domain/src/rules/bitbucket-pr-row.ts:51`) before both readers drop it.
- **A changeset gate in a repository without changesets.** `agentFinding` reports `owes a gate` for every PR branch that adds no `.changeset/*.md` (`packages/domain/src/rules/agent-finding.ts:76-81`). `ALL_GATES` holds `changesetGate` unconditionally (`packages/domain/src/rules/gates.ts:229-235`), and the board's `openGateOf` names the same gate (`packages/board/src/server/controllers/acting.ts:73-83`). None asks whether the repository uses Changesets.
- **A stopped fleet reads as an interrupted start.** `--stop` removes the start marker and keeps the unit file (`skills/plot/scripts/plot-fleetctl.sh:1416`). `fleet_install_state` reads a unit file without a marker as `interrupted` (`:686-689`), so `--status` after a normal stop prints "A --start filled this unit and did not finish".
- **A merged slice reads as failed.** `--status` named the merged slice `failed (pid 3067)`, and the stop summary said "No PR exists yet" and offered `plot-restart-command.mjs` on the merged branch. Both read the worker process and the desk. The restart controller refuses a live loop, a PR in review, a `PLOT-BLOCKED` marker and an unattended caller, and not a merged PR.
- **The guide names no key the run needed.** `docs/adoption-guide.md` names neither `Implement command`, `Brief command` nor `Default branch job`, and gives no `jen` version. `/plot-init` proposes neither command key. `Default branch job` exists since #2306 (2026-10-21, `packages/domain/src/adapters/host/ci-overlay.ts:61`) and is documented nowhere outside plans.
- **Texts.** `plot-host.sh:2066-2068` asks for "jen 0.4.0 or later with `api`", and `api` ships in `jen` 0.5.0. `auto-dispatch.ts:484` prints `origin/main` whatever the default branch is. `default-branch-refresh.ts:415` logs `CI did not answer` without naming `Default branch job`. The board shows `parallel agents 3` beside `1 free`. `pr-reader.log` kept its 14:42 `host reads:` line after the reader's mode changed.

## Design

### Approach

- **`base` stays on the stored row.** Both Bitbucket readers keep the `base` the row projection computes, so a Bitbucket row has the shape a GitHub row has. The shell reader and the in-process listing are a declared duplicate (`packages/domain/corpus/bitbucket-pr-listing.corpus.test.ts`, `bitbucket-pr-listing-jenkins.corpus.test.ts`): both sides change in one slice, and the fixtures are re-recorded with `corpus/record-bitbucket-pr-listing.mjs`, never edited to pass. The review and fixer passes log one line per pass with the count of rows dropped as `base-unread`, so a missing field is visible in `fleetd.log`.
- **Changesets are read from the repository.** A repository uses Changesets where `.changeset/config.json` exists on the default branch. Where it does not, `agentFinding` reports no `owes a gate`, the supervisor's gate list omits `changesetGate`, and `openGateOf` answers `''`. The reading is one fact passed in as a value, as the domain's readings are.
- **A stop leaves a stop record.** `--stop` writes a stop marker beside the start marker when the supervisor unloads, and `fleet_install_state` answers `stopped` for a unit file with a stop marker. `--start` removes the stop marker. The `summary:` line keeps its exit codes; `install=` gains the word `stopped`.
- **A merged slice is read from the index.** `--status`, the stop summary and the restart controller read the PR index's terminal answer for the slice's branch, MERGED rows only, as *A Decision Reads The Index* allows. A MERGED row makes the status line say `merged (PR #N)`, the stop summary offer no restart, and the restart controller refuse `merged`. A missing row changes nothing: the index never says no.
- **The guide names the keys.** The Bitbucket section names `jen` 0.5.0 in its `Check:` lines, `JEN_SECRET_BACKEND=file` as the store fleetd's in-process Jenkins client reads, `Implement command` for the board's Write brief and Start work, `Brief command` with the fact that it briefs every approved plan that has no brief, and `Default branch job` for a default branch that builds in another job. `/plot-init` proposes `Implement command` where it proposes the fleet keys.

### Open Questions

- [ ] `[question-base-reason]` Did dropping `base` serve a reader that compares the Bitbucket row with an older row shape? `git log -S'del(.base)'` names `762022739` (Merge-tree reading, #2207), which added `base` for the mergeable fold only. Recommended: no other reader needs the field absent; the slice confirms this and states it in its commit message.
- [ ] `[question-index-version]` Do stored Bitbucket rows without `base` get re-read at once? Recommended: bump `PR_INDEX_VERSION`, so a stored index reads as another version and the next pass makes a full read; otherwise the rows wait for the 24 h full read (`PR_FULL_READ_MS`).
- [ ] `[question-jen-keychain]` Does fleetd read `jen`'s macOS keychain? Recommended: no. A keychain read spawns `security` on every token read, and two copies of one rotating refresh token end one of the two sessions. The guide names the file store instead, so fleetd and `jen` share one store.

## Slices

### Base

- `bug/bitbucket-pr-rows-carry-their-base` — both Bitbucket PR readers keep `base` on every row (`plot-host.sh` `bb_fold_mergeable_stream`, `bitbucket-pr-listing.ts` `project`), the corpus fixtures are re-recorded, and the review and fixer passes log the count of rows dropped as `base-unread` once per pass <!-- builds: the base field on a Bitbucket PR row --> <!-- tests: the Bitbucket listing corpus tests pass against re-recorded fixtures with base on every row on both sides; a contract test of plot-host.sh pr-list --rich over a stubbed bb prints base; fleetScopeRow answers in-scope for a Bitbucket slice row into the default branch; a review pass over a row with no base logs one base-unread line -->

### Changesets

- `bug/a-repository-without-changesets-owes-none` — with no `.changeset/config.json` on the default branch, `agentFinding` reports no `owes a gate`, the supervisor runs no `changesetGate`, and the board's `openGateOf` names no gate <!-- builds: the uses-changesets reading --> <!-- tests: domain tests that fail before the fix: a PR branch with no changeset in a repository without config.json yields no finding; the same branch with config.json still yields owes a gate; gateFailures without the changeset gate passes a desk with no changeset -->

### Guide

- `docs/the-bitbucket-guide-names-its-keys` — the adoption guide's Bitbucket section names `jen` 0.5.0, `JEN_SECRET_BACKEND=file`, `Implement command`, `Brief command` and `Default branch job`, and `/plot-init` proposes `Implement command` <!-- tests: test/reconcile/adoption-guide.test.mjs passes with every key the section names known to plot-config.sh -->

### Stop

- `bug/a-stopped-fleet-reads-as-stopped` — `plot-fleetctl.sh --stop` writes a stop marker when the supervisor unloads, `--start` removes it, and `--status` reports `install=stopped` for a unit file with a stop marker <!-- builds: the fleet stop marker --> <!-- tests: contract tests in test/reconcile: --status after --stop prints install=stopped and no interrupted text; a --start that did not finish still reads interrupted; --start after --stop removes the marker -->

### Merged

- `bug/a-merged-slice-offers-no-restart` — `--status`, the stop summary and the restart controller read the PR index's MERGED row for a claimed slice's branch: the status line names the merged PR, the stop summary offers no restart, and the restart controller refuses `merged` <!-- builds: the merged refusal of the restart controller --> <!-- tests: a restart of a branch with a MERGED index row refuses merged; a branch with an OPEN row or no row is unchanged; --status prints merged for a dead worker whose branch has a MERGED row -->

### Messages

- `bug/the-bitbucket-run-messages-name-the-repair` — `plot-host.sh` asks for `jen` 0.5.0, the no-brief line names `origin/<default>`, the default-branch skip line names `Default branch job`, the board labels the parallel-agents cap as a cap beside the free count, and `pr-reader.log` gains a `host reads:` line on each change of mode <!-- tests: a contract test of pr-state --with-checks against a stub jen without api prints 0.5.0; the no-brief line names origin/develop for a repository whose default branch is develop; the skip line names Default branch job; a board test reads the cap label; the reader logs a second host reads line after its transport changes -->

## Notes

Created on 2026-12-03 from the first person's Bitbucket run of 2026-12-03 (Ralph Bänziger, Plot 2.40.0). The intended sprint is `plot-builds-axsy`, which ends 2026-12-12; this plan is not yet in its sprint file.

This plan replaces the slice `bug/fixes-from-the-bitbucket-run` of plan `plot-runs-in-a-bitbucket-code-repository`, which was a placeholder for the fixes the run would name. That plan's file is left unchanged here, because its run record is written on `docs/bitbucket-person-run`.

Heading order is the order rule, so the slices start one after another. No later slice depends on `Base` in code; the order is the priority order.

Proposed MoSCoW tiers:

| Slice | Tier | Reason |
| --- | --- | --- |
| `bug/bitbucket-pr-rows-carry-their-base` | Must | Without `base`, fleetd never reviews or fixes a Bitbucket PR, so the unattended loop stops at every slice PR. |
| `bug/a-repository-without-changesets-owes-none` | Should | Every slice PR in a repository without changesets gets a false finding, and the supervisor's correction loop can ask an agent for a file the repository refuses. |
| `docs/the-bitbucket-guide-names-its-keys` | Should | The next person on Bitbucket stops at the same four keys without it, and it is docs only. |
| `bug/a-stopped-fleet-reads-as-stopped` | Should | After every normal stop, `--status` prints a repair for a fault that does not exist. |
| `bug/a-merged-slice-offers-no-restart` | Could | A person can see the merged PR on the host; the wrong offer costs a refused or wasted restart, not lost work. |
| `bug/the-bitbucket-run-messages-name-the-repair` | Could | Each message is wrong in text only; the behaviour behind it is correct. |

Findings reshaped or dropped after the check against `origin/main` at `cf3168739`:

- **Brief one plan (run finding 3): reshaped to docs.** A per-plan brief exists: the board's Write brief and Start work run `/plot-implement <slug>` through `Implement command` (`packages/board/src/app/components/WriteBriefButton.tsx`). What is missing is the key in the guide and in `/plot-init`. `Brief command` briefing every approved plan with `no-brief` is its documented behaviour (`docs/automation-spectrum.md:29`), so the guide names it and no slice scopes it.
- **`jen` keychain (run finding 4): reshaped to docs.** Without a file credential, fleetd's Jenkins reads stay on the shell, where `jen` reads its own keychain; the checks read `unknown` in the run because `jen` 0.4.0 has no `api`, not because of the keychain. See `[question-jen-keychain]`.
- **Default-branch CI reading (run finding 5): reshaped to docs and a message.** `Default branch job` names the default branch's job since #2306 and is read by both `ci-overlay.ts:61` and `build-jenkins.ts:143`. The run did not declare it because nothing documents it.
- **`plot/state` deleted on merge (run finding 8): dropped.** Plot opens the sync PR through `state-sync.ts:197` → `plot-host.sh pr-create` → `bb pr create`, which passes no `--close-branch`, and `bb` 1.15.3 sends `close_source_branch: false` on create and on merge unless `--close-branch` is given. The run report names "the `bb pr create` default" as the cause and does not record the `bb` version or how PR #78 there was merged. The next booking recreates a missing state ref from `origin/<default>` (`packages/board/src/server/entry/ladder.ts`, `cutBooking`), so no Plot code needs a change.
- **`no PR yet` on the board one minute after the PR opened (run finding 7, first part): not sliced.** The Work row reads the PR listing (`packages/domain/src/rules/delivery-work-columns.ts:72`), and the run's index carried PR #77 at its 15:35 write, eight minutes after the PR opened. The row followed the listing cadence.
