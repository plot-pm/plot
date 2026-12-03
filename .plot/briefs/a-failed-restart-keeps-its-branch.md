## Implementation brief — a-restart-keeps-its-records (slice: Restart record)

- **Plan (canonical):** docs/plans/2026-12-03-a-restart-keeps-its-records.md on main
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Branch:** `bug/a-failed-restart-keeps-its-branch` (base: `main`)
- **Ends as:** one PR to main
- **Review of the code:** per repo convention (`Review: pr`, Auto-review on)

This slice is first in heading order. `bug/a-second-stop-keeps-the-stopped-list` and `bug/a-restart-refuses-a-blocked-desk-in-any-state` wait for it. All three slices touch the stopped-branches record or its restart, so merge this one first.

### What to build

`restartRecorded` (`packages/fleet/src/server/entry/restart-stopped-command.ts`) calls `store.clear()` after the loop whatever each branch answered. A refusal for `unattended`, `pr-unanswerable`, `unknown-branch` or `worker-alive`, and a `failed` answer, all drop the branch. The next `plot-fleetctl.sh --start` then restarts nothing, and the fleet forgets which branches it stopped (#2806).

Add a domain classification of restart answers: `restartKept` (the plan's name). An answer is `done` when the branch restarted, or when it was refused for a reason a retry cannot change: `worker-finished`, `pr-open`, `reached-review`, `no-work`. Every other refusal and every `failed` answer is `kept`. The classification is a pure function in `packages/domain`, written as an arrow function, with TSDoc that states what it returns and no history.

`restartRecorded` writes back the `kept` branches with their recorded desk paths, and calls `store.clear()` only when none remain. An unattended pass keeps every branch. The plan is canonical; this is orientation.

### Settled decisions — do not re-derive

**The domain decides which answers are final, the entry does not.** The entry stays a controller: it calls the domain and writes the file. A `switch` on reason strings inside `restart-stopped-command.ts` is a decision made outside the domain (CLAUDE.md, The Layering Rule) and cannot be unit-tested without the entry.

**Every refusal that depends on a host, a process-table read or a pulse is kept.** The next `--start` can answer differently, so dropping it loses a stopped branch. Only the four reasons above are final: the branch reached review or has nothing left to restart.

**A kept branch stays in the record with no age-out.** An age-out loses a stopped branch silently, which is the defect this plan fixes. A person sees the branch on every `--start` line and can drop the slice. Both plan Open Questions recommend this; do not add an expiry.

**Unattended keeps everything.** `restartWorker` refuses `unattended` before it reads anything else, so the answer says nothing about the branch. Classify it `kept`.

**Rules carried over:** absent is not false, so an unanswered question (`pr-unanswerable`) is not "no PR" and is kept. Read the answer's `kind` and `reason`, never the emptiness of a string.

**Out of scope:** `record` (the `--stop` side) belongs to `bug/a-second-stop-keeps-the-stopped-list`. The `blocked-marker` rule in `restartWorker` belongs to the third slice. Do not touch either.

### Done when

The plan's slice line is the specification. Unit tests that fail before the fix, in `packages/fleet/test/unit/restart-stopped-command.test.ts` and `packages/domain/test/`:

- an unattended pass keeps every branch (catches a `clear()` that still runs unconditionally);
- a failed restart keeps its branch and its desk path (catches a write-back that drops `worktrees`);
- a restarted branch and a `reached-review` refusal leave the record (catches a classification that keeps everything);
- a pass that restarts every branch clears the file (catches a write-back that leaves an empty list instead of clearing).

Plus: run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. Add a changeset for package `plot` with the description first and the `bumps:` block last, naming the plan on a `plan:` line. If a new domain export is public, check that the domain's index exports it.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice should touch no `.sh` file. If it does, pay for the growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Commit with `plot-fleet: <description>` or the nearest spoke prefix.

### Scope guard

This branch owns `packages/fleet/src/server/entry/restart-stopped-command.ts`, its test, a new rule file and test in `packages/domain`, and the changeset. The other two slices of this plan are unstarted and touch `record` in the same file and `dispatch-verbs.ts`, so keep the diff off those functions. If you find something the plan did not anticipate, report it rather than improvising outside scope.
