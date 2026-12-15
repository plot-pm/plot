## Implementation brief — an-old-merged-row-does-not-settle-a-reused-branch (slice: A reused branch name holds its slice)

- **Plan (canonical):** `docs/plans/2026-12-10-an-old-merged-row-does-not-settle-a-reused-branch.md` on `main`
- **Approved:** 2026-12-15, jwloka, plan-PR #4110 merged
- **Branch:** `bug/a-reused-branch-name-holds-its-slice` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Slice 2 of 2. Slice 1, `bug/a-merged-branch-name-is-not-claimed-again`, merged as #4265 and stops new reuse. This slice holds the names that already carry it. Nothing waits on this slice.

### What to build

A merged PR-index row settles a branch by head name alone. A live slice whose branch name another plan's slice also names reads `MERGED`, leaves the queue, and can let the plan walk deliver a plan whose slice was never built. Delivery then runs `plot-release-refs.sh`, which deletes remote refs and cannot be undone. Measured 2026-12-15 over 906 plans on `origin/main`: 3 of 1462 slice names are named by two plans each (`bug/the-default-branch-repairs-itself`, `feature/the-machine-keeps-the-daemon-alive`, `feature/the-registry-supervises-its-agents`), all six plans Released. No live plan is exposed today, so the hold is a guard and not a repair.

Build one domain rule and wire its answer into five readers:

1. **`reusedSliceBranches` in `packages/domain/src/rules/known-pr.ts`.** It takes plan files as values and answers each slice branch of a Draft, Design or Approved plan whose name a slice of another plan, in any state, also names. It reads plan files only and makes no host call. Where a terminal `MERGED` answer exists for the name (an index row, or the host), the slice holds as `branch-name-reused`.
2. **Plan walk and delivery.** `readBranchReadings` (`packages/domain/src/workflows/plan-walk-branches.ts:329`) reads a held slice `unknown`, whether the branch has a remote ref at the old row's `headSha` or has none. `allSlicesConfirmed` (`rules/deliverable.ts:103`) and the delivery check (`packages/board/src/server/controllers/deliverability.ts`, the `prMerged` ask near `:227`) do not confirm it.
3. **Queue.** Add the hold reason `branch-name-reused` beside `merge-unknown` in `rules/queue.ts` (the union at `:446`, the list at `:556`, the decision at `:674`) and in `queue-reading.ts`. The new reason also needs its group in the map at `registryd-main.ts:4635`. A held slice reads `branch-name-reused`, not `already-merged`.
4. **Merge memo.** `mergeMemoOver` (`packages/fleet/src/server/entry/registryd-main.ts`) answers a held branch as an unanswered call. The reaper keeps a desk on every answer but `merged`, so the desk stays and no host call is made for it.
5. **`plot-release-refs.sh`.** It refuses `branch-name-reused` and deletes nothing while another plan names the branch. The decision comes from the rule through a bundle; the script does not carry a second copy.

Then add the two listings: `plot-ask.mjs branch-reuse` prints each held slice with its plan, the other plan naming the branch, and the merged PR number; a `/plot-reconcile` section (`plot-reconcile-scan.sh`) prints the same list with the rename as its remediation. The hold ends when a person renames the slice in the plan or releases the claim. Nothing renames a slice automatically.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**No plan-relative reading of a merge.** Round 2 placed each merge against the plan with a `cutBase` index field, a `PR_INDEX_VERSION` bump, `Refs.planStarts`, a dated host question and a plan anchor, and still had two HIGH findings: F5 (a sprint slice's claim range reads an earlier slice's claim) and F6 (a branch with a remote ref settles on the old merged head). Round 3 dropped all of it (`[decision-no-cut-reading]`). Add none of those fields, reads or questions.

**A reused name holds; it does not settle on the newer PR.** The merge controller keeps `deleteBranch: false` (`merge.ts:825-826`), so `origin/<name>` stays at the old PR's head until `plot-release-refs.sh` releases it (`[decision-refs-stay]`). That is why a ref-bearing branch whose tip equals the old row's `headSha` must also hold, not only a refless one.

**The rule reads plan files only.** It costs no host call and holds for a name reused in a later plan as well as for a legacy one. "In any state" applies to the *other* plan; only a Draft, Design or Approved plan's own slice holds. A Released, Superseded or Rejected plan names no branch for this purpose, as `planNamesBranch` (`rules/plan-names-branch.ts`) already decides — reuse its reading, do not write a second one.

