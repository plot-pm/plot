# A release finish books what shipped

> A merged release books every scope plan that is Delivered, names each unfinished sprint plan in its notes with its phase, and leaves the sprint open while any of its plans is unfinished, instead of booking nothing.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #3905
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1

## Changelog

- `release-approve` and `release-finish` book every Delivered plan of a merged release although the release's sprint still holds a plan that is not Delivered. Each such plan is named in the finish's notes with its phase, and the sprint stays open until every plan it names is Released.

<!-- Board impact: the release-finish record under .plot/state/release-finish/ holds `booked` instead of `refused` for this case, so the Delivery tab's `unbooked` row shows fewer plans and no `last finish: plan-unbookable`. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05.

- `releaseFinish` (`packages/domain/src/workflows/release-finish.ts:153-162`) refuses the whole finish as `plan-unbookable` when one plan the in-scope sprint names has no file or a phase other than `delivered` or `released`. It returns before any write.
- Every other unbookable plan is a note: the function's own contract (`:121-123`) says a named plan that is not Delivered "is named in `notes`; none of them refuses". Only the sprint arm refuses.
- The release has already merged when the finish runs, so the refusal holds nothing back. It leaves shipped plans unbooked. On 2026-12-02 the 2.40.0 finish refused for three Approved plans of `plot-builds-axsy`, and a person booked seven Delivered plans one by one with `plot-deliver.mjs --release 2.40.0` on 2026-12-03 (#3905).
- When the finish does proceed, it closes the one open in-scope sprint through `setSprintState` (`:198-220`). With the refusal removed, that would close a sprint past its unfinished plans, so the close needs its own condition.
- Tests that pin the refusal: `packages/domain/test/workflows-release-finish.test.ts:122`, `:128`, `:133`; `packages/board/test/unit/release-finish-route.test.ts:80` maps `plan-unbookable` to 409.

## Design

### Approach

- **No refusal for an unfinished sprint plan.** `releaseFinish` drops the `plan-unbookable` return. A sprint plan with no file, or in a phase other than `delivered` or `released`, adds one note: `not booked, unfinished in sprint <slug>: <slug> (phase <phase>), …`. `releaseOwed` already books only Delivered plans, so the booking set needs no change.
- **The sprint stays open while a plan is unfinished.** `closeSprint` is set only where every plan the sprint names is Delivered (booked now) or already Released. Otherwise the finish adds the note `sprint <slug> left open: <n> plan(s) unfinished` and writes no sprint file. A later finish, or `/plot-sprint close`, closes it.
- **Nothing to book and an open sprint.** Where no plan is owed and the sprint stays open, the finish refuses `already-released` as it does today when nothing remains; the notes name the unfinished plans.
- **The reason stays in the type.** `plan-unbookable` leaves `ReleaseFinishRefusal` and the route's status map, or stays for the Must case below if a person chooses that.
- `skills/plot-release/SKILL.md` step 5b and the TSDoc of `releaseFinish` say that an unfinished sprint plan is a note and keeps the sprint open.

### Open Questions

- [ ] `[question-must-still-refuses]` Should a Must plan of the sprint that is not Delivered still refuse the finish? Recommended: no. `/plot-release` already refuses to cut past an unfinished Must when the sprint names its `Release:`, and once the release has merged a refusal only leaves shipped plans unbooked. A person decides.

## Slices

### Finish books what shipped

- `bug/a-release-finish-books-what-shipped` — `releaseFinish` books the Delivered scope plans, names each unfinished sprint plan in `notes`, and closes the sprint only where every plan it names is Delivered or Released <!-- builds: unfinishedSprintPlans, the sprint plans a finish leaves unbooked --> <!-- tests: domain tests that fail before the fix: workflows-release-finish.test.ts turns the three plan-unbookable cases into a booked decision whose notes name the Approved plan with its phase and whose closeSprint is null; a sprint whose plans are all Delivered still closes; a sprint with one unfinished plan and no owed plan refuses already-released with the note; release-finish-route.test.ts drops the plan-unbookable row -->

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Must. A release of this sprint whose sprint still holds an unfinished plan books nothing today, and the 2.42.0 finish needs a person otherwise. One slice; it fits the week.
