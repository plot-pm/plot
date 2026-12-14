# Juror: domain layering

Position: amend

## What I ran

All reads are against `origin/main` at `c98ac4a10`, through `git show origin/main:<path>` and `git grep -n <pattern> origin/main -- <paths>`.

- Read in full: `packages/domain/src/rules/slice-base.ts`, `packages/board/src/server/entry/plan-lookup.ts`, `packages/fleet/src/shared/origin-desk.ts:1-170`, `packages/board/src/server/entry/record-pr.ts:1-110`, `packages/board/src/server/entry/plan-for-branch.ts:1-110`, `packages/domain/src/workflows/brief-ref.ts:20-62`, `packages/board/src/server/entry/brief-book.ts:1-81`.
- Read in part: `packages/fleet/src/shared/queue-reading.ts:330-430`, `packages/domain/src/workflows/dispatch.ts:281,330-400`, `skills/plot/scripts/plot-open-pr.sh` (base handling, lines 40-139), `skills/plot/scripts/plot-dispatch.sh:3640-3670`, `packages/domain/src/rules/queue.ts:28-35,470-545,640-670,984-992`, `packages/domain/src/ports/refused-slices.ts`, `packages/domain/src/ports/refs.ts:261-267,890-903`, `packages/domain/src/adapters/performer/performer-shell.ts:55-80`, `packages/domain/src/workflows/agent-loop.ts:780-790`, `packages/fleet/src/shared/manifest-stamp.ts:365-385`.
- Searched for: callers of `planBaseFor`, `planBaseOf`, `chooseSprintPlans`, `sprintPlansOf`, `BasedPlan`, `sliceBaseRef` and `manifest.base`; `base: ''` literals in `packages/*/src`; importers of `workflows/dispatch`; `@plot-pm/fleet` in `packages/board/package.json`; any `origin/sprint` derivation in `skills/plot/scripts/*.sh`.
- Every line the plan cites still holds at `c98ac4a10`: `slice-base.ts:97`, `queue-reading.ts:386`, `origin-desk.ts:121`, `plan-lookup.ts:63/72`, `plot-open-pr.sh:107-108`, `dispatch.ts:375`, `performer-shell.ts:78`, `worker-loop.ts:1080`, `agent-loop.ts:785` (in `packages/domain/src/workflows/`).

## 1. Is the cause correctly identified?

The cause holds for three of the four named sites. `queue-reading.ts:386` gives every main-held plan `base: ''`. `performer-shell.ts:76-79` deletes `manifest.base` for an empty base. `worker-loop.ts:1080` cuts at `sliceBaseRef('', origin/main)`, and the take-up's `desk-reset` (`workflows/agent-loop.ts:785`) runs on that ref. `origin-desk.ts:121` returns `base: ''` for the restart. `plan-lookup.ts:72` returns `''` for `onDefault`, and `plot-open-pr.sh:108` uses that value. `slice-base.ts:97` is the shared root: `onDefault` wins before anything else is read.

Site (4) is not a cause. `dispatch.ts:375` sits in the domain `dispatch` workflow (`dispatch.ts:281`), and no production code imports that function. Outside the tests, `workflows/dispatch` has three importers: `board/src/server/entry/plangate.ts:2` imports only `plangate`/`planGateHint`, `fleet/src/shared/restart-command.ts:7` imports `dispatch-verbs`, and `rules/sweepable.ts` imports a type. `plot-dispatch.sh:3646-3670` states that dispatch no longer creates a worktree or pushes a claim. The claim commit comes from the agent's take-up, which is site (1). If the plan changes `dispatch.ts:375`, it edits dead code, and the slice's test for "the dispatch claim reads it" proves nothing about the defect.

## 2. Does every slice deliver something testable?

Yes. The single slice lists tests that fail before the change and run without a host: the domain rule, the queue reading, the manifest on disk, the restart, and `plot-open-pr.sh` in a fixture repository. One branch for the rule and its callers is the right size, because a rule with one caller leaves the defect in place.

## 3. Findings

### Must-fix

1. **The `base-unreadable` hold is placed in the wrong family.** `[decision-refused-slice-held]` puts it in "the existing `refused-slice` hold family, `ports/refused-slices.ts`". That port (`ports/refused-slices.ts:13-30`) is a persisted, machine-local TSV of agent refusals. Its doc reads "A SET, NOT A LOG": a person's dispatch releases an entry, and fleetd retries it once after `REFUSED_RETRY_MS`. `queue.ts:484-494` documents `refused` as "the repair is a person's, not a timer's". The plan also says (`[decision-refuse-not-fall-back]`) that the refusal is a fact about this read and that the next tick asks again. A persisted record contradicts that, and it would store a re-derivable verdict, which CLAUDE.md's *Answers, never verdicts* forbids. Required change: add a new `QueueHold` member `base-unreadable` in `rules/queue.ts`, list it in `QUEUE_HOLDS` (`queue.ts:525-537`), and have `whyNotReady` (`queue.ts:644-665`) derive it fresh from a field on `QueuedSlice`. `prior-unknown` is the model. Nothing about it is written to `refused-slices.tsv`. Then the Delivery tab's reason is a domain property, as *Every rendered state is a domain property* requires.

