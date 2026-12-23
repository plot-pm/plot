## Implementation brief — a-slice-is-cut-from-its-plans-base (slice: Every cut reads the base)

- **Plan (canonical):** `docs/plans/2026-12-14-a-slice-is-cut-from-its-plans-base.md` on main
- **Approved:** 2026-12-14, jwloka, plan-PR #4229 merged
- **Branch:** `bug/slice-base-every-cut` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review through the review app)

This is slice 2 of 4. Slice 1 (`bug/slice-base-home-and-base`, #4236) is merged and added the domain answers this slice consumes: `PlanRecord.base`, `sliceBaseOf`, `wrongCut`, `recordedBaseOf`, `baseHoldReading`, the `base-unreadable` queue hold, `QueuedSlice.baseUnreadable` (set `false` everywhere today) and the shared reader `readSliceBase` in `packages/domain/src/workflows/slice-base-reader.ts`. Slices 3 (`bug/slice-base-pr-and-records`) and 4 (`bug/slice-base-hold-and-template`) wait on this one. Read slice 1's exports before you write anything; do not re-implement them.

### What to build

Issue #4216: dispatch cut four of seven slices of `plot-runs-as-typescript-on-node-26` from `origin/main` with only a claim commit, because every main-held plan derives base `''`. Three live sites cause it, and this slice moves each onto the shared reader:

1. `packages/fleet/src/shared/queue-reading.ts` (about line 386) maps every main plan to `base: ''`. `assignSlice` (`performer-shell.ts`, about 76-79) then deletes `manifest.base`, and the take-up's `desk-reset` and claim commit (`workflows/agent-loop.ts`, about 785) run on `sliceBaseRef(manifest.base, config.base)` (`worker-loop.ts`, about 1080), which is `origin/main`.
2. `originPlanBy` (`packages/fleet/src/shared/origin-desk.ts`, about 121) returns `base: ''` for a plan on the default branch, so `restart` from origin cuts at `origin/main`.
3. `sprintPlansOf` (`registryd-main.ts`, about 1011-1044) wires `planBaseOf`, `sprintPlanReads` and `chooseSprintPlans` on its own, a second copy of the derivation.

Line numbers are the plan's, measured 2026-12-14; re-read them, because slice 1 moved neighbouring lines.

Build, in this order:

- **Queue and plan reads.** `queue-reading.ts` and `sprintPlansOf` call `readSliceBase`. A queue entry's `base` is the declared base where the plan has one. `QueuedSlice` gains `home` beside `base`, and the doc comment at `rules/queue.ts` (about 30-34, "cut from and its brief is read on") becomes two sentences: base is where the desk is cut, home is where the brief is read. A `held` answer sets `baseUnreadable: true` on the entry, which `whyNotReady` already turns into the `base-unreadable` hold.
- **Brief gate.** `briefRefOf` (`workflows/brief-ref.ts`) reads the brief on the home, not the slice base, so a brief booked on `main` for a plan with `Base: integration/x` is found and the slice is not held `no-brief`.
- **Manifest.** `assignSlice` writes the declared base into `manifest.base`. The stamp path (`continuation.ts` about 1228, `assignEmptyManifestBranch`, `manifest-stamp.ts` about 381) deletes `base` today and writes the slice's base instead. A local `restart` re-reads the base through the shared reader and ignores a manifest written before this change; `worker-loop.ts` keeps `config.base` only for a manifest with no plan behind it.
- **Cut record.** `CommitWrite` (`workflows/decision.ts`, about 463) gains an optional `trailers` field, and `trees.commit` (`trees-git.ts`, about 747-750) passes each as `--trailer`. The claim commit carries `Plot-Base: <branch>@<sha>`: `<branch>` is the base name without `origin/` (the default branch's name for a plan without `Base:`), `<sha>` the tip of `origin/<branch>` read before the reset; an unread sha writes `Plot-Base: <branch>` alone. A new `cut-record` write after the commit stores the same value as `cutFrom` in the desk manifest through a new agents-port operation. `clearAssignment` (`agents-fs.ts`, about 443-459) deletes `cutFrom` together with `base`.
- **Reused desk.** The take-up adapter reads `git log --reverse` over `origin/<default>..<branch>` of an existing local branch and takes the `Plot-Base` trailer of the OLDEST commit whose subject is `plot: claim <branch>`, parsed with `recordedBaseOf`. No such commit or no trailer answers `none`; a failed read answers `unread`. `agentLoop` takes the `wrongCut` verdict as a reading and decides BEFORE the `desk-reset` write, so a refusal resets nothing and commits nothing. `base-mismatch` writes a `refused-slice` record with the reason `base-mismatch: the branch records <recorded>, the plan declares <declared>; delete or re-cut the local branch` plus `assignment-clear`, on the path of the `desk-reset` refusal (`agent-loop.ts` about 687-699, applied at `loop-writes.ts` about 202-206). `base-unreadable` writes `assignment-clear` only.
- **Restart and counts.** `originPlanBy` cuts at `origin/<declared>`, and `originPlanHome` answers the home, for its three callers (`board/src/server/dispatch.ts`, `board/src/server/implement.ts`, `fleet/src/shared/dispatch-command.ts`). The claim range (`queue-reading.ts` about 607) and the restart's work count (`origin-desk.ts` about 264-266) read the base, so a branch holding only a claim commit on `integration/x` reads claim-only.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **`base-mismatch` is recorded, `base-unreadable` is not.** An unrecorded refusal went back to the queue and produced 250 hand-outs of one slice (`workflows/decision.ts`, about 588-589, measured). So `base-mismatch` writes a `refused-slice` record, which only a person's dispatch clears. `base-unreadable` must not: a transient read failure must not wait for a person, and the next tick derives the verdict again. A test pins that the next pass with a readable base takes the slice up.
- **`wrongCut` reads the claim commit, not the manifest.** A manifest belongs to one desk on one machine, and a branch can be taken up on another. The manifest's `cutFrom` is for a person and the board. The OLDEST claim commit decides, because every later take-up writes a new claim commit with the declared base; a later one must not override an older one that records `main`.
- **Names, never ancestry.** A slice cut from a fresh `integration/x` with no commits and a slice cut from `main` have the same history once another slice lands on `integration/x`. Do not add an `is-ancestor` or `merge-base` call; `scripts/check-ancestry-decisions.sh` refuses an undeclared one. The log range over the branch's own commits makes no ancestry decision.
- **`dispatch.ts:375` and `implement.ts:186-189` are not causes.** The domain `dispatch` workflow has no production caller. Leave both unchanged; a test of them proves nothing about the defect.
- **`Base:` is read from the home copy of the plan** on `origin/<home>`, never from the desk's tree: an integration branch cut before a person added `Base:` holds a copy without it. `readSliceBase` already does this; do not read the plan through a store rooted at the caller's checkout.
- **A plan without `Base:` changes nothing**, with the two exceptions the plan names: every claim commit gains the `Plot-Base` trailer and every manifest gains `cutFrom` (no reader before this plan reads either), and a local `restart` re-reads the base instead of trusting the manifest. A branch with no recorded base passes. A test pins that a plan without `Base:` reuses an existing local branch as today.
- **Do not name `sprint/plot-runs-as-typescript`.** Tests use a fixture `integration/x` in a temporary repository. Do not edit the conversion plan or add `Base:` to any plan.
- **Carried rules:** absent is not false (an unread reading never answers `ok` or a base); branch on the answer's kind, not on emptiness; a function you write is an arrow (`export const f = (…) => …`), and a neighbour you pass through stays as it is; TSDoc states what an export does, its parameters, result and failure, and the reasoning goes to the commit message; the domain imports `zod` and nothing else outside `adapters/`; a controller never spawns, and a spawn belongs in an adapter (the CI ratchet `One place reaches a process` counts them, and the number must not grow).
- **Do not touch the templates, the skill docs, `plan-lookup.ts`, `plan-for-branch.ts`, `record-pr.ts`, `fleet.ts` or `schema.ts`.** The `Base:` text in the templates lands in slice 4, so a plan with `Base:` exists only once every consumer reads it.

### Done when

The plan's slice 2 test list is the specification. Each test fails before the change and runs with no host.

`packages/domain/test`, agent-loop:

- A take-up whose `wrongCut` verdict is `base-mismatch` writes `refused-slice` with the `base-mismatch` reason and `assignment-clear`, and no `desk-reset`, commit or push.
- A take-up whose verdict is `base-unreadable` writes `assignment-clear` and no `refused-slice`, and the next pass with a readable base takes the slice up.
- An `ok` verdict writes `desk-reset`, a claim commit carrying the `Plot-Base` trailer, `cut-record`, push and `prompt-run`, in that order.

`packages/fleet/test/unit`:

- `queueReading` for a main-held plan with `Base` gives each entry `base` equal to the declared branch and `home` `''`.
- A brief only `main` holds is found, and the slice is not held `no-brief`.
- `assignSlice` and the stamp path leave `manifest.base` equal to the declared branch.
- After a real `resetOnto` in a temporary repository, the claim commit's parent is `origin/<base>`, its trailer reads `Plot-Base: <base>@<sha of origin/<base>>`, and the manifest's `cutFrom` holds the same value. `clearAssignment` removes `cutFrom`.
- In a temporary repository where `integration/x` was cut from `main` with no commits of its own, a local branch claimed from `integration/x` reads recorded `integration/x` after another slice merged into `integration/x`, and is attached with a new claim commit.
- A local branch whose claim records `main` for `Base: integration/x` refuses `base-mismatch` with no new claim commit.
- A local branch whose only claim commit has no trailer is attached.
- A later claim commit with the declared base does not override an older one that records `main`.
- A plan without `Base` reuses an existing local branch as today.
- `queueReading` for a plan whose declared base is absent gives the entry the `base-unreadable` field, and `whyNotReady` holds it.
- `originPlanBy` cuts at `origin/<declared>` and `originPlanHome` answers the home.
- A branch with only a claim commit on `integration/x` reads claim-only in the claim range and in the restart's work count.
- A local restart re-reads the base and ignores an old manifest without one.

Assertions a naive implementation would pass without: **the oldest-claim-commit test** (a later correct claim must not hide an earlier `main` cut) catches a reading of the newest commit; **the fresh-integration-branch-after-another-slice-landed test** catches an ancestry check; **the `base-unreadable` leaves no `refused-slice` test** catches a persisted hold; **the brief-only-`main`-holds test** catches `briefRefOf` still reading the base.

Plus: `pnpm --filter @plot-pm/domain exec tsc --noEmit -p .`, `pnpm --filter @plot-pm/fleet exec tsc --noEmit -p .` and `pnpm run typecheck` must pass. Add a changeset (`'plot': minor`, description first, `bumps:` block last, skill `plot: minor` if you change a skill's text; no hand-edit of versions). Before each push, run `node skills/plot/scripts/board/plot-local-checks.mjs` and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. If you touch a `.sh` file, `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base: pay for growth in the same change by removing shell elsewhere or writing the rule in the domain and asking it through a bundle. The gate counts commands, not lines, and has no override. This slice should touch no `.sh` file.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/fleet/src/shared/queue-reading.ts`, `packages/fleet/src/shared/origin-desk.ts`, `packages/fleet/src/shared/performer-shell.ts`, `packages/fleet/src/shared/worker-loop.ts`, the `sprintPlansOf` site in `packages/fleet/src/server/entry/registryd-main.ts`, `packages/domain/src/workflows/agent-loop.ts`, `decision.ts`, `brief-ref.ts`, `continuation.ts` and `manifest-stamp.ts` (wherever the stamp lives), the agents port and `agents-fs.ts`, `trees-git.ts`, `loop-writes.ts`, `QueuedSlice.home` and its doc comment in `rules/queue.ts`, the three `originPlanHome` callers, and their tests and the changeset.

It does not own `plan-lookup.ts`, `plan-for-branch.ts`, `plot-open-pr.sh`, `record-pr.ts`, `fleet.ts`, `schema.ts`, the templates or the skill docs. Those belong to slices 3 and 4. Slice 1's exports are fixed; if one needs a change, report it rather than editing it here. No other slice branch of this plan exists on origin at dispatch (checked 2026-12-14: `git ls-remote --heads origin 'bug/slice-base-*'` lists none). If you find something the plan did not anticipate, report it rather than improvising outside scope.
