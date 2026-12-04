## Implementation brief — a-bitbucket-run-reads-what-the-repository-has (slice: Merged)

- **Plan (canonical):** `docs/plans/2026-12-03-a-bitbucket-run-reads-what-the-repository-has.md` on `main`
- **Approved:** 2026-12-03, jwloka, plan-PR #3858 merged
- **Branch:** `bug/a-merged-slice-offers-no-restart` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR

The slice is the fourth of five and a Could. Heading order is the order rule, and no slice depends on another in code. `bug/a-repository-without-changesets-owes-none`, `docs/the-bitbucket-guide-names-its-keys` and `bug/a-stopped-fleet-reads-as-stopped` are already started. `bug/the-bitbucket-run-messages-name-the-repair` follows this one.

### What to build

**The failure, measured 2026-12-03 in a Bitbucket run on Plot 2.40.0.** The fleet built one slice to a merged PR (#77 there). `/plot-fleet --status` then named the merged slice `failed (pid 3067)`. The stop summary said "No PR exists yet" and offered `plot-restart-command.mjs` on the merged branch. Both read the worker process and the desk, and neither reads the host. The restart controller refuses a live loop, a PR in review, a `PLOT-BLOCKED` marker and an unattended caller. It does not refuse a merged PR.

**Why the controller does not already refuse.** `restartBranch` (`packages/fleet/src/shared/restart-command.ts`) reads the PR through `adapterReaders(...).pr`, which calls `hostShell(...).prState(branch)`. On Bitbucket the merged branch can have no open PR and a deleted ref, so `prState` answers `null` and the reading is `{ reachedReview: false, ... }`. `restartWorker` (`packages/domain/src/workflows/dispatch-verbs.ts:191`) then sees a branch with no PR and a dead worker, and decides. The refusal `reached-review` exists for an open, merged or closed PR, but only when the host names that PR.

**Three changes, one reading.**

1. **The reading.** Read the PR index's rows (`.plot/state/index/<backend>.json`, decoded with `decodePrIndex`, never `jq`) and ask whether the branch has a settled MERGED row. `indexSettledMergedHeads` (`packages/domain/src/rules/known-pr.ts:84`) already answers it: a merged, non-draft row and no `OPEN` row on the same head name. Reuse it. Do not write a second merged rule.
2. **The restart controller.** Add the refusal `merged`. `ContinueRefusal` (`packages/domain/src/entities/continue-refusal.ts`) gains the word, `RESTART_REASONS` in `restart-command.ts` maps it, and `restartWorker` takes the reading as a value, as the domain's readings are. A MERGED row refuses before the worker reading is used, with a detail that names the PR number where the row carries one.
3. **`--status` and the stop summary.** A claimed slice whose branch has a MERGED row prints `merged (PR #N)` in place of its worker word. The stop summary offers no restart for it and does not print "No PR exists yet". Locate both texts with `grep -rn "No PR" packages/*/src skills/plot/scripts/*.sh` and `grep -rn "pid " packages/domain/src/rules/fleetctl-start.ts`. The restart offer's own rule is `restartOffered` (`packages/domain/src/rules/restart-offer.ts`), and the board's Restart button reads it through `delivery-view.ts`. A merged branch must not offer Restart there either, so the new reading reaches `restartOffered` as an argument rather than as a second check in a component.

### Decisions the plan settles — do not re-derive them

**The index answers, and it answers MERGED only.** *A Decision Reads The Index* states the licence: only a terminal answer is read from the index, and a `MERGED` row cannot revert on the host. `OPEN`, `CLOSED` and draft rows are stale in either direction. So `merged` comes from a MERGED row and from nothing else.

**The index never says no.** A missing store, a missing row, an old-version or unparseable store and a missing bundle each leave the restart, the status line and the stop summary exactly as they are today. A branch with an OPEN row, or no row, is unchanged. The tests must name these four cases, because a naive implementation that reads "no MERGED row" as "not merged" passes the happy path and breaks the invariant.

**Not a host call.** The alternative is a `pr-merged` call per branch from `--status`. That is a bought answer on every status read, and on Bitbucket it is the answer that failed in the run. `plot-pr-merged.sh` and the host's `mergedAt` stay the authority for destructive decisions (*One Answer To "Did This Land"*). A restart is not destructive: a wrong `merged` costs a refused restart that a person can see on the host. This is why the index is enough here.

**Not ancestry.** `git merge-base --is-ancestor` disagreed with the host on ten of ten merged branches on 2026-09-04, because squash-merge rewrites the commits. `scripts/check-ancestry-decisions.sh` is a live gate, and this change needs no ancestry call.

**`merged` is a Worker-side fact refined by the index, not a new process state.** Do not add a ninth value to the eight worker states. *The Domain Package* in `CLAUDE.md` separates what the process does from what the Agent owes. The status line's `merged (PR #N)` is a reading of the slice, so it lives where the slice's reading lives and does not enter the process enum.

**Rules carried over unchanged.** Absent is not false. Read the exit code, not the emptiness. Arrow functions for every function you write. A TSDoc block states what an export does, returns and refuses, and holds no history of the decision. The domain takes readings as values and performs no I/O.

### Done when

The plan's slice line is the specification:

- a restart of a branch with a MERGED index row refuses `merged`
- a branch with an OPEN row or no row is unchanged
- `--status` prints `merged` for a dead worker whose branch has a MERGED row

Assertions that exist because a naive implementation would pass without them:

- **Index misses leave the old behaviour.** One test each for a missing store, a missing row, an other-version store and an unparseable store. A restart still proceeds, and `--status` still prints the worker word. This catches *no row read as not merged*.
- **OPEN beside MERGED does not refuse.** A branch with an OPEN row and an older MERGED row on the same head name is not settled merged (`indexSettledMergedHeads` drops it), so the restart proceeds. This catches a reading built from the MERGED rows alone.
- **A draft MERGED row does not refuse.** This catches a reading that skips the non-draft test.
- **The stop summary and the status line agree with the controller.** One merged branch gives `merged (PR #N)`, no restart offer, and the controller refusal `merged`, from one reading. This catches three readings that drift.
- **The board's Restart is disabled for it, with the reason.** *No Hidden UI* applies: the control shows and names the missing criterion. One browser test proves the label shows. The decision is a domain property asserted in a unit test (*Every rendered state is a domain property*).

Plus: no board-artifact diff (`scripts/check-no-bundle-diff.sh`), and a changeset with the description first and the `bumps:` block last, under package `plot` or `@plot-pm/board`. For tests, run the local checks command before each push and run what it prints: `node skills/plot/scripts/board/plot-local-checks.mjs`. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite, and not `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. If the change touches a `.sh` file, pay for the growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines. Joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. The gate stores no number and has no override. Prefer the domain and a bundle, so no shell grows.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns the restart refusal and its readings (`packages/fleet/src/shared/restart-command.ts`, `packages/domain/src/workflows/dispatch-verbs.ts`, `packages/domain/src/entities/continue-refusal.ts`, `packages/domain/src/rules/restart-offer.ts`), the `--status` and stop-summary texts, the tests for each, and the board's `delivery-view.ts` offer.

Other slices of this plan hold other files, and none overlaps in code:

- `bug/a-repository-without-changesets-owes-none` (#3865) holds `agent-finding.ts`, `gates.ts` and `acting.ts`.
- `bug/a-stopped-fleet-reads-as-stopped` (#3872) holds `plot-fleetctl.sh`'s stop marker and `fleet_install_state`. **It edits the same script as the stop summary.** Read `origin/main` before editing `plot-fleetctl.sh`, and keep the diff to the summary text.
- `bug/the-bitbucket-run-messages-name-the-repair` waits behind this slice and holds `plot-host.sh`, `auto-dispatch.ts`, `default-branch-refresh.ts` and the board's cap label.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
