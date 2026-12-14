# Failure modes: a-slice-is-cut-from-its-plans-base

Juror lens: failure modes — races and edge cases (a base merged into main mid-plan, restart via originResume, desk hop and worktree reuse, a plan with no `Base:`, tests that fail first).

Position: amend

## What I ran

All reads at `origin/main` = `c98ac4a10`.

- `git show origin/main:packages/domain/src/rules/slice-base.ts` (all 138 lines)
- `git show origin/main:packages/fleet/src/shared/queue-reading.ts` lines 340-420 and 560-620
- `git show origin/main:packages/fleet/src/shared/origin-desk.ts` lines 80-340
- `git show origin/main:packages/board/src/server/entry/plan-lookup.ts`, `plan-for-branch.ts`, `record-pr.ts` lines 1-30
- `git show origin/main:skills/plot/scripts/plot-open-pr.sh` lines 40-170
- `git show origin/main:packages/domain/src/workflows/dispatch.ts` lines 340-400; `agent-loop.ts` lines 740-800; `packages/fleet/src/server/entry/worker-loop.ts` lines 1060-1095; `loop-writes.ts` lines 150-200; `packages/domain/src/adapters/trees/trees-git.ts` lines 690-740; `ports/trees.ts` lines 535-556
- `git show origin/main:packages/domain/src/workflows/brief-ref.ts` lines 1-60; `ports/refused-slices.ts` lines 1-60; `rules/queue.ts` lines 540-560; `packages/board/src/server/implement.ts` lines 215-245
- `git grep -n "planBaseFor\|plan-lookup"`, `git grep -n "originPlanHome\|sprintPlansOf\|chooseSprintPlans\|planBaseOf\|sliceBaseRef("`, `git grep -n "'refused-slice'"`, `git grep -n "plot-open-pr.sh"` over `packages/*/src/**` and `skills/plot/scripts/*.sh`

## 1. Is the cause correctly identified on origin/main?

Yes, for the four sites the plan names. Each holds on `c98ac4a10`: `planBaseOf` answers `''` at once where the default branch holds the file (`packages/domain/src/rules/slice-base.ts:97`); the queue pins every main plan to `base: ''` (`packages/fleet/src/shared/queue-reading.ts:386`); `originPlanBy` does the same (`packages/fleet/src/shared/origin-desk.ts:121`); `planBaseFor` answers `''` at `onDefault` (`packages/board/src/server/entry/plan-lookup.ts:72`), which `plot-open-pr.sh:108` takes as the PR base; and the dispatch claim writes `base: origin/${readings.defaultBranch}` (`packages/domain/src/workflows/dispatch.ts:375`). The take-up cuts from `sliceBaseRef(manifest.base, config.base)` (`packages/fleet/src/server/entry/worker-loop.ts:1080`, `packages/domain/src/workflows/agent-loop.ts:785`).

The cause section is incomplete in one respect that matters for the fix: two concepts share one function. On `origin/main` the "base" answer also serves as the plan's **home**, the branch that holds the plan file and takes its records and briefs. The plan treats them as one, and a declared base separates them for the first time (finding M1).

## 2. Does every slice deliver something testable?

The one slice is testable, and most of the listed tests fail before the change: the `--base` mismatch test fails today because `plot-open-pr.sh:108` lets an explicit `--base` win (`base=${base:-$plan_base}`), and the third-field test fails because `planBaseFor` cannot return a declared base. Two of the listed tests prove less than they claim. "assignSlice ... leaves manifest.base equal to the declared branch" proves the manifest field and not the cut (finding M3). "A source test fails on a literal empty base paired with the main plans" covers only the `base: ''` spelling in two files and misses the consumers that read the base indirectly (finding M1).

## 3. What is missing or wrong

### Must-fix

**M1. A declared base splits the plan's home from the slice base, and the plan moves both.** Three consumers use today's "base" answer as the place where the plan file lives:

