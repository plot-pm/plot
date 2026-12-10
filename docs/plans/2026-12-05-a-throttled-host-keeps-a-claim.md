# A throttled host keeps a claim

> A claim release stops asking once the host answers the branch's PR as OPEN or MERGED, and reads a merge question the host did not answer, or answered `unknown`, as unread rather than as not merged, so neither a failed `pr-merged` nor a throttled one lets the domain decide a release it cannot justify.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #2783
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/a-throttled-host-keeps-a-claim`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-07, v2.42.0

## Changelog

- Releasing a claim refuses `pr-open` as soon as the host reports the branch's PR as open or merged, and asks the merged question only for a closed PR or no PR. A refusing release costs one host call instead of two.
- Where the host answers a closed PR or no PR and cannot say whether the branch ever merged, a release without claim-only evidence refuses with its own sentence: `the host answered <branch>'s pull request (#N, CLOSED) but could not say whether the branch ever merged`. Before, a failed merged check read as "could not ask the host", and an `unknown` answer read as not merged. fleetd's `nothing-done` log line now prints the refusal's sentence instead of the bare reason `pr-open`.

<!-- Board impact: none on the board's buttons, which pass `localEvidence: 'unknown'` and refuse as before; their refusal text names the new sentence for a partial reading. fleetd's `nothing-done` log line changes wording. No plan-format, template or docs/plans change. -->

## Motivation

Verified on this branch at `c7a75820d` on 2026-12-05.

- **A 429 does not reach the hole the issue names.** `plot-host.sh pr-merged` sends every failed host call, a 429 included, through `miss_or_unknown` (`skills/plot/scripts/plot-host.sh:661`, used at `:4044` and `:4062`), which prints `unknown` and exits 0. The adapter maps exit 3 to `answered('unknown')` as well (`packages/domain/src/adapters/host/host-shell.ts:448-456`). Two panel jurors ran `pr-merged` against a 429 stub and a bad token and measured `unknown`, exit 0. So after a 429 an OPEN or MERGED `prState` already gives `open: true` or `merged: true` (`packages/fleet/src/shared/release-claim-reader.ts:94-98`), which `releaseClaim` refuses as `pr-open` (`packages/domain/src/workflows/dispatch-verbs.ts:567-573`) today.
- **The narrow hole.** `prReading` returns `failed()` or `unaskable()` at `release-claim-reader.ts:90` and drops the `prState` answer it already holds. That line runs only where `pr-merged` exits non-zero with a code other than 3: a spawn failure, a bound kill, an unrecognised word, an argument or config error (`die`, exit 1), or exit 4. `releaseClaim` reads that unanswered reading with `localEvidence: 'claim-only'` as a licence to release (`dispatch-verbs.ts:554-561`), and `claimReleaseShell(...).release(branch, { claimOnly: true })` (`release-claim-reader.ts:150`) skips the script's PR checks (`skills/plot/scripts/plot-dispatch.sh:1687-1716`).
- **The gap a real throttle produces.** An answered `unknown` reads as `merged: false` (`release-claim-reader.ts:92`, `:96`). With a CLOSED state or no PR, the domain then decides a release without `viaLocalEvidence`, which contradicts the reader's own contract that "silence never reads as no PR" (`:73-74`). Only the script's second check refuses it (`plot-dispatch.sh:1702-1713`, `*:unknown`), after two more host calls on a host that is already throttled.
- **The refusal text is wrong for a partial reading.** An unanswered reading refuses with "could not ask the host about <branch>'s pull requests" (`dispatch-verbs.ts:562-565`) although the host answered the PR question. And the reader's 409 result carries the refusal's reason, not its sentence (`release-claim-reader.ts:131-135`), so fleetd's `nothing-done` line (`packages/fleet/src/server/entry/registryd.ts:2177-2183`, fed by `registryd-main.ts:3535-3542`) prints only `pr-open`.
- **The only caller with claim-only evidence is fleetd's nothing-done step** (`registryd-main.ts:3540`). The board's release route and `plot-ask.mjs release-claim` pass `localEvidence: 'unknown'`.

## Design

### Approach

