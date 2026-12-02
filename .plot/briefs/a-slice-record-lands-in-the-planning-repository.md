## Implementation brief — a-fleet-implements-a-plan-from-a-planning-repository (Records)

- **Plan (canonical):** docs/plans/2026-12-02-a-fleet-implements-a-plan-from-a-planning-repository.md on main
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Branch:** `feature/a-slice-record-lands-in-the-planning-repository` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (plan `Review: pr`)

This is the second slice of the plan. It waits on `feature/a-fleet-reads-plans-from-a-planning-clone`, which merged as #3823 on 2026-12-02. `feature/a-planning-repository-delivers-a-slice-built-elsewhere` waits on this slice and reuses the writer it builds.

### What to build

Slice 1 lets a fleet in a code repository read approved plans from a declared `Plan source` clone. Nothing yet writes back there. Today three writers assume the plan file is in the repository the fleet runs in, and each fails or writes to the wrong place when the plan is in a planning repository:

1. **The `Started:` record and the brief.** `plot-brief-book.mjs` (`packages/board/src/server/entry/brief-book.ts`) cuts a disposable worktree from `origin/<default>` of the code repository, calls `findPlanForBranch` in that worktree's `Plan directory`, and writes the brief and the `Started:` line there. For a plan that lives in the planning clone, it refuses `no plan in docs/plans/ names branch`. `plot-dispatch.sh`'s `write_started_record` has the same assumption on the dispatch path.
2. **The pull request reference.** `plot-record-pr.mjs` (`record-pr.ts`) appends `→ #<n>` to the slice line through `annotateSlicePr`. In the planning repository a short `#N` names a pull request of the planning repository, so the record must be the long form `→ owner/repo#N`, where `owner/repo` is the code repository. `openSlicePr` (`packages/domain/src/rules/slice-pr.ts:309`) is the other place the reference is produced.
3. **The brief gate.** `findMissingBriefs` (`packages/fleet/src/shared/auto-dispatch.ts:59`) asks `fileExistsSync('origin/main', briefPath(branch))` of the code repository, and `briefAskPrompt` (`brief-ask.ts:79`) tells the brief agent to push to the code repository's `main`. A brief booked in the planning clone is invisible to that gate, so the next pass asks for the same brief again and starts no worker. This is the failure `brief-ask.ts` already documents for an uncommitted brief; the planning clone reproduces it through a second route.

With `Plan source` declared, all three go to the planning clone: the booking worktree is cut from the clone's `origin/<default>` (or its `State branch`), the push goes to the clone's origin, and the brief gate reads the clone's ref. The code repository's own `.plot/briefs/` and plan files receive nothing for a source plan.

Observable result: a dispatched slice of a source plan leaves its `Started:` line, its brief and its `→ owner/repo#N` reference in the planning clone's plan file and in no file of the code repository. Without the key, every writer behaves as today.

### The decisions the plan settles — do not re-derive them

**Records go to the planning repository through its own write path.** The writer pushes to the clone's default branch, or to the clone's `State branch` where it declares one. Reuse `cutBooking`, `commitAndPush` and the lock in `ladder.ts`; they already carry the `State branch` route (`stateTargetOf`, `cutRef`). Do not add a second push mechanism. The plan's alternative, a fleet in the planning repository, moves six steps across the repository boundary and was rejected in slice 1.

**The reference is always the long form.** A short `#N` in the planning repository names a planning-repository pull request. Write `→ owner/repo#N` with the code repository's `owner/repo` for every record written into a source plan. `annotateSlicePr` already refuses a line that carries `→ #N` or `→ owner/repo#N`; keep that refusal. Take the code repository's identity from `repoOfRemote` over this repository's origin, the same read slice 1 uses for `thisRepo`. Take the planning clone's identity from `PlanningClone.repo`, which slice 1 kept next to the store for this slice.

**The credential is the operator's git credential for the clone.** A planning repository with `Plan PRs: never` accepts a direct push by its own declaration (`[question-record-push]`). Add no token handling and no pull request on the planning repository.

**A refused push leaves the slice claimed and names the planning repository.** The claim lives in the code repository and is already pushed. A failed record write must not release it, and its message must name the planning repository by `owner/repo`, so an operator does not look in the code repository. This is the plan's third `tests:` clause. Test it.

**The state gate runs in the planning clone, and this slice changes no `State:` line.** `plot-state-gate.sh` refuses a `State:` change without a receipt. The `Started:` and `→` writes change other lines. Do not touch `State:`; delivery is the next slice.

**An unreadable clone writes nothing.** Slice 1's verdict `unknown` (`planning-clone.ts`) means *not known*, not *own repository*. A writer that gets `unknown` refuses by the verdict's sentence (`planningCloneSentence`) and never falls back to writing the code repository's own plans. Catches the silent fall-back that would put a record in the wrong repository.

