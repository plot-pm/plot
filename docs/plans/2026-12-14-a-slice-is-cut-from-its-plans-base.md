# A slice is cut from its plan's base

> A plan that `main` holds has `main` as its slice base in every code path, because the base derives from where the plan file lives and a plan that names an integration branch has no way to say so; four of seven slices of `plot-runs-as-typescript-on-node-26` were cut from `main` and one slice PR targeted `main`. A plan declares its base in a `Base:` field, one domain rule reads it for every cut, hand-over, restart and slice PR, and a declared base that does not resolve refuses the cut instead of falling back to the default branch.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #4216
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1

## Changelog

- A plan's `## Status` section takes an optional `- **Base:** <branch>` line. `PlanRecord` carries it as `base`.
- `sliceBaseOf` in `packages/domain/src/rules/slice-base.ts` is the one rule for a slice's base: the declared base where the plan has one and `origin/<base>` resolves, a refusal `base-unreadable` where it has one and the ref does not resolve, and today's derivation (default branch, or the sprint branch that alone holds the plan) where it has none.
- fleetd's queue, the restart from origin, the slice PR's base (`plot-open-pr.sh`) and the dispatch claim read that rule. A refused base holds the slice with the reason and starts no agent, cuts no desk and opens no PR.
- The desk manifest records the slice's base for a plan with a declared base, as it already does for a sprint-held plan.

<!-- Board impact: the plan format gains one optional Status field, so the plan parser, the plan template (`.plot/templates/plan.md`), `skills/plot/references` plan-format text and the board's plan card read it; a plan without the field reads as before. The queue and the Delivery tab show a refused base as a held slice with the reason `base-unreadable`. No change to the `docs/plans` layout or the helper scripts' arguments. -->

## Motivation

Issue #4216 (opened 2026-12-13) reports that dispatch cuts some slices of a sprint-based plan from `main`. Its measurement at 12:20: of the seven slices after Convert in `docs/plans/2026-12-05-plot-runs-as-typescript-on-node-26.md`, four (`type-package-and-e2e-tests`, `type-contract-tests-a`, `-c`, `-d`) were cut from `origin/main` with only a claim commit, and three (`bundles-target-node-22`, `type-tools-corpus-and-shipped-scripts`, `type-contract-tests-b`) from `sprint/plot-runs-as-typescript`. At 12:57, `plot-open-pr.sh` decided base `main` for `infra/bundles-target-node-22`, a slice on the sprint base.

Verified on `origin/main` at `f599f208f` on 2026-12-14. The issue holds; no merged PR since 2026-12-10 touches the base rule.

