# Juror: fleet operator

Position: amend

## Lens

What a person sees when a declared base is missing, merged, deleted or unreadable; whether anything still falls back to the default branch without saying so; whether the `Base:` field can be found.

## What I ran

All reads at `origin/main` = `c98ac4a10`.

- `git show origin/main:packages/domain/src/rules/slice-base.ts` (whole file)
- `git show origin/main:packages/fleet/src/shared/queue-reading.ts` lines 340-430, plus a grep for `base`/`brief`
- `git show origin/main:packages/fleet/src/shared/origin-desk.ts` lines 80-240
- `git show origin/main:packages/board/src/server/entry/plan-lookup.ts` lines 45-93, `plan-for-branch.ts` (whole file), `record-pr.ts` lines 1-100
- `git show origin/main:skills/plot/scripts/plot-open-pr.sh` lines 60-150, `plot-dispatch.sh` (grep for `brief_ref` and `worktree add`, and lines 3600-3700)
- `git show origin/main:packages/domain/src/workflows/brief-ref.ts`, `dispatch.ts` lines 340-400, `agent-loop.ts` lines 775-795
- `git show origin/main:packages/domain/src/rules/queue.ts` lines 395-430, 525-545 and 630-670; `ports/refused-slices.ts` head
- `git show origin/main:packages/fleet/src/shared/dispatch-command.ts` lines 90-135; `packages/board/src/server/implement.ts` lines 220-260; `packages/board/src/app/lib/agent-rows/slice-reading.ts` lines 30-70
- `git grep -n` on origin/main for `planBaseFor|planBaseOf|sliceBaseRef|chooseSprintPlans|originPlanFor|originNamingPlanFor`, `QUEUE_HOLDS|whyNotReady`, `originPlanHome|dispatchHome`, `\*\*Sprint:\*\*` and the callers of the `dispatch` workflow
- `git ls-tree origin/main .plot/briefs/` and `origin/sprint/plot-runs-as-typescript .plot/briefs/`

## 1. Is the cause correctly identified?

Yes, for the cut and the PR. Each cited line holds on `c98ac4a10`. `slice-base.ts:97` returns `''` when the default branch holds the plan. `queue-reading.ts:386` maps every main plan to `base: ''`. `performer-shell.ts:78-79` deletes `manifest.base` for an empty base. `worker-loop.ts:1080` reads `sliceBaseRef(manifest.base, config.base)`, and `agent-loop.ts:785` writes the `desk-reset` from that base. `origin-desk.ts:121` returns `base: ''`. `plan-lookup.ts:72` returns `''`. `plot-open-pr.sh:108` takes `base=${base:-$plan_base}`. The diagnosis is correct. The inventory of sites is not complete (must-fix 1), and site (4) is not the live claim (must-fix 6).

## 2. Does every slice deliver something testable?

There is one slice, and its test list is concrete. A person can run each listed test with no host. Two of the slice's promises have no test and no named code: "the Delivery tab shows the reason" and "`plot-dispatch.sh` reports the same reason" (must-fix 2 and 3).

## 3. Must-fix findings

1. **The plan conflates the plan's home with the slice's base, and the site list misses the home readers.** Today one derivation answers two questions: which branch a slice is cut from, and which branch the plan's records go to. `planBaseFor` also decides where `plot-record-pr` books a PR number (`packages/board/src/server/entry/record-pr.ts:84-93`). `originPlanBy` also feeds `originPlanHome` (`packages/fleet/src/shared/origin-desk.ts:210-220`). `originPlanHome` drives `dispatchHome` (`packages/fleet/src/shared/dispatch-command.ts:112-117`) and the board's `planHomeOf` (`packages/board/src/server/implement.ts:236-239,359`), which pick the `--branch` where `/plot-implement` books the brief. It also feeds `originNamingPlanFor` for `loose-delete` (`packages/fleet/src/shared/loose-delete-command.ts:74`).

   The brief is read at `origin/<base>` (`packages/domain/src/workflows/brief-ref.ts:39`, and the queue at `queue-reading.ts:475`). `plot-dispatch.sh` reads it at the state ref or the default branch, whatever the base is (`skills/plot/scripts/plot-dispatch.sh:535`). Rebuilding `planBaseFor` and `originPlanBy` over `sliceBaseOf` therefore moves PR records and brief bookings to the declared branch. The plan does not discuss that move. A brief booked on `main` for a plan with `Base: integration/x` makes fleetd hold the slice `no-brief` while `plot-dispatch.sh` prints a hand-over. The operator then sees a missing brief, not a base problem. On today's estate both branches hold all seven briefs, so the issue's case hides this.

   Fix: the plan names every reader above, and says per reader whether it reads the slice base or the plan home. It also adds a test with a brief that only `main` holds, for a plan that declares a base.

2. **"The Delivery tab shows the reason" has no code path.** `QueueHold` reasons reach only fleetd's tick line (`packages/fleet/src/server/entry/registryd.ts:797-800`) and its held snapshot. The board's slice row comes from `sliceRowReading` (`packages/board/src/app/lib/agent-rows/slice-reading.ts:55-57`). For an eligible slice that function answers *"approved — nobody has taken it"* with `dispatch: true`. With this plan as written, a person sees an enabled Dispatch button on a slice that fleetd refuses each tick.

   Fix: the plan names the placement rule that shows `base-unreadable` on the slice row. It disables Dispatch with that reason, never hides it (the no-hidden-UI rule), and adds a domain test for the placement.

