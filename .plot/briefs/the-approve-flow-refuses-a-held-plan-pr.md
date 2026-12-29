## Implementation brief — the-approve-flow-refuses-a-held-plan-pr (slice: The approve flow refuses a held plan PR)

- **Plan (canonical):** `docs/plans/2026-12-29-the-approve-flow-refuses-a-held-plan-pr.md` on `main`
- **Approved:** 2026-12-29, Jan Wloka, plan-PR #4447 merged
- **Branch:** `bug/the-approve-flow-refuses-a-held-plan-pr` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the fleet's automatic review (`plot/review`)

This is the plan's only slice, and the Must item of the sprint `holds-and-releases-run-clean`. Nothing waits on it.

### What to build

#4421: a person holds an open plan PR (`plot-ask.mjs pr-hold <pr>` or the board's Hold control), then approves the plan, and the approve flow merges the PR. Every other merge refuses a held PR: `handMerge` (`packages/domain/src/workflows/hand-merge.ts:170-172`) asks `prPersonHold` and refuses `person-hold` or `pr-hold-unreadable`, and both `plot-ask.mjs merge` and the passkey release approval (`workflows/release-approve.ts:230`) merge through `handMergeAt`. The approve workflow plans `pr-ready` and `pr-merge` writes (`workflows/approve.ts:514-515` in `approve`, `:750-751` in `approveSpike`) and reads no hold. The entry runs the merge as a child process (`entry/approve.ts:1675-1681`), so the controller gate never sees it.

Give the approve workflow the hold as a reading and let it refuse before its first write. The plan is canonical; this brief orients.

### The decisions the plan settles — do not re-derive them

**`[decision-hold-is-a-reading]` The workflow takes the hold as a value, not a port.** Add `hold: PrHoldReading | 'unaskable'` to `ApprovePrReading` (`workflows/approve.ts:126`), the type `handMerge` takes (`entities/pr-hold-person.ts:36`). In `approve` and `approveSpike`, ask `prPersonHold(readings.pr.number, readings.pr.hold)` only where the function would plan a merge: not in session, not `Impl: same branch`, and `readings.pr.state === 'OPEN'`. That is the `if` that guards the `pr-ready`/`pr-merge` pushes; put the check before the pushes, after the existing PR-state, slice, copy and rival checks.

- A hold refuses `person-hold`, detail `the plan PR for '<slug>' (#<pr>) is held by <by> since <since>: <reason>`. Leave out `: <reason>` where the reason is empty: `PrHoldPersonRecordSchema.reason` is `''` where none was given (`entities/pr-hold-person.ts:24`), and `prHoldRowLine` (`rules/pr-hold-person.ts:113`) already leaves an empty reason out.
- A record that does not read refuses `pr-hold-unreadable`.
- `'unaskable'` (the store did not read) also refuses `pr-hold-unreadable`, with a detail that says the record could not be read. Do not add `unaskable` or a third word to `ApproveRefusal`: the plan chose one word for "nothing can tell whether it is held", because a merge cannot be undone. This is the one place the approve flow differs from `handMerge`, which says `unaskable`.

The workflow stays synchronous and imports no port (layering rule; the domain purity gate checks the imports).

**`[decision-entry-reads-the-shared-state-home]` Read the hold at the one workflow call.** The entry builds `ApproveReadings` once (`entry/approve.ts:1474-1503`) and calls the workflow once: `(args.spike ? approveSpikeWorkflow : approveWorkflow)(…)` at `:1510`, imported at `:10`. The approve entry has no `opts`: its `Context` (`entry/approve.ts:163-171`) holds `repoRoot`, `scriptDir`, `host`, `planStore`, `refs`, `scripts` and `trees`. Read PR `<n>`'s record through `prHoldPersonIn(stateHomeFor({ repoRoot: ctx.repoRoot }))`, from `../state-home.ts` — the same store `entry/hand-merge-ports.ts:56` uses, called the way `entry/release-finish.ts:139` calls its own store. An optional `prHold?: PrHoldPersonStore` on `Context`, used before that fallback, lets in-process entry tests inject a store; add it if a test needs it. Put the reading in the `pr:` reading at `:1487` as `hold` where the number is above 0, and `{ kind: 'absent' }` where it is 0 (that PR refuses `pr-absent` before the hold check, but the required field needs a value). Map a thrown or failed store read to `'unaskable'`.