- **The plan names its base in prose only.** `PlanRecord` has no base field. `rules/slice-base.ts` `planBaseOf` returns `''` (the default branch) at once where `origin/<default>` holds the plan file (`:97`), and only a plan that `origin/sprint/*` alone holds gets a sprint base. The conversion plan is on `main` (it was approved through plan PR #3935 into `main`), so every derivation answers `main`. The plan says so itself, in its Approach and in `[question-shape]`, and no code answered that question.
- **Four sites hard-code the default branch for a plan `main` holds.** (1) `packages/fleet/src/shared/queue-reading.ts:386` builds `mainPlans.map((record) => ({ record, base: '' }))`, so the queue entry's `base` is `''`, `assignSlice` (`performer-shell.ts:78`) deletes `manifest.base`, and the agent's take-up runs `desk-reset` with `sliceBaseRef(manifest.base, config.base)` (`worker-loop.ts:1080`, `agent-loop.ts:785`) over `origin/main`: this is the claim-only cut from `main`. (2) `packages/fleet/src/shared/origin-desk.ts` `originPlanBy` returns `{ record, base: '' }` for a plan on the default branch (`:121`), so `restart` from origin cuts at `origin/main`. (3) `planBaseFor` (`packages/board/src/server/entry/plan-lookup.ts:63`) returns `''` at `onDefault` (`:72`), and `plot-open-pr.sh:107-108` takes that as the PR base: the `main` PR of the second symptom. (4) `packages/domain/src/workflows/dispatch.ts:375` writes `branch-create` with `base: origin/<defaultBranch>` for every candidate.
- **The derivation exists twice.** `planBaseFor` (board, from refs) and `sprintPlansOf`/`originPlanBy` (fleet, from plan reads) both implement "where is the plan file held" with `planBaseOf`, `sprintPlanReads` and `chooseSprintPlans` as shared pieces and their own wiring, so a change to one does not reach the other.
- **Why one wave got both answers (inferred, not measured).** The seven briefs in `.plot/briefs/` each tell the agent to cut from `origin/sprint/plot-runs-as-typescript` and to stop if tooling reads `main`. fleetd's take-up cuts from the manifest's base, which is empty here, so every agent started on a `main` desk with a claim commit. An agent that followed its brief re-cut the branch from the sprint base (the issue's three); an agent that did not, kept the `main` cut (the four). The run log and the three agents' transcripts would settle it; this plan does not read them, and the fix does not depend on the answer.

## Design

### Approach

- **`[decision-declared-base]` A plan declares its base in `- **Base:** <branch>`.** The field is optional, holds one branch name without `origin/`, and reads like `Sprint:` in the plan parser (`entities/plan.ts`, `PlanRecord.base`, the plan store). It does not have to start with `sprint/`: an integration branch is `sprint/<slug>` today only because `ci.yml` runs pull-request CI into `main` and `sprint/**`, and the rule must not encode that. The plan template gets the field, commented as optional.
- **`[decision-one-rule]` `sliceBaseOf` is the one rule, and the domain owns the answer.** It takes the plan's declared base, whether `origin/<declared>` resolves, `onDefault`, `Sprint:` and the carriers, and answers `{ kind: 'base', base }` or `{ kind: 'refused', reason: 'base-unreadable', base }`. A declared base wins over `onDefault`. With no declared base the answer is `planBaseOf`'s, unchanged, so a plan with no `Base:` reads as today. `planBaseOf` stays as the no-declaration branch of the new rule, and `sliceBaseRef` stays the ref spelling.
- **`[decision-refuse-not-fall-back]` A declared base that does not resolve refuses.** `origin/<base>` is read through `Refs`; an unresolved, unreadable (`unknown`) or missing ref answers `base-unreadable`, never `''`. The refusal names the plan, the declared base and what was asked. A refusal is a fact about this read, so the next tick asks again.
- **`[decision-no-sprint-branch-dependency]` The rule and its tests do not name `sprint/plot-runs-as-typescript`.** Tests use a fixture integration branch (`integration/x`, `sprint/y`) in a temporary repository. The conversion plan is delivered when #4226 merges that branch into `main`; this plan does not edit it, add `Base:` to it or read it, and a plan that declares a base which was merged and deleted refuses until a person edits the field (`[question-merged-base]`).
- **`[decision-every-site-reads-it]` Four sites call the rule, and none derives a base itself.** `queue-reading.ts:386` takes each main plan's base from `sliceBaseOf`; `originPlanBy` does the same for the restart's plan; `planBaseFor` is rebuilt over `sliceBaseOf` and the board and fleet wiring share one reader of the readings (`[question-one-reader]`); `dispatch.ts:375` takes the candidate's base instead of `readings.defaultBranch`. A grep test in `packages/domain/test` or `test/reconcile` fails on a `base: ''` literal paired with `mainPlans` or `onMain`, so a fifth site cannot appear silently.
- **`[decision-refused-slice-held]` A refused base holds the slice.** The queue entry carries `held: 'base-unreadable'` (the existing `refused-slice` hold family, `ports/refused-slices.ts`), so `matchQueue` hands nothing over, fleetd cuts no desk, the Delivery tab shows the reason, and `plot-dispatch.sh` reports the same reason. `restart` refuses `base-unreadable` before it cuts a desk, beside its other named refusals.
- **`[decision-open-pr-refuses]` `plot-open-pr.sh` reads the same rule.** `board/plot-plan-for-branch.mjs` exits 2 with one stderr line `base-unreadable` where the rule refuses, and `plot-open-pr.sh` already refuses every exit other than 0 and 1 and opens nothing. An explicit `--base <branch>` that differs from the declared base is refused as `base-mismatch`; one that equals it is accepted (`[question-base-override]`).
- **`[decision-manifest-records-base]` The desk manifest records the base for every slice of a plan with a declared base.** `assignSlice` already writes `manifest.base` for a non-empty base and deletes it for an empty one; with the rule the field is set from the declared base, and a test asserts the manifest on disk after a hand-over of a main-held plan with `Base:`. The take-up's `desk-reset` therefore cuts from `origin/<declared>`, and the claim commit lands there.
- **`[decision-test-first]` The tests fail before the change and run without a host.** They are listed on the slice.

### Open Questions

- [ ] `[question-merged-base]` A declared base whose tip `origin/<default>` already contains, or that no longer exists, refuses `base-unreadable` under `[decision-refuse-not-fall-back]`. The alternative is to read a merged base as the default branch, which is the fallback the issue forbids. Recommendation: refuse, and name "edit or remove `Base:`" in the refusal; a plan that outlives its integration branch is rare and a person decides what its remaining slices cut from.
- [ ] `[question-base-override]` Does an explicit `--base` on `plot-open-pr.sh` override a declared base? The issue's workaround is `--base sprint/...`. Recommendation: refuse a different base as `base-mismatch`, accept an equal one; a person who wants another base edits `Base:`, which is a reviewed plan change.
- [ ] `[question-one-reader]` Where do the readings for `sliceBaseOf` come from for both the board and fleetd? Recommendation: one function in `packages/fleet/src/shared` over `Refs` and the plan record, called by `planBaseFor` and by `queue-reading.ts`, so the two wirings named in Motivation collapse into one. If the board cannot import it without a layering change, the function moves to `packages/domain/src/workflows`.
- [ ] `[question-sprint-derivation]` The derivation for a plan that only a sprint branch holds stays as the fallback. Recommendation: keep it for this slice; replacing it with a required `Base:` is a plan-format break for every sprint-held plan and gets its own plan.

## Slices

### The base is declared and read once

- `bug/a-slice-is-cut-from-its-plans-base` — `sliceBaseOf` answers a plan's declared base or refuses `base-unreadable`, and the queue, the restart from origin, `plot-open-pr.sh` and the dispatch claim read it; the manifest records the base <!-- builds: the Base field in entities/plan.ts, the plan store and .plot/templates/plan.md; sliceBaseOf in packages/domain/src/rules/slice-base.ts; the base-unreadable hold in queue-reading.ts, origin-desk.ts and restart-command.ts; planBaseFor over sliceBaseOf in packages/board/src/server/entry/plan-lookup.ts and the base-unreadable exit of plot-plan-for-branch.mjs; the base parameter of the branch-create write in dispatch.ts --> <!-- tests: tests that fail before the change. packages/domain/test/slice-base.test.ts: a plan held by the default branch with Base declared and resolving answers the declared base; declared and unresolved or unknown answers base-unreadable and never the empty string; no Base keeps planBaseOf's answers; a declared base wins over a sprint carrier. packages/fleet/test/unit: queueReading for a main-held plan with Base gives each entry base equal to the declared branch and a refused base gives held base-unreadable and no handover; assignSlice after that hand-over leaves manifest.base equal to the declared branch; originPlanBy and restart cut at origin/<declared> and refuse base-unreadable before cutting a desk. test/reconcile: plot-open-pr.sh in a fixture repository whose plan is on the default branch with Base: integration/x opens its PR with --base integration/x, refuses with exit 1 and opens nothing for an unresolved base and for a different --base; plot-plan-for-branch.mjs prints the declared base in its third field. A source test fails on a literal empty base paired with the main plans in queue-reading.ts and origin-desk.ts. -->

## Notes

Created on 2026-12-14 from issue #4216. The slice is one branch because the rule, its four callers and the manifest assertion change together: a rule with one caller leaves the other three cutting from the default branch, which is the defect.

`Sprint:` stays empty. The Should tier fits the sprint `plot-runs-what-is-installed` and a person adds the plan to it; this plan does not touch the sprint file.

Not measured: which agent re-cut which branch (needs the run log and the agents' transcripts), and the manifests the fleet wrote for the seven slices. The code reading above is enough for the fix, and the fix does not depend on either.

**Docs to update:** the plan-format reference and `.plot/templates/plan.md` (the `Base:` field); `skills/plot/SKILL.md` or the spoke text that says a slice's base derives from where the plan file lives; TSDoc of `planBaseOf`, `sliceBaseOf`, `planBaseFor` and the module comment of `slice-base.ts`; the `plot-plan-for-branch.mjs` and `plot-open-pr.sh` rows in `skills/plot/scripts/README.md`; the changeset (skills `plot`: minor, for the new field).

**Proposed MoSCoW tier:** Should. The defect stalls and misleads work: an agent on a main-based desk raises a PR whose diff against its real base is wrong, and fleetd cannot start the conversion's wave without hand cuts. It loses and merges nothing, because a PR into the wrong base needs a person's merge.
