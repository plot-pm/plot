## Implementation brief — a-restart-keeps-its-records (slice: Blocked marker)

- **Plan (canonical):** `docs/plans/2026-12-03-a-restart-keeps-its-records.md` on `main`
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Branch:** `bug/a-restart-refuses-a-blocked-desk-in-any-state` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Slice 3 of 3, in the plan's own heading order. The two slices above it (`bug/a-failed-restart-keeps-its-branch`, `bug/a-second-stop-keeps-the-stopped-list`) touch `restart-stopped-command.ts` and `plot-fleetctl.sh`; this slice touches neither.

### What to build

Issue #2803. `plot-fleetctl.sh --stop` kills a worker with SIGTERM (exit 143), and `plot-worker-state.sh` reads that worker as `failed`, not `waiting`. `restartWorker` (`packages/domain/src/workflows/dispatch-verbs.ts`, the `state === 'waiting'` arm near `:248`) refuses `blocked-marker` only for `waiting`. A `failed` or `ended` desk that holds a `PLOT-BLOCKED` marker therefore restarts, and the new agent's prompt carries the marker's open question with the restart answer under it, as if the question were answered.

Change the `blocked-marker` refusal to fire where `readings.tree.blockedMarker !== ''`, whatever the state word. `blockedMarker` is a string: the marker's file name, `''` when the desk has none (`markerFile` in `packages/fleet/src/shared/restart-command.ts:111`, passed at `:171`). Test the string, not a truthiness shortcut that a future boolean would change.

### Decisions the plan settles — do not re-derive them

**Place the marker check before the `failed` and `ended` outcomes, after the `running`, `finished` and `loop-alive` refusals.** The existing order stays: PR (`pr-unanswerable`, `reached-review`), live loop (`loop-alive`), `running` → `worker-alive`, `finished` → `worker-finished`, then the marker. A `running` worker with a marker still refuses `worker-alive`: the plan's fourth test asserts it, and it catches a marker check moved to the top. A `finished` desk with a marker keeps `worker-finished`.

**Read the marker, not the state word.** Alternative rejected: add `failed` and `ended` to the `waiting` condition. A state list misses the next state word that a kill produces; the marker is the fact that a person owes an answer, and `restart-command.ts` already passes it. Measured 2026-12-03: `plot-worker-state.sh` reads `waiting` only for a clean exit or a live wrapper, so the `--stop` kill path never reaches `waiting`.

**Do not touch the message text.** The refusal already names `${path}/${blockedMarker}` and says to answer and delete the marker. It stays correct for every state.

**Do not change `restartOffered` unless a test forces it.** `restartOffered` (`packages/domain/src/rules/restart-offer.ts`) reads only the worker state word. The plan's board note says the Restart button stays disabled for a desk with a marker in every state *through the same `restartWorker` refusal*, so the click refuses by name. If the row should show the button disabled with the marker as its reason (*No hidden UI*: a control stays visible, disabled with the missing criterion), that is a row-state change with its own scope. Report it in the PR rather than widening this slice.

Rules carried over: absent is not false — an empty `blockedMarker` means no marker, and an unread desk is `no-worktree`, never *no marker*. Read the refusal's `reason` code, not its text, in tests.

### Done when

The plan's slice line is the specification. Domain tests in `packages/domain/test/workflows-dispatch-verbs.test.ts` that fail before the fix:

- a `failed` worker with a marker refuses `blocked-marker`. It catches the `waiting`-only condition.
- an `ended` worker with a marker refuses `blocked-marker`.
- a `failed` worker with no marker restarts (`decide('dispatch', …)`). It catches an over-broad refusal.
- a `running` worker with a marker still refuses `worker-alive`. It catches a marker check placed above the state checks.

Add one more: a `finished` worker with a marker refuses `worker-finished`, and a live loop with a `failed` state and a marker refuses `loop-alive`. They pin the order the plan keeps.

Plus: write the new test helpers as arrows, and any TSDoc states what the export does and returns, not the history. Add a changeset (description first, `bumps:` block last, with `plan: docs/plans/2026-12-03-a-restart-keeps-its-records.md`); the description is the changelog line for this slice. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally.

No `.sh` file changes in this slice, so `scripts/check-shell-lines.sh` has nothing to pay. If you find yourself editing shell, stop: the rule belongs in the domain.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). Do not run `gh pr create`. The opener records `→ #<number>` on this branch's line in the plan's `## Slices` section; never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/workflows/dispatch-verbs.ts`, `packages/domain/test/workflows-dispatch-verbs.test.ts` and one changeset file.

In flight: `bug/a-failed-restart-keeps-its-branch` (`restart-stopped-command.ts`, domain restart-answer classification) and `bug/a-second-stop-keeps-the-stopped-list` (`record` in `restart-stopped-command.ts`, `plot-fleetctl.sh`). Neither edits `restartWorker`. A restart-answer classification in the first slice may name the `blocked-marker` refusal as retryable; that is its decision, not this slice's.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
