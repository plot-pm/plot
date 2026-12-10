# A release row pairs its own PR

> The board shows a changesets release's version with the PR whose head is the release branch's current commit, so an unreleased version never appears under DONE beside the previous, merged release PR.

## Status

- **State:** Released
- **Type:** bug
- **Sprint:** plot-runs-axsy-unattended
- **Issue:** #2841
- **Review:** pr
- **Impl:** own branches
- **Approved:** 2026-12-05, jwloka, plan-PR #3907 merged
- **Started:** 2026-12-05, Jan Wloka, `bug/a-release-row-pairs-its-own-pr`
- **Delivered:** 2026-12-05
- **Released:** 2026-12-07, v2.42.0

## Changelog

- The board's release row shows the version on `changeset-release/<base>` only with the PR whose head commit is the branch's current tip. A merged release PR from an earlier head no longer puts the next, unreleased version under DONE.

<!-- Board impact: the release row's section and PR number change for a release branch whose tip moved past a merged release PR. No plan-format, template or docs/plans change. -->

## Motivation

Verified on `origin/main` at `e700e11e3` on 2026-12-05, against the report in #2841 (seen 2026-10-28 in another repository that releases through `changesets/action`).

- `changesets/action` reuses one head branch, `changeset-release/main`, for every release PR, so one branch name carries several merged PRs and at most one open PR.
- The board reaches a release branch in two places in `packages/board/src/server/fleet.ts`: the open-PR loop (`:8022-8057`), and the loop over refs for branches the open listing did not carry (`:8330-8400`). The second loop takes `prMerged` and `prClosed` for the branch name and places a closed or merged branch under DONE (`placed`, `:8354`), and it still sets `version: versions?.get(branch)` (`:8395`), read from the branch's current `package.json` (`releaseVersions`, `:1428`).
- So a release branch whose new open PR the listing did not carry reads the merged PR of the earlier head as its PR, and the version of the new head as its version. The report's row was `RELEASE 3.18.3 · #110 · merged`, where #110 merged 3.18.2 and 3.18.3 was the open #116.
- The cause is inferred from the code and the report; no run on this repository reproduced it. The slice's first test reproduces it with a stubbed listing.
- `releaseBranchVersion` (#3562) already hides a version equal to the base's, which covers the moment after a release merges and before a new changeset lands; it does not cover a new version on the reused branch.

## Design

### Approach

- A domain rule `releaseRowPr` pairs a release branch with a PR only where the PR's `headSha` equals the branch tip, prefix-matched as `sameCommit` does for Bitbucket's short hashes. It answers the PR, `none`, or `unread` where no tip or no head is known.
- In the refs loop, a release branch with no paired PR shows no merged or closed PR, is not placed under DONE, and keeps its version. A merged PR whose head is the tip places the row under DONE as today.
- The open-PR loop is unchanged: its PR is open by construction, and its head is the branch tip.

### Open Questions

- [ ] `[question-proof-repository]` The proof needs a repository that reuses one release branch for several PRs. Recommended: this repository, whose release PRs also come from `changeset-release/main`; the other repository in the report serves as a second check. A person confirms after the sprint's next release.

## Slices

### Release pairing

- `bug/a-release-row-pairs-its-own-pr` — the board pairs a `changeset-release/` branch with the PR whose head is the branch tip, and a release branch with no paired PR is not placed under DONE <!-- builds: releaseRowPr, the PR a release branch's row shows --> <!-- tests: a domain test for releaseRowPr: a merged PR whose headSha differs from the tip answers none, one whose headSha is the tip answers the PR, a 12-character head matches by prefix; a fleet test that fails before the fix: a refs-loop release branch at a new tip with a merged PR from an older head is not in the done group and shows no merged PR number --> → #3921

## Notes

Created on 2026-12-05 from the triage of open issues for sprint `plot-runs-axsy-unattended` (2026-12-07 to 2026-12-11, release 2.42.0). Intended sprint: `plot-runs-axsy-unattended`; the sprint file is unchanged.

**Proposed MoSCoW tier:** Could, the triage's tier. The row misleads a person reading DONE; no fleet decision reads it. One slice; it fits the week.
