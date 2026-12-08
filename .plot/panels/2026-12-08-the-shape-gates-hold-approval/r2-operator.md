Position: amend

# Operator juror, round 2

Lens: an operator who approves plans daily on this repository and on a customer's Bitbucket repository. Read the amended plan at `e0dc0cca9` in the fs-gates worktree, the round-1 panel and verdicts, the step-2 plan on `origin/idea/feature-shapes-checks`, the step-1 plan on `origin/idea/feature-shapes-routes`, the admission plan on `origin/idea/feature-shapes-admission`, and the cited code. No tests were run.

## 1. The round-1 amendments against current main

Amendment 1 (slice 6) holds. `[decision-triage-routes]` drops the admission arm, routes a disputed, O, juror-absent or H Draft ticket plan `next-sprint` with a recorded `route` line, and lets a person's approval admit the plan. The H arm is now reachable, because it reads the Draft plan before approval.

Amendment 2 (cause on four callers) holds. The plan cites the two existing texts correctly: `packages/domain/src/workflows/approve.ts:349-352`, `packages/domain/src/transitions/plan.ts:342-347`, `packages/board/src/server/approve.ts:328-333` and `packages/board/src/server/entry/approve.ts:1225-1231` each say only "declares 'Review: in-session'" or "is in the Design phase". Slice 2 now tests all four callers (workflow, transition, entry, board route 409) and asserts "author V, juror O" and not "Design phase". `approvalArm` takes the reading as a required parameter. `readPlanFacts` (`server/approve.ts:149`) returns only `{ phase, review }` today and slice 2 names it.

Amendment 3 (unread letters) holds: `juror-only` reads the juror letter as the plan letter, a juror H refuses `shape-h`, and a fleetd ticket plan with no round takes the person arm with `shape-juror-absent` while fleetd starts the round.

Amendment 4 (read from the reviewed head) holds for the head: `readSha` is the PR head or `origin/<main>` at `entry/approve.ts:1091-1093`, as cited. The outcome for two files and an unparseable letter is named, but the definition of a current round is wrong (see 3).

Amendment 5 (O window) holds: the O gates sit behind `all`, and `[decision-o-arms-window]` names the 30-plan window and a person's commit.

Amendment 6 holds. `on` and `true` read on, any other word refuses `shape-gates-unrecognised` with the five words. The neighbour citations are correct: `readSwitch` reads only the literal `true` (`packages/fleet/src/shared/fleet-settings-store.ts:212-224`) and `releaseHoldModeOf` only `auto` (`packages/domain/src/rules/release-hold.ts:26`). The card reasons are built in slice 6 as domain properties in `ReasonSchema` (`packages/domain/src/entities/card-facts.ts:126-137`) beside `awaits-spike` (`plan-card-facts.ts:265`). Every refusal now carries a next step, and `[decision-refusal-order]` puts every shape refusal after `slice-unnamed` (`approve.ts:331`) and before the PR readings and writes.

Amendment 7 holds: `feature/implement-reports-shape-drift` owns the drift check, and `skills/plot-implement/SKILL.md` step 2 is the preflight it extends.

## 2. Slices, order and tests

The slices are independent apart from their `waits:` on steps 1 and 2, and each names a test that fails before. The order can land.

Slice 1's fixture names an archived file `shape-lens.1.md`. `isArchivedRound` (`packages/domain/src/rules/panel.ts:55`, `:65`) matches `<prefix><n>-<rest>`, so the real archived name is `shape-1-lens.md`, and `shape-lens.1.md` reads as current. The test must use the name `archiveRound` writes.

Slice 5's tests reach `shape-o-expert-unnamed` only with a declared `--who`, because `[decision-refusal-order]` asks `demandPerson` first. An operator who approves an O plan therefore meets `review-human`, then `shape-o-expert-unnamed`, then `shape-o-examples-absent` in three attempts. The O refusals could sit before `demandPerson`, since neither needs the handle; this is a convenience, not a defect.

## 3. What it can destroy, hide or stall

Stall, and it is a new defect in amendment 4: a shape round writes two current `shape-*.md` files. Step 2 calls `/plot-panel` with prefix `shape-`, and the prefix applies to the moderation too (`moderationPath`, `panel.ts:99-100`; `skills/plot-panel/SKILL.md:66`), so every round holds `shape-<lens>.md` and `shape-panel.md`. Step 2 also writes `Cited original:` and `Cost:` into `shape-panel.md`. Under the plan's definition, "a current round is the set of `shape-*.md` files that `isArchivedRound` does not mark archived", and "two current files answer `ambiguous`", so every questioned plan refuses `shape-juror-ambiguous` under `on`. The gate must exclude the moderation path (`moderationPath(subject, 'shape-')`) and read only juror files, and slice 1 needs a test with `shape-shape-and-slices.md` plus `shape-panel.md` that reads the juror letter.

Destroy: nothing. Every shape refusal sits before the PR merge and the writes, and the drift check refuses nothing. A plan PR that a person merges in the host's UI instead of through `approve` lands on main in Draft, and `approve` then refuses by name from `origin/<main>`; that is recoverable.

Hide: an unread config reads `off`, so a gated repository whose config read fails approves with no gate. That matches `readSwitch` and `releaseHoldModeOf`, and the config read failing breaks much more than this; acceptable.

Person load: the plan's estimate of one disagreement in seven comes from two blind readers. Step 2 states that the author-against-juror pair "has never been measured; step 3 reads this kappa before it gates on the pair" (step-2 plan, `### Prospective test`, "Second record"). This plan sets `on` in slice 2 without reading that kappa and does not answer step 2's condition. An unblind author may disagree with the juror more often than one in seven, and each disagreement is a person touch at approval.

## 4. Story goal and decisions

During a sprint the gates add no person touch that is not already there. `Plan PRs: required` makes a person merge every ticket plan PR today (admission plan, `[question-who-approves-the-ticket-plan]`), and `fleetScopeRow` keeps fleetd off `idea/` PRs (`packages/domain/src/rules/fleet-scope.ts:125`). A disputed or O ticket plan gets a recorded `next-sprint` route, so the sprint can close without a person, which serves the story's goal. A person may still approve it within the sprint.

The route pass rides fleetd's admission pass, which starts nothing while `Auto-admit` is off (admission plan, `[decision-auto-admit-switch]`). The plan does not say that the shape route lines also depend on `Auto-admit`; slice 10 should state it and test "Auto-admit off writes nothing".

A customer repository sees no change: the key is absent, every approval behaves as before, and the gate reads only git trees, so it is the same on Bitbucket and GitHub once turned on. The drift check runs whatever the key reads and answers `no-reading` on a plan with no letters; the plan should say in one line that `no-reading` does not stop `/plot-implement`.

The move to `all` after 30 juror-O plans approved under `on` is a person's commit, which is right for a switch that changes approval. Nothing tells the operator when the count is reached: `shape-tally` prints letters per plan, and the first-pass join is a manual analysis step in step 2. A count line in the tally summary would let the operator see it without the analysis.

## 5. Missing before the slices start

- Exclude `shape-panel.md` (the prefixed moderation) from the current round in `[decision-gate-reads-the-head]`, and test it in slice 1.
- Use the archived name `archiveRound` writes (`shape-1-<lens>.md`) in slice 1's fixture.
- Answer step 2's condition: read the author-against-juror kappa from `shape-tally` before Plot sets `on`, or state why the blind-reader kappa stands in for it.
- State that the shape route lines run only with `Auto-admit` on, and test the off case.
- State that `no-reading` does not stop `/plot-implement`.
- Resolve `[question-waits-names]` before approval, as the plan itself requires.
