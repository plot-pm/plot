# A release finish books what shipped

> A merged release books every scope plan that is Delivered and in the version's tag, names each unfinished sprint plan with its MoSCoW tier and phase, and closes the sprint unless a Must plan of the sprint is unfinished, instead of booking nothing.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #3905
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/a-release-finish-books-what-shipped`
- **Started:** 2026-12-05, Jan Wloka, `bug/a-sprint-plan-books-only-from-its-tag`
- **Started:** 2026-12-06, Jan Wloka, `bug/a-release-finish-names-what-it-left`
- **Delivered:** 2026-12-06
- **Released:** 2026-12-07, v2.42.0

## Changelog

- `release-approve` and `release-finish` book every Delivered plan of a merged release although the release's sprint still holds an unfinished plan. The finish names each unfinished sprint plan with its MoSCoW tier and phase, and closes the sprint unless a Must plan of the sprint is unfinished. A superseded or rejected plan never holds the sprint open.
- A finish never books a sprint plan whose slices are not in the version's tag, so a re-run of an old version's finish leaves a plan delivered after the tag for the next release.
- The finish record, the `POST /api/release-finish` answer and the board's message name the unfinished plans and the held sprint. The Delivery tab's Book as Released button is disabled with that reason where a finish would write nothing.

<!-- Board impact: the Delivery tab's `unbooked` row changes. Where nothing is owed and the sprint is held open by an unfinished Must plan, `bookReleasedAction` answers disabled with the reason `sprint <slug> held open by unfinished Must: <slugs>; close it with /plot-sprint close`, and the row's names show the held sprint instead of `sprint <slug> open`. The finish record under .plot/state/release-finish/ holds `booked` instead of `refused` for this case and keeps the notes of an `already-released` finish. The board's Book as Released message shows the finish's notes after the booked list. No plan-format, template or docs/plans change. Docs: skills/plot-release/SKILL.md step 5b, and the `release-finish` sentence of CLAUDE.md › The Master Agent Uses The Controllers with its AGENTS.md mirror. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05, and on this branch at `c7a75820d`.

- `releaseFinish` (`packages/domain/src/workflows/release-finish.ts:153-162`) refuses the whole finish as `plan-unbookable` when one plan the in-scope sprint names has no file or a phase other than `delivered` or `released`. It returns before any write.
- Every other unbookable plan is a note: the function's own contract (`:121-123`) says a named plan that is not Delivered "is named in `notes`; none of them refuses". Only the sprint arm refuses.
- The release has already merged when the finish runs, so the refusal holds nothing back. It leaves shipped plans unbooked. On 2026-12-02 the 2.40.0 finish refused for three Approved plans of `plot-builds-axsy`, and a person booked seven Delivered plans one by one with `plot-deliver.mjs --release 2.40.0` on 2026-12-03 (#3905).
- When the finish proceeds, it closes the one open in-scope sprint through `setSprintState` (`:198-221`). With the refusal removed, the close needs its own condition.
- **The sprint arm books on membership alone.** `releaseOwes(plan, true)` (`packages/domain/src/rules/release-scope.ts:274-278`) books a Delivered sprint plan without asking whether its slices are in the tag. `tagVerdict` (`:144-156`) runs only in `tagArm` (`:174-206`), which skips every sprint slug (`taken`, `:259`). `releaseScope` (`:236-261`) admits closed sprints that name the version, so a re-run of an old version's finish books a sprint plan delivered after that tag into the old version and tells its tracker. No controller moves Released back to Delivered, and `plot-state-gate.sh` refuses a hand edit.
- **A refusal carries no notes.** `refuse()` returns a reason and a detail. The entry turns `already-released` into `{outcome, version, detail}` (`packages/board/src/server/entry/release-finish.ts:102`, `:448-451`), the record writes `notes` only for `booked` (`:140`), and the route answers `notes: []` for `already-released` (`packages/board/src/server/release-finish-route.ts:105-107`). The board's message prints the booked list and drops every note (`packages/board/src/app/lib/release-finish.ts:12-16`). The `already-released` detail says "the sprint is closed" (`release-finish.ts:226`).
- **The board row offers a button that cannot write.** `releaseUnbooked` (`packages/domain/src/rules/release-unbooked.ts:69-70`) answers an owed release while a sprint of the release is open, and `bookReleasedAction` (`packages/domain/src/rules/delivery-row-form.ts:1057-1061`) enables Book as Released on `sprintOpen !== null` alone.
- `scopeSlugs` (`release-scope.ts:12-24`) reads the Must, Should and Could headings and drops the tier, so no reader on the finish's path knows which unfinished plan is a Must.
- Tests that pin the refusal: `packages/domain/test/workflows-release-finish.test.ts:120-137`. `packages/board/test/unit/release-finish-route.test.ts:80` names `plan-unbookable` as a 409 row; `releaseFinishStatus` (`release-finish-route.ts:33-45`) does not name it and reaches 409 through `default`.

## Design

### Approach

- **No refusal for an unfinished sprint plan.** `releaseFinish` drops the `plan-unbookable` return and the reason leaves `ReleaseFinishRefusal`. A sprint plan with no file, or in a phase other than `delivered`, `released`, `superseded` or `rejected`, is unfinished. Each one adds to one note: `not booked, unfinished in sprint <slug>: <slug> (<tier>, phase <phase>), …`, with `no plan file` in place of the phase where the file is absent.
- **The sprint reading carries the tier.** `ReleaseScopeSprint` gains `tiers`, a map from slug to `must`, `should` or `could`, read by `scopeSlugs`' own heading match in one pass, so the slugs and the tiers come from one reader. A slug under two headings keeps the stronger tier, as `itemsFrom` (`packages/domain/src/entities/sprint.ts:129-150`) does.
- **The close rule, decided by the person on 2026-12-05.** The finish closes the one open in-scope sprint unless a Must plan of that sprint is unfinished. `sprintCloseHold(open, plans)` answers the unfinished Must slugs of the open sprint's own `slugs`, never of `scope.sprintSlugs`, so a closed sibling sprint that names the same version holds nothing. An unfinished Should or Could does not hold the sprint, and a `superseded` or `rejected` plan never holds it, as `/plot-sprint close` treats a withdrawal (`skills/plot-sprint/SKILL.md:91`, `:566`). Where the hold answers a Must, the finish adds the note `sprint <slug> left open: <n> Must plan(s) unfinished: <slugs>; close it with /plot-sprint close`, writes no sprint file and does not ask `setSprintState`. Nothing else closes a held sprint: a later finish of the same version re-reads the same hold, and the next version's finish does not have this sprint in scope (`releaseScope`, `:244-251`).
- **Nothing to book and a held sprint.** Where no plan is owed and the hold keeps the sprint open, the finish answers `already-released` with a detail that is true for the case: `nothing remains to book for <version>; sprint <slug> stays open: <n> Must plan(s) unfinished: <slug> (phase <phase>), …`. The detail says `the sprint is closed` only where every sprint of the release is closed.
- **A sprint plan books only from its tag.** `releaseScope` applies `tagVerdict` to each Delivered sprint plan without a `Released:` record. `slice-after-tag` and `outside` leave the plan unbooked, and the note `in the sprint and not in the tag: <slug> (<reason>), …` names it. `in-tag` books it. `no-merge-subject` and `slice-foreign` book it on sprint membership, because no local reading places those slices, and the booked note marks the source `sprint, unproven by the tag`. A sprint plan with no tag reading, and a tag reading of `'unaskable'`, book on membership as today, and the existing `range-unread` note says so. `releaseOwed` reads the narrowed sprint arm, so `releaseUnbooked` and `releaseFinish` agree.
- **The person sees what the finish left.** The entry's `already-released` outcome gains `notes`, holding the detail's lines. The record writes the notes of a `booked` and an `already-released` finish. The route answers those notes for both outcomes. `releaseFinishWording` prints the notes after the booked list, and prints the detail for `already-released` instead of `<version> is already released.`.
- **The row does not offer a write that cannot happen.** `ReleaseUnbooked` gains `sprintHeld`: the open sprint's slug and its unfinished Must slugs from `sprintCloseHold`, or `null`. `bookReleasedAction` answers disabled where no plan is owed and `sprintHeld` is not `null`, with the reason `sprint <slug> held open by unfinished Must: <slugs>; close it with /plot-sprint close`. The button stays visible. `unbookedReleaseRow` names `sprint <slug> held open` for that case.
- **Docs.** The TSDoc of `releaseFinish`, `releaseScope`, `releaseOwes` and `releaseUnbooked`, `skills/plot-release/SKILL.md` step 5b, and the `release-finish` sentence of CLAUDE.md › The Master Agent Uses The Controllers ("closes the release's open sprint in one commit") with its `AGENTS.md` mirror, regenerated by `./scripts/check-agents-md.sh --write`.

### Open Questions

- [x] `[question-must-still-refuses]` Should a Must plan of the sprint that is not Delivered still refuse the finish? Decided 2026-12-05 by the person: no. The release itself is not refused. An unfinished Must holds the sprint open instead, and the finish names it with its tier in the notes, the record, the route answer and the board message. `/plot-release` already refuses to cut past an unfinished Must when the sprint names its `Release:` (`skills/plot-release/SKILL.md:85-148`); after a cut with `--ignore-sprint` the finish is the last place an open Must shows, which is why the note carries the tier.
- [x] `[question-close-rule]` Does the finish close the sprint past unfinished plans? Decided 2026-12-05 by the person, option (b): it closes the sprint unless a Must plan of the sprint is unfinished. Should and Could plans do not hold it, and withdrawn plans never hold it.
- [ ] `[risk-held-sprint-next-release]` A held sprint keeps `Release: <version>` after that version is tagged. The next version's scope does not include it (`releaseScope`, `:244`), and where no sprint names the next version, `releaseFinish` notes it as `open sprint <slug> names <version>; left open` (`:164-169`). Slice 1 tests that the next version's finish leaves the held sprint untouched. How `/plot-sprint` status reports a held sprint is not examined here.

## Slices

### Finish books what shipped

- `bug/a-release-finish-books-what-shipped` — `releaseFinish` books the Delivered scope plans, names each unfinished sprint plan with its tier and phase, closes the open sprint unless one of its Must plans is unfinished, and answers a true `already-released` detail; docs in step 5b and CLAUDE.md/AGENTS.md <!-- builds: sprintCloseHold, the unfinished Must plans that keep a release's sprint open --> <!-- tests: domain tests that fail before the fix, in workflows-release-finish.test.ts: the three plan-unbookable cases (:120-137) become a booked decision whose notes name the unfinished plan with tier and phase; an unfinished Should or Could plan with every Must Delivered closes the sprint and names the plan; an unfinished Must holds the sprint (closeSprint null, the left-open note) and the release still books; a superseded and a rejected Must close the sprint; a closed sibling sprint naming the same version with an unfinished Must does not hold the open sprint; a Planned sprint held open does not refuse sprint-unclosable; nothing owed and a held sprint answers already-released with a detail naming the Must and not saying the sprint is closed; the next version's finish leaves a held sprint untouched. rules-release-scope.test.ts: scopeSlugs' reader gives each slug its tier and keeps the stronger one. release-finish-route.test.ts drops the plan-unbookable row (:80). --> → #3911

### Sprint arm reads the tag

- `bug/a-sprint-plan-books-only-from-its-tag` — `releaseScope` applies `tagVerdict` to Delivered sprint plans, so a plan whose slices merged after the tag, or shipped in another version, is named and not booked <!-- tests: domain tests that fail before the fix: rules-release-scope.test.ts, a Delivered sprint plan with verdict slice-after-tag and one with outside are not owed by releaseOwed and are named with their reason; in-tag is owed; no-merge-subject and slice-foreign are owed with the unproven source; a missing reading and an unaskable reading are owed as today. workflows-release-finish.test.ts: a re-run of a closed sprint's version books nothing for a sprint plan delivered after the tag. release-unbooked.test.ts: releaseUnbooked and releaseFinish agree on the narrowed set. --> → #3948

### Finish tells the person

- `bug/a-release-finish-names-what-it-left` — the finish record, the route answer and the board message carry the notes of a `booked` and an `already-released` finish, and Book as Released is disabled with its reason where the sprint is held open and nothing is owed <!-- tests: tests that fail before the fix: release-finish-record / ask-release-finish tests, an already-released finish records its notes; release-finish-route.test.ts, already-released answers its notes and detail; release-finish-wording.test.ts, a booked answer prints its notes after the booked list and already-released prints the detail; delivery-row-form.test.ts, bookReleasedAction is disabled with the held-sprint reason where plans is empty and sprintHeld is set, and enabled where sprintOpen is set and sprintHeld is null; release-unbooked.test.ts, sprintHeld names the open sprint and its unfinished Must slugs and is null where only a Should or Could is unfinished. --> → #3952

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Must. A release of this sprint whose sprint still holds an unfinished plan books nothing today, and the 2.42.0 finish needs a person otherwise.

**Slices.** Each slice lands alone with its own failing test. Slice 1 removes the refusal and decides the close. Slice 2 closes the re-run path, which exists on `main` today independent of slice 1. Slice 3 uses `sprintCloseHold` from slice 1 and carries its result to the person.

**Amended 2026-12-05** from the panel `.plot/panels/2026-12-05-a-release-finish-books-what-shipped/panel.md` (unanimous amend: correctness, operator, failure-cost) and the person's decision on the close rule, option (b). Applied: the close rule and the removal of "a later finish closes it"; the sprint arm's tag check; notes in the record, the route answer and the board message; a true `already-released` detail; the disabled Book as Released row; the board-impact comment and the CLAUDE.md, AGENTS.md and step 5b docs. The status-map citation is corrected: `plan-unbookable` reaches 409 through `default`.
