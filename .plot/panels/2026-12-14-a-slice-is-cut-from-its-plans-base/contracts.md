# Juror: contracts

Position: amend

Lens: does every site that cuts a desk or opens a slice PR read the one rule, and does the plan name each site with file:line verified on origin/main?

## What I ran

All reads at origin/main `c98ac4a10` (the plan cites `f599f208f`; every line it cites still matches).

- `git show origin/main:` over `packages/domain/src/rules/slice-base.ts` (1-138), `packages/fleet/src/shared/queue-reading.ts` (370-400, 475, 607), `packages/fleet/src/shared/origin-desk.ts` (95-340), `packages/board/src/server/entry/plan-lookup.ts` (50-93), `packages/board/src/server/entry/plan-for-branch.ts` (95-120), `packages/board/src/server/entry/record-pr.ts` (1-20, 75-95, 170-190), `packages/domain/src/workflows/brief-ref.ts` (1-60), `packages/board/src/server/entry/brief-book.ts` (160-200), `packages/domain/src/workflows/dispatch.ts` (120-160, 355-395), `packages/domain/src/workflows/implement.ts` (175-195), `packages/domain/src/workflows/agent-loop.ts` (778-790), `packages/fleet/src/server/entry/worker-loop.ts` (1060-1090), `packages/fleet/src/shared/continuation.ts` (375-392, 1205-1245), `packages/fleet/src/shared/manifest-stamp.ts` (360-390), `packages/domain/src/adapters/agents/agents-fs.ts` (440-470), `packages/fleet/src/shared/dispatch-command.ts` (100-170), `skills/plot/scripts/plot-open-pr.sh` (85-125), `skills/plot/scripts/plot-dispatch.sh` (535, 2135-2170, 3640-3690), `.github/workflows/ci.yml` (4-7).
- `git grep -n` on origin/main for `sliceBaseRef|planBaseOf|planBaseFor|chooseSprintPlans|sprintPlansOf|originPlanBy(`, `kind: 'branch-create'`, `manifest.base`, `dispatchHome(|originPlanHome(`, `(\.|\b)dispatch\(|DispatchCandidate`, `PLOT_BRIEF_BRANCH`, `@plot-pm/fleet` in `packages/board`.

## 1. Is the cause correctly identified?

Mostly yes. `planBaseOf` returns `''` at once for `onDefault` (`slice-base.ts:97`); `queue-reading.ts:386` maps `mainPlans` to `base: ''`; `performer-shell.ts:78-79` deletes `manifest.base` for an empty base; `worker-loop.ts:1080` resolves `sliceBaseRef(manifest.base, config.base)` and `agent-loop.ts:785` writes the `desk-reset` plus the claim commit on that base. `origin-desk.ts:121` and `plan-lookup.ts:72` answer `''` for a main-held plan, and `plot-open-pr.sh:108` takes that as the PR base. That chain explains both symptoms in #4216.

One cited cause is wrong: site (4), `dispatch.ts:375`. The `dispatch` workflow (`dispatch.ts:281`) has no production caller; the only call is `packages/domain/test/workflows-dispatch.test.ts:36`. `plot-dispatch.sh` cuts no desk and pushes no claim (its own comment at `plot-dispatch.sh:3644-3668` says so; the hand-over is a report through `plot-dispatch-command.mjs --hand-over`). `DispatchCandidate` (`dispatch.ts:128`) has no base field, so "takes the candidate's base" has nothing to read. The same dead `branch-create` at `origin/<default>` exists in `implement.ts:186-189`, which the plan does not name. Changing dead code is harmless, but listing it as one of "four sites" that cause the defect misstates the cause.

## 2. Does every slice deliver something testable?

The one slice is testable and its tests are named and host-free. The test list exercises the rule, the queue, the manifest, the restart and `plot-open-pr.sh`. It does not test the brief gate or the bookings that finding 2 below names, and those are where the change can break a working path.

## 3. Must-fix findings

**M1. The plan conflates "where the plan lives" with "where the slice is cut", and the two existing readers of the current answer use it for both.** Today one value serves both questions because a sprint-held plan lives on its sprint branch. With `Base:` on a main-held plan they diverge, and the plan names neither the split nor the sites:

