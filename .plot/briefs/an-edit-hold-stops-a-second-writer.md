## Implementation brief — a-person-amends-a-slice-in-review (slice: Edit hold)

- **Plan (canonical):** docs/plans/2026-12-07-a-person-amends-a-slice-in-review.md on main
- **Approved:** 2026-12-07, jwloka, plan-PR #3979 merged
- **Branch:** `bug/an-edit-hold-stops-a-second-writer` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, `plot/review` status on the PR head)

This is the first slice in heading order. `bug/a-desk-edited-after-its-ending-is-left`, `bug/an-amendment-names-its-own-heading`, `bug/amend-hands-a-slice-in-review-an-instruction` and `bug/the-board-amends-a-slice-in-review` wait on it; the amend slice writes the amendment record this slice reads, so write the record's shape here and keep it stable.

### What to build

On 2026-12-07 at about 15:34 fleetd read a person's hand edits on two desks as a dead run's leftovers, started a fresh agent over them, and the agent reset some edits and committed half-finished ones (`6360e5c14` on `bug/a-claim-only-release-asks-the-pr-index`); PRs #3971 and #3974 were closed. This slice adds the signal that stops it: an **edit hold**, a record a person writes before a hand edit, and the readers that stop every second writer while it holds. It adds no amend controller and no board control (later slices).

Build, in order:

