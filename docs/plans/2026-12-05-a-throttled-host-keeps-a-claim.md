# A throttled host keeps a claim

> A claim release that the host answered OPEN or MERGED for refuses although the second host call failed, so a 429 between the two calls never lets `--claim-only` delete a branch with a PR.

## Status

- **State:** Draft
- **Type:** bug
- **Sprint:**
- **Issue:** #2783
- **Review:** pr
- **Impl:** own branches
- **Rounds:** 1

## Changelog

- Releasing a claim refuses `pr-open` when the host reported the branch's PR as open or merged, even where the follow-up merged check failed. Before, a throttled second call let a claim-only release delete the branch and close its open PR.

<!-- Board impact: none. The release-claim refusal text is unchanged; only the decision for a partial host reading changes. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05.

- `prReading` (`packages/fleet/src/shared/release-claim-reader.ts:80-100`) asks `prState` and then `prMerged`. Where `prMerged` does not answer (`:88-89`), it returns `failed()` or `unaskable()` and drops the `prState` answer it already holds.
- `releaseClaim` (`packages/domain/src/workflows/dispatch-verbs.ts:554-565`) reads an unanswered PR reading with `localEvidence: 'claim-only'` as a licence to release, `viaLocalEvidence: true`.
- `plot-dispatch.sh --release <branch> --claim-only` (`skills/plot/scripts/plot-dispatch.sh:296-298`) then skips the script's own PR checks. So a PR the host reported OPEN or MERGED in the same pass does not hold the release. With no file-changing commit on the branch, the remote ref is deleted and an open PR closes.
- A 429 between the two calls is the case `--claim-only` exists for. A Bitbucket fleet on an 800-per-hour token reaches it first.

## Design

### Approach

- **The reading keeps what the host said.** `ClaimReleasePrReading` gains a partial form: `prState` answered and `prMerged` did not. `prReading` returns `answered` with `open` and `merged` taken from the state alone (`state === 'OPEN'`, `state === 'MERGED'`) and a `mergedUnread: true` mark, instead of `failed()`.
- **The decision refuses on any answered PR.** `releaseClaim` refuses `pr-open` for `open || merged` as today. Where the reading is partial and the state is neither OPEN nor MERGED (CLOSED, or no PR), the merged question is still unread, so the decision is the unanswered one: local evidence `claim-only` licenses the release, anything else refuses.
- Local evidence applies only where the host did not say the PR is open or merged.

### Open Questions

None.

## Slices

### Partial reading

- `bug/a-throttled-host-keeps-a-claim` — `prReading` keeps an answered `prState` when `prMerged` fails, and `releaseClaim` refuses `pr-open` for an answered OPEN or MERGED state whatever the local evidence <!-- tests: tests that fail before the fix: a dispatch-verbs test where pr is answered OPEN with mergedUnread and localEvidence claim-only refuses pr-open; the same for MERGED; a CLOSED state with mergedUnread and claim-only still releases viaLocalEvidence; a release-claim-reader test with a host stub whose prState answers OPEN and whose prMerged fails with a 429 refusal gives a reading that refuses -->

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Must. An unattended Bitbucket fleet on an 800-per-hour token can delete a branch with an open PR. One slice; it fits the week.

**Scope:** #2783 holds one MEDIUM and two LOW findings on PR #2782. Only the MEDIUM is planned. The LOW findings (the misplaced parser comment at `plot-dispatch.sh:322-326`, the inconsistent "Nothing was written." line across the `--release` refusals) stay on the issue.
