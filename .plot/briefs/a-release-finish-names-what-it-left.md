## Implementation brief — a-release-finish-books-what-shipped (slice: Finish tells the person)

- **Plan (canonical):** `docs/plans/2026-12-05-a-release-finish-books-what-shipped.md` on `main`
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Branch:** `bug/a-release-finish-names-what-it-left` (base: `main`)
- **Ends as:** one PR to `main`, opened with `skills/plot/scripts/plot-open-pr.sh`
- **Review of the code:** per repo convention — the PR is reviewed as code; CI is the authority for e2e

Slice 3 of 3. Slice 1 (`bug/a-release-finish-books-what-shipped`, #3911) and slice 2 (`bug/a-sprint-plan-books-only-from-its-tag`, #3948) are on `main` at `8feab9fed`. `sprintCloseHold(open, plans)` already exists in `packages/domain/src/rules/release-scope.ts:429` with the signature this slice needs, and `releaseFinish` already answers `already-released` with the held-sprint detail (`nothing remains to book for <version>; sprint <slug> stays open: <n> Must plan(s) unfinished: <slug> (phase <phase>), …`). Do not rewrite either.

### What to build

Slice 1 made a finish with a held sprint say the right thing, and then the person never sees it. Measured on `8feab9fed`: `refuse()` carries a reason and a detail only; the entry turns `already-released` into `{outcome, version, detail}` (`packages/board/src/server/entry/release-finish.ts:448-451`); `recordedOutcome` writes `notes` only where `outcome === 'booked'` (`:140`); the route answers `notes: []` for `already-released` (`packages/board/src/server/release-finish-route.ts`, the `already-released` case); `releaseFinishWording` (`packages/board/src/app/lib/release-finish.ts:12-16`) prints the booked list, drops every note, and prints `<version> is already released.` for `already-released`. On the Delivery tab, `bookReleasedAction` (`packages/domain/src/rules/delivery-row-form.ts:1057-1061`) enables Book as Released on `sprintOpen !== null` alone, so with nothing owed and an unfinished Must holding the sprint, the button runs a finish that writes nothing.

1. **Entry and record.** The `already-released` outcome of the entry gains `notes`. `recordedOutcome` writes the notes of a `booked` and an `already-released` finish (`notes: outcome.outcome === 'refused' ? [] : outcome.notes`); a `refused` outcome keeps `[]`. The record schema already has `notes`, so `RELEASE_FINISH_RECORD_VERSION` does not move.
2. **Route.** `POST /api/release-finish` answers the outcome's `notes` for `already-released` as it does for `booked`, plus `detail`.
3. **Wording.** `releaseFinishWording` prints the notes after the booked list for `booked`, and prints the `detail` for `already-released` instead of `<version> is already released.`. Where `detail` is absent (an older server), keep the old sentence.
4. **`sprintHeld`.** `ReleaseUnbooked` (`packages/domain/src/rules/release-unbooked.ts:31-41`) gains `sprintHeld: { slug: string; musts: readonly string[] } | null`: the open sprint's slug and `sprintCloseHold(openSprint, plans)` where that is non-empty, else `null`. `releaseUnbooked` already finds the open sprint through `scope.sprints.find((s) => !sprintClosed(s))` (`:72`); keep the sprint object, not only its slug, so the hold reads that sprint's own `slugs` and `tiers`.
5. **Button and row.** `bookReleasedAction` answers disabled where `plans` is empty and `sprintHeld !== null`, with the reason `sprint <slug> held open by unfinished Must: <slugs>; close it with /plot-sprint close`. The button stays visible (memory rule: controls always show, disabled with the missing criterion, never hidden). Where `sprintOpen` is set and `sprintHeld` is `null` it stays enabled. `unbookedReleaseRow` names `sprint <slug> held open` instead of `sprint <slug> open` for the held case.
6. **Docs.** TSDoc of `releaseUnbooked` and `bookReleasedAction` (facts only), and `skills/plot-release/SKILL.md` step 5b where it describes what the person sees. The CLAUDE.md `release-finish` sentence was handled in slice 1; if it still reads "closes the release's open sprint in one commit" unqualified, fix it and run `./scripts/check-agents-md.sh --write`.

The plan is canonical; this is orientation.

### Decisions the plan settles — do not re-derive them

**The finish is not refused for a held sprint, and neither is the button's click.** The person decided on 2026-12-05 (`[question-must-still-refuses]`, `[question-close-rule]`). This slice only shows the result. Do not add a refusal reason, and do not hide the button.

**`ReleaseUnbooked` is serialized in three places, and each one must carry `sprintHeld` or the board shows two different rows for one release.** Measured on `8feab9fed`:

- `releaseUnbookedEvidence` / `releaseUnbookedOfEvidence` (`release-unbooked.ts:146-166`) write and parse the fleetd finding's evidence line with a fixed regex that ends in `(?:; sprint (\S+) open)?`. fleetd's reading reaches the board through that line (`packages/fleet/src/shared/release-world.ts`, `release-tick.ts`, and the board's `release-unbooked-reading.ts`), so a `sprintHeld` that exists only on the in-memory object is `null` on every fleetd-sourced row and the button stays enabled there. Extend the line and the regex together, for example `; sprint <slug> held open by unfinished Must: <a>, <b>`, keep the old `; sprint <slug> open` form parsing, and make `releaseUnbookedOfEvidence` return `null` for a mismatch as it does for a count mismatch. A changed evidence string also publishes a new finding for a held release already on the channel; that is one republish and expected.
- `ReleaseUnbookedShownSchema` (`packages/board/src/contract/schema.ts:4429`) is a `z.object` with `sprintOpen` and no `sprintHeld`. Zod strips an unknown key by default, so the wire answer loses the field with no error. Add `sprintHeld` there, nullable.
- `delivery-readings.ts` and `delivery-view.ts` under `packages/board/src/app/lib/agent-rows/` build the object the row reads; grep them for `sprintOpen` and carry the new field through.

A test that builds `ReleaseUnbooked` by hand and calls `bookReleasedAction` passes without any of the three. Add one test per boundary: evidence round trip with a held sprint, a `ReleaseUnbookedShownSchema` parse that keeps `sprintHeld`, and a board-source and a fleetd-source reading of the same held release giving the same disabled reason.

**The hold reads the open sprint's own `slugs`, not `scope.sprintSlugs`.** A closed sibling sprint naming the same version with an unfinished Must must not disable the button of the open one. The test fails before the fix only if the fixture has that sibling.

**Where nothing is owed and no sprint is held, nothing changes.** `releaseUnbooked` still answers `'none'` where `owed` is empty and no sprint is open. A held sprint with nothing owed is `{plans: [], sprintOpen: <slug>, sprintHeld: {…}}`, never `'none'`, because the sprint is still open and the row must say so.

**Notes are the finish's own lines; the detail is one of them.** `refuse()` returns a string detail, so for `already-released` the entry's `notes` is `[r.detail]`. Do not re-derive the notes from the scope in the entry. The wording prints `detail` for `already-released` and the notes after the booked list for `booked`; it never prints both for the same outcome, so the line appears once.

**Rules this repo keeps re-learning:** absent is not false (a record with no `notes` field is not a record with empty notes: the schema is strict, so a missing key fails the parse, which `decodeReleaseFinishRecord` already turns into `null`); read the exit code, not the emptiness; every switch that names an outcome (`recordedOutcome`, the route's `switch`, the wording) is updated together.

### Done when

The plan's `## Done when` and the slice's `tests:` comment are the specification. Tests that fail before the fix:

- `packages/board/test/unit/ask-release-finish.test.ts` and `packages/domain/test/release-finish-record.test.ts`: an `already-released` finish records its notes; a `refused` finish records `[]`. Assert the record's file content, not the return value of `recordedOutcome`, which returns the outcome unchanged either way.
- `packages/board/test/unit/release-finish-route.test.ts`: `already-released` answers `notes` and `detail`; `booked` still answers its notes.
- `packages/board/test/unit/release-finish-wording.test.ts`: a `booked` answer prints its notes after the booked list; `already-released` prints the detail, not `is already released.`.
- `packages/domain/test/delivery-row-form.test.ts`: `bookReleasedAction` is disabled with the held-sprint reason where `plans` is empty and `sprintHeld` is set, and enabled where `sprintOpen` is set and `sprintHeld` is `null`. Add the case `plans` non-empty and `sprintHeld` set: enabled, because a finish still books. It catches a check on `sprintHeld` alone.
- `packages/domain/test/release-unbooked.test.ts`: `sprintHeld` names the open sprint and its unfinished Must slugs; it is `null` where only a Should or Could is unfinished; it is `null` for a closed sibling's Must. Plus the evidence round trip above.
- A Playwright or component test is not required; the row text is a domain property (CLAUDE.md › Every rendered state is a domain property), so assert `unbookedReleaseRow(...).names` and `.action`.

Plus: add a changeset, description first and the `bumps:` block last, with `plan: docs/plans/2026-12-05-a-release-finish-books-what-shipped.md` and the skill bump for `plot-release`; the package is `@plot-pm/board` for the board files and `plot` for the skill, so check `./scripts/check-changeset-packages.sh`. Tests that run a built bundle need `pnpm build:board` first, and the generated bundle is restored before push (`scripts/check-no-bundle-diff.sh`). Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches no `.sh` file, so `scripts/check-shell-lines.sh` has nothing to pay; if that changes, growth is paid for in the same change — remove shell elsewhere, or write the rule in the domain and ask it through a bundle. The gate counts commands, not lines, stores no number and has no override. Write new functions as arrows; domain TSDoc states what an export does, its parameters, its return and how it fails, not the history of the decision.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). Do not run `gh pr create`. It records `→ #<number>` in the plan's `## Slices` line for this branch; never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/domain/src/rules/release-unbooked.ts`, `packages/domain/src/rules/delivery-row-form.ts`, `packages/domain/src/entities/release-finish-record.ts` only if the notes type needs it, `packages/board/src/server/entry/release-finish.ts`, `packages/board/src/server/release-finish-route.ts`, `packages/board/src/app/lib/release-finish.ts`, `packages/board/src/contract/schema.ts` (the `ReleaseUnbookedShownSchema` entry only), the readings under `packages/board/src/app/lib/agent-rows/` and `packages/board/src/server/release-unbooked-reading.ts` where they build or forward `ReleaseUnbooked`, `packages/fleet/src/shared/release-world.ts` and `release-tick.ts` only to carry the evidence line, their tests, and `skills/plot-release/SKILL.md` step 5b.

Not this branch: `releaseFinish`, `releaseScope`, `sprintCloseHold` and the tag arm (slices 1 and 2, merged). Do not touch `plot-release/SKILL.md` outside step 5b. The other two slices of this plan are merged, so no branch of the plan is in flight and none holds these files.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