**Hold, then terminal answer.** The index supplies `pr: 'MERGED'` and never `pr: 'none'`. A name with no merged answer is not held, because a name two plans share with no merged PR is a plan problem and not a landing problem. A missing or unreadable index means ask the host, as today.

**A name first used by a hand PR that no plan names stays uncaught for an already-claimed slice** (`[question-hand-pr-reuse]`, accepted, measured no live case). Slice 1's claim refusal and `/plot-idea` flag catch it for a new slice. Do not widen the rule to cover it.

**Slice 1 shipped the `/plot-idea` flag over the host, per branch** (`skills/plot-idea/SKILL.md:435-446`), not over `plot-ask.mjs branch-reuse`. Leave that flag as it is; this slice adds the question and does not rewire the skill unless the plan's Changelog line needs it. If it does, say so in the PR.

Carried over from related work: absent is not false (a missing row is *ask the host*, never *not merged*); read the exit code, not the emptiness; a bundle is the route from shell to rule (`docs/shell-and-domain.md`), so the shell side stays a launcher.

### Done when

The plan's slice `tests:` list is the specification. Lift these, each of which a naive implementation passes without:

- `reusedSliceBranches` over a Released plan A and an Approved plan B naming `bug/x` answers B's slice and not A's, and answers nothing where only one plan names `bug/x`. Fails before: the export is missing. It catches a rule that holds both sides, which would block the finished plan's own delivery.
- The plan walk over plan B with `origin/bug/x` at the old merged row's `headSha` reads `bug/x` `unknown` with `branch-name-reused`, and the plan is not deliverable. The same case with no remote ref reads the same. Fails before: it reads `MERGED` and `allSlicesConfirmed` answers true. The two cases catch a fix that holds only the refless arm.
- `readQueue` holds B's slice as `branch-name-reused`, not `already-merged`.
- `reapProblems` over `mergeMemoOver`, with an index row `MERGED` for `bug/x` and a desk on `bug/x`, keeps the desk and makes no host call for it. Fails before: the memo answers `merged` and the desk is reapable. This is the destructive path, so assert the desk survives and not only the answer.
- `plot-release-refs.sh` for delivered plan A refuses `branch-name-reused` for `bug/x` while B names it, and deletes nothing. Assert the remote ref still exists.
- After B renames its slice, the walk reads A's slice merged as today. This catches a hold that never lifts.
- A branch only one plan names settles exactly as before, with a remote ref and without (the plan's *Kept behaviour*).

Plus: the plan's docs list — TSDoc of `indexMergedHeads`, `indexSettlesBranch` and `mergeMemoOver` (a name is settled by its merged PR because a merged name is never claimed again; a reused name holds), the CLAUDE.md section "One Answer To "Did This Land"" followed by `./scripts/check-agents-md.sh --write`, the `plot-ask.mjs` row in `skills/plot/scripts/README.md`, and one changeset naming this plan on its `plan:` line, description first and the `bumps:` block last. New functions in the domain are arrows; a new test helper is an arrow too.

For tests, run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and no `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches `plot-release-refs.sh` and `plot-reconcile-scan.sh`, so the growth is paid for in the same change: remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines — joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. The gate stores no number and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves). It records `→ #<number>` in the plan; never edit the plan by hand. Push the first real commit as soon as it exists. Do not commit a rebuilt `board-server.mjs` or any generated bundle (`scripts/check-no-bundle-diff.sh`).

### Scope guard

This branch owns `rules/known-pr.ts` (the new rule and the TSDoc), `workflows/plan-walk-branches.ts`, `rules/deliverable.ts`, `rules/queue.ts`, `queue-reading.ts`, `mergeMemoOver` in `registryd-main.ts`, `deliverability.ts`, `plot-release-refs.sh`, `plot-reconcile-scan.sh`, `plot-ask.mjs`, and their tests.

It does not touch the claim step in `agent-loop.ts`, `rules/merged-name.ts` or `rules/origin-resume.ts`, which slice 1 (#4265) merged. Fleetd's repair and revert branches (`repair-start-world.ts:81`, `revert-start-world.ts:167`) are not slice claims and stay out. The other plan in this sprint, `public-plot-narrows-to-planning`, is not known to touch these files; check `git diff origin/main` before the PR.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