**Rules carried over from related work.** Absent is not false: a missing plan file in the clone is a refusal, not "no plan". Read the exit code, not the emptiness of stdout. A booking is idempotent: a second run on the same branch writes nothing (`hasStartedLine`, `briefNeedsWrite`) and reads as success.

**Layering.** A controller calls the domain, and only an adapter spawns. The writer is a booking entry in `packages/board/src/server/entry/` over the `Trees` and `PlanStore` ports. Choosing *which repository a record goes to* is a domain decision over slice 1's verdict, not an `if` in the entry. New functions are arrows. The CI spawn ratchet counts `spawn` and `execFile` outside `adapters/`; add none.

**Plot is project-agnostic.** No `quatico/...` name appears in code, tests or docs outside plain fixtures.

### Done when

The slice's `tests:` line in the plan is the specification:

- A dispatched slice leaves its `Started:` line and its brief in the planning clone and none in the code repository.
- `openSlicePr` writes the long reference.
- A refused push leaves the slice claimed and names the planning repository.

Assertions a naive implementation would pass without:

- **A fixture where the code repository's `docs/plans/` holds a plan that also names the branch.** With the key set, the record goes to the clone only. Catches a writer that finds the local plan first.
- **A source plan whose slice line already carries `→ owner/repo#N`.** The writer refuses `already-annotated` and writes no second reference.
- **A short `#N` in the written line.** The test asserts the line contains `owner/repo#N` and no bare `→ #N`. Catches the existing `plot-record-pr.mjs` path being reused unchanged.
- **The brief gate after a booking.** After the brief is booked in the clone, `findMissingBriefs` for that branch reports it present. Catches a booking that succeeds while the gate keeps asking.
- **A clone with a `State branch`.** The record lands on that branch and not on the clone's default branch.
- **A clone whose `origin/<default>` moved after the fetch.** The push is rejected, the writer re-cuts in a disposable worktree and retries (`commitAndPush`), and it never runs `git reset` on the clone's own checkout.
- **A clone whose working tree is dirty.** The operator's checkout is untouched: `git status --porcelain`, `HEAD` and the checked-out branch read the same before and after. Write only in a disposable worktree.
- **No key declared.** The booking is byte-identical to today's on the same fixture.

Plus the repo gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Add one changeset: description first, `bumps:` block last, `plan:` line inside the block. `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. If the slice touches a `.sh` file such as `plot-dispatch.sh`, pay for growth in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, and has no override. Prefer the bundle route and leave `write_started_record` as a launcher. Do not edit the generated `board-server.mjs` bundle; `scripts/check-no-bundle-diff.sh` refuses it. A new script needs a row in `skills/plot/scripts/README.md`; `scripts/check-helper-table.sh` is the gate.

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `../plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). Never `gh pr create`.
- When the PR exists, append `→ #<number>` to this branch's line under `## Slices`. This slice's own plan is in this repository, so the short form is right here.
- The `Started:` record is already booked with this brief. Do not write a second one.

### Scope guard

This branch owns: the booking entries (`brief-book.ts`, `record-pr.ts`, `plan-lookup.ts`), the `Started:` write in `plot-dispatch.sh`'s `write_started_record` or its bundle replacement, the brief gate and brief ask prompt (`auto-dispatch.ts`, `brief-ask.ts`), the long-reference path of `openSlicePr`, the domain rule that picks the record's repository, and their tests. It does not touch: auto-deliver and the deliver script (Delivery slice), board cards (Board slice), `skills/plot/SKILL.md` prose (Docs slice), or the plan-read side from slice 1 beyond calling it.

Other branches in flight in sprint `plot-builds-axsy`, checked against the plans' `## Slices`:

- `feature/the-board-shows-plans-from-the-planning-repository` (this plan, waits on slice 1 only): board plan cards. It may run beside this branch. No shared file expected.
- `bug/board-free-desks-unknown` and `bug/the-bitbucket-api-budget-reads-an-estimate` (plan `a-free-agent-reads-as-free-on-the-snapshot`): board snapshot and budget reading.
- `bug/bitbucket-checks-read-build-statuses` and `bug/auto-deliver-refuses-a-restricted-default-branch` (plan `plot-runs-in-a-bitbucket-code-repository`): host checks and auto-deliver. `registryd-main.ts` is large and shared, so rebase onto `main` before opening the PR and expect nearby hunks.

If you find something the plan did not anticipate, report it rather than improvising outside scope. One open point to settle early, by reading the code and not by guessing: where `plot-implement`'s `--at <sha>` step reads the plan from when the plan is in the clone. `briefAskPrompt` pins `origin/<main>` of the code repository. A source plan needs the clone's sha, or the brief agent reads a plan that is not there.
