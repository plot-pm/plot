# Panel moderation — a-rerun-finishes-what-a-crash-left, round 3

- **Date:** 2026-12-23
- **Lenses:** estate, testability, user
- **Reconcile:** `unanimous amend` (estate, testability, user)
- **Gate:** all three verdicts committed (`plot-panel.mjs check`, exit 0)

## Agreement

All three jurors read the plan against `main` after 3.3.0 and the round-1 panel files. The testability juror also read the release-finish test harness.

- **The plan predates 3.3.0, and its citations moved.** `deliver.ts:585` is now `:614` (delivery) and `:1150` (the release arm's per-plan repair). `docs/domain/model/` is on main, so `[question-formal-model-dependency]` closes.
- **Name the second caller.** `finishTail` also serves the passkey `release-approve` (`passkey.ts:454`), and the board's route (`release-finish-route.ts:95`). The summary, the Changelog and slice 1 must name it.
- **Which plans the rerun tells.** The scope plans whose `Released:` record names the version, on every `already-released` branch, including the held-sprint branch (`workflows/release-finish.ts:260`). A plan released in an earlier version gets no call.
- **The contract stays.** The outcome stays `already-released`, the exit code stays 0, and a tracker failure never changes it (`release-tracker.ts:46-50`). Kept behaviour must say so and name the readers of the outcome word.
- **Slice 1 needs `tests:`.** A rerun after a crash past the push (booking on origin, a dead-pid leftover worktree, the harness at `release-finish-real-repo.test.ts:714-729`) makes one tracker call per scope plan with `--version <tag>`; the same with the sprint held; no call for an earlier version; a tracker failure on the rerun keeps exit 0. These fail on today's code, which returns at `:461` before the tracker step.
- **The docs slice is half done.** `CLAUDE.md:286` already states the Bitbucket head limit. Slice 2 is one sentence in the hold paragraph at `CLAUDE.md:288`, plus `./scripts/check-agents-md.sh --write`, with `tests: none; read in review`.
- **Review finding F2 still applies.** The `Cost:` line in `shape-r1-panel.md` is unchanged.

## Disagreement

**How does the rerun tell a crash from a complete run?**

- **Testability:** it does not try. The 3.3.0 finish record exists only in the clone that ran the finish, and each later finish replaces it, so it cannot tell the two cases apart. The rerun tells the tracker on every `already-released`, and the tracker answers `already`. The cost is an existing assertion: `release-finish-real-repo.test.ts:322` checks that a second run after a complete run makes no tracker call, and it changes to "tells the tracker again; the tracker answers `already`".
- **User:** key on the finish record, and add a field that says the tracker step completed. A rerun tells only where that field is absent.
- **Estate:** a prefilter, no `booked` record for the version on this machine, with the double tell safe where no record exists.

The disagreement is about trust in a record that lives on one machine. The user and estate answers save tracker calls on the clone that finished, and fall back to a tell elsewhere. The testability answer is simpler and correct on every clone, and pays with one tracker call per plan per rerun and a changed test. Both scripts answer `already` on a second tell, so neither answer posts a duplicate status, but the estate juror asks the plan to name the marker that prevents a second comment. A person decides.

**The sprint repair.** The user juror alone finds that the plan's repair, "a person writes the missing receipt and link", leads to a loop: the state gate names `plot-sprint-state.sh`, its rerun answers `state-unchanged`, and `skills/plot-sprint/SKILL.md:502` calls that "Nothing to do". The repair that keeps the gate strong is to restore the sprint file with `git checkout -- <file>` and run the command again. The plan must name it, and the docs slice must say it at `SKILL.md:502`. No juror disputes it.

## Shared blind spot

The user lens asked whether the work still earns a sprint place, and answered only by implication: all three jurors treat it as small. None measured how often a finish has crashed after its push. The plan cites the formal model, not an incident, so its tier in the sprint (Could) is right.
