## Implementation brief — a-free-agent-reads-as-free-on-the-snapshot (wave 1: Free desks)

- **Plan (canonical):** `docs/plans/2026-12-02-a-free-agent-reads-as-free-on-the-snapshot.md` on `main`
- **Approved:** 2026-12-01, jwloka, plan-PR #3820 merged
- **Branch:** `bug/board-free-desks-unknown` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Wave 2, `bug/the-bitbucket-api-budget-reads-an-estimate`, waits on this branch. Nothing waits on wave 2.

### What to build

With fleetd running and `/api/fleet` at `viewSource: "snapshot"`, every free agent that `plot-dispatch.sh --start N` started reads `state: "unknown"` and the strip shows "! N not read" while fleetd counts those agents idle (issue #3818 part 1). `snapshotRegistryOptions` (`packages/board/src/server/fleet.ts`, about `:3420-3456`) answers liveness only from `snapshot.readings.workers`, and fleetd fills that reading only for desks whose branch a plan names (`readDeskReadings`, `packages/domain/src/workflows/plan-walk-desks.ts`). A free desk is detached with `"branch": ""` in its manifest, so the snapshot never names it.

The change: a desk the snapshot holds no worker reading for is read live; every other desk keeps the snapshot's answer. The live read reuses `deskLiveness` (`packages/fleet/src/shared/registry.ts:1155`), the resolver the board's own non-snapshot read uses. A batch that cannot answer (`[]`, or a length mismatch) leaves those desks `unknown`, as today.

**PR #3819 already holds a first cut.** Branch `fix/board-free-desks-unknown`, one commit `43b6e9a54`, three files: `packages/board/src/server/fleet.ts` (+23/-6), `packages/board/test/unit/board-serves-the-snapshot.test.ts` (+38), and `.changeset/the-board-reads-free-desks-live.md`. Start from that commit; do not rewrite it from the issue text. The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**The branch name is `bug/board-free-desks-unknown`, not `fix/…`.** `fix/` is outside `Branch prefixes` (`idea/, feature/, bug/, docs/, infra/`). `plot-plan-meta.sh` reads no branch from a slice line that names a `fix/` head: the slice parses empty, the fleet opens the next slice at once, and delivery does not see the PR. Adding `fix/` to `Branch prefixes` for one PR was the rejected route, because it changes the repository's config. Route (`[question-head-branch]`, recommended): cherry-pick `43b6e9a54` onto `bug/board-free-desks-unknown`, open the PR with `plot-open-pr.sh`, close #3819 with a link to the new PR, and replace the `→ #3819` on the slice line with the new number.

**The decision moves out of the board.** As written, the PR decides *which desks are unread* and starts a process, both inside `snapshotRegistryOptions`. The layering rule (`controller → domain → port ← adapter`) puts the decision in the domain and the spawn behind an adapter. Recommended: keep the PR's behaviour and test, and move the free-desk read behind the registry's existing adapter seam, so `snapshotRegistryOptions` passes a liveness port and decides nothing. The reading is derived from the snapshot and the desk list, so the partition (reads from the snapshot / reads live) is a pure domain function with a unit test, not a `.filter` in `fleet.ts`. Keep any function you write or rewrite an arrow.

**The snapshot path may start a process, for free desks only (`[question-spawn-on-snapshot]`).** The alternative, having fleetd read free desks into the snapshot (`[question-free-desk-in-fleetd]`), is out of scope: the desk stage answers who works each branch, and a free desk has none. Do not widen `readDeskReadings`.

**The existing "spawns 0 processes" specs stay true.** A snapshot holding no free desk starts no process in 12 beats. This is the assertion a naive version loses: calling `deskLiveness` for every desk, or for an empty batch, passes the new test and breaks the "no spawn on snapshot" guarantee. The unread-desk list must be empty-checked before any call.

**`unknown` stays the answer where the live read cannot answer.** Absent is not a state: a free desk the live read could not read renders `unknown`, never `free` or `idle`. Read the resolver's exit as `[]` / length mismatch, never as "no desks".

### Done when

The plan's slice line is the specification: *the board reads a free desk the snapshot holds no worker reading for live, and keeps the snapshot's answer for every other desk.* Its test line lists the assertions that matter:

- A snapshot with a branch desk and a free detached desk keeps `running` for the first and reads the second as not `unknown`. The branch desk's `running` catches an implementation that live-reads every desk and overwrites the snapshot.
- A snapshot with no free desk starts no process. This catches the empty-batch call above.
- A domain unit test for the partition, so the view state is asserted without a board server.

Plus the repo gates: a changeset (`@plot-pm/board: patch`, `plot: patch`) with the description first and the `bumps:` block last, which PR #3819 already carries and which keeps its name or gets a better one. Do not commit a rebuilt `board-server.mjs` or any generated bundle. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `pnpm run test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to charge; if that changes, pay for the growth in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves); never `gh pr create`. When the PR exists, append `→ #<number>` to this branch's line under `### Free desks` in the plan, replacing `→ #3819`. Push the first real commit as soon as it exists.

### Scope guard

This branch owns `packages/board/src/server/fleet.ts` (`snapshotRegistryOptions` only), the registry seam in `packages/fleet/src/shared/registry.ts`, a new rule under `packages/domain/src/rules/` if the partition needs one, the test `packages/board/test/unit/board-serves-the-snapshot.test.ts`, and one changeset.

It does not own the budget reading: `packages/board/src/server/machine-reading.ts`, `packages/domain/src/rules/bb-ledger.ts` and `plot-host.sh`'s `budget_reading` belong to wave 2, `bug/the-bitbucket-api-budget-reads-an-estimate`. Part 2 of issue #3818 (`api not recorded` on Bitbucket) is not this branch. If you find something the plan did not anticipate, report it rather than improvising outside scope.