3. **The hold is named after the wrong mechanism.** `[decision-refused-slice-held]` cites "the existing `refused-slice` hold family, `ports/refused-slices.ts`". That port is a persisted, machine-local TSV, and only a person's dispatch releases it (`packages/domain/src/ports/refused-slices.ts`, interface doc). That contradicts `[decision-refuse-not-fall-back]`: *"a refusal is a fact about this read, so the next tick asks again"*. The right home is a new `QueueHold`: the union at `packages/domain/src/rules/queue.ts:409`, `QUEUE_HOLDS` at `:529`, and a test position in `whyNotReady` at `:643-668`. The `Record<QueueHold, 'estate' | 'queue'>` scope in `registryd-main.ts` (near `:4645`) fails the build until the new hold has a class. The plan should say the hold is derived on each pass, and name its order in `whyNotReady`.

4. **A merged base that was not deleted is still cut from, without a warning.** `[question-merged-base]` says a declared base whose tip `origin/<default>` already contains refuses. The readings of `[decision-one-rule]`, however, hold only *"whether `origin/<declared>` resolves"*. A merged integration branch that nobody deleted resolves, so desks are cut from it and slice PRs target a branch already merged. Nobody sees this until a PR into a dead branch waits for a merge.

   Fix: add a containment reading. It is an ancestry call, so it must carry an `# plot-ancestry: evidence` declaration for `scripts/check-ancestry-decisions.sh`. Alternatively, state that a merged base is accepted, and why. Also give the cases separate words: `base-missing` (no ref), `base-merged` (contained) and `base-unreadable` (a read failed). Their repairs differ: edit `Base:` in the first two cases, wait for the next tick in the third. One word sends the operator to edit a plan when a fetch failed.

5. **Where the plan still falls back to the default branch without a warning.**
   - `planBaseFor` fails open: `:69` returns `''` when the default branch does not read, and `:71` treats an unreadable `fileExistsSync` as *on default* (`packages/board/src/server/entry/plan-lookup.ts:68-72`). The plan rebuilds this function and does not say whether these reads now refuse.
   - `worker-loop.ts:1080` still maps an empty `manifest.base` to `config.base`. A manifest written before this change, or a desk restarted from its local manifest, cuts from `main` for a plan with `Base:`. The plan should say whether `restart` of a local desk re-reads `sliceBaseOf`. It names only `originPlanBy` and `restart-command.ts`.

6. **Site (4) is not the live claim.** `dispatch` in `packages/domain/src/workflows/dispatch.ts:281` has no production importer on origin/main; only `plangate` is imported (`packages/board/src/server/entry/plangate.ts:2`). `plot-dispatch.sh` no longer cuts or claims (its own comment at about `:3645`). The claim commit lands on the agent's take-up (`agent-loop.ts:785`), which reads the manifest base. Changing `dispatch.ts:375` is harmless, but the plan's claim that the dispatch claim reads the rule tests dead code. Also, *"`plot-dispatch.sh` reports the same reason"* has no mechanism: the script reads no base today. Fix: name the bundle it asks, or drop the promise.

7. **The `Base:` field is hard to find for adopters.** The plan names `.plot/templates/plan.md` (this repository's config) but not the shipped `skills/plot/templates/plan.md`, which adopting projects copy. That template's Status block lists `Sprint:` with an explanatory comment and needs the same line for `Base:`. Neither `skills/plot-idea/SKILL.md` nor `skills/plot-sprint/SKILL.md` mentions a base. A person who adds a plan to a sprint with an integration branch gets no prompt to declare one. At least `plot-sprint`'s add step should name the field.

## Nice-to-haves

- Put the `base-mismatch` check in `plot-plan-for-branch.mjs`, for example by passing `--base` to the bundle, not in `plot-open-pr.sh`. `scripts/check-shell-lines.sh` ratchets shell lines, and the Shell-and-Domain rule keeps decisions out of scripts.
- The planned grep gate (`base: ''` beside `mainPlans`/`onMain`) does not catch `planBaseFor`'s `return ''` (`plan-lookup.ts:69,72`). A test that every caller of `sliceBaseRef` gets its base from `sliceBaseOf` would hold the rule better than a literal grep.
- Show the declared base on the plan card. The board-impact comment promises this, but no test in the slice covers it.
- `plot-open-pr.sh` exits 1 when the lookup exits 2 (`:51-53` of the excerpt, file line about 111). The slice's "exit 1" test is consistent with that. Also assert that stderr contains `base-unreadable`, so the operator sees the reason.

## 4. Open questions I would answer differently

- `[question-merged-base]`: refuse, as recommended. Add the containment reading so the refusal actually fires for a merged branch that was not deleted (must-fix 4). Split the reason into `base-missing`, `base-merged` and `base-unreadable`, so the refusal text names the right repair.
- `[question-base-override]`: agree on the outcome. Decide it in the bundle, not the shell (nice-to-have 1).
- `[question-one-reader]`: the layering concern does not apply. The board already imports `@plot-pm/fleet/shared/*` (`packages/board/src/server/dispatch.ts:8`, `packages/board/src/server/implement.ts:35`). The reader can live beside `originPlanBy` in `packages/fleet/src/shared`. It must return two answers, the slice base and the plan home (must-fix 1). If it returns one, the conflation moves into the new reader.
- `[question-sprint-derivation]`: agree. Keep the derivation as the fallback for a plan with no `Base:`.