- `record-pr.ts` writes `→ #N` into the plan on the branch `planBaseFor` names (`packages/board/src/server/entry/record-pr.ts:9-12`, `:92`). If `planBaseFor` is rebuilt over `sliceBaseOf` as `[decision-every-site-reads-it]` says, a main-held plan with `Base: integration/x` gets its PR numbers recorded on the integration branch's copy, and the copy on `main` (which fleetd's queue, delivery and the board read, since `onMain` wins) never gets them.
- `originPlanHome` (`packages/fleet/src/shared/origin-desk.ts:210-220`) is built on `originPlanBy`, which the plan changes. Its callers are `implement.ts:236-238` and `dispatch-command.ts:117`, and both use it to decide where briefs are booked.
- The brief gate reads a brief at `origin/<sliceBase>` whenever the base is non-empty (`packages/domain/src/workflows/brief-ref.ts:39`). If the queue's base becomes `integration/x` while briefs are booked on the home (`main`), every slice holds as `no-brief`. If both follow the base, M1's first bullet applies.

The plan must name two answers, `planHomeOf` (where the plan file, its records and its briefs live, unchanged) and `sliceBaseOf` (where to cut and what the PR targets), and assign each of the consumers above to one of them. The `[question-one-reader]` recommendation (one function called by `planBaseFor` and by `queue-reading.ts`) merges them further.

**M2. Which copy of the plan supplies `Base:` is unstated, and the obvious reading gives the wrong answer.** `plot-plan-for-branch.mjs` reads the plan through a store rooted at the caller's checkout (`packages/board/src/server/entry/plan-for-branch.ts:100-108`), which is the slice's desk when an agent runs `plot-open-pr.sh`. An integration branch cut before a person added `Base:` to the plan on `main` carries a copy without the field, so the desk's read falls back to `planBaseOf`. That fallback answers `''` (`slice-base.ts:97`), and the PR targets `main`: the issue's second symptom, reproduced through the fix. The rule must read `Base:` from the plan's home copy (`origin/<default>` for a main-held plan), and a test must cover a desk whose tree holds an older copy of the plan.

**M3. Desk reuse and an existing branch ignore the base, so the manifest test does not prove the cut.** `resetOnto` detaches at the base and then runs `git checkout -b <branch>`; where the branch already exists locally it runs `git checkout <branch>` and keeps that branch's history whatever the base is (`packages/domain/src/adapters/trees/trees-git.ts:727-737`). So a reused desk, or a desk hop onto a branch a desk already cut from `main`, stays on `main` while `manifest.base` says `integration/x`. Where only `origin/<branch>` exists (the four slices already cut from `main` with a claim commit), `checkout -b` cuts a fresh local branch from the integration base. The claim push then diverges from origin's branch and is refused, or, if forced, discards the claim. The plan must state what the take-up does when the branch exists and does not contain `origin/<base>`. My recommendation is to refuse it by name (for example `base-mismatch`) rather than attach. It also needs a test that asserts the claim commit's parent, or `git merge-base --is-ancestor origin/<base> <branch>`, after a real `resetOnto`, and not the manifest field alone.

**M4. `base-unreadable` cannot be both "the next tick asks again" and a `refused-slice` hold.** `[decision-refuse-not-fall-back]` says a refusal is a fact about this read and the next tick asks again. `[decision-refused-slice-held]` puts it in the `refused-slice` family. That family is a persisted set in `.plot/state/refused-slices.tsv`, and only a person's dispatch or one automatic retry after `REFUSED_RETRY_MS` releases it (`packages/domain/src/ports/refused-slices.ts:13-30`). A transient `unknown` from a failed fetch would then hold the slice until a person dispatches it. The hold must be a new derived `QueueHold` word (`packages/domain/src/rules/queue.ts:409`, `HeldSlice.hold` at `:548`), re-derived every pass like `waits`, with no record written.