- `originPlanBy` feeds `originPlanHome` (`origin-desk.ts:210-220`), which is the brief-booking home passed to the implement run as `--branch` by `packages/board/src/server/dispatch.ts:395`, `packages/board/src/server/implement.ts:238` and `packages/fleet/src/server/entry/dispatch-command.ts:183` (via `dispatchHome`, `fleet/src/shared/dispatch-command.ts:112-117`). `brief-book.ts:186` cuts the booking worktree at `origin/<target>` and `findPlan` looks for the plan there.
- `planBaseFor` feeds `record-pr.ts:92` (`planHome`), which cuts the PR-record booking worktree at `origin/<home>` (`record-pr.ts:181`) and looks for the plan file there.
- `brief-ref.ts:39` reads the brief at `origin/<sliceBase>` for every non-empty base, and the queue's brief gate calls it with the entry's base (`queue-reading.ts:475`, `registryd-main.ts:1255-1262`). `plot-dispatch.sh:535` (`brief_ref`) reads the brief at `rec_ref`, the default or state ref, with no base.

`[decision-every-site-reads-it]` rewires `originPlanBy` and `planBaseFor` over `sliceBaseOf`. Then the brief, the `Started:` record and the `→ #N` record are booked in a worktree cut from `origin/<declared>`, where the main-held plan file is absent or stale, so the booking refuses or writes a second copy. If the bookings instead stay on main, the queue's brief gate reads `origin/<declared>` and never finds the brief, so the slice is never handed over, and `plot-dispatch.sh` reads the brief on main and disagrees with fleetd. Either way a declared-base slice does not start. The plan must state that a declared base changes the cut, the claim and the PR base only; that bookings and the brief stay where the plan file lives; and it must name `brief-ref.ts:39`, `record-pr.ts:92`, `originPlanHome` (`origin-desk.ts:210`) and its three callers, with a test that a main-held plan with `Base:` gets its brief read and booked on the default branch.

**M2. Site (4) is dead code; remove it from the cause list or say so.** See section 1: `dispatch.ts:375` and `implement.ts:188` have no production caller. The test list has no test for site (4) anyway. Either drop it, or keep the edit and state that it changes no running path.

**M3. "A declared base wins over a sprint carrier" is a rule property with no wiring.** The plan rewires only `mainPlans` at `queue-reading.ts:386`. Sprint-held plans arrive already based from `sprintPlansOf` (`registryd-main.ts:1011-1044`, `chooseSprintPlans` at `slice-base.ts:115-127`) and from `originPlanBy`'s carrier loop (`origin-desk.ts:122-136`), and neither passes through `sliceBaseOf`. A sprint-held plan with `Base: integration/x` keeps its carrier base at every site. Name `sprintPlansOf` and `chooseSprintPlans` as callers of the rule, or limit the claim to main-held plans.

**M4. `[question-merged-base]` and `[decision-one-rule]` disagree on the inputs.** The question says a declared base "whose tip `origin/<default>` already contains" refuses; the rule's inputs listed in `[decision-one-rule]` are "whether `origin/<declared>` resolves", `onDefault`, `Sprint:` and the carriers, with no containment reading. As written, a merged and undeleted integration branch resolves and is used as the base, so slices are cut from a dead branch and their PRs target it. Add the containment reading (`Refs.contains`, as `SprintPlanListing.inDefault` already does at `slice-base.ts:29`) to the rule's inputs, or drop the containment clause from the question.

## Nice-to-haves

- **N1.** `continuation.ts:1228` stamps a free manifest through `assignEmptyManifestBranch`, which deletes `base` (`manifest-stamp.ts:381`); `input.base` is written only on a new manifest (`continuation.ts:1216`). `[decision-manifest-records-base]` names only `assignSlice`. Name the stamp path too, or state why it is safe (the desk already holds the branch, so the reset does not re-cut).
- **N2.** The grep test ("`base: ''` paired with `mainPlans` or `onMain`") does not catch `` `origin/${readings.defaultBranch}` `` forms (`implement.ts:188`, `dispatch.ts:375`) or a `sliceBaseRef(x, defaultRef)` caller that bypasses the rule. A test over the callers of `planBaseOf` (only `sliceBaseOf` may call it) is a tighter gate.
- **N3.** `ci.yml:5` runs pull-request CI for `main` and `sprint/**` only. A declared `Base: integration/x` passes the rule, and its slice PRs get no `validate` check, so the merge check never goes green. Name this in the plan text or in the refusal and template comment.
- **N4.** `plan-for-branch.ts:107` is the call site that prints the base for `plot-open-pr.sh`; name it beside `planBaseFor` so the exit-2 change lands in the right file.

## 4. Open questions I would answer differently

- `[question-merged-base]`: agree to refuse, with the input fix in M4.
- `[question-base-override]`: agree.
- `[question-one-reader]`: answer it now rather than conditionally. `packages/board/package.json:55` already depends on `@plot-pm/fleet`, and `packages/board/src` imports it, so a reader in `packages/fleet/src/shared` needs no layering change. The question that is open is the one M1 raises: the reader must return two answers (plan home and slice base), not one.
- `[question-sprint-derivation]`: agree to keep the fallback, with M3 so a declared base still wins on a sprint-held plan.
