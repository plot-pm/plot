## Implementation brief — a-gone-desk-does-not-stop-the-restart

- **Plan (canonical):** `docs/plans/2026-12-14-a-gone-desk-does-not-stop-the-restart.md` on main
- **Approved:** 2026-12-14, jwloka, plan-PR #4228 merged
- **Branch:** `bug/a-gone-desk-does-not-stop-the-restart` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** repo convention (CI green + review)

The plan has one slice. Nothing waits on it and it waits on nothing.

### What to build

`plot-fleetctl.sh --start` restarts the branches the last `--stop` recorded in `.plot/state/fleet-stopped.json`. A recorded desk that a person removed since makes the pass throw `ENOENT` (issue #4227, Plot 2.47.0, two repositories: `.worktrees/infra-layer-contracts-2` gone, lock write to `<desk>/.plot-worker.continue.lock.<pid>.tmp` fails). The `for` loop in `restartRecorded` (`packages/fleet/src/server/entry/restart-stopped-command.ts`) has no `try`, so the first throw leaves every later branch unrestarted and the record unchanged, and the next `--start` throws on the same entry. The shell calls the bundle at `plot-fleetctl.sh:1295` as a bare command under `set -uo pipefail` with no `-e`, so the only trace is the stack trace.

Build four things, in this order:

1. **The rule.** `stoppedEntryDecision` in a new `packages/domain/src/rules/stopped-entry.ts`, exported from `packages/domain/src/index.ts`. Readings in, answer out: `{ worktree: string | undefined, deskExists: boolean | 'unread', mergedPr: number | null }` gives `{ kind: 'restart' }` or `{ kind: 'skip', reason: 'worktree-gone' | 'worktree-gone-merged' }`. A recorded path that does not exist skips; `mergedPr` only picks the reason. No recorded path restarts. `deskExists: 'unread'` restarts. An arrow function with factual TSDoc (what it returns, how it fails, no history).
2. **The entry.** In `restartRecorded`: add a `deskExists` seam to `RestartRecordedDeps` (default `fs.existsSync`), read the index's merged reading through the readers `adapterReaders` already builds, and call `stoppedEntryDecision` before `restartBranch`. A skip writes one line to `write`: `<branch>: skipped — worktree gone` or `<branch>: skipped — worktree gone, branch merged`. A skip counts as done, so the entry leaves the record on the existing write-back; `restartKept` and `RESTART_FINAL_REFUSALS` gain no word. Wrap `restart` in `try`/`catch` and turn a throw into `{ kind: 'failed', error }`, which the pass already prints and keeps.
3. **The exit code.** The pass returns 1 where any branch failed or the write-back failed, else 0. A skip and a refusal stay 0. The write-back failure exits 0 today and now exits 1, because a record that cannot be updated repeats the same restarts on the next `--start`.
4. **The shell.** After the call at `plot-fleetctl.sh:1295`, capture `$?` and print `plot-fleetctl: restart of stopped branches exited <code> — see above` to stderr where it is not 0. Do not abort: the supervisor is loaded and the agents still start.

### Decisions the plan settles — do not re-derive them

- **A gone desk is skipped, not re-cut at `origin/<branch>`.** `originResume` could cut a new desk for an unmerged branch with work on origin. The record names what `--stop` stopped on one particular desk, a person removed it since, and `plot-restart-command <branch>` still cuts one on request. Re-cutting would undo a deliberate removal.
- **The rule needs `mergedPr` only for the reason.** A merged branch whose desk still exists already reaches `restartWorker`'s `merged` refusal, and `restartKept` drops that entry. Only a gone desk throws, merged or not. Do not add a merged-branch decision to the rule.
- **A recorded path bypasses the pulse lookup and `deskFromOrigin`.** In `restartBranch` (`packages/fleet/src/shared/restart-command.ts`) a non-empty `input.worktree` skips both, so the path reaches `continueOnDesk` and `publishLock` (`continue-lock.ts`) unchecked. Do not fix this in `restartBranch`: a branch with no recorded path keeps its lookup, and the existence check sits at the entry that owns the record.
- **The shell does not abort and does not decide.** `plot-fleetctl.sh --start` exits as before; it only prints the line. A stale entry must never block loading the supervisor and the agents. The shell reads no entry.
- **`--stop` is untouched.** `mergeStopped` does not prune gone desks in this slice; the start-side skip covers every record, including one an older Plot wrote.
- **Carried rules:** read the exit code, never the emptiness of stdout; an `unread` existence is not `false`, so it restarts and the controller decides. The domain takes readings as values and imports nothing but `zod`. A function you write is an arrow.

### Done when

The plan's `## Done when` and the `<!-- tests: -->` comment on the slice are the specification. Tests that fail before the change, and what each catches:

- `packages/domain/test/stopped-entry.test.ts`: a missing path skips `worktree-gone`; with a merged PR `worktree-gone-merged`; an existing path restarts; no path restarts; `unread` restarts. Fails before: the export is missing.
- `packages/fleet/test/unit/restart-stopped-command.test.ts`: a record of three branches, first desk gone, restart controller throwing `ENOENT` for a missing desk → the other two restart, one skipped line names the first, the record clears. Fails before: the run rejects with `ENOENT` and the record is unchanged. Also: a restart that throws for an existing desk keeps that branch and restarts the rest; a failed write-back exits 1.
- `test/reconcile/fleetctl.test.mjs`: the bundle over a record naming a removed desk exits 0, prints the skipped line and no stack trace; the shell prints the exit-code line where a stub bundle exits 1 and still runs dispatch. Fails before: the bundle exits non-zero with a stack trace. The existing cases at `:660-700` keep every desk on disk, so a gone desk is new coverage, not a change to them.

Docs: update the TSDoc of `restartRecorded` and `run` (their `@returns` say 0 on write-back failure) and the `--start` paragraph of `skills/plot-fleet/SKILL.md` where it describes the restart of stopped branches.

Plus: a changeset (package `plot`, description first, `bumps:` block last; `plot-fleet` patch). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI and a failure there comes back as a correction. Do not run `test:e2e` locally. Do not commit a rebuilt board bundle.

The slice touches `plot-fleetctl.sh`, so `scripts/check-shell-lines.sh` applies: it refuses a pull request whose shell under `skills/` is longer than at its merge base. The exit-code line adds shell lines, and growth is paid in the same change — remove shell elsewhere, or move a rule into the domain and ask it through a bundle. The gate counts commands, not lines: joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. It stores no number and has no override.

### Bookkeeping

Open the PR with `plot-open-pr.sh` (`--draft` while the work moves); it records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/rules/stopped-entry.ts` and its export, `packages/domain/test/stopped-entry.test.ts`, `packages/fleet/src/server/entry/restart-stopped-command.ts` and its unit test, the call site at `plot-fleetctl.sh:1295`, `test/reconcile/fleetctl.test.mjs`, `skills/plot-fleet/SKILL.md`, and one changeset. It does not own `restart-command.ts`, `continue-lock.ts`, `restartKept` or `fleet-stopped.ts`. Verified at dispatch: no merged PR since 2026-12-10 touches these files, and the plan's sprint file is unchanged.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
