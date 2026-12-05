## Implementation brief — a-release-finish-books-what-shipped (slice: Finish books what shipped)

- **Plan (canonical):** `docs/plans/2026-12-05-a-release-finish-books-what-shipped.md` on `main`
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/a-release-finish-books-what-shipped` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Slice 1 of 3. `bug/a-sprint-plan-books-only-from-its-tag` (slice 2) and `bug/a-release-finish-names-what-it-left` (slice 3) are not claimed at brief time. Slice 3 uses `sprintCloseHold` from this slice, so export it with a stable signature.

### What to build

Issue #3905. Release 2.40.0 merged on 2026-12-02 and the finish refused as `plan-unbookable` for three Approved plans of `plot-builds-axsy`. The refusal came after the release had merged, so it held nothing back: seven Delivered plans stayed unbooked until a person ran `plot-deliver.mjs --release 2.40.0` for each on 2026-12-03.

1. **Drop the refusal.** In `releaseFinish` (`packages/domain/src/workflows/release-finish.ts:153-162`) remove the `plan-unbookable` return and remove the reason from `ReleaseFinishRefusal`. A sprint plan with no file, or in a phase other than `delivered`, `released`, `superseded` or `rejected`, is unfinished. Add one note: `not booked, unfinished in sprint <slug>: <slug> (<tier>, phase <phase>), …`, with `no plan file` in place of the phase where the file is absent.
2. **Carry the tier.** `ReleaseScopeSprint` gains `tiers`, a map from slug to `must`, `should` or `could`. `scopeSlugs` (`packages/domain/src/rules/release-scope.ts:12-24`) already matches the three headings and drops the tier; read slugs and tiers in that one pass so one reader owns both. A slug under two headings keeps the stronger tier, as `itemsFrom` (`packages/domain/src/entities/sprint.ts:129-150`) does.
3. **Close rule.** Add `sprintCloseHold(open, plans)`: it answers the unfinished Must slugs of the open sprint's own `slugs`, never of `scope.sprintSlugs`. The finish closes the one open in-scope sprint through `setSprintState` unless this answer is non-empty. Where it holds, add the note `sprint <slug> left open: <n> Must plan(s) unfinished: <slugs>; close it with /plot-sprint close`, set `closeSprint` to `null`, and write no sprint file.
4. **Nothing owed and a held sprint.** Answer `already-released` with the detail `nothing remains to book for <version>; sprint <slug> stays open: <n> Must plan(s) unfinished: <slug> (phase <phase>), …`. The current detail (`:226`, "the sprint is closed") is true only where every sprint of the release is closed.
5. **Docs.** Update the TSDoc of `releaseFinish` and `releaseScope` and `releaseOwes` (facts only: what, parameters, return, failure), `skills/plot-release/SKILL.md` step 5b, and the `release-finish` sentence of `CLAUDE.md` › The Master Agent Uses The Controllers ("closes the release's open sprint in one commit"). Regenerate the mirror with `./scripts/check-agents-md.sh --write`.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**An unfinished Must does not refuse the finish.** The person decided on 2026-12-05 (`[question-must-still-refuses]`): the release has already merged, so a refusal books nothing and protects nothing. `/plot-release` already refuses to cut past an unfinished Must where the sprint names its `Release:` (`skills/plot-release/SKILL.md:85-148`). After a cut with `--ignore-sprint`, the finish is the last place an open Must shows, which is why the note carries the tier.

**Close rule is option (b), decided 2026-12-05:** close the sprint unless a Must plan of that sprint is unfinished. A Should or Could does not hold it. A `superseded` or `rejected` plan never holds it, as `/plot-sprint close` treats a withdrawal (`skills/plot-sprint/SKILL.md:91`, `:566`). Do not close "after a later finish": nothing else closes a held sprint, and the next version's finish does not have it in scope (`releaseScope`, `:244-251`).

**The hold reads the open sprint's own `slugs`.** Reading `scope.sprintSlugs` lets a closed sibling sprint that names the same version hold the open one. The test for that case must fail before the fix.

**Other unbookable plans were already notes.** The function's contract (`:121-123`) says a named plan that is not Delivered "is named in `notes`; none of them refuses". Only the sprint arm refused. Do not change the changeset or tag arms in this slice.

**Out of this slice:** the sprint arm's tag check (`tagVerdict`) is slice 2. The record, the route answer, the wording and the disabled Book as Released button are slice 3. Do not add `sprintHeld` or touch `release-unbooked.ts`, `delivery-row-form.ts`, `release-finish-route.ts` or the board app here, except for the `plan-unbookable` row removal below.

**Rules this repo keeps re-learning:** absent is not false (a missing plan file is `no plan file`, never "not unfinished"); read the exit code, not the emptiness; a refusal in the domain is an outcome, so removing one must remove its reason from the type and every switch that names it.

### Done when

The plan's `## Done when` and the slice's `tests:` comment are the specification: domain tests that fail before the fix, in `packages/domain/test/workflows-release-finish.test.ts`.

- The three `plan-unbookable` cases (`:120-137`) become a booked decision whose notes name the unfinished plan with tier and phase. A test that checks only that no refusal is returned passes with the note missing, so assert the note text and the booked list.
- An unfinished Should or Could with every Must Delivered closes the sprint and names the plan. It catches a close rule that holds on any unfinished plan.
- An unfinished Must holds the sprint: `closeSprint` is `null`, the left-open note is present, no sprint file is written, and the Delivered plans still book. It catches a hold that also stops the booking.
- A `superseded` Must and a `rejected` Must close the sprint. It catches a hold that reads phase `!== delivered` alone.
- A closed sibling sprint naming the same version with an unfinished Must does not hold the open sprint. It catches a hold read from `scope.sprintSlugs`.
- A Planned sprint held open does not refuse `sprint-unclosable`, because `setSprintState` is not asked.
- Nothing owed and a held sprint answers `already-released` with a detail that names the Must and does not say the sprint is closed.
- The next version's finish leaves a held sprint untouched (the open question `[risk-held-sprint-next-release]` is tested here, not answered for `/plot-sprint` status).
- `packages/domain/test/rules-release-scope.test.ts`: `scopeSlugs`' reader gives each slug its tier and keeps the stronger one.
- `packages/board/test/unit/release-finish-route.test.ts` drops the `plan-unbookable` row (`:80`). `releaseFinishStatus` (`release-finish-route.ts:33-45`) never named it, so no source change there.

Plus: add a changeset, description first and the `bumps:` block last, with `plan: docs/plans/2026-12-05-a-release-finish-books-what-shipped.md` and the skill bump for `plot-release`. Tests that run a built bundle need `pnpm build:board` first, and the generated bundle is restored before push (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to pay; if that changes, growth is paid for in the same change — remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, stores no number and has no override. Write new functions as arrows; domain TSDoc states what an export does, its parameters, its return and how it fails, not the history of the decision.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). Do not run `gh pr create`. It records `→ #<number>` in the plan's `## Slices` line for this branch; never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/workflows/release-finish.ts`, `packages/domain/src/rules/release-scope.ts` (the `scopeSlugs` reader, `ReleaseScopeSprint`), `packages/domain/src/entities/release-finish*` only if the refusal type lives there, their domain tests, the one row in `release-finish-route.test.ts`, `skills/plot-release/SKILL.md` step 5b, and the `release-finish` sentence of `CLAUDE.md` with `AGENTS.md`.

Other branches in flight on this area at brief time (checked against `origin/main`): none claimed. Slices 2 and 3 of this plan edit `releaseScope`'s sprint arm (`releaseOwes`) and the board path; keep this slice off those lines so they rebase cleanly.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
