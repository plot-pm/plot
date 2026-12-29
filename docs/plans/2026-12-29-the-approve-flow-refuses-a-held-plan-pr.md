# The approve flow refuses a held plan PR

> The approve flow reads a person's hold of the plan PR before its first write, and refuses a held PR with `person-hold` as `handMerge` does. Where the hold record or its store does not read, it refuses `pr-hold-unreadable`; `handMerge` gives `unaskable` for a store that does not read. A hold then stops the approve merge as it stops every other merge.

## Status

- **State:** Delivered
- **Type:** bug
- **Sprint:** holds-and-releases-run-clean
- **Issue:** #4421
- **Review:** pr
- **Impl:** own branches
- **Shape:** I — one domain workflow and its entry, `packages/domain/src/workflows/approve.ts` and `packages/board/src/server/entry/approve.ts`; nobody special
- **Approved:** 2026-12-29, Jan Wloka, plan-PR #4447 merged
- **Started:** 2026-12-29, Jan Wloka, `bug/the-approve-flow-refuses-a-held-plan-pr`
- **Delivered:** 2026-12-29

## Changelog

- `/plot-approve`, `plot-approve-command.mjs`, `plot-approve.sh` and the board's Approve button no longer merge a plan PR that a person holds. The approval refuses with `person-hold`, which names who held the PR, when and why, or with `pr-hold-unreadable` where the hold record does not read. Nothing is merged and the plan's phase does not change until a person lifts the hold.

<!-- Board impact: none. No plan format, template, helper script or docs/plans layout changes; the change is limited to the approve workflow, its entry, their tests, the plot-approve skill's refusal list, one CLAUDE.md sentence and its AGENTS.md mirror, and one changeset. -->

## Motivation

#4421: a person who holds an open plan PR with `plot-ask.mjs pr-hold <pr>`, or the board's Hold control, and then approves the plan gets the PR merged.

- `handMerge` (`packages/domain/src/workflows/hand-merge.ts:170-172`) reads the hold through `prPersonHold` and refuses `person-hold` or `pr-hold-unreadable`. `plot-ask.mjs merge` and the passkey release approval (`workflows/release-approve.ts:230`) both merge through `handMergeAt`, so both refuse a held PR.
- The approve workflow plans its merge as a `pr-merge` write (`packages/domain/src/workflows/approve.ts:515` in `approve`, `:751` in `approveSpike`) and reads no hold.
- The entry runs that write as `ctx.scripts.host(['pr-merge', <pr>, '--match-head', <sha>, '--delete-branch'])` (`packages/board/src/server/entry/approve.ts:1675-1681`). It runs as a child process of the board or of `plot-approve-command.mjs`, so the controller gate, which refuses a shell `plot-host.sh pr-merge <n>` for a held PR, never sees it.
- `CLAUDE.md` § The Master Agent Uses The Controllers states the gap: "The approve flow's merge of a plan PR reads no hold (#4421)."

The issue asks to check the other `pr-merge` callers it names. None of them merges: `release-chain-walk.ts` and `landed.ts` read merge facts, `gate.ts` holds the controller gate's hold check, and `workflows/decision.ts:198` declares the `PrMergeWrite` type. The approve entry is the only `pr-merge` call under `packages/*/src` outside `handMergeAt`.

## Design

### Approach