**Do not touch the calls at `:706`, `:758`, `:900` and `:979`.** Those call `approve` and `approveSpike` from `@plot-pm/domain/transitions/plan` (imported at `:9`). They take a `TransitionPlan`, plan no merge, and have no `pr.hold` to fill. The first hand review of the plan caught a draft that pointed at these four; changing them leaves the merge path without a hold.

The in-session branch of the `pr:` reading (`inSessionPr !== undefined`, state `'MERGED'`) needs no hold: the workflow never merges there. Give it `{ kind: 'absent' }`, as for PR number 0; keep the field required.

**`[decision-refuse-before-first-write]` Nothing is written on a refusal.** Because the decision refuses, the entry never reaches the `pr-ready` call, `writeApprovalStatus` (`:1671`), the merge or the booking. Add both reasons to the refusal text switch (`refusalText`, `entry/approve.ts:575`, `switch` at `:577-637`): `${detail}\n  Lift the hold with plot-ask.mjs pr-hold-lift <pr>, or the board's Lift control, then re-run. Nothing was merged and the phase is unchanged.` The command exits 1, as for every approve refusal.

**`[decision-same-window-as-handMerge]` One read, before the first write.** A hold written after the read and before the merge does not stop the run — the window `CLAUDE.md` already states for `handMerge`. Do not add a second read before the merge. Replace the `CLAUDE.md` sentence "The approve flow's merge of a plan PR reads no hold (#4421)." with one that says the approve flow refuses a held plan PR before its first write, then run `./scripts/check-agents-md.sh --write`.

Rules carried over: absent is not false — a store that cannot be read is not "no hold". Read the exit code, not the emptiness. New functions are arrows, in the domain and in tests. TSDoc states behaviour, not history.

### Done when

The plan's slice line is the specification. The assertions a naive change would pass without:

- **A held draft PR refuses with no `pr-ready` write.** Catches a check placed after the `pr-ready` push, which would leave the PR taken out of draft.
- **An unaskable store refuses `pr-hold-unreadable`.** Catches a check that treats a failed read as "no hold".
- **A hold with an empty reason gives a detail that ends at `<since>`.** Catches a dangling `: `.
- **An already merged plan PR with a `hold` record approves.** Catches a check that refuses whenever a record exists, which would block a re-run that completes an interrupted approval.
- **An in-session plan and a same-branch plan approve whatever the record says.** Catches a check outside the merge guard.
- **`approveSpike` under `Review: pr` refuses the same way** (`packages/domain/test/approve-spike.test.ts`).
- **The entry test:** in a sandbox, a held plan PR makes `plot-approve-command.mjs` exit 1 with `person-hold` and the lift command, the stub host's call log holds no `pr-ready` and no `pr-merge`, and the plan still reads Draft. After `plot-ask.mjs pr-hold-lift <pr>` the same approval merges. This is the test that catches a hold read into the wrong call.

Domain tests go in `packages/domain/test/workflows-approve.test.ts` and `approve-spike.test.ts`; the entry test in `test/reconcile/approve-entry.test.ts` or a new `test/reconcile/approve-hold.test.ts` using `approve-sandbox.ts`.

Plus: `skills/plot-approve/SKILL.md` step 3 (the refusal paragraph) and step 3c (the refusal list, beside `pr-closed`, `pr-absent` or `pr-ambiguous`) name `person-hold` and `pr-hold-unreadable` with the lift command. A changeset `'plot': patch`, description first, then a comment block with `plan: docs/plans/2026-12-29-the-approve-flow-refuses-a-held-plan-pr.md` and `bumps: skills: plot-approve: patch`; run `./scripts/check-changeset-packages.sh`. For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. `scripts/check-shell-lines.sh` refuses growth of shell under `skills/`; this slice touches no `.sh` file. Do not commit a generated bundle (`scripts/check-no-bundle-diff.sh`).

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh`, which records `→ #<number>` in the plan. Never edit the plan by hand and do not run `gh pr create`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/domain/src/workflows/approve.ts`, `packages/board/src/server/entry/approve.ts` (the `pr:` reading, the workflow call's readings and the refusal text only), their tests, `skills/plot-approve/SKILL.md` (steps 3 and 3c), the one `CLAUDE.md` sentence and its `AGENTS.md` mirror, and one new changeset. It does not change `hand-merge.ts`, `pr-hold-person.ts`, `transitions/plan.ts`, the controller gate or the board's Approve button. No other slice in flight touches these files.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