**M5. The "merged base" condition in `[question-merged-base]` has no reading and refuses a new integration branch.** The open question says a declared base "whose tip `origin/<default>` already contains" refuses. `[decision-one-rule]` gives `sliceBaseOf` no containment reading, so the two contradict each other. A containment test also refuses the normal first case: an integration branch cut from `main` that holds no commit yet has a tip that `origin/main` contains. That would hold the plan's first slice, the one meant to put work on the branch. `sprintPlanReads` avoids this only because a sprint carrier holds its own plan commit (`slice-base.ts:66`); a declared base has no such commit. The plan must refuse on "does not resolve" only, which `[decision-refuse-not-fall-back]` already states. Alternatively it must define "merged" as "contained and carries a commit of its own", the `hasOwnCommits` shape this estate already uses for `plot-reap.sh`.

**M6. The base reaches two more readings that the plan does not list.** The claim and dead-claim range is `sliceBaseRef(base)..origin/<branch>` (`packages/fleet/src/shared/queue-reading.ts:607`). The restart's work count is `baseRef..origin/<branch>` (`origin-desk.ts:264-266`). For a slice already cut from `main` (the four in #4216), a new base of `integration/x` makes every `main` commit outside the integration branch read as work. `claimTip` then no longer reads claim-only, so `orphanedClaims` and `deadClaims` stop naming the branch, and `originResume` reads `work` where there is only a claim. The builds list must add these readings, and a test must cover a branch cut from the old base after `Base:` is set.

### Nice-to-have

- **N1. Restart after the base merges.** Once #4226-style merges delete the base, `restart` refuses `base-unreadable` for an in-flight slice whose work already sits on `origin/<branch>`. The base only feeds the work count and the manifest there (`origin-desk.ts:264`, `:339`). The refusal text should name the fix ("edit or remove `Base:`; without it the slices cut from the default branch"), so a person sees that removing the field is the intended move after the merge.
- **N2. A deleted base whose tracking ref was not pruned.** "Resolves" reads the local `refs/remotes/origin/<base>`. A base deleted on the host but not pruned locally still resolves, and the slice is cut from a branch that no longer exists. The plan should say whether `sliceBaseOf`'s reading fetches with `--prune` or asks `ls-remote`.
- **N3. The `--base` decision belongs in the bundle.** Per "A Shell Script Asks The Domain", `plot-open-pr.sh` should pass `--base` to `plot-plan-for-branch.mjs` and let the bundle refuse `base-mismatch` (exit 2 with one stderr line), rather than compare strings in shell. That also keeps `scripts/check-shell-lines.sh`'s ratchet satisfied, because the change adds no new shell decision.
- **N4. `Plan source` is not covered.** With a planning clone, `plot-plan-for-branch.mjs` prints an empty base unconditionally (`plan-for-branch.ts:20-22`, `:62`). The plan should say whether `Base:` in a planning-clone plan names a branch of this repository, and test it, or exclude it explicitly.
- **N5. Two templates.** The shipped template `skills/plot/templates/plan.md` needs the field too; `.plot/templates/plan.md`'s header says to keep the two in sync.
- **N6. `plot-dispatch.sh` still derives from `origin/$MAIN`** in several places (for example `skills/plot/scripts/plot-dispatch.sh:1726`, `:3185`). The plan should list which of them decide the base and which only compare, or state that the shell dispatcher is out of scope.

## 4. Open questions I would answer differently

- `[question-merged-base]`: refuse only on "does not resolve" and drop the containment clause (M5). Containment refuses an empty integration branch on day one. A merged-and-deleted base already refuses through the resolve check.
- `[question-one-reader]`: one reader, but two answers, a home and a base (M1), with `Base:` read from the home copy (M2). Put the reader in `packages/domain/src/workflows` from the start: the board already imports `@plot-pm/fleet/shared/origin-desk` (`implement.ts:35`), so the layering is not the blocker, but a workflow keeps the decision out of the fleet package.
- `[question-base-override]`: agree with refusing a different `--base`, but decide it in the bundle (N3).
- `[question-sprint-derivation]`: agree; keep the sprint-held derivation as the fallback for a plan with no `Base:`.