- **The reading stops at an answered OPEN or MERGED.** `prReading` returns `answered` right after `prState` where the state is OPEN or MERGED, with `open` and `merged` from the state, and asks `prMerged` nothing. `releaseClaim` refuses it `pr-open` as today (`dispatch-verbs.ts:568-573`).
- **An unanswered or `unknown` merge is unread.** For a CLOSED state or no PR, `prReading` asks `prMerged`. `merged` gives `merged: true`; `not-merged` gives the answered reading as today. A `prMerged` that does not answer, and one that answers `unknown`, give an answered reading with `merged: false` and `mergedUnread: true`, keeping the state and the number the host gave. `ClaimReleasePrReading` gains the optional `mergedUnread`.
- **The decision for a partial reading.** `releaseClaim` reads `mergedUnread` as the unanswered case: `localEvidence: 'claim-only'` licenses the release with `viaLocalEvidence: true`, because the host said the PR is not open and not merged; any other evidence refuses `pr-open` with the sentence `plot-dispatch: the host answered <branch>'s pull request (#<n>, <state>) but could not say whether the branch ever merged — a release deletes a ref that cannot be re-created; the next attempt asks again.` (`no pull request` in place of `(#<n>, <state>)` where none exists). The fully unanswered reading keeps its existing sentence. Local evidence applies only where the host did not say the PR is open or merged.
- **Behaviour change, stated.** A CLOSED or no-PR state with an `unknown` merge and claim-only evidence now releases through local evidence and skips the script's PR checks, where today the script refuses on `*:unknown`. The deleted ref then holds only the claim commit on a branch whose PR is closed or absent; the script's step 3 still refuses a file-changing remote commit.
- **The sentence reaches the log.** The reader's 409 result for a domain refusal carries `<reason>: <detail>` instead of the bare reason (`release-claim-reader.ts:134`), so fleetd's `nothing-done` line and the board's refusal name the cause.
- **Request budget.** A refusing release on an OPEN or MERGED PR costs one host call instead of two. Nothing here reads the host's `backoffUntil`; a refused nothing-done desk is still decided again on the next tick.

### Open Questions

- [x] `[question-unknown-is-unread]` Does a `prMerged` answer of `unknown` count as unread? Yes, as recommended by the operator and failure-cost jurors: the reading stops saying not merged where the host said nothing, and the domain decision matches what the script decides on `*:unknown`.
- [x] `[question-index-on-claim-only]` Does a failed `prState` with claim-only evidence consult the PR index before it releases? Out of scope, decided 2026-12-05 by the person; filed as #3909 with the unpinned, unleased ref delete.

## Slices

### Partial reading

- `bug/a-throttled-host-keeps-a-claim` — `prReading` returns after an OPEN or MERGED `prState`, reads an unanswered or `unknown` `prMerged` as `mergedUnread`, and `releaseClaim` refuses a partial reading without claim-only evidence with its own sentence, which the reader's 409 result carries <!-- tests: tests that fail before the fix. workflows-dispatch-verbs.test.ts: a CLOSED reading with mergedUnread and localEvidence unknown refuses pr-open with the "could not say whether the branch ever merged" sentence; the same with claim-only releases viaLocalEvidence. release-claim-reader.test.ts, with the branch claimed through a refs/remotes/origin/<branch> ref so listBranches(true) lists it, and a stub plot-dispatch.sh in scriptDir that records whether it ran: prState OPEN counts 1 host call and refuses pr-open with no release; prState CLOSED with pr-merged printing unknown on exit 0 and localEvidence unknown refuses with the new sentence and runs no release; prState CLOSED with pr-merged exiting 1 (a real non-zero exit, not 3) and localEvidence unknown refuses with the new sentence; the 409 result's detail names the sentence. Guards that pass before and after: prState CLOSED with pr-merged exiting 1 and claim-only releases with --claim-only; the existing tally test (:25-34, NONE state, 2 calls); an OPEN reading with claim-only still refusing. --> → #3912

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Should. A 429 already answers `unknown` and an OPEN or MERGED state already refuses on that path; the hole the slice closes is reached by a `pr-merged` run that exits non-zero with a code other than 3, and the `unknown` gap is caught by the script today at the cost of two host calls. One slice; it fits the week.

**Out of scope, filed as #3909** (decided 2026-12-05 by the person): the claim-only release skips every PR check of `plot-dispatch.sh --release` where `prState` itself fails, which a PR index row could refuse; and the release deletes the remote ref with `git push --delete`, with no pin and no lease, where `loose-delete` pins at `refs/plot/reaped/<branch>/<sha>` and deletes with a lease. This plan changes neither.

**Scope:** #2783 holds one MEDIUM and two LOW findings on PR #2782. Only the MEDIUM is planned. The LOW findings (the misplaced parser comment at `plot-dispatch.sh:322-326`, the inconsistent "Nothing was written." line across the `--release` refusals) stay on the issue.

**Amended 2026-12-05** from the panel `.plot/panels/2026-12-05-a-throttled-host-keeps-a-claim/panel.md` (unanimous amend: correctness, operator, failure-cost). Applied: the corrected motivation and tier; `unknown` read as unread and the merge question skipped after OPEN or MERGED; the partial reading's own sentence and the changed changelog line; the reader tests claim the branch and stub a real non-zero `pr-merged` exit, plus one for an answered `unknown`. Citations corrected: the drop is at `release-claim-reader.ts:90`, the skip at `plot-dispatch.sh:1687-1716`.
