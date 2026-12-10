# A release-hold lift names the head it ends

> `release-hold-lift <sha>` lifts a head that the person record, fleetd's automatic record or the OPEN release row names, writes the person `lift` with that source's full head, and refuses nothing for a stale, lifted or other-PR person record; a head the PR index has not read yet refuses `index-behind` with both heads named.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** the-fleet-stops-only-where-it-must
- **Issue:** #4020
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-08, jwloka, plan-PR #4039 merged
- **Started:** 2026-12-08, Jan Wloka, `bug/a-release-hold-lift-names-the-head-it-ends`
- **Delivered:** 2026-12-08
- **Released:** 2026-12-09, v2.44.0

## Changelog

- `plot-ask.mjs release-hold-lift <sha>` and `POST /api/release-hold-lift` lift fleetd's automatic release hold where the person record names an older release PR, an expired hold or an earlier lift.
- A lift for the release PR's current head also ends a person hold taken on an earlier head of the same PR.
- `release-hold <sha>` and `release-hold-lift <sha>` refuse `index-behind`, naming the head the PR index holds, where the caller names the release branch's tip that the index has not read yet.

<!-- Board impact: none to layout. The board's release-hold-lift route and the passkey approval's lift (`release-approve.ts:62`, `passkey.ts:422`) stop refusing for a stale person record, and a refusal can name `index-behind`. No plan-format, template, helper-script or docs/plans change. -->

## Motivation

Verified on `origin/main` at `03356fb92` on 2026-12-08.