- **`[decision-hold-is-a-reading]` The approve workflow takes the hold as a reading.** `ApprovePrReading` (`workflows/approve.ts:126`) gains `hold: PrHoldReading | 'unaskable'`, the type `handMerge` takes (`entities/pr-hold-person.ts:36`). `approve` and `approveSpike` ask `prPersonHold(readings.pr.number, readings.pr.hold)` at the one point where each would plan a merge: not in session, not `Impl: same branch`, and the PR `OPEN`. A hold refuses `person-hold`, with the detail `the plan PR for '<slug>' (#<pr>) is held by <by> since <since>: <reason>`. A record that does not read refuses `pr-hold-unreadable`. A store that cannot be read (`'unaskable'`) refuses `pr-hold-unreadable` too, with a detail that says the record could not be read: either way nothing can tell whether the PR is held, and a merge cannot be undone. Both reasons join `ApproveRefusal`; no third word is added. The workflow stays synchronous and reads no port, as the layering rule asks.
- **`[decision-refuse-before-first-write]` The refusal comes before every write.** The check sits in the decision, before the `pr-ready` write, so a held draft PR stays a draft. The entry writes nothing on a refusal: no `pr-ready` call, no `writeApprovalStatus` (`entry/approve.ts:1671`), no merge, no booking. The entry's refusal text (the switch at `entry/approve.ts:577-637`) adds `Lift the hold with plot-ask.mjs pr-hold-lift <pr>, or the board's Lift control, then re-run. Nothing was merged and the phase is unchanged.` The command exits 1, as for every other approve refusal.
- **`[decision-entry-reads-the-shared-state-home]` The entry reads the hold where `handMergeAt` reads it.** It reads PR `<n>`'s record through `prHoldPersonIn(stateHomeFor(opts))`, the store `hand-merge-ports.ts:56` uses, so every worktree of the clone reads the same record. The entry builds the workflow's readings once (`entry/approve.ts:1475-1503`) and calls the workflow once, `approveWorkflow` or `approveSpikeWorkflow` (`:1510`, imported at `:10`). It reads the record for the PR number in the `pr:` reading (`:1487`) where that number is above 0, puts it in that reading as `hold`, and passes it to that one call. The calls at `:706`, `:758`, `:900` and `:979` call `approve` and `approveSpike` from `transitions/plan` (imported at `:9`), which take a `TransitionPlan`, plan no merge and do not change. The domain decides whether the reading matters, so a merged PR, an in-session plan and a same-branch plan read the record and ignore it.
- **`[decision-same-window-as-handMerge]` The guarantee is `handMerge`'s.** The hold is read once, with the other readings, before the first write. A hold written after that read and before the merge call does not stop the run, which is the window `CLAUDE.md` already states for `handMerge`. The sentence "The approve flow's merge of a plan PR reads no hold (#4421)." in `CLAUDE.md` is replaced by one that says the approve flow refuses a held plan PR before its first write, and `./scripts/check-agents-md.sh --write` updates `AGENTS.md`.
- **Exit codes.** Unchanged: 0 on approval, 1 on a refusal.

### Kept behaviour

- Every merge through `handMergeAt` — `workflows/hand-merge.ts`: `plot-ask.mjs merge`, the board's merges and the passkey release approval keep their hold check and its order.
- The approve flow's other refusals and their order — `approve` and `approveSpike` in `workflows/approve.ts`: the hold check follows the PR state, slice, copy and rival checks and precedes the writes.
- The approve flow with no merge to make — an in-session plan, an `Impl: same branch` plan and an already merged plan PR approve as today whatever the PR's hold record says.
- The pinned merge — `entry/approve.ts:1675-1681` still merges with `--match-head <sha> --delete-branch`.
- The controller gate's hold check — `entry/gate.ts:930`, for a shell `gh pr merge <n>` and `plot-host.sh pr-merge <n>`.
- The hold writers and the hold rule — `plot-ask.mjs pr-hold` and `pr-hold-lift`, `POST /api/pr-hold` and `/api/pr-hold-lift`, and `prPersonHold` in `rules/pr-hold-person.ts`, unchanged.
- The board's Approve button — it stays enabled for a held plan PR, and the approval refuses by name when it runs. Showing the hold as the button's disabled reason is outside this plan.

## Slices

### The approve flow refuses a held plan PR

- `bug/the-approve-flow-refuses-a-held-plan-pr` — `ApprovePrReading` gains `hold`; `approve` and `approveSpike` refuse `person-hold` or `pr-hold-unreadable` before the `pr-ready` and `pr-merge` writes where they would merge an open plan PR; the approve entry reads the record through `prHoldPersonIn(stateHomeFor(opts))` into the `pr:` reading it builds at `entry/approve.ts:1487` for the one workflow call at `:1510`, and adds the lift instruction to the refusal text; `skills/plot-approve/SKILL.md` step 3 and step 3c list the two refusals; the `CLAUDE.md` sentence that cites #4421 states the new behaviour, and `AGENTS.md` follows through `./scripts/check-agents-md.sh --write`; a changeset `'plot': patch` with a `plan:` line and `bumps: skills: plot-approve: patch` <!-- builds: no new element; a hold check in approve and approveSpike --> <!-- tests: in packages/domain/test/workflows-approve.test.ts, an open plan PR whose hold record reads hold refuses person-hold with no write, a draft one too (no pr-ready write), a lifted record approves with the pr-merge write, an unreadable record and an unaskable store refuse pr-hold-unreadable, and a held PR that is already merged, an in-session plan and a same-branch plan approve as today; in approve-spike.test.ts the same for approveSpike under Review: pr; in test/reconcile/approve-entry.test.ts (or a new approve-hold test) a held plan PR in a sandbox makes plot-approve-command.mjs exit 1 with person-hold and the lift command, the stub host's call log holds no pr-ready or pr-merge call, and the plan reads Draft; after plot-ask.mjs pr-hold-lift the same approval merges --> → #4448

## Notes

- 2026-12-29: planned at jwloka's request from #4421, the Must item of the sprint `holds-and-releases-run-clean`. One slice, Type bug, a plan PR and Draft; jwloka can change any of these in the plan PR. The plan joins the sprint through `plot-sprint-member.mjs` once it is approved.
- 2026-12-29: the hand review of #4447 found HIGH 0, MEDIUM 1, LOW 2. The plan now names the one workflow call (`entry/approve.ts:1510`) and its `pr:` reading (`:1487`) as the place the hold is read, states where the refusals differ from `handMerge`, and fixes a line number.
- 2026-12-29: the second hand review of #4447 found HIGH 0, MEDIUM 0, LOW 1. Two line references are now exact.