2. **The brief gate and the brief booking are a missed site.** `QueuedSlice.base` is documented as "the branch the slice is cut from **and its brief is read on**" (`queue.ts:30-34`). `briefRefOf` (`workflows/brief-ref.ts:39`) reads the brief at `origin/<base>` wherever the base is non-empty, and it skips `State branch`. For a main-held plan, `plot-brief-book.mjs` without `--branch` books the brief on `origin/<default>` (`brief-book.ts:1-14,57`). Once a main-held plan declares `Base:`, the queue looks for the brief on `origin/<declared>` and does not find it, so every slice holds `no-brief`. The plan's `Started:` record would then go to a copy of the plan file on the integration branch rather than the one on `main`. The plan must decide where a declared-base plan's brief is booked and read, and either cover `briefRefOf` and the booking with the rule or separate "plan/brief home" from "cut/PR base" in the domain type. Today `BasedPlan.base` is documented as "the branch it was read from" (`slice-base.ts:44`, `queue.ts:988`), and the plan overloads that meaning without saying so.

3. **A fifth caller of `planBaseFor` is not named.** `record-pr.ts:92` (`plot-record-pr.sh`) calls `planBaseFor` to choose the branch it records the PR number on. If `planBaseFor` becomes a union with a refusal, `record-pr.ts` must refuse on `base-unreadable` rather than record on the default branch. The plan should name it under `[decision-every-site-reads-it]` and in `builds:`.

4. **The site-(4) claim needs correcting** (see §1). Either drop `dispatch.ts:375` from the cause and the slice's `builds:`/`tests:`, or keep the edit for consistency and state that the workflow has no production caller.

5. **The containment test in `[question-merged-base]` refuses a fresh integration branch.** The plan refuses a declared base "whose tip `origin/<default>` already contains". A newly cut integration branch with no commits yet is also contained in `origin/<default>`, so the plan would refuse exactly the case it exists to serve. This is the false positive CLAUDE.md's *One Answer To "Did This Land"* describes for ancestry. It would also need a `# plot-ancestry:` declaration under `scripts/check-ancestry-decisions.sh`. Required change: refuse only on `absent` or `unknown`, and read the ref through `Refs.remoteHead` (`ports/refs.ts:890-903`, which answers `present | absent | unknown`). Do not use `Refs.resolve` (`refs.ts:261-267`), because it collapses an absent ref and a failed read into one failure.

### Nice-to-have

- **Typing over grep.** The grep test for `base: ''` beside `mainPlans`/`onMain` is weak. A type is the stronger guard: `sliceBaseOf` returns a `SliceBase` union, and `BasedPlan` is built only from that union. A fifth site then fails to compile, and no grep has to match its spelling.
- **`Plan source` behaviour.** With `Plan source` declared, `plan-for-branch.ts:19-21` prints an empty `<base>`. The plan should say whether a declared `Base:` in a planning-clone plan is honoured there or refused.
- **Two derivations stay.** `sprintPlansOf` lives in `packages/fleet/src/server/entry/registryd-main.ts:1011`, not in `shared/`. The "one reader" collapse should name it too, so that two derivations do not survive under one rule.
- **Arrow functions.** `sliceBaseOf` and any reader in `packages/domain` must be arrows. The plan does not say so, but the current `slice-base.ts` already is.

## 4. Open questions I would answer differently

- **`[question-one-reader]`: settle it now, and put the reader in `packages/domain/src/workflows/`.** The condition "if the board cannot import it" is already answered: `packages/board/package.json:55` depends on `@plot-pm/fleet`. Placement is still the better reason. `briefRefOf` (`workflows/brief-ref.ts`) and `plan-walk-branches.ts` set the precedent of a domain workflow that reads through the `Refs` port and hands values to a pure rule. `packages/fleet/src/shared` is the wrong shape for a shared reader, because modules there import adapters directly (`origin-desk.ts:7-12` imports `refsGit`, `hostShell`). The domain workflow takes `Refs` and the plan record, builds the readings, and calls the pure `sliceBaseOf`. The board, fleetd's queue, `originPlanBy`, `sprintPlansOf` and `record-pr.ts` all call it.
- **`[question-merged-base]`: refuse on absent or unread only** (finding 5). A present base that `main` contains carries nothing `main` lacks, so cutting from it is harmless. A person who wants the field gone edits it.
- **`[question-base-override]`: agree with refusing `base-mismatch`, but decide it in the bundle, not in bash.** Pass `--base` through to `plot-plan-for-branch.mjs` and let it exit 2 with `base-mismatch`. A `[ "$base" != "$plan_base" ]` test in `plot-open-pr.sh` would be a second copy of a rule. Under *A Shell Script Asks The Domain* it would need a declared corpus pair, and `check-shell-lines.sh` would charge for its lines. No shell script derives a base today (a search of `skills/plot/scripts/*.sh` for `origin/sprint` finds nothing), so no corpus pair is needed if the comparison stays in TypeScript.
- **`[question-sprint-derivation]`: no different answer.** Keeping the sprint derivation as the no-declaration branch is correct for this slice.

## Layering verdict

The rule's shape is correct. `sliceBaseOf` takes readings as values, including whether `origin/<declared>` resolves, does not spawn, lives in `rules/`, and leaves `planBaseOf` and `sliceBaseRef` in place. The plan needs amendment because its hold reuses a persisted, person-repaired record for a per-read fact (finding 1), and because it misses two readers of the same base: the brief gate and `record-pr.ts` (findings 2 and 3).
