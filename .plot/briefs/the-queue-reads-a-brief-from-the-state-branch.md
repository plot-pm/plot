## Implementation brief — the-queue-reads-a-brief-from-the-state-branch

- **Plan (canonical):** `docs/plans/2026-12-11-the-queue-reads-a-brief-from-the-state-branch.md` on main
- **Approved:** 2026-12-11, jwloka, plan-PR #4157 merged
- **Branch:** `bug/the-queue-reads-a-brief-from-the-state-branch` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** `Review: pr` — the repo's PR review channel
- **Waits:** none. One slice, one branch.

### What to build

With `State branch` declared, `/plot-implement` books a slice's brief on the state branch. `plot-dispatch.sh` reads it there and prints `handed over ... → the registry`. fleetd's queue never hands the slice to the idle agent: every tick prints `no-brief=4 assigned=0` until the state branch merges into `main` (issue #4143, plot 2.45.0 under launchd). The cause is one reader. `briefPresent` in `packages/fleet/src/server/entry/registryd-main.ts` (about line 1238) calls `refs.fileExistsSync(sliceBaseRef(sliceBase, 'origin/<default>'), '.plot/briefs/<suffix>.md')` and never looks at the state ref.

Change `briefPresent` to read the brief at the ref the dispatcher reads it at, and make the `no-brief` hold name the ref it looked at. The plan is canonical; this brief orients.

### Settled decisions — do not re-derive

- **One ref rule, `readRefFor`.** Use `readRefFor(refs, { stateBranch, defaultBranch }, briefPath)` from `packages/domain/src/workflows/record-listing.ts:97`. It is the call `plot-record-ref.mjs` makes for `plot-dispatch.sh`'s `brief_ref`. Do not write a second rule for where a brief lives. It returns the state ref's local tip where the state ref holds the path, and `origin/<default>` otherwise.
- **The `State branch` value is already in reach.** `fleet-scan.ts:878` reads it and passes `recordSource: { stateBranch, defaultBranch }` at `:962`. Pass the same value to the `briefPresent` world; `''` means absent.
- **A sprint slice keeps its base ref.** A non-empty `sliceBase` is read at `sliceBaseRef(...)` as today, because `plot-brief-book.mjs --branch` books a sprint slice's brief on the sprint branch. The state ref applies only where the slice's base is the default branch.
- **A missing state ref reads as the default branch.** `readRefFor` already answers `origin/<default>` when the state ref does not resolve or the presence read fails. A failed read must never read as "no brief" (absent is not false).
- **`plot-dispatch.sh` stays as it is and gains no refusal.** The issue's second option, refusing a state-branch-only brief at the hand-over, would refuse what the dispatcher correctly accepts. Once the queue reads the same ref, the hand-over holds nothing for this cause.
- **The `no-brief` hold names the ref and path it read**, as `plot-dispatch.sh` prints `no brief at <ref>:<path>` (about `:3693`). `--once` prints the branches under each hold; the looping daemon prints counts only.
- **The pair is a declared duplicate.** `briefPresent` and the shell's `brief_present` answer one question in two languages. Per "A Shell Script Asks The Domain" in CLAUDE.md, a corpus test under `packages/domain/corpus/` holds them together, and a disagreement names both answers and the subject, e.g. `the-queue-reads-a-brief :: placement :: rule="absent" shell="present"`. On a disagreement the branch stops; adjusting either side to pass is the one forbidden move.

### Open questions the slice answers (record each answer in the PR body)

1. **`question-agent-reads-brief`:** The worker prompt tells the agent to read `.plot/briefs/<suffix>.md` (`packages/domain/src/rules/worker-prompt-text.ts:69`) from its desk, cut from `origin/<default>`. A state-branch-only brief may not be in that tree. Run a hand-over against a state-branch-only brief in a sandbox repository and record whether the agent finds it. If it does not, the desk's start reads the brief from the same `readRefFor` ref and writes no copy into the tree. If this grows past this slice, report it and open a follow-up plan.
2. **`question-ref-staleness`:** `readRefFor` reads the state ref's local tip, which can lag `origin/<state branch>`. Confirm fleetd's state-sync pass (`state-sync-tick.ts`) fetches before the tick that reads briefs. Match the dispatcher exactly; name the lag in the hold's ref if it exists.
3. **`question-sprint-state-ref`:** Check, with `State branch` declared and a sprint plan, whether a sprint slice's brief ever sits on the state branch. The plan assumes not. If it does, read the sprint base first, then the state ref.
4. **`question-other-readers`:** Audit the other brief readers: `attention.ts:60` `briefExists`, `row-identity.ts:168`, and the board's `briefState` row hint. Fix only those that share the queue's decision. One `briefRefOf` function in the domain for every reader if each fix is small; otherwise a follow-up plan.

### Done when

The plan's slice `tests:` note is the specification. Tests must fail before the change:

- `packages/fleet/test/unit/registryd-main.test.ts`: state ref holds the brief and `origin/main` does not → `briefPresent` true (**fails before: false** — this is the assertion a naive fix that only changes the hold wording would miss). Brief on `origin/main` only → true. Neither → false. No `State branch` declared → reads `origin/main` as before. Declared state ref absent from the clone → reads `origin/main`. Non-empty slice base → reads the sprint ref.
- `packages/fleet/test/unit/queue-reading.test.ts`: a slice briefed on the state ref only is not held on `no-brief` and reaches the matcher (**fails before: held `no-brief`**).
- `packages/domain/corpus/`: `briefPresent` and `plot-dispatch.sh`'s `brief_present` agree on four placements — default branch only, state ref only, both, neither.
- A `--once` test: the `no-brief` line names the ref read.

Docs to update in the same change: the comment above `briefPresent` (it claims the dispatcher's ref and is wrong today); the `no-brief` line in `skills/plot-fleet/SKILL.md`; the "State branch" section of `skills/plot-dispatch/SKILL.md` (lines about 345-347), which must now say fleetd's queue reads the same ref.

Also: a changeset with the description first and the `bumps:` block last (patch for `plot-fleet` and `plot-dispatch`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. `scripts/check-shell-lines.sh` refuses a PR whose shell under `skills/` is longer than at its merge base; this slice should touch no `.sh` file, so it adds none. If it must, pay for growth in the same change by removing shell elsewhere. The gate counts commands, not lines, and has no override. Never commit a rebuilt board bundle.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/fleet/src/server/entry/registryd-main.ts` (`briefPresent`, the hold line), the `--once` hold output, a domain rule beside `brief-path.ts` if the hold line needs one, the audited brief readers listed above, the new tests and corpus file, `skills/plot-fleet/SKILL.md`, `skills/plot-dispatch/SKILL.md`, and a changeset. It does not touch `plot-dispatch.sh`'s reading, `readRefFor`'s semantics, `auto-dispatch.ts`'s brief ask (already correct), or any other plan's files.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
