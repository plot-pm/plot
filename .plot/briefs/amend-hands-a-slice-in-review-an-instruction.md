## Implementation brief — a-person-amends-a-slice-in-review (slice: Amend controller)

- **Plan (canonical):** docs/plans/2026-12-07-a-person-amends-a-slice-in-review.md on main
- **Approved:** 2026-12-07, jwloka, plan-PR #3979 merged
- **Branch:** `bug/amend-hands-a-slice-in-review-an-instruction` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, `plot/review` status on the PR head)

This is the fourth slice in heading order. It waits on `bug/an-amendment-names-its-own-heading` (#3997), whose worker loop reads the `<!-- plot:amendment -->` first line this slice writes, and on the edit-hold slice (#3982), whose store and `editHold` rule are already on `main`. `bug/the-board-amends-a-slice-in-review` waits on this one: it calls `amendSlice`.

### What to build

On 2026-12-07 no controller took an instruction for a slice whose PR is open. `continueOnDesk` (`packages/fleet/src/shared/continuation.ts:797`) refuses `no-question` for a desk with no `PLOT-BLOCKED` marker, and `restartWorker` (`packages/domain/src/workflows/dispatch-verbs.ts:200`) refuses `reached-review` for any non-draft PR and carries no instruction. This slice adds the one controller that starts a new agent on such a desk with a person's instruction, and it adds nothing else. Build, in order:

1. **`amendTarget(readings)`** in `packages/domain/src/rules/amend-target.ts`, pure, values only. It answers `amend` or a named refusal in the plan's order: `unattended`; `no-pulse`, `pulse-partial`, `unknown-branch`, `no-worktree`; `no-pr`; `pr-merged`; `pr-closed`; `pr-unanswerable`; `blocked-marker`; `fixer-in-flight`; `loop-alive` (a live loop working a turn; a free-waiting loop is stopped, as `continueTarget` does). Add the new names to `ContinueRefusal` (`packages/domain/src/entities/continue-refusal.ts`) and to `REFUSAL_DETAIL` in `packages/fleet/src/shared/continue-command.ts`. Use the plan's names (`pr-merged`, not the restart rule's `merged`). `no-worker-command`, `no-manifest`, `run-limit` and `spend-limit` stay `continueOnDesk`'s own.
2. **`amendInstruction(branch, pr, instruction, heldFiles)`**, pure: the three facts the plan lists (the PR is open and the run pushes to the branch and opens no second PR; the listed uncommitted files are a person's edits to keep and build on; the instruction supersedes the plan where they disagree), then the person's text. `heldFiles: null` composes a line saying the files could not be listed. `Trees.dirtyPaths` is the read the controller passes in.
3. **`amendSlice`** in `packages/fleet/src/shared/amend-command.ts`, beside `restart-command.ts`, which is the template: same pulse lookup (`pulseBranchReading`, `branchFromPulse`), same readers shape (`pr`, `worker`, `editHeld`-style seams a test replaces), same `refusal()` helper. It reads, asks `amendTarget`, and starts through `continueOnDesk` as a third mode beside `fresh` and `restart`: one spawn path, one continue lock, one `run-limit`/`spend-limit` check. The mode takes its manifest from `restartTarget` (`continuation.ts:770`), because the main case is a desk whose agent opened its PR and ended `finished`, which leaves no manifest and which `continueTarget` would refuse `no-manifest`.
4. **The amendment record**, written through `EditHoldStore.writeAmend` (`packages/domain/src/ports/edit-hold.ts`, adapter `adapters/edit-hold/edit-hold-file.ts`, board-side ports in `packages/board/src/server/state-home.ts` `editHoldIn`). First write: `{v, branch, pr, head, at, by}` with no pid, before the start. After `continueOnDesk` answers `started`: write again with `pid` and `pidStartedAt` (`ps -o lstart=` format, the value `editHoldPid` in `rules/edit-hold.ts` compares). `head` is the PR's head SHA the controller read before the start.
5. **Clean-up.** Where `continueOnDesk` answers `refused` or `failed` after the record or the instruction file was written, remove the record through `removeAmend` where it is still the one this call wrote, and remove `.plot-worker.continue.md` where its text still hashes to the text this call caused to be written (SHA-256, the derivation `continuationHeading` uses). A later unrelated start must not deliver the instruction, and a failed amendment must hold nothing.
6. **`plot-amend-command.mjs <branch> <instruction | ->`**, a bundle entry at `packages/fleet/src/server/entry/amend-command.ts` modelled on `restart-command.ts`: `-` reads the instruction from stdin, `PLOT_UNATTENDED=1` maps to the `unattended` caller and refuses before any read, and the success line says a person's hold, if one holds, stays and is the person's to lift. Register the bundle where `plot-restart-command.mjs` is registered: `packages/fleet/build.mjs` (artifact, esbuild call, the log line), `packages/board/build.mjs` (import and copy to `skills/plot/scripts/board/`), `packages/board/src/contract/bundles.generated.ts`, and a row in `skills/plot/scripts/README.md` (`scripts/check-helper-table.sh`). Use `grep -rn plot-restart-command` over `packages/*/build.mjs` and `packages/board/src/contract` to find every site.

### What the plan does not say, and the code requires

**`continueOnDesk` writes `.plot-worker.continue.md` itself, from `composeContinuation` (`continuation.ts:182`), not from the raw answer.** The file holds a preamble ("A previous worker on this branch stopped to ask a question…" or "ended its run without a question"), `## The answer`, the landed commits, the brief, and a "Before you finish" tail about the `PLOT-BLOCKED` marker (`:1063-1065`). The plan's *"the controller writes the composed text to `.plot-worker.continue.md` with a first line `<!-- plot:amendment -->`"* cannot hold as written: the controller's file is overwritten at `:1063`. The settled intent is unchanged and it is what the heading slice reads: **the file's first line is exactly `<!-- plot:amendment -->`**, and the key of the heading is the SHA-256 of the whole file text including that line. So the amend mode must make `composeContinuation` emit the marker as line 1 and drop the two question-or-no-marker framings that do not apply to a slice in review (the agent has a PR to push to, and no marker to clear). Decide how (a mode argument to `composeContinuation` is the smaller change) and state the choice in the PR. The clean-up hash in item 5 is then over the file `continueOnDesk` wrote, so read it back from the desk rather than recompute from the answer.

**The writes belong in `beforeStart`.** `DeskContinuationInput.beforeStart` runs after every refusal check, under the desk's continue lock, before the first change to the desk. The amendment record (item 4, first write) goes there: the window before the new run's manifest exists is then held, and fleetd's own fresh starts go through `continueOnDesk` too and refuse `loop-alive` meanwhile.

**`restart` removes `.plot-worker.ending.json` on a start** (`continuation.ts:388`). Read why, and decide whether the amend mode does the same. The likely answer is yes, since an amended run that dies without writing an ending should read as killed and not as the previous run's `finished`. State the decision in the PR either way.

### The decisions the plan settles — do not re-derive them

**A separate `amend` controller, not an extended `continue`.** `continue` answers a question: its precondition is the marker, it pins to `askedAt` (`question-moved`), its prompt tells the agent to delete the marker. A slice in review has none of these, and has a PR, a fixer and a merge arm that `continue` never considers. Folding both in makes `no-question` mean "maybe" and gives one refusal list two meanings. Measured 2026-12-07 ~15:34: fleetd read a person's hand edit as a dead run's leftovers and started an agent over it on two desks; PRs #3971 and #3974 were closed.

**`amend` never reads `editHold` as a refusal and never writes the person's record.** A person hold must not refuse an amendment (it is the person who amends) and an amendment run that died without a push must be amendable again, so `amendTarget` has no `edit-held` arm. The person's file stays byte-identical, and the amendment record is its own file. A naive implementation reuses `restartWorker`'s `edit-held` check and refuses the second amend.

**An amendment holds the branch until its run has ended and pushed a new head.** That derivation (`editHold`, `editHoldPid`) already exists on `main`; this slice only writes the record it reads. The `pid` is the new run's pid from `started`, and `pidStartedAt` is read from the process table, not from the clock, so a recycled pid reads dead.

**Every refusal is asked before any write.** A refused amendment leaves no instruction file, no record and no manifest.

**Rules carried over unchanged:** absent is not false, and a failed or unreadable read is `pr-unanswerable` or `unaskable`, never "no PR" (an empty host answer refused four fully-merged plans on 2026-08-27). Read the exit code, not the emptiness. A slice with no PR is `no-pr`, because `restart` and `continue` own it. Arrow functions for everything you write, TSDoc that states behaviour and not history, and `Slice`, never `Wave`, in new code.

### Done when

The plan's `<!-- tests: ... -->` block under *Amend controller* is the specification. Write each test so it fails before the change, plus these, which a naive implementation passes without:

- `packages/domain/test/amend-target.test.ts`: every refusal in the plan's order, **one case per adjacent pair** (a desk that is both `blocked-marker` and `fixer-in-flight` answers `blocked-marker`), and the `amend` answer. Catches a reordered chain.
- `packages/fleet/test/unit/amend-command.test.ts`:
  - `PLOT_UNATTENDED=1` refuses `unattended` with no reader called.
  - A desk with an open PR, no manifest and a `finished` ending gets a written manifest and one started agent. Catches using `continueTarget`.
  - The written `.plot-worker.continue.md` starts with exactly `<!-- plot:amendment -->\n`, lists the hand-edited files, carries the instruction, and does not say a previous worker "stopped to ask a question". Catches the overwrite at `continuation.ts:1063`.
  - The amendment record carries the PR head and, after the start, the started pid and its start time.
  - A person hold record is byte-identical after the amendment. A second amend after a first that died unpushed starts a run. Catches an `edit-held` refusal.
  - A start refused `run-limit` after the record was written leaves no record and no continue file; a start that fails after the file was written leaves neither either.
  - A branch with a merged, closed, or unanswerable PR, no PR, a blocked marker, `inFlight` in `.plot/state/fixer-attempts/<pr>.json`, and a live loop each refuse by their own name with the desk untouched (compare the desk's file listing before and after).

Plus the repo gates. This slice adds a bundle entry point, so run `pnpm build:board` to test locally and restore every generated path before you push (`scripts/check-no-bundle-diff.sh` refuses a committed bundle). Add a `.changeset/*.md` for `plot` with the description first and any `<!-- bumps: -->` block last. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in `CI suites` run in CI and a failure there comes back as a correction. Do not run `test:e2e` locally.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If it must, pay for growth in the same change: remove shell elsewhere or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Before a hand fix of any PR, read `inFlight` in `.plot/state/fixer-attempts/<pr>.json`.

### Scope guard

This branch owns: `packages/domain/src/rules/amend-target.ts` and its `amendInstruction`, `ContinueRefusal` and `REFUSAL_DETAIL` additions, `packages/fleet/src/shared/amend-command.ts`, the amend mode in `continuation.ts` (and `composeContinuation` if you take the mode-argument route), `packages/fleet/src/server/entry/amend-command.ts`, the bundle registrations listed in item 6, and the three test files above.

Not this branch: the edit-hold store, `editHold` and its readers (#3982, landed); `endingAction` and `editedAfterEnding` (#3990); the worker loop's reading of the marker, `PLOT_AMENDMENT_HEADING` and the worker prompts (#3997); `POST /api/amend`, `POST /api/edit-hold`, `amendAction`, board controls and every controller-gate entry (`bug/the-board-amends-a-slice-in-review`). `continueTarget` stays unchanged. The CLAUDE.md and `AGENTS.md` paragraphs belong to the last slice.

If you find something the plan did not anticipate, report it rather than improvising outside scope. The `composeContinuation` overwrite above is one such finding already: the plan amendment it implies belongs in the PR description, and the plan's own text is for a person to amend.
