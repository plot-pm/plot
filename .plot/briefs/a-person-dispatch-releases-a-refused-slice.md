## Implementation brief — a-person-dispatch-releases-a-refused-slice (slice: Release)

- **Plan (canonical):** `docs/plans/2026-12-02-a-person-dispatch-releases-a-refused-slice.md` on main
- **Approved:** 2026-12-02, jwloka, plan-PR #3841 merged
- **Branch:** `bug/a-person-dispatch-releases-a-refused-slice` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the PR review channel (`Review: pr`); `Auto-review` is on.

This slice comes first. The slice `bug/the-dry-run-names-a-refused-hold` (Report) waits on it and changes the dry-run and tick wording only.

### What to build

Issue #3837: a refused slice stays held for as long as its line exists in `.plot/state/refused-slices.tsv` under the common git dir, and no command removes a line. `whyNotReady` answers `refused` for a claimable slice with a line (`packages/domain/src/rules/queue.ts:616`). fleetd reads the line by branch on every tick (`packages/fleet/src/server/entry/registryd-main.ts:1272-1276`). The refusing session, its desk and the branch ref can all be gone, and the hold stays. A person's dispatch does not touch it: the hand-over in `skills/plot/scripts/plot-dispatch.sh` (about `:3744-3755`) is a report and not a write.

Build three things:

1. **`RefusedSliceRecord.release(branch)`** in `packages/domain/src/ports/refused-slices.ts`. It rewrites the file without the branch's line, atomically (write a temp file in the same directory, then `rename`). It answers `answered` where no line existed, and where the file is missing. It keeps every other line byte for byte, including lines written before the columns existed. It answers `failed()` on a read or write error and never throws. Implement it in `adapters/refused-slices/refused-slices-file.ts` and in `refused-slices-fixture.ts`. Write the TSDoc as API facts (what it does, what it returns, how it fails) with no history.
2. **The dispatch controller calls `release`** for each branch a person hands over, before the hand-over report. The controller is `packages/fleet/src/server/entry/dispatch-command.ts` (the entry of `plot-dispatch-command.mjs`) with `startDispatch` in `packages/fleet/src/shared/dispatch-command.ts`; `POST /api/dispatch` (`packages/board/src/server/dispatch.ts`) goes through the same function. Put the call where all three callers (the bundle, the board button, `plot-dispatch.sh <slug>`) reach it.
3. **`plot-dispatch.sh`'s hand-over arm calls the same bundle** and gains no release logic of its own.

### Settled decisions — do not re-derive them

- **The release lives in the controller and the bundle, not in shell.** `scripts/check-shell-lines.sh` ratchets the shipped shell against its merge base. A shell rewrite of the TSV would be a second implementation of the record format that no corpus test holds. Call the bundle, per `docs/shell-and-domain.md`: the hand-over runs once per operator command, and a bundle answers in about 39 ms.
- **Only a person's dispatch releases.** fleetd's auto-dispatch never calls `release`. The hold exists because on 2026-10-03 one refused slice went to free agents 250 times (`packages/board/CHANGELOG.md:2833`). An auto-release closes nothing, and re-opens that loop for an unattended fleet.
- **`PLOT_UNATTENDED=1` does not release** (open question `question-unattended-dispatch`, recommended: no). An unattended dispatch hands over, keeps the line, and says so in its output. The dispatch controller already refuses an unattended caller in places; read what it refuses today before you add a branch, and keep that behaviour.
- **No auto-expiry** (open question `question-auto-expiry`, recommended: no). Do not expire a line when the session or the ref is gone. A refusing agent's session ends quickly in the normal case too, so expiry on a gone session re-opens the 250-hand-over loop. The record's contract line *"nothing ages it out"* stays true: edit its text only to name `release` as the way a hold ends.
- **A receipt for the release** (open question `question-release-receipt`, recommended: yes). Write one line to fleetd's action log (`packages/fleet/src/shared/action-log.ts`) naming the branch, the removed session and the caller. Read the refusal first (`refusal(branch)`), then release, then log. Where `refusal` answers `null`, release nothing and log nothing.
- **The write goes through the port.** The controller calls `release` and never edits the file. The layering rule holds: controller → domain → port ← adapter. Add no new `spawn` or `execFile` site outside `adapters/` (`ci.yml` ratchet).
- **Rules carried over:** an absent line is `answered`, never `failed`. A failed read of the record does not release and does not block the hand-over; report it. `release` removes only the line whose first column equals the branch exactly, so `bug/a` does not remove `bug/ab`.
- **A rule and its shell twin.** `plot-dispatch.sh`'s `--dry-run` arm and the record disagree today. That is slice two's scope, not this one's. Leave the dry-run output as it is.

### Done when

The plan's `## Slices` entry names the tests that must fail before the fix. Write them first:

- `release` removes only the named branch's line and keeps the others. Catches a rewrite that truncates the file or matches by prefix.
- `release` of an absent branch, and of a missing file, answers `answered` and leaves the file unchanged. Catches `failed` on the normal "nothing to release" path.
- A person's dispatch of a refused slice leaves no line, and the next queue pass reads the slice as ready (`whyNotReady` no longer answers `refused`). Catches a release that removes the line but is called after the hand-over report, or on the wrong branch spelling.
- An auto-dispatch pass leaves the line. Catches a release placed in shared code that fleetd also reaches.
- An unattended dispatch leaves the line. Catches a release that ignores `PLOT_UNATTENDED=1`.

Plus the repo gates for this change:

- Add a changeset in `.changeset/` for package `plot`, description first and the `bumps:` block last, with `plan: docs/plans/2026-12-02-a-person-dispatch-releases-a-refused-slice.md` inside the comment block.
- Do not commit a built bundle (`scripts/check-no-bundle-diff.sh`). `plot-dispatch-command.mjs` is generated; run `pnpm build:board` only to test.
- Name the shell gate: `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. `plot-dispatch.sh` is a `.sh` file you touch, so pay for any growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through the bundle. The gate counts commands, not lines, so joining statements with `;` or `&&` is not a payment. It stores no number and has no override.
- Tests: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.
- Style: new functions are arrows. Do not convert neighbours.

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). Do not run `gh pr create`.
- When the PR exists, append `→ #<number>` to this branch's line in the plan's `## Slices` section.

### Scope guard

This branch owns:

- `packages/domain/src/ports/refused-slices.ts`
- `packages/domain/src/adapters/refused-slices/`
- `packages/domain/test/refused-slices-file.test.ts` and the tests for the new behaviour
- `packages/fleet/src/shared/dispatch-command.ts` and `packages/fleet/src/server/entry/dispatch-command.ts`
- `packages/fleet/src/shared/action-log.ts` (the one receipt line)
- the hand-over arm of `skills/plot/scripts/plot-dispatch.sh`
- one changeset

In flight: `bug/the-dry-run-names-a-refused-hold` (Report slice, same plan) edits the dry-run arm of `plot-dispatch.sh` (about `:3639-3643`) and the tick's `held on refused` line. It starts after this slice merges. Keep your `plot-dispatch.sh` edit to the hand-over arm so the two do not collide.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