- **The lift reads the person record only.** `releaseHoldLiftAt` (`packages/domain/src/workflows/release-hold.ts:116`) reads the caller and the person record and nothing else. It refuses `nothing-held` where the record is no hold (`:121`) and `head-not-held` where the record's head is not the caller's (`:122-123`). Its TSDoc states that `rows`, `defaultBranchName` and `headChanges` are not read (`:112`).
- **The automatic hold ends only through a person lift.** `advanceReleaseHold` holds while `!liftedOn(reading.person, row.number, head)` (`packages/domain/src/rules/release-hold.ts:97`), and `autoReleaseHold` returns `null` on the same test (`:139`). `liftedOn` compares `person.head === head` exactly (`:54-55`), so a lift record that carries a short sha ends nothing.
- **The lift's ports cannot see the automatic record.** `releaseHoldPortsFor` (`packages/board/src/server/entry/release-hold.ts:36-58`) builds the person store, the index rows, the default branch's name and the head changes, and no `releaseHoldFile`. Only the merge ports read that file (`packages/board/src/server/entry/merge-ports.ts:86`).
- **A person hold spans heads, but its lift does not.** `releasePersonHold` finds its row by `record.pr` and holds across new heads of the same PR (`packages/domain/src/rules/release-hold-person.ts:61-87`). A lift for the PR's new head refuses `head-not-held` (`workflows/release-hold.ts:122`) while the hold still holds.
- **Observed 2026-12-08, first form (#4020).** `release-hold.json` held PR #4019 at `cab93ab9`. `release-hold-person.json` held PR #3977 at `79f32c2e`, an expired hold from the 2.43.0 release. `release-hold-lift cab93ab9…` refused `head-not-held: the hold names head 79f32c2e0d93; the caller named cab93ab9aa6c`. The lift worked only after `release-hold cab93ab9…`, which held every merge into main for 0.16 s.
- **Observed 2026-12-08, second form (#4020 comment).** After a lift on `cab93ab9`, PR #4019 regenerated on `ffecac1c` and fleetd's automatic hold applied again. `release-hold-lift ffecac1c…` refused `nothing-held`, because the person record held the earlier lift.
- **A lagging index row refuses the hold as `head-moved`.** `releaseHoldAt` compares the caller's sha to the OPEN release row's `headSha` (`workflows/release-hold.ts:80-81`). On 2026-12-08 git read the release branch at `ffecac1c` and the index row still read `ceaa11ab`, so `release-hold ffecac1c…` refused `head-moved` and named only the row's head.
- **The current tests pin the refusals.** `packages/domain/test/release-hold-person.test.ts:496-506` asserts `head-not-held` for another head and `nothing-held` for a lift record, with no automatic record and no row in the lift's reading.

## Design

### Approach

- **`[decision-lift-sources]` The lift reads three sources and accepts a head that any of them names.** `releaseHoldLiftAt` reads the caller, then the person record, the automatic record (a new read-only port on `ReleaseHoldPorts`, `releaseHoldFile` in `releaseHoldPortsFor`), the PR index rows and the default branch's name. The sources are: the person record's head where `releasePersonHold` holds; the automatic record's head where its PR is the OPEN release row's PR (`releaseRowOf`); and that row's `headSha`. The caller's sha matches a source by `sameCommit`.
- **`[decision-full-head]` The lift record carries the matched source's full head and PR.** The record is `{ pr, act: 'lift', head, at, by }` with the PR and head of the source that matched, never the caller's sha, because `liftedOn` compares heads exactly (`rules/release-hold.ts:55`).
- **`[decision-stale-person-record]` A person record that does not hold refuses nothing by itself.** An expired hold, an earlier lift, a hold on another PR and a missing record are each read as "no person hold". A live person hold on the release PR ends with the lift, because `releasePersonHold` answers `lifted` for any lift record (`rules/release-hold-person.ts:70`).
- **`[decision-refusals]` Two refusals remain, and each names the heads.** `nothing-held` where no source names a head: no live person hold, no automatic record for the OPEN release row's PR and no OPEN release row. `head-not-held` where sources exist and none names the caller's sha; its detail lists each source with its head. A lift for the OPEN row's head where nothing holds now still writes the lift, so fleetd does not start an automatic hold on that head later.
- **`[decision-unread-source]` A source that could not be read never says no.** A failed person-record read refuses `unaskable`, because the lift writes that file. A failed automatic-record, rows or default-branch read leaves that source out; where the read sources name no matching head and one source was unread, the lift refuses `unaskable`, not `head-not-held`.
- **`[decision-lagging-row]` Neither command accepts a head the PR index has not read, and both name it.** Where the caller's sha matches no source, the controller reads the release branch's tip through `Refs.remoteSha` (`git ls-remote origin refs/heads/<branch>`, one call, only on a mismatch). Where that tip is the caller's sha and the OPEN row names another head, the hold and the lift refuse `index-behind`, naming both heads and stating that the next PR pass reads the tip. The reasons not to accept the tip: the hold needs `releaseHoldable`, which requires `checksSha === headSha` on the row (`packages/domain/src/rules/release-prepare.ts:328`), and a person hold on the row's head already holds the new tip, because it spans heads by PR number. The automatic hold follows the row's head (`advanceReleaseHold` reads `row.headSha`), so a lift for an unread tip ends nothing that holds now; the refusal names the row's head, which the person can lift. A `remoteSha` answer of `unaskable` or `unknown` keeps today's `head-moved` and `head-not-held`.
- **`[decision-domain-tested]` The workflow carries the decision, and the entry only wires ports.** The source matching is a pure function over the three readings (`releaseLiftTarget` in `rules/release-hold-person.ts`), and `releaseHoldLiftAt` calls it. The board entry composes the automatic store and a `remoteSha` reader into `releaseHoldPortsFor`; the board's own `refs-git.ts` answers `unaskable` for `remoteSha`, so the entry composes `refs-remote-git.ts` as fleetd does.
- **`[decision-docs]` CLAUDE.md's release-hold paragraph states the new lift.** The sentence "a lift for another head refuses `head-not-held`" changes to name the three sources and `index-behind`.

### Open Questions

- [ ] `[question-automatic-without-since]` The lift accepts the automatic record's head where the record's `since` is `null` (fleetd held earlier and does not hold now). This plan accepts it, because the written lift then stops a later automatic hold on the same head. A reviewer may prefer that only a holding record counts as a source.
- [ ] `[question-remote-tip-composition]` `releaseHoldPortsFor` builds the board's `realEstate`, whose `remoteSha` answers `unaskable`. Composing `refs-remote-git.ts` there adds a network call to a board route; the plan bounds it to a mismatch. Whether the board route takes that call or only `plot-ask.mjs` does is left to the review.

## Slices

### Lift sources

- `bug/a-release-hold-lift-names-the-head-it-ends` — the lift matches the caller's head against the person record, the automatic record and the OPEN release row, writes the matched full head, and both commands refuse `index-behind` for an unread tip <!-- builds: releaseLiftTarget, releaseHoldLiftAt over three sources, ReleaseHoldPorts.auto and remoteSha, index-behind in releaseHoldAt and releaseHoldLiftAt, the entry wiring in releaseHoldPortsFor, the CLAUDE.md sentence --> <!-- tests: tests that fail before the fix. packages/domain/test/release-hold-person.test.ts: a person record holding PR 3977 at an expired at, an automatic record holding PR 4019 at head A and an OPEN release row 4019 at A — a lift for A's 9-character prefix writes { pr: 4019, act: 'lift', head: A full } and autoReleaseHold over the new record answers null (fails before: head-not-held); a person record holding a lift on head B and an automatic record at C — a lift for C writes the lift for C (fails before: nothing-held); a live person hold on PR 4019 at head A with the row at head D — a lift for D writes the lift and releasePersonHold holds nothing (fails before: head-not-held); a lift for a head no source names refuses head-not-held and its detail names every source's head; no person hold, no automatic record and no OPEN release row refuse nothing-held; a failed automatic-record read with no other matching source refuses unaskable; remoteSha naming the caller's sha while the row names another head refuses index-behind for both the hold and the lift, and writes nothing (fails before: head-moved / head-not-held); remoteSha unaskable keeps head-moved. packages/domain/test/release-hold.test.ts: advanceReleaseHold over the lift record the new controller wrote ends the hold on that head --> → TBD → #4044

## Notes

Created on 2026-12-08 from issue #4020 and its comment. The sprint file is unchanged.

**Docs to update:** the TSDoc of `releaseHoldLiftAt` and `releaseHoldAt` (the sources, the full head, `index-behind`), and the release-hold paragraph in CLAUDE.md.

**Proposed MoSCoW tier:** Should.
