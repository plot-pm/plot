## Implementation brief — a-release-finish-books-what-shipped (slice: Sprint arm reads the tag)

- **Plan (canonical):** `docs/plans/2026-12-05-a-release-finish-books-what-shipped.md` on `main`
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/a-sprint-plan-books-only-from-its-tag` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Slice 2 of 3. Slice 1 (`bug/a-release-finish-books-what-shipped`, #3911) is merged: `sprintCloseHold`, `sprintPlanUnfinished`, `ReleaseScopeSprint.tiers` and the unfinished-plan notes are on `main`. Slice 3 (`bug/a-release-finish-names-what-it-left`) is not claimed at brief time; it reads `releaseUnbooked`, so keep that function's answer shape stable.

### What to build

A sprint plan books on membership alone. `releaseOwes(plan, true)` (`packages/domain/src/rules/release-scope.ts`, near `:297`) books a Delivered sprint plan with no `Released:` record without asking whether its slices are in the tag. `tagVerdict` runs only in `tagArm`, which skips every slug in `taken` (the sprint slugs and the changeset slugs). `releaseScope` admits closed sprints that name the version, so a re-run of an old version's finish books a sprint plan delivered after that tag into the old version and tells its tracker. No controller moves Released back to Delivered, and `plot-state-gate.sh` refuses a hand edit, so a wrong booking stays.

1. **Apply `tagVerdict` to each Delivered sprint plan with no `Released:` record**, inside `releaseScope`, where `slices` holds a reading for the plan. `in-tag` books it. `slice-after-tag` and `outside` leave it unbooked. `no-merge-subject` and `slice-foreign` book it on sprint membership, because no local reading places those slices.
2. **Carry the result on `ReleaseScope`.** Add one field for the sprint plans the tag arm holds back, each with its slug and verdict, and one for the sprint plans booked unproven. Names are yours; keep them parallel to `tagged` and `tagSkipped`. `releaseOwed` takes `Pick<ReleaseScope, …>`, so widen that `Pick` to the new field and filter `scope.sprintSlugs` through it. `releaseUnbooked` and `releaseFinish` both call `releaseOwed`, so they agree by construction; the test in `release-unbooked.test.ts` proves it.
3. **A missing reading and `'unaskable'` book on membership, as today.** A plan absent from the `slices` map, and `slices === 'unaskable'`, leave the sprint arm unchanged. The `range-unread` note in `releaseFinish` already says so for the unaskable case.
4. **Notes in `releaseFinish`.** Name the held-back plans: `in the sprint and not in the tag: <slug> (<reason>), …`. Mark the unproven ones in the `booked:` line, where `source()` prints the source: `sprint, unproven by the tag`. `source()` today returns `sprint`, `changeset` or `tag` from set membership, so it needs the unproven set.
5. **Docs.** TSDoc of `releaseScope`, `releaseOwes` and `releaseUnbooked` states the new sprint-arm rule as fact (what, parameters, return, failure). No history in the comments. `skills/plot-release/SKILL.md` step 5b already describes the finish; add the tag condition for sprint plans there if it states sprint plans book on membership.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**Reuse `tagVerdict`; write no second tag reading.** The readings the finish and the board already collect cover sprint plans: the entry (`packages/board/src/server/entry/release-finish.ts`, around `:380-396`) reads every plan with no `Released:` record and a readable text into `readTagSlices`, and the fleet's `release-world.ts` (`:111`) reads every Delivered plan with no record. A sprint plan is therefore already in the map. No reader changes, no new port call. If you find a path where a Delivered sprint plan is missing from the map, that is a finding to report, not a reason to add a reader.

**`no-merge-subject` and `slice-foreign` book on membership.** The alternative, refusing both, was rejected: a slice merged by a host-side rebase or in another repository has no local merge subject, so a refusal would leave genuinely shipped plans unbooked, which is the failure slice 1 and #3905 remove. The booking carries `sprint, unproven by the tag` so a person sees which ones the tag did not prove.

**`slice-after-tag` and `outside` do not book.** Both mean a slice of the plan is not first shipped in this tag. Booking such a plan into this version is the defect. The plan stays Delivered and the next release's finish books it from its own tag.

**The tag arm's own outcome stays as it is.** `tagArm` skips `taken` slugs and keeps doing so; do not move sprint slugs out of `taken` to reuse it, because that changes the changeset arm and `tagSkipped` for plans this slice does not own. Add the sprint check beside it.

**Rules this repo keeps re-learning:** absent is not false — a missing reading is not `outside`, and a reading of `'unaskable'` is not `slice-after-tag`; read the verdict, never the emptiness of `merges`. The tag reading answers *did this plan's slices ship in this tag*, not *did the plan land* — it is evidence for a booking, and `One Answer To "Did This Land"` in `CLAUDE.md` governs destructive decisions only; a booking is not one, but it is not reversible by a controller either, which is why the unproven cases are marked and not silently booked.

**One case to check before you write the test list.** `tagVerdict` returns `outside` for a plan whose reading has no non-deferred slice rows at all (no references, no merges). If a Delivered sprint plan can have no slice branches (a `Impl: none` knowledge plan), the new rule would leave it unbookable for ever where it books today. Look for such a plan in `docs/plans/`, and in the plan parser's `slices` for `Impl: none`. If the case exists, stop and report it with the plan's slug; do not pick a booking rule for it. If it does not exist, say so in the PR body in one line.

**Out of this slice:** the record, the route answer, the board message and `sprintHeld` / the disabled Book as Released button are slice 3. Do not touch `release-unbooked.ts` beyond its TSDoc, `delivery-row-form.ts`, `release-finish-route.ts`, `release-finish-record*` or the board app. The close rule and `sprintCloseHold` are slice 1's and stay unchanged.

### Done when

The plan's slice `tests:` comment is the specification. Domain tests that fail before the fix:

- `rules-release-scope.test.ts`: a Delivered sprint plan with verdict `slice-after-tag` and one with `outside` are not in `releaseOwed` and are named with their reason. A naive implementation that filters on phase alone passes the `in-tag` case and fails these two.
- `in-tag` is owed. It catches a filter that drops every sprint plan with a reading.
- `no-merge-subject` and `slice-foreign` are owed, and the unproven set names them. It catches a rule that treats every non-`in-tag` verdict as held back.
- A plan absent from the map, and `slices` of `'unaskable'`, are owed as today. It catches a missing reading read as `outside`.
- A sprint plan with a `Released:` record or in phase `released` is untouched by the tag check. It catches a check that runs before the record test and re-names booked plans.
- `workflows-release-finish.test.ts`: a re-run of a closed sprint's version books nothing for a sprint plan delivered after the tag, and the note names it with its reason. It catches a fix applied to `releaseOwed` only, with `releaseFinish` still booking from `sprintSlugs`.
- `release-unbooked.test.ts`: `releaseUnbooked` and `releaseFinish` agree on the narrowed set for the same readings. It catches the two callers diverging.
- Assert the note text and the booked list, not only the absence of a booking.

Plus: add a changeset, description first and the `bumps:` block last, with `plan: docs/plans/2026-12-05-a-release-finish-books-what-shipped.md` and the `plot-release` bump. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. If you edit `CLAUDE.md`, regenerate the mirror with `./scripts/check-agents-md.sh --write`. A test that runs a built bundle needs `pnpm build:board` first, and the generated bundle is restored before push (`scripts/check-no-bundle-diff.sh`). The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to pay; if that changes, growth is paid for in the same change — remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines: joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. It stores no number and has no override. Write new functions as arrows.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). Do not run `gh pr create`. It records `→ #<number>` in the plan's `## Slices` line for this branch; never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/release-scope.ts`, `packages/domain/src/workflows/release-finish.ts` (the sprint-arm notes and `source()`), the TSDoc of `release-unbooked.ts`, their domain tests (`rules-release-scope.test.ts`, `workflows-release-finish.test.ts`, `release-unbooked.test.ts`), `skills/plot-release/SKILL.md` step 5b if it states the membership rule, and the changeset.

Other branches in flight on this area at brief time (checked against `origin/main`): none claimed. Slice 3 edits `release-unbooked.ts`, `delivery-row-form.ts`, the record, the route and the board app; keep this slice off those lines so slice 3 rebases cleanly.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
