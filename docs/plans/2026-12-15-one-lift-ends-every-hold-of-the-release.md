# One lift ends every hold of the release

> A release-hold lift that names the person hold's head leaves fleetd's automatic hold on the release PR's newer head in force, so every merge into the default branch keeps answering `release-waiting`; one lift ends every hold of the same release PR that holds when the person lifts.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** public-plot-narrows-to-planning
- **Issue:** #4255
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-15, jwloka, plan-PR #4259 merged
- **Started:** 2026-12-15, Jan Wloka, `bug/one-lift-ends-every-hold-of-the-release`
- **Delivered:** 2026-12-15
- **Released:** 2026-12-19, v3.1.0

## Changelog

- `plot-ask.mjs release-hold-lift <sha>` and `POST /api/release-hold-lift` end fleetd's automatic hold on the release PR as well as the person hold, where the automatic hold started before the lift and names another head of the same PR.
- A lift names no second head to end a second hold. The automatic hold stays ended on that head across every later merge pass; a new head that the PR pass reads after the lift starts a new automatic hold as before.
- fleetd's record `.plot/state/release-hold.json` gains an optional `liftedAt` field on a record whose hold a lift ended.

<!-- Board impact: none to layout. The lift's refusals and its answer keep their names. The release-hold state of the PR card reads the same record. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Review after the fact of #4044 (plan `a-release-hold-lift-names-the-head-it-ends`), issue #4255. Verified on `origin/main` at `71dce46bd` on 2026-12-15; no merged change since 2026-12-10 touches the release hold, and no open plan covers it.

- **The lift writes one head.** `releaseHoldLiftAt` (`packages/domain/src/workflows/release-hold.ts`) asks `releaseLiftTarget` for the first source whose head matches the caller's sha and writes `{ pr, act: 'lift', head }` with that source's full head.
- **The automatic hold reads the exact head.** `liftedOn` (`packages/domain/src/rules/release-hold.ts:54`) answers true only where the lift names the same PR and the same head. `advanceReleaseHold` (`:97`) and `autoReleaseHold` (`:139`) both call it, so a lift for head A ends no automatic hold on head B.
- **The person hold spans heads.** `releasePersonHold` (`rules/release-hold-person.ts`) finds its row by PR number, and a `lift` record replaces the person record whole, so any lift ends the person hold.
- **The measured case.** The person record holds PR P at head A, fleetd's record `.plot/state/release-hold.json` holds PR P at head B, and the OPEN row names B. `release-hold-lift A` matches the person source, writes the lift for A, and `releaseWaiting` (`rules/release-hold.ts:167`) still answers `by: 'auto'`. `mergeArm` and `mergeAt` keep answering `release-waiting` until the person lifts again, naming B. The refusal and the answer do not mention the second hold.
- **The lift's end does not survive the pass.** On the first pass after a lift, `advanceReleaseHold` writes the record with `since: null` (`rules/release-hold.ts:99-100`). On the next pass on the same head the hold starts again with `since` at the pass's time, as `test/release-hold.test.ts:185-189` shows for a new head. A rule that compares the lift's `at` with `since` therefore ends the hold for one pass only.
- **The existing tests do not cover it.** `packages/domain/test/release-hold.test.ts:198-214` holds a person hold and an automatic hold on one head; no test lifts one head while the other holds, and no test reads more than one pass after a lift.

## Design

### Approach