1. **The store.** Two records per branch under `.plot/state/edit-hold/` in the common git dir: `<branch>.json` (a person's last act, `hold` or `lift`, with `at`, `by`, `reason`) and `<branch>.amend.json` (`at`, `by`, PR number, `head`, and once started `pid` and `pidStartedAt`). Follow the PR-hold store one for one: entity `packages/domain/src/entities/pr-hold-person.ts`, port `ports/pr-hold-person.ts` (`read` answers `absent` | `unreadable` | the record, `write` replaces whole), file adapter `adapters/pr-hold-person/pr-hold-person-file.ts`, and `prHoldPersonIn(stateHomeFor(opts))` in the board's `state-home.ts`. A branch name holds `/`, so the file name needs an encoding the store owns and a test pins; do not reuse a raw branch as a path.
2. **The rule.** `editHold(branch, person, amend)` in `packages/domain/src/rules/edit-hold.ts`, modelled on `prPersonHold` (`rules/pr-hold-person.ts`): it reads values only and takes pid liveness and the index row's `headSha` as inputs. A person `hold` holds until a person `lift`; absent holds nothing; an existing file that does not decode holds as `edit-hold-unreadable`. The amendment record holds while the recorded pid is alive with the recorded start time, or while the PR's OPEN index row still names `head` as `headSha`; a missing or unreadable row, a record with no pid yet and an unreadable pid each count as holding; a dead pid plus a moved head holds nothing.
3. **The writers.** `plot-ask.mjs edit-hold <branch> [reason]` and `edit-hold-lift <branch>`, beside `pr-hold` / `pr-hold-lift` (`packages/board/src/server/entry/pr-hold.ts`, `workflows/pr-hold.ts`). Each refuses `PLOT_UNATTENDED=1`; a hold refuses `already-held` and does not move `at`; a lift writes `lift` to the person record, removes the amendment record, and refuses `not-held` where neither record holds. No HTTP route in this slice.
4. **The readers.** `freshAgentDecisions` (`packages/fleet/src/server/entry/registryd.ts`) answers `leave` for a held desk before `endingAction` is asked, so no fresh agent, no escalation marker and no claim release reaches it. `slicePrNext` (`rules/slice-pr-next.ts`) holds `fixerInFlightArm`, `highArm`, `ciRedArm`, `ciRerunArm`, `conflictArm` and `mergeArm` with the word `edit-held`; add the reading beside `prHold` in `ArmReadings`, and thread it from fleetd's tick the way `prHold` is threaded. `restartWorker` (`workflows/dispatch-verbs.ts`) refuses `edit-held`. The review arm still runs: a review writes a status and no commit.

### The decisions the plan settles — do not re-derive them

**An edit hold, not a tree reading.** fleetd cannot tell a person's edit from a dead run's leftovers by reading the tree: `endingAction` answers `start-fresh` on the first fresh `holding-work` session without reading `prOpen`, which is how the 15:34 restart happened. The person says so. A "mtime after the ending" guard is the next slice's second line of defence and not this slice's job.

**Named *edit hold*, never *hold*.** `DeskHold` (`packages/fleet/src/shared/desk-hold.ts`) already names fleetd's in-process cache of desk reads. Do not reuse or extend it.

**The store sits outside the desk.** It lives under the common git dir so it is no desk dirt and every reader finds it by branch without locating the desk. Do not put it in the worktree.

**An amendment hold is derived from a pid and a head, never from a live-desk check.** The alternative (hold while a live desk names the branch) ends the hold the instant the run dies, so a run killed before it pushes leaves the old head mergeable and fleetd merges the work the person meant to change. The derivation survives a fleetd restart because both readings are on disk or in the host. A recycled pid has another start time and reads dead.

**The amendment record is a separate file** so a person's `by`, `at` and `reason` are never overwritten. A person hold still holds after an amendment run ends.

**No expiry.** `[question-hold-age]` is open and settled as "no expiry": a forgotten hold stops a slice indefinitely, as a forgotten PR hold does. Do not add a timer.

**Rules carried over unchanged:** the index never says no — a missing or unreadable index row means *holds*, never *does not hold*; the reading is a value and the rule spawns nothing; fleetd reads both files and never writes them; a file that exists and does not read holds, because the actions it stops start writers; read the exit code, not the emptiness. Arrow functions for every function you write, and TSDoc that states behaviour and not history. Use `Slice`, never `Wave`, in new code.

### Done when

The plan's `<!-- tests: ... -->` block under *Edit hold* is the specification. Write these so each fails before the change:

- `packages/domain/test/edit-hold.test.ts`: person hold holds; lift and absent hold nothing; an unreadable file holds as `edit-hold-unreadable`; the amendment record holds while its pid lives with its start time, holds while the row head equals its head, holds with no pid yet and with an unread row, and holds nothing once the pid is dead and the head moved. The unread-row and no-pid cases catch an implementation that reads "unknown" as "free".
- `packages/domain/test/slice-pr-next.test.ts`: with an amendment record whose pid is alive, a reviewed green row on the recorded head answers `hold edit-held` from `mergeArm` and a HIGH row answers `hold edit-held` from `highArm` (both answer merge/fixer before); with the pid dead and the head unmoved both still hold; with the pid dead and the head moved `mergeArm` answers `none not-passed` until the new head is reviewed. The last case catches a hold that never ends.
- `packages/fleet/test/unit/fresh-agent-tick.test.ts`: an after-prompt `holding-work` desk with a person hold answers `leave` and starts nothing (`start-fresh` before).
- `packages/fleet/test/unit/restart-command.test.ts`: `restart` on a held branch refuses `edit-held`.
- A test for the writers: unattended refusal before any read, `already-held` leaves `at` unmoved, lift removes the amendment record, `not-held`.

Plus the repo gates: this slice adds a bundle entry point, so run `pnpm build:board` to test it locally and restore the generated paths before you push (`scripts/check-no-bundle-diff.sh` refuses a committed bundle). Add a `.changeset/*.md` for `plot` with the description first and any `<!-- bumps: -->` block last. Add a `skills/plot/scripts/README.md` row only if you add a script (`scripts/check-helper-table.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in `CI suites` run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file; if it does, pay for the growth in the same change by removing shell elsewhere or by writing the rule in the domain and asking it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Before a hand fix of any PR, read `inFlight` in `.plot/state/fixer-attempts/<pr>.json`.

### Scope guard

This branch owns: the edit-hold entity, port and file adapter under `packages/domain/src/{entities,ports,adapters}/`, `rules/edit-hold.ts`, the `ArmReadings` reading and the `edit-held` word in `rules/slice-pr-next.ts`, the `freshAgentDecisions` read in `registryd.ts` and its tick wiring, the `restartWorker` refusal in `workflows/dispatch-verbs.ts`, the `edit-hold` and `edit-hold-lift` commands in `plot-ask.mjs` and their workflow, and their tests.

Not this branch: `endingAction` and `editedAfterEnding` (`bug/a-desk-edited-after-its-ending-is-left`), the worker loop and `promptEnvOf` heading (`bug/an-amendment-names-its-own-heading`), `amendTarget`, `amendInstruction`, `amendSlice` and `plot-amend-command.mjs` (`bug/amend-hands-a-slice-in-review-an-instruction`), and every HTTP route, board control and controller-gate entry (`bug/the-board-amends-a-slice-in-review`). The CLAUDE.md paragraphs are in the plan's Notes; the last slice owns them, so leave CLAUDE.md and `AGENTS.md` alone here.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
