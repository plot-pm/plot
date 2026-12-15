# One lift ends every hold of the release

> A release-hold lift that names the person hold's head leaves fleetd's automatic hold on the release PR's newer head in force, so every merge into the default branch keeps answering `release-waiting`; one lift ends every hold of the same release PR that holds when the person lifts.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #4255
- **Assignee:** jwloka
- **Review:** pr
- **Impl:** own branches

## Changelog

- `plot-ask.mjs release-hold-lift <sha>` and `POST /api/release-hold-lift` end fleetd's automatic hold on the release PR as well as the person hold, where the automatic hold started before the lift and names another head of the same PR.
- A lift names no second head to end a second hold. A new head that the PR pass reads after the lift starts a new automatic hold as before.

<!-- Board impact: none to layout. The lift's refusals and its answer keep their names. The release-hold state of the PR card reads the same record. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Review after the fact of #4044 (plan `a-release-hold-lift-names-the-head-it-ends`), issue #4255. Verified on `origin/main` at `71dce46bd` on 2026-12-15; no merged change since 2026-12-10 touches the release hold, and no open plan covers it.

- **The lift writes one head.** `releaseHoldLiftAt` (`packages/domain/src/workflows/release-hold.ts`) asks `releaseLiftTarget` for the first source whose head matches the caller's sha and writes `{ pr, act: 'lift', head }` with that source's full head.
- **The automatic hold reads the exact head.** `liftedOn` (`packages/domain/src/rules/release-hold.ts:54`) answers true only where the lift names the same PR and the same head. `advanceReleaseHold` (`:97`) and `autoReleaseHold` (`:139`) both call it, so a lift for head A ends no automatic hold on head B.
- **The person hold spans heads.** `releasePersonHold` (`rules/release-hold-person.ts`) finds its row by PR number, and a `lift` record replaces the person record whole, so any lift ends the person hold.
- **The measured case.** The person record holds PR P at head A, fleetd's record `.plot/state/release-hold.json` holds PR P at head B, and the OPEN row names B. `release-hold-lift A` matches the person source, writes the lift for A, and `releaseWaiting` (`rules/release-hold.ts:167`) still answers `by: 'auto'`. `mergeArm` and `mergeAt` keep answering `release-waiting` until the person lifts again, naming B. The refusal and the answer do not mention the second hold.
- **The existing tests do not cover it.** `packages/domain/test/release-hold.test.ts:217` holds a person hold and an automatic hold on one head; no test lifts one head while the other holds.

## Design

### Approach

- **`[decision-one-lift]` One lift ends every hold of the same release PR that holds when the person lifts.** The act is person-only and a person reads one `release-waiting` state, not two records on two heads. A lift that ends one hold and leaves the other in force makes the person find the second head, and the board shows no such head. The alternative that names the second hold in the answer keeps the silent state until a second command and leaves `release-approve`'s own lift (`release-approve.ts:63`) ending only the head it took. Rejected for those two reasons.
- **`[decision-since-rule]` The lift ends an automatic hold that started no later than the lift.** `liftedOn` takes the automatic record's `since`. A lift for the same PR ends the automatic hold where the lift's head equals the hold's head, or where the lift's `at` is not before the hold's `since`. `since` stays on the same head and moves to the pass's time on a new head (`advanceReleaseHold`), so a head that the PR pass reads after the lift starts a new hold, as today. No new field enters the lift record or the automatic record, and `RELEASE_HOLD_PERSON_VERSION` stays.
- **`[decision-same-pr]` The rule matches the PR number.** A lift for another PR ends no hold of this one, as today.
- **`[decision-domain-only]` The rule lives in the domain and nothing else changes.** `liftedOn` moves to an exported rule in `rules/release-hold.ts` that `advanceReleaseHold` and `autoReleaseHold` call with the automatic record's `since` and `at`. The workflow, the board routes, `plot-ask.mjs` and `release-approve` need no change. The release side stays public while fleetd's automatic hold moves private later (#4257); the person record and the lift's meaning stay with the public release side, and the private factory reads one answer from the domain rule.
- **`[decision-refusals-keep]` The refusals keep their names and the person-only rule.** `unattended` (`PLOT_UNATTENDED=1`), `nothing-held`, `head-not-held`, `unaskable` and `index-behind` stay as `releaseHoldLiftAt` states them. A caller who names a head that no source names still refuses `head-not-held`.
- **`[decision-docs]` CLAUDE.md's release-hold paragraphs state the rule.** The sentence "a lift ... writes the `lift` with that source's PR and full head" gains that the lift also ends fleetd's automatic hold on the PR where that hold started no later than the lift. The paragraph "fleetd's own hold of a release" names the same rule beside "no person lift names that head".

### Open Questions

- [ ] `[question-since-clock]` Is `since` (fleetd's clock when its pass first held the head) comparable to the lift's `at` (the board's or the command's clock)? Both write ISO times from this machine's clock in one clone, so the comparison holds; two machines sharing a state home would not. Recommendation: accept the one-machine reading and keep the exact-head match as the second arm.
- [ ] `[question-same-instant]` A lift and a hold that start at one millisecond tie. Recommendation: the lift wins (`lift.at >= since`), because a person's act is the later decision.

## Slices

### The lift ends every hold of the PR

- `bug/one-lift-ends-every-hold-of-the-release` — `liftedOn` ends an automatic hold of the same PR that started no later than the lift, on any head, in `advanceReleaseHold` and `autoReleaseHold`; the CLAUDE.md sentences state it <!-- builds: the exported lift rule over the automatic record's since in packages/domain/src/rules/release-hold.ts, its two call sites, the two CLAUDE.md sentences --> <!-- tests: tests that fail before the change. packages/domain/test/release-hold.test.ts: a person hold on PR P at head A, an automatic record on PR P at head B with since before the lift, the OPEN row at B, and a lift record for A written after since, give releaseWaiting { holds: false } and advanceReleaseHold holds: false on B (fails before: holds true by auto); the same lift with a record whose since is after the lift's at still holds on B, the new head starting a new hold; a lift for PR Q ends no hold of PR P; a lift whose head equals the hold's head still ends it; a lift at the same instant as since ends it. packages/domain/test/release-hold-person.test.ts: releaseHoldLiftAt with a live person hold at A and an automatic record at B writes the lift and the next releaseWaiting over the stored records answers holds false (fails before: by auto), and under the unattended caller refuses unattended and writes nothing --> → TBD

## Notes

Created on 2026-12-15 from issue #4255, a review after the fact of #4044. The sprint file is unchanged and `Sprint:` stays empty until a person assigns it.

The slice stays one branch: the rule, its two call sites and the two documentation sentences change together, and the tests need all three.

**Proposed MoSCoW tier:** Should. A defect that stalls every merge into the default branch until a second, undiscoverable lift; it loses no work and merges nothing wrongly, and the hold ends on its own at `Checks wait`.