- **`[decision-one-lift]` One lift ends every hold of the same release PR that holds when the person lifts.** The act is person-only and a person reads one `release-waiting` state, not two records on two heads. A lift that ends one hold and leaves the other in force makes the person find the second head, and the board shows no such head. The alternative that names the second hold in the answer keeps the silent state until a second command and leaves the approve-time lift (`releaseHoldLiftAt` in `packages/board/src/server/passkey.ts:422`) ending only the head it took. Rejected for those two reasons.
- **`[decision-since-rule]` The lift ends an automatic hold that started no later than the lift.** A lift for the same PR ends the automatic hold where the lift's head equals the hold's head, or where the lift's `at` is not before the hold's `since`. This comparison decides only while the record still holds, that is between the lift and the next merge pass (`autoReleaseHold`) and on that pass (`advanceReleaseHold`). After that pass the record carries the end itself, as `[decision-lifted-at]` states.
- **`[decision-lifted-at]` The automatic record keeps the end on its head.** The pass that a lift ends writes `since: null` and `liftedAt: <the lift's at>` on the same head. On every later pass, `advanceReleaseHold` reads a record whose `head` equals the row's head and which carries `liftedAt` as ended, writes nothing, and answers `holds: false`; `autoReleaseHold` holds nothing because `since` is `null`. A pass on a new head drops `liftedAt`, sets `since` to the pass's time, and holds as today, so a head pushed after the lift starts a fresh automatic hold. The two alternatives fail: the OPEN row records no time at which its head arrived (`updatedAt` moves on every PR update), and a `since` kept on an ended record would add budget on every pass through `step` (`rules/release-hold.ts:87-89`) and break the field's meaning, "`null` where no hold runs". The field is optional and is written only on an ended record, so `RELEASE_HOLD_VERSION` stays 1 and a record without it reads as today. An older bundle whose strict schema refuses the field reads no record and holds nothing, which is the ended hold's answer anyway. The lift record and `RELEASE_HOLD_PERSON_VERSION` do not change.
- **`[decision-same-pr]` The rule matches the PR number.** A lift for another PR ends no hold of this one, as today.
- **`[decision-domain-only]` The rule lives in the domain and nothing else changes.** `liftedOn` moves to an exported rule in `rules/release-hold.ts` that `advanceReleaseHold` and `autoReleaseHold` call with the automatic record's `since` and `liftedAt`; `ReleaseHoldRecordSchema` (`entities/release-hold.ts`) gains the optional `liftedAt`. The rule stays pure over readings: it takes the two records and the row, and reads no clock beyond the `now` the pass passes. The workflow, the board routes, `plot-ask.mjs` and the approve-time lift need no change. The person record and the lift's meaning live in one rule, and every reader takes one answer from the domain rule.
- **`[decision-refusals-keep]` The refusals keep their names and the person-only rule.** `unattended` (`PLOT_UNATTENDED=1`), `nothing-held`, `head-not-held`, `unaskable` and `index-behind` stay as `releaseHoldLiftAt` states them. A caller who names a head that no source names still refuses `head-not-held`.
- **`[decision-docs]` CLAUDE.md's release-hold paragraphs state the rule.** The sentence "a lift ... writes the `lift` with that source's PR and full head" gains that the lift also ends fleetd's automatic hold on the PR where that hold started no later than the lift. The paragraph "fleetd's own hold of a release" names the same rule beside "no person lift names that head", adds `liftedAt` to the record's field list, and states that the end holds on that head until a new head arrives.

### Open Questions

- [ ] `[question-since-clock]` Is `since` (fleetd's clock when its pass first held the head) comparable to the lift's `at` (the board's or the command's clock)? Both write ISO times from this machine's clock in one clone, so the comparison holds; two machines sharing a state home would not. Recommendation: accept the one-machine reading and keep the exact-head match as the second arm.
- [ ] `[question-same-instant]` A lift and a hold that start at one millisecond tie. Recommendation: the lift wins (`lift.at >= since`), because a person's act is the later decision.

## Slices

### The lift ends every hold of the PR

- `bug/one-lift-ends-every-hold-of-the-release` — `liftedOn` ends an automatic hold of the same PR that started no later than the lift, on any head, in `advanceReleaseHold` and `autoReleaseHold`; the ended record keeps `liftedAt` on its head so the end holds across passes; the CLAUDE.md sentences state it <!-- builds: the exported lift rule over the automatic record's since and liftedAt in packages/domain/src/rules/release-hold.ts, its two call sites, the optional liftedAt field in packages/domain/src/entities/release-hold.ts, the two CLAUDE.md paragraphs --> <!-- tests: tests that fail before the change. packages/domain/test/release-hold.test.ts: a person hold on PR P at head A, an automatic record on PR P at head B with since before the lift, the OPEN row at B, and a lift record for A written after since, give releaseWaiting { holds: false } before the next pass (fails before: holds true by auto); advanceReleaseHold over the same readings run for four consecutive passes on head B answers holds false on every pass, the first writes since null and liftedAt equal to the lift's at, the later ones write nothing, and releaseWaiting over each written record answers holds false (fails before: the second pass holds again); after those passes a row at a new head C read after the lift gives holds true with since at that pass's time, no liftedAt and the carried spentMs; the same lift with a record whose since is after the lift's at still holds on B; a lift for PR Q ends no hold of PR P; a lift whose head equals the hold's head still ends it and stays ended on the next pass; a lift at the same instant as since ends it; decodeReleaseHold reads a record with and without liftedAt. packages/domain/test/release-hold-person.test.ts: releaseHoldLiftAt with a live person hold at A and an automatic record at B writes the lift, and releaseWaiting over the stored records answers holds false before and after two advanceReleaseHold passes (fails before: by auto), and under the unattended caller refuses unattended and writes nothing --> → TBD → #4263

## Notes

Created on 2026-12-15 from issue #4255, a review after the fact of #4044. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the rule, its two call sites, the record field and the two documentation paragraphs change together, and the tests need all of them.

**Proposed MoSCoW tier:** Should. A defect that stalls every merge into the default branch until a second, undiscoverable lift; it loses no work and merges nothing wrongly, and the hold ends on its own at `Checks wait`.
