# A commit-named slice delivers unattended

> fleetd's auto-deliver reads a slice that names its commits as carrying work, as the board already does, so a plan finished by direct pushes delivers with no person; a hold that a host error caused says the next pass retries it.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-builds-axsy
- **Issue:** #2781
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Started:** 2026-12-03, Jan Wloka, `bug/auto-deliver-reads-commit-named-slices`
- **Started:** 2026-12-04, Jan Wloka, `bug/an-unknown-auto-deliver-hold-says-it-retries`
- **Delivered:** 2026-12-04
- **Released:** 2026-12-05, v2.41.0

## Changelog

- fleetd's auto-deliver delivers a plan whose merged slices name their commits (`→ commit <sha>`), with no host call for those slices, so a planning repository that takes direct pushes delivers unattended.
- An auto-deliver hold whose cause is an unanswered host call logs that the next pass asks again, and the log line changes when the hold's reason changes.

<!-- Board impact: none. The board's deliverability already reads commit-named slices this way (`deliverability.ts:352-354`). -->

## Motivation

Verified on `origin/main` at `75aeb0d61` on 2026-12-03.

- **The hold.** `holdClaimOnly` (`packages/fleet/src/shared/auto-deliver.ts:783-807`) sends every branch whose pulse state is `merged` to `carriedWorkOf` (`packages/domain/src/rules/claim-only-slice.ts:34-46`). A slice merged by a direct push has no merged PR, so `prMergeCommit` answers `''` and `carriedWorkOf` answers `'unknown'` (`:40`). `holdFromClaimOnly` then holds the plan, and `'unknown'` is never cached, so fleetd asks the host for that branch again on every pass.
- **The board has the guard.** `deliverability.ts:352-354` answers `true` for a branch with named commits and asks `carriedWorkOf` only for the others: *"A commit-backed slice carries its work in the named commits, and no PR exists to ask about."*
- **fleetd can read the commits.** The pass already reads each candidate's plan through `PlanStore` (`readHolds`, `auto-deliver.ts:822-840`), and the plan-store record carries a branch's `commits` (`packages/domain/src/adapters/plan-store/plan-store-shell.ts:103`). The pulse branch has no commits field, which is why `holdClaimOnly` cannot see them today.
- **The cost of the hold.** The fleet's goal is a planning repository built unattended; a planning repository that takes direct pushes names its slices by commit, so every such plan waits for a person. On Bitbucket one `pr-merge-commit` call is measured at about 10 s (`plot-host.sh:4113`, cited in #2781).
- **The log advice.** `holdAdvice` (`auto-deliver.ts:665-668`) prints `needs a person to deliver it` for every hold that is not a restriction, including `unknown`, which a later pass can clear. `heldLogged` keeps the slug, so the line does not change when the reason changes.

## Design

### Approach

- **Commits answer before the host.** `readHolds` returns, with each hold, the branches of the plan that name commits. `holdClaimOnly` answers `true` for those branches without a host call, and asks `carriedWorkOf` for the rest, the same split as `deliverability.ts`. The split is a domain rule, so both callers use one function rather than two copies of the ternary.
- **A subject-merged slice stays held.** A branch the pulse settles only by its merge subject keeps today's behaviour: `CLAUDE.md` ("One Answer To 'Did This Land'") lets a subject settle a slice and never start a delivery, and `allSlicesConfirmed` reads it as `unknown` on purpose.
- **The log names a retry.** `holdAdvice` answers `the host did not answer; the next pass asks again` for `unknown`, and `heldLogged` keys on slug and hold so a changed reason logs once more.

### Open Questions

- [ ] `[question-foreign-commit]` A slice naming `→ owner/repo@sha` in another repository: does it count as carrying work? Recommended: yes, the same as the board, which tests only `commits.length > 0`. Whether the foreign commit landed is the delivery gate's question, which reads it as `unknown` and refuses; auto-deliver only asks whether a merge carried work.

## Slices

### Commit-named slices

- `bug/auto-deliver-reads-commit-named-slices` — auto-deliver answers `true` for a merged slice that names commits, from the plan the pass already reads, through one domain rule the board's deliverability also calls <!-- builds: carriedWorkOrCommits, the shared carried-work answer for a named-commit slice --> <!-- tests: unit tests that fail before the fix: a candidate whose merged slices all name commits delivers with zero prMergeCommit calls; a plan with one commit-named and one PR-merged slice asks the host once; a subject-merged slice with no commits still holds as unknown; the board's deliverability tests pass unchanged --> → #3862

### Retry wording

- `bug/an-unknown-auto-deliver-hold-says-it-retries` — `holdAdvice` names a retry for an `unknown` hold, and `heldLogged` logs again when a slug's hold changes <!-- tests: unit tests: an unknown hold logs the retry sentence; a claim-only hold logs the person sentence; a slug whose hold moves from unknown to claim-only logs twice; the same hold on two passes logs once --> → #3867

## Notes

Created on 2026-12-03 from the backlog triage of 2026-12-03 (P2). No sprint exists yet for the next round, so `Sprint:` stays empty.

**Proposed MoSCoW tier for the next sprint:** `Commit-named slices` Must, because a planning repository that takes direct pushes never auto-delivers, which stops the sprint goal of a fleet building a second repository unattended. `Retry wording` Should, because the wrong advice sends a person to deliver a plan that the next pass delivers itself.

**Reshaped after checking main:**

- #2781 names two kinds of slice: commit-named and subject-merged. Only the commit-named one is planned. A subject-merged slice is held by design (`allSlicesConfirmed`, `docs/domain/merge-subject.md`), so delivering it unattended would cross the destructive-decision boundary that `CLAUDE.md` draws.
- The line numbers moved: the hold is at `auto-deliver.ts:783-807` (the issue cites `:618-628`), the board guard at `deliverability.ts:352-354` (the issue cites `:307-309`).
- The two LOW findings on doc comments (`auto-deliver.ts` JSDoc placement, `auto-deliver.test.ts` `workPorts`) and the missing Slice 2 tests of PR #2780 are left out: they change no behaviour, and a slice touching the same file can fix the JSDoc in passing.
