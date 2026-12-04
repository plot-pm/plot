## Implementation brief — a-restart-keeps-its-records (slice: Stop record)

- **Plan (canonical):** docs/plans/2026-12-03-a-restart-keeps-its-records.md on main
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Branch:** `bug/a-second-stop-keeps-the-stopped-list` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** per repo convention (`Review: pr`, Auto-review on)

This slice is second in heading order. It waits on `bug/a-failed-restart-keeps-its-branch`, which has merged (`966ec7536`), so `restartRecorded` already writes back kept branches. `bug/a-restart-refuses-a-blocked-desk-in-any-state` is third and touches `dispatch-verbs.ts` only.

### What to build

`record` (`packages/fleet/src/server/entry/restart-stopped-command.ts`) writes the stdin branches as the whole stopped-branches record. `plot-fleetctl.sh` calls it on every `--stop` (`printf '%s' "$stopped_ok" | ... --record`, after the per-branch stop loop). A second `--stop` finds no running agent, so `$stopped_ok` is empty and `record` writes `branches: []` over the first stop's list. The next `--start` then restarts nothing (#2806, medium finding 3).

Change `record` in two ways:

1. **Empty stdin writes nothing.** No rows means no write and exit 0, so the first stop's file stays byte-for-byte as it was.
2. **A non-empty stdin merges into the existing record.** Read the file, write the union of its branches and the new ones, keep the existing order and append new branches after it, and keep the newer desk path for a branch in both. Set `at` to the new write's time.

The merge is a decision, so it belongs in the domain: add a pure function (suggested name `mergeStopped`) next to `restartKept` in `packages/domain`, written as an arrow function, with TSDoc that states what it returns and no history. `record` reads the file, calls it and writes the result. The plan is canonical; this is orientation.

### Settled decisions — do not re-derive

**Merge, do not replace, and do not age out.** A replace loses the first stop's list the moment a retried stop finds nothing running. The plan's `[question-record-age]` recommends that a branch stays until a restart or a final refusal removes it. Do not add an expiry or a clear on `--stop`.

**An unreadable existing record is not an empty one.** `store.read()` answers `ok: false` for a file this Plot cannot parse (another `v`, bad JSON) and `ok: true, value: null` for an absent file. Treat an absent file as no existing branches and write the new list. For an unreadable file, keep the new list and report the read on `warn`; do not stop `--stop` over it. Absent is not false, and null holds nothing (`decodeFleetStopped`).

**A branch with no desk path in the new row keeps the old path.** Only a new non-empty path replaces it. A tab with no path after it is not a path.

**The `--stop` loop and the shell stay as they are.** `plot-fleetctl.sh` already pipes the confirmed-stopped branches and runs the call under `--record`. Touch no `.sh` file. The merge needs no shell change, and `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` grows past its merge base. If you find a shell edit unavoidable, pay for it in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

**Update the file's header comment.** It says `--record` "replaces" the file with exactly that list. After this change that sentence is false, so say it merges.

**Out of scope:** `restartRecorded` and `restartKept` belong to the merged first slice. The `blocked-marker` rule in `restartWorker` belongs to the third slice. Do not touch either.

### Done when

The plan's slice line is the specification. Tests that fail before the fix:

- unit, in `packages/fleet/test/unit/restart-stopped-command.test.ts`: a second `--record` with empty stdin leaves the first list and its `at` (catches an empty write that still replaces);
- unit: a second `--record` with a new branch holds both, existing first (catches a replace);
- unit: a branch in both keeps the newer desk path, and a new row with no path keeps the old one (catches a merge that takes the old path, or drops it);
- domain, in `packages/domain/test/`: the same cases against the pure function, with no file;
- contract, in `test/reconcile/fleetctl.test.mjs`, beside *"--stop records a confirmed-stopped branch"*: run `plot-fleetctl.sh --stop` twice, the second with nothing running, then `--start` reads the first list and restarts its branch through the restart controller (catches a fix that passes the unit tests but is not what the script's second stop runs).

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. Add a changeset for package `plot` with the description first and the `bumps:` block last, naming the plan on a `plan:` line. If the new domain export is public, check that the domain's index exports it.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Commit with `plot-fleet: <description>` or the nearest spoke prefix.

### Scope guard

This branch owns `record` and the header comment in `packages/fleet/src/server/entry/restart-stopped-command.ts`, its unit test, a new rule file and test in `packages/domain`, the contract test in `test/reconcile/fleetctl.test.mjs`, and the changeset. The third slice touches `packages/domain/src/workflows/dispatch-verbs.ts`, so keep the diff off it. If you find something the plan did not anticipate, report it rather than improvising outside scope.
